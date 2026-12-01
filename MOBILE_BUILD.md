# SaveFood Mobile App (Capacitor Android + PWA)

Проект мобильного приложения SaveFood собран на базе **Capacitor 7** (`frontend/android/`) и синхронизируется с актуальным веб-интерфейсом SaveFood.

## Конфигурация Capacitor (`frontend/capacitor.config.json`)
- **App ID:** `kg.savefood.app`
- **App Name:** `SaveFood`
- **Web Dir:** `dist`
- **Live Server URL:** `https://82.27.77.11.sslip.io` (`cleartext: false`) — установленный APK автоматически загружает свежий HTTPS-интерфейс с сервера без переустановки приложения после обновлений.

## Обновление веб-ассетов и иконок Android
```bash
cd frontend
npm ci
# Генерация иконок (mdpi..xxxhdpi) и splash-экранов из public/icon-512.png
python3 scripts/generate-android-assets.py
# Сборка dist и синхронизация в Android-проект
npm run cap:sync
```

## Сборка `SaveFood.apk`

### Вариант 1: Локально (Android Studio / Android SDK)
Требования: **JDK 21**, **Android SDK (API 35 / build-tools 35.0.0)**.
```bash
cd frontend
npm run cap:sync
cd android
./gradlew assembleDebug
cp app/build/outputs/apk/debug/app-debug.apk ../public/downloads/SaveFood.apk
```
Для release-сборки с подписью (Google Play / продовый APK):
```bash
./gradlew assembleRelease
# Подписать через apksigner своим keystore и положить в ../public/downloads/SaveFood.apk
```

### Вариант 2: Сборка через Docker (без установки Android SDK на хост)
```bash
docker run --rm \
  -v "$(pwd)/frontend:/src:ro" \
  -v "$(pwd)/frontend/public/downloads:/out" \
  eclipse-temurin:21-jdk-jammy bash -euo pipefail -c '
    apt-get update && apt-get install -y --no-install-recommends curl unzip
    mkdir -p /opt/android-sdk/cmdline-tools
    curl -fsSL https://dl.google.com/android/repository/commandlinetools-linux-11076708_latest.zip -o /tmp/tools.zip
    unzip -q /tmp/tools.zip -d /opt/android-sdk/cmdline-tools
    mv /opt/android-sdk/cmdline-tools/cmdline-tools /opt/android-sdk/cmdline-tools/latest
    export ANDROID_HOME=/opt/android-sdk
    export PATH="$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"
    yes | sdkmanager --licenses >/dev/null || true
    sdkmanager "platform-tools" "platforms;android-35" "build-tools;35.0.0"
    cp -a /src /tmp/frontend
    cd /tmp/frontend/android
    chmod +x gradlew
    ./gradlew assembleDebug --no-daemon
    "$ANDROID_HOME/build-tools/35.0.0/apksigner" verify app/build/outputs/apk/debug/app-debug.apk
    cp app/build/outputs/apk/debug/app-debug.apk /out/SaveFood.apk
  '
```

## Установка на смартфон
- **Android (APK):** Скачайте `https://82.27.77.11.sslip.io/downloads/SaveFood.apk` напрямую с сайта (кнопка «Скачать приложение») и разрешите установку из неизвестных источников.
- **Android (PWA):** Откройте сайт в Chrome и нажмите «Установить PWA в 1 тап».
- **Остальные устройства:** Откройте `https://82.27.77.11.sslip.io` в мобильном браузере — интерфейс полностью адаптирован под экран смартфона.
