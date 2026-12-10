#!/bin/bash
# Installe JDK 21 + Android SDK dans $HOME (pas de droits root sur /opt).
set -x
export DEBIAN_FRONTEND=noninteractive
TOOLS="$HOME/tools"
mkdir -p "$TOOLS"

# 1. JDK 21 Temurin
if [ ! -x "$TOOLS/jdk21/bin/java" ]; then
  curl -fsSL -o /tmp/jdk21.tar.gz \
    "https://api.adoptium.net/v3/binary/latest/21/ga/linux/x64/jdk/hotspot/normal/eclipse"
  mkdir -p "$TOOLS/jdk21"
  tar -xzf /tmp/jdk21.tar.gz -C "$TOOLS/jdk21" --strip-components=1
fi
export JAVA_HOME="$TOOLS/jdk21"
export PATH="$JAVA_HOME/bin:$PATH"
java -version

# 2. Outils en ligne de commande (déjà téléchargés dans /tmp/cmdline-tools)
mkdir -p "$TOOLS/android-sdk/cmdline-tools"
if [ -d /tmp/cmdline-tools/cmdline-tools ]; then
  rm -rf "$TOOLS/android-sdk/cmdline-tools/latest"
  mv /tmp/cmdline-tools/cmdline-tools "$TOOLS/android-sdk/cmdline-tools/latest"
fi
export ANDROID_HOME="$TOOLS/android-sdk"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
SM="$ANDROID_HOME/cmdline-tools/latest/bin/sdkmanager"

yes | "$SM" --sdk_root="$ANDROID_HOME" --licenses > /dev/null 2>&1
"$SM" --sdk_root="$ANDROID_HOME" "platform-tools" "platforms;android-36" "build-tools;36.0.0"

# 3. Fichier lu par Gradle
echo "sdk.dir=$ANDROID_HOME" > android/local.properties
echo "SETUP_OK"
