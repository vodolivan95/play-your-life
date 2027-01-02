#!/usr/bin/env bash
# Проверяем только APK из двух доверенных release-запусков на одноразовом эмуляторе CI.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
cd "$(dirname "$0")/.."
previous="$RUNNER_TEMP/pyl-previous/app-release.apk"
candidate="android/app/build/outputs/apk/release/app-release.apk"
tools="$ANDROID_HOME/build-tools/35.0.0"
package=life.playyourlife.android
expected=05d7a43990dc55c1b6ae02e610204671ecc37ebe36fd07f7be152e4e771124d3
# Старый сценарий сборки 0.99.34 вызывает скрипт без параметров.
before="${PREVIOUS_CODE:-99033}"
after="${CURRENT_CODE:-99034}"
before_name="${PREVIOUS_VERSION:-0.99.33}"
after_name="${CURRENT_VERSION:-0.99.34}"
[[ "$before" =~ ^[1-9][0-9]*$ && "$after" =~ ^[1-9][0-9]*$ ]]
(( after > before ))
signer() {
  "$tools/apksigner" verify --print-certs "$1" | sed -n 's/^Signer #[0-9]* certificate SHA-256 digest: //p'
}
for apk in "$previous" "$candidate"; do
  [[ "$(signer "$apk")" == "$expected" ]]
done
"$tools/aapt" dump badging "$previous" > "$RUNNER_TEMP/before.txt"
"$tools/aapt" dump badging "$candidate" > "$RUNNER_TEMP/after.txt"
grep -F "package: name='$package' versionCode='$before' versionName='$before_name'" "$RUNNER_TEMP/before.txt"
grep -F "package: name='$package' versionCode='$after' versionName='$after_name'" "$RUNNER_TEMP/after.txt"
# Только публичный Client ID. Проверяем, что его получили и JS, и нативный клиент.
python3 - "$candidate" <<'PY'
import os, re, sys, zipfile
client = os.environ["VITE_ONEDRIVE_CLIENT_ID"].encode()
assert re.fullmatch(rb"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}", client)
with zipfile.ZipFile(sys.argv[1]) as apk:
    for suffix in (".dex", ".js"):
        assert any(client in apk.read(name) for name in apk.namelist() if name.endswith(suffix)), suffix
print("PASS Microsoft client ID present in Android and WebView")
PY
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
export ANDROID_SERIAL=emulator-5554
# avdmanager and the emulator can use different default directories on hosted runners.
export ANDROID_AVD_HOME="$RUNNER_TEMP/upgrade-avd"
mkdir -p "$ANDROID_AVD_HOME"
image='system-images;android-35;google_apis;x86_64'
sdkmanager 'platform-tools' emulator "$image" >/dev/null
echo no | avdmanager create avd --name upgrade --package "$image" --device pixel_6 --path "$ANDROID_AVD_HOME/upgrade.avd"
if [[ ! -f "$ANDROID_AVD_HOME/upgrade.ini" ]]; then
  printf 'avd.ini.encoding=UTF-8\npath=%s\ntarget=android-35\n' "$ANDROID_AVD_HOME/upgrade.avd" > "$ANDROID_AVD_HOME/upgrade.ini"
fi
emulator -list-avds
sudo chgrp "$(id -gn)" /dev/kvm
sudo chmod g+rw /dev/kvm
adb start-server
emulator -avd upgrade -port 5554 -accel on -gpu swiftshader_indirect -no-window -no-audio -no-snapshot -no-boot-anim -no-metrics > "$RUNNER_TEMP/emulator.log" 2>&1 &
emulator_pid=$!
cleanup() {
  if [[ $? != 0 ]]; then
    tail -45 "$RUNNER_TEMP/emulator.log" | grep -v -i 'adb.*key' || true
    timeout 10 adb shell dumpsys alarm | grep -F 'life.playyourlife.android' | tail -25 || true
    timeout 10 adb logcat -d -s AndroidRuntime:E AlarmManager:W WindowManager:W TestRunner:E | tail -65 || true
  fi
  kill "$emulator_pid" || true
}
trap cleanup EXIT
for i in {1..100}; do
  kill -0 "$emulator_pid"
  if [[ "$(adb shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]]; then break; fi
  sleep 3
done
[[ "$(adb shell getprop sys.boot_completed | tr -d '\r')" == 1 ]]
adb shell svc power stayon true
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard
adb shell input keyevent KEYCODE_HOME

adb install "$previous"
adb shell dumpsys package "$package" | grep -F "versionCode=$before "
adb install -r "$candidate"
adb shell dumpsys package "$package" | grep -F "versionCode=$after "
handler="$(adb shell cmd package resolve-activity --brief -a android.intent.action.VIEW -c android.intent.category.BROWSABLE -d 'life.playyourlife.android://oauth/onedrive' | tr -d '\r')"
grep -F "$package/" <<<"$handler" | grep -F 'OneDriveReturn'
printf 'PASS Microsoft Android return URI\n'
adb shell am start -W -n "$package/.MainActivity" -a android.intent.action.MAIN -c android.intent.category.LAUNCHER
# Android может показать поверх приложения системный запрос разрешений.
# Проверяем саму Activity и стабильность процесса после запуска.
pid="$(adb shell pidof "$package" | tr -d '\r')"
[[ "$pid" =~ ^[0-9]+$ ]]
sleep 5
[[ "$(adb shell pidof "$package" | tr -d '\r')" == "$pid" ]]
adb shell dumpsys activity activities > "$RUNNER_TEMP/activities.txt"
grep -F 'ActivityRecord{' "$RUNNER_TEMP/activities.txt" | grep -F "$package/.MainActivity"
printf 'PASS Android MainActivity (pid %s)\n' "$pid"
printf 'PASS %s %s -> %s, release SHA-256 %s\n' "$package" "$before" "$after" "$expected"
