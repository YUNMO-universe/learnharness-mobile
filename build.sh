#!/usr/bin/env bash
set -euo pipefail

SDK=${ANDROID_HOME:-/root/android-sdk}
BT="${BUILD_TOOLS:-$SDK/build-tools/34.0.0}"
AJ="${ANDROID_JAR:-$SDK/platforms/android-34/android.jar}"
ROOT="$(cd "$(dirname "$0")" && pwd)"
APP="$ROOT/app"
OUT="$ROOT/build"
DIST="${1:-$ROOT/dist}"

# Signing. Android only allows an in-place upgrade when the new APK uses the
# same key as the installed version, so never silently replace a missing key.
KS="${KEYSTORE:-$ROOT/keystore/lh-release.jks}"
KEY_ALIAS="${KEY_ALIAS:-lh}"
KEYSTORE_PASS="${KEYSTORE_PASS:-learnharness}"
KEY_PASS="${KEY_PASS:-$KEYSTORE_PASS}"
# SHA-256 of the original LearnHarness Mobile release certificate. A build
# signed with another key cannot overwrite an installed 1.3.x. Set
# EXPECTED_CERT_SHA256='' when deliberately using your own key.
EXPECTED_CERT_SHA256="${EXPECTED_CERT_SHA256-74:71:94:32:E6:84:AB:40:C4:33:1D:F5:60:56:9B:1F:FC:B5:CA:B0:30:76:CA:36:41:E6:88:59:57:7C:3B:32}"

# The manifest is the single source of truth for the version. aapt2 also reads
# versionCode/versionName from it, so do not override them on the command line.
MANIFEST="$APP/AndroidManifest.xml"
VERSION_NAME=$(sed -n 's/.*android:versionName="\([^"]*\)".*/\1/p' "$MANIFEST" | head -1)
VERSION_CODE=$(sed -n 's/.*android:versionCode="\([^"]*\)".*/\1/p' "$MANIFEST" | head -1)
if [ -z "$VERSION_NAME" ] || [ -z "$VERSION_CODE" ]; then
  echo "无法从 $MANIFEST 读取 versionName / versionCode" >&2
  exit 1
fi
NAME="LearnHarness-Mobile-$VERSION_NAME"

if [ ! -x "$BT/aapt2" ] || [ ! -f "$AJ" ]; then
  echo "找不到 Android SDK：aapt2=$BT/aapt2 android.jar=$AJ" >&2
  echo "请设置 ANDROID_HOME（需要 build-tools/34.0.0 与 platforms/android-34）" >&2
  exit 1
fi

NEW_KEY=0
if [ ! -f "$KS" ]; then
  if [ "${ALLOW_NEW_KEYSTORE:-0}" != "1" ]; then
    echo "找不到签名密钥：$KS" >&2
    echo "为了不让新 APK 因签名不同而无法覆盖已安装版本，构建已停止。" >&2
    echo "请把原发布密钥 lh-release.jks 放到该路径（或设置 KEYSTORE=/path/to/lh-release.jks）。" >&2
    echo "如果这次是全新安装、不需要覆盖旧版本，可执行：ALLOW_NEW_KEYSTORE=1 ./build.sh" >&2
    exit 1
  fi
  mkdir -p "$(dirname "$KS")"
  keytool -genkeypair -keystore "$KS" -alias "$KEY_ALIAS" -keyalg RSA -keysize 2048 \
    -validity 20000 -storepass "$KEYSTORE_PASS" -keypass "$KEY_PASS" \
    -dname "CN=LearnHarness Mobile, OU=Mobile, O=LearnHarness, L=Shenzhen, C=CN" >/dev/null 2>&1
  NEW_KEY=1
fi

if ! KEYTOOL_OUT=$(keytool -list -v -keystore "$KS" -alias "$KEY_ALIAS" \
      -storepass "$KEYSTORE_PASS" 2>&1); then
  echo "$KEYTOOL_OUT" >&2
  echo "无法读取签名密钥（请检查 KEYSTORE / KEY_ALIAS / KEYSTORE_PASS）" >&2
  exit 1
fi
CERT_SHA256=$(printf '%s\n' "$KEYTOOL_OUT" | grep -m1 'SHA256:' | sed 's/.*SHA256:[[:space:]]*//' | tr -d ' \r' | tr 'a-f' 'A-F')
EXPECTED_SHA256=$(printf '%s' "$EXPECTED_CERT_SHA256" | tr -d ' \r' | tr 'a-f' 'A-F')
if [ -z "$CERT_SHA256" ]; then
  echo "无法从密钥库读取证书 SHA-256" >&2
  exit 1
fi
if [ "$NEW_KEY" = "0" ] && [ -n "$EXPECTED_SHA256" ] && [ "$CERT_SHA256" != "$EXPECTED_SHA256" ]; then
  echo "签名证书不匹配！" >&2
  echo "  期望: $EXPECTED_SHA256" >&2
  echo "  实际: $CERT_SHA256" >&2
  echo "这份 APK 无法覆盖安装现有版本。请把原 lh-release.jks 放到 $KS；" >&2
  echo "若确认要用自己的新密钥，设置 EXPECTED_CERT_SHA256='' 后重试。" >&2
  exit 1
fi
echo "签名证书 SHA-256: $CERT_SHA256"
if [ "$NEW_KEY" = "1" ]; then
  echo "注意：本次生成的是新密钥，APK 只能全新安装，不能覆盖原版本。" >&2
fi

rm -rf "$OUT"; mkdir -p "$OUT/gen" "$OUT/classes" "$OUT/dex" "$DIST"

echo "[1/6] aapt2 compile"
"$BT/aapt2" compile --dir "$APP/res" -o "$OUT/res.zip"

echo "[2/6] aapt2 link"
"$BT/aapt2" link \
  -o "$OUT/base.apk" \
  -I "$AJ" \
  --manifest "$MANIFEST" \
  -R "$OUT/res.zip" \
  -A "$APP/assets" \
  --java "$OUT/gen" \
  --auto-add-overlay \
  --min-sdk-version 24 \
  --target-sdk-version 34

echo "[3/6] javac"
find "$OUT/gen" "$APP/java" -name "*.java" > "$OUT/sources.txt"
if ! javac -source 8 -target 8 -encoding UTF-8 -nowarn \
  -bootclasspath "$AJ" \
  -classpath "$AJ" \
  -d "$OUT/classes" \
  @"$OUT/sources.txt" > "$OUT/javac.log" 2>&1; then
  cat "$OUT/javac.log" >&2
  echo "javac 编译失败" >&2
  exit 1
fi
grep -v "bootstrap class path" "$OUT/javac.log" || true

echo "[4/6] d8"
find "$OUT/classes" -name "*.class" > "$OUT/classes.txt"
"$BT/d8" --lib "$AJ" --min-api 24 --release --output "$OUT/dex" @"$OUT/classes.txt"

echo "[5/6] package + align"
cp "$OUT/base.apk" "$OUT/unsigned.apk"
(cd "$OUT/dex" && zip -q -X "$OUT/unsigned.apk" classes.dex)
"$BT/zipalign" -f -p 4 "$OUT/unsigned.apk" "$OUT/aligned.apk"

echo "[6/6] sign"
"$BT/apksigner" sign --ks "$KS" --ks-key-alias "$KEY_ALIAS" \
  --ks-pass "pass:$KEYSTORE_PASS" --key-pass "pass:$KEY_PASS" \
  --v1-signing-enabled true --v2-signing-enabled true --v3-signing-enabled true \
  --out "$DIST/$NAME.apk" "$OUT/aligned.apk"

"$BT/apksigner" verify --print-certs "$DIST/$NAME.apk" | head -5
echo
echo "签名证书 SHA-256: $CERT_SHA256"
echo "APK: $DIST/$NAME.apk  (versionCode $VERSION_CODE · $(du -h "$DIST/$NAME.apk" | cut -f1))"
