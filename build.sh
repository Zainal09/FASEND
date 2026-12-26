#!/usr/bin/env bash
# Butuh (Ubuntu): aapt apksigner zipalign dalvik-exchange android-sdk-platform-23, JDK, Node
set -euo pipefail
cd "$(dirname "$0")"
JAR=/usr/lib/android-sdk/platforms/android-23/android.jar
[ -d node_modules ] || npm install --silent qrcode-generator@1.4.4 jsqr@1.4.0
rm -rf build && mkdir -p build/assets build/classes

python3 build_web.py build/assets

javac -Xlint:-options --release 8 -classpath "$JAR" -d build/classes src/com/zeesend/app/*.java
dalvik-exchange --dex --min-sdk-version=26 --output=build/classes.dex build/classes
aapt package -f -M AndroidManifest.xml -S res -A build/assets -I "$JAR" -0 arsc \
  --min-sdk-version 26 --target-sdk-version 34 --version-code "${VERSION_CODE:-3}" --version-name "0.3.${VERSION_CODE:-3}" -F build/unsigned.apk
(cd build && aapt add unsigned.apk classes.dex >/dev/null)
zipalign -f -p 4 build/unsigned.apk build/aligned.apk
[ -f test.keystore ] || { echo "test.keystore tidak ada"; exit 1; }
apksigner sign --ks test.keystore --ks-pass pass:zeesend-test --out build/FASEND.apk build/aligned.apk
apksigner verify --verbose build/FASEND.apk
