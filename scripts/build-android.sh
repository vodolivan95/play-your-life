#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

case "${1:-preview}" in
  preview) android_task=assemblePreview ;;
  release) android_task=assembleRelease ;;
  *) printf 'Использование: %s [preview|release]\n' "$0" >&2; exit 2 ;;
esac

# Публичный Worker сайта. OAuth-ключи и пароли не участвуют в сборке клиента.
export VITE_TICKTICK_BRIDGE_URL="${VITE_TICKTICK_BRIDGE_URL:-https://play-your-life-ticktick.vodolivan195.workers.dev}"

mkdir -p work/android-res/mipmap-xxxhdpi work/android-res/drawable-nodpi
cp src/assets/focus_rocket.webp work/android-res/drawable-nodpi/focus_rocket.webp
cp public/icon-192.png work/android-res/mipmap-xxxhdpi/app_icon.png

"${PYL_GRADLE:-gradle}" -p android ":app:$android_task"

# В APK не должен вернуться встроенный сайт даже при наличии старой сборки.
if [[ "$android_task" == assemblePreview ]]; then
  entries=$(unzip -Z1 android/app/build/outputs/apk/preview/app-preview.apk)
  if grep -Eq '^assets/(.*/)?index\.html$' <<< "$entries"; then
    echo 'В APK обнаружена локальная версия сайта' >&2
    exit 1
  fi
fi
