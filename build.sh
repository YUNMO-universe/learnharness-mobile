#!/usr/bin/env bash
set -euo pipefail

SDK=${ANDROID_HOME:-/root/android-sdk}
BT="$SDK/build-tools/34.0.0"
AJ="$SDK/platforms/android-34/android.jar"
ROOT="$(cd "$(dirname "$0")" && pwd)"
APP="$ROOT/app"
OUT="$ROOT/build"
DIST="${1:-$ROOT/dist}"
NAME="LearnHarness-Mobile-1.3.5"

rm -rf "$OUT"; mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex" "$DIST"

echo "[1/6] aapt2 compile"
"$BT/aapt2" compile --dir "$APP/res" -o "$OUT/res.zip"

echo "[2/6] aapt2 link"
"$BT/aapt2" link \
  -o "$OUT/base.apk" \
  -I "$AJ" \
  --manifest "$APP/AndroidManifest.xml" \
  -R "$OUT/res.zip" \
  -A "$APP/assets" \
  --java "$OUT/gen" \
  --auto-add-overlay \
  --min-sdk-version 24 \
  --target-sdk-version 34 \
  --version-code 1 \
  --version-name 1.3.5

echo "[3/6] javac"
find "$OUT/gen" "$APP/java" -name "*.java" > "$OUT/sources.txt"
javac -source 8 -target 8 -encoding UTF-8 -nowarn \
  -bootclasspath "$AJ" \
  -classpath "$AJ" \
  -d "$OUT/classes" \
  @"$OUT/sources.txt" 2>&1 | grep -v "bootstrap class path" || true

echo "[4/6] d8"
find "$OUT/classes" -name "*.class" > "$OUT/classes.txt"
"$BT/d8" --lib "$AJ" --min-api 24 --release --output "$OUT/dex" @"$OUT/classes.txt"

echo "[5/6] package + align"
cp "$OUT/base.apk" "$OUT/unsigned.apk"
(cd "$OUT/dex" && zip -q -X "$OUT/unsigned.apk" classes.dex)
"$BT/zipalign" -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

echo "[6/6] sign"
KS="$ROOT/keystore/lh-release.jks"
if [ ! -f "$KS" ]; then
  mkdir -p "$ROOT/keystore"
  keytool -genkeypair -keystore "$KS" -alias lh -keyalg RSA -keysize 2048 \
    -validity 12000 -storepass learnharness -keypass learnharness \
    -dname "CN=LearnHarness Mobile, OU=Mobile, O=LearnHarness, L=Shenzhen, C=CN" >/dev/null 2>&1
fi
"$BT/apksigner" sign --ks "$KS" --ks-key-alias lh \
  --ks-pass pass:learnharness --key-pass pass:learnharness \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --out "$DIST/$NAME.apk" "$OUT/aligned.apk"

"$BT/apksigner" verify --print-certs "$DIST/$NAME.apk" | head -5
echo
echo "APK: $DIST/$NAME.apk  ($(du -h "$DIST/$NAME.apk" | cut -f1))"
