#!/usr/bin/env bash
# Только одноразовый эмулятор GitHub Actions, не подключённый телефон.
set -euo pipefail
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted ]]
cd "$(dirname "$0")/.."
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$PATH"
export ANDROID_SERIAL=emulator-5554
# avdmanager and the emulator can use different default directories on hosted runners.
export ANDROID_AVD_HOME="$RUNNER_TEMP/popup-avd"
mkdir -p "$ANDROID_AVD_HOME"
image='system-images;android-35;google_apis;x86_64'
sdkmanager 'platform-tools' emulator "$image" >/dev/null
echo no | avdmanager create avd --name popup --package "$image" --device pixel_6 --path "$ANDROID_AVD_HOME/popup.avd"
if [[ ! -f "$ANDROID_AVD_HOME/popup.ini" ]]; then
  printf 'avd.ini.encoding=UTF-8\npath=%s\ntarget=android-35\n' "$ANDROID_AVD_HOME/popup.avd" > "$ANDROID_AVD_HOME/popup.ini"
fi
emulator -list-avds
sudo chgrp "$(id -gn)" /dev/kvm
sudo chmod g+rw /dev/kvm
adb start-server
emulator -avd popup -port 5554 -accel on -gpu swiftshader_indirect -no-window -no-audio -no-snapshot -no-boot-anim -no-metrics > "$RUNNER_TEMP/emulator.log" 2>&1 &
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
app=life.playyourlife.android
adb install android/app/build/outputs/apk/preview/app-preview.apk
adb install -t android/app/build/outputs/apk/androidTest/preview/app-preview-androidTest.apk
adb shell pm grant "$app" android.permission.POST_NOTIFICATIONS
adb shell appops set "$app" SCHEDULE_EXACT_ALARM allow
# Открываем именно установленный APK, чтобы обнаружить пустой WebView после сборки.
adb shell am start -W -n "$app/.MainActivity"
login_ready=false
for attempt in {1..12}; do
  if timeout 8 adb shell uiautomator dump /sdcard/pyl-login.xml >/dev/null &&
     timeout 5 adb exec-out cat /sdcard/pyl-login.xml > "$RUNNER_TEMP/pyl-login.xml" &&
     grep -qF 'Войти в приложение' "$RUNNER_TEMP/pyl-login.xml"; then
    login_ready=true
    break
  fi
  sleep 1
done
adb shell rm -f /sdcard/pyl-login.xml
if [[ "$login_ready" != true ]]; then
  echo 'В установленном APK не появилась форма входа'
  exit 1
fi
echo 'APK_LOGIN_PASS'
adb shell input keyevent KEYCODE_HOME
adb shell am force-stop "$app"
for mode in yes no; do
  if [[ "$mode" == yes ]]; then permission=allow; else permission=deny; fi
  adb shell appops set "$app" SYSTEM_ALERT_WINDOW "$permission"
  sleep 2
  timeout 90 adb shell am instrument -w -e overlay "$mode" "$app.test/$app.PopupCheck" | tee "$RUNNER_TEMP/popup.txt"
  grep -q 'POPUP_PASS' "$RUNNER_TEMP/popup.txt"
done

# Test a cold delivery on the launcher. Android's explicit force-stop clears alarms.
adb shell appops set "$app" SYSTEM_ALERT_WINDOW allow
adb shell input keyevent KEYCODE_HOME
sleep 2
timeout 60 adb shell am instrument -w -e overlay cold "$app.test/$app.PopupCheck" | tee "$RUNNER_TEMP/cold.txt"
grep -q 'POPUP_ARMED' "$RUNNER_TEMP/cold.txt"
adb shell am kill --user current "$app"
sleep 2
if adb shell pidof "$app"; then echo 'Process still alive before deadline'; exit 1; fi
if adb shell cmd notification list | grep -F "|$app|2|"; then echo 'Unexpected previous notification'; exit 1; fi
echo 'POPUP_COLD: no running application process or task notification before alarm'
for n in {1..50}; do
  if adb shell cmd notification list | grep -F "|$app|2|" >/dev/null; then
    adb shell dumpsys window windows > "$RUNNER_TEMP/cold-window.txt"
    if grep -F 'PLAY YOUR LIFE' "$RUNNER_TEMP/cold-window.txt" >/dev/null &&
       grep -F 'APPLICATION_OVERLAY' "$RUNNER_TEMP/cold-window.txt" >/dev/null; then
      pid=$(adb shell pidof "$app")
      echo "POPUP_COLD_PASS new pid=$pid, task notification and overlay on launcher"
      exit 0
    fi
  fi
  sleep 1
done
echo 'No task popup after cold start'
adb shell cmd notification list
adb shell dumpsys window windows | grep -E 'PLAY YOUR LIFE|APPLICATION_OVERLAY|life.playyourlife.android' || true
exit 1
