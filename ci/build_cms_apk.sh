#!/bin/bash
set -e
rm -rf www && mkdir -p www
cp cms/index.html cms/manifest.webmanifest cms/icon-192.png cms/icon-512.png www/
echo '{"appId":"com.salman.cms","appName":"CMS","webDir":"www","server":{"androidScheme":"http","cleartext":true}}' > capacitor.config.json
npm init -y >/dev/null
npm i @capacitor/core@6 @capacitor/cli@6 @capacitor/android@6
mkdir -p ~/.android
rm -f ~/.android/debug.keystore
keytool -genkeypair -keystore ~/.android/debug.keystore -storepass android -alias androiddebugkey -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US"

npx cap add android
cp ~/.android/debug.keystore android/app/ci-debug.keystore
python3 - <<'PY'
p='android/app/build.gradle'
s=open(p).read()
s=s.replace("android {","android {\n    signingConfigs {\n        debug {\n            storeFile file('ci-debug.keystore')\n            storePassword 'android'\n            keyAlias 'androiddebugkey'\n            keyPassword 'android'\n        }\n    }",1)
open(p,'w').write(s)
PY
R=android/app/src/main/res
rm -rf $R/mipmap-anydpi-v26 $R/drawable-v24/ic_launcher_foreground.xml $R/drawable/ic_launcher_background.xml
for d in mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
  n=${d%%:*}; s=${d##*:}
  mkdir -p $R/mipmap-$n
  convert cms/icon-512.png -resize ${s}x${s} $R/mipmap-$n/ic_launcher.png
  cp $R/mipmap-$n/ic_launcher.png $R/mipmap-$n/ic_launcher_round.png
  cp $R/mipmap-$n/ic_launcher.png $R/mipmap-$n/ic_launcher_foreground.png
done
VC=$(( $(date +%s) / 60 ))
sed -i "s/versionCode [0-9]*/versionCode $VC/; s/versionName \"[^\"]*\"/versionName \"1.0\"/" android/app/build.gradle
npx cap sync android
cd android && chmod +x gradlew
if ! ./gradlew assembleDebug --console=plain > ../gradle.log 2>&1; then
  tail -40 ../gradle.log
  exit 1
fi
cd .. && cp android/app/build/outputs/apk/debug/app-debug.apk CMS.apk
ls -la CMS.apk
