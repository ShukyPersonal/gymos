#!/usr/bin/env bash
# Build the debug APK boot-smoke.sh installs. The JS bundle is served by Metro
# (the script starts it); this APK is the runtime 1.6.1 native shell from app.json.
# Does not publish an EAS update.
set -euo pipefail

: "${ANDROID_HOME:?ANDROID_HOME is required}"
: "${JAVA_HOME:?JAVA_HOME is required}"

export ANDROID_SDK_ROOT="$ANDROID_HOME"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$PATH"

CMDLINE_ZIP_URL="https://dl.google.com/android/repository/commandlinetools-linux-14742923_latest.zip"

if [[ ! -x "$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager" ]]; then
  echo "Installing Android command-line tools…"
  mkdir -p "$ANDROID_HOME/cmdline-tools"
  curl -fsSL -o /tmp/android-cmdline-tools.zip "$CMDLINE_ZIP_URL"
  unzip -q /tmp/android-cmdline-tools.zip -d "$ANDROID_HOME/cmdline-tools"
  rm -rf "$ANDROID_HOME/cmdline-tools/latest"
  mv "$ANDROID_HOME/cmdline-tools/cmdline-tools" "$ANDROID_HOME/cmdline-tools/latest"
  rm -f /tmp/android-cmdline-tools.zip
fi

# api 37.0 is the stable google_apis x86_64 image (there is no unversioned android-37 package).
# Platform 36 matches this app's compileSdk. NDK matches React Native 0.81.
yes | sdkmanager --licenses >/dev/null || true
sdkmanager --install \
  "build-tools;37.0.0" \
  "platform-tools" \
  "platforms;android-36" \
  "ndk;27.1.12297006" \
  "emulator" \
  "system-images;android-37.0;google_apis;x86_64"

echo "Generating android/ from app.json (prebuild)…"
npx expo prebuild --platform android --no-install

python3 - <<'PY'
from pathlib import Path
path = Path("android/gradle.properties")
kept = []
for line in path.read_text().splitlines():
    if line.startswith((
        "org.gradle.jvmargs=",
        "org.gradle.parallel=",
        "org.gradle.workers.max=",
        "org.gradle.caching=",
        "reactNativeArchitectures=",
    )):
        continue
    kept.append(line)
kept += [
    "org.gradle.jvmargs=-Xmx2048m -XX:MaxMetaspaceSize=512m -Dfile.encoding=UTF-8",
    "org.gradle.parallel=true",
    "org.gradle.workers.max=2",
    "org.gradle.caching=true",
    # The CI emulator is x86_64. One ABI keeps a 2-core assembleDebug inside the job timeout.
    "reactNativeArchitectures=x86_64",
]
path.write_text("\n".join(kept) + "\n")
PY

echo "sdk.dir=$ANDROID_HOME" > android/local.properties

cd android
chmod +x ./gradlew
# Build the application and its dependencies without packaging standalone library archives.
./gradlew :app:assembleDebug --no-daemon --stacktrace
echo "APK: app/build/outputs/apk/debug/app-debug.apk"
