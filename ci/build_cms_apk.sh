#!/bin/bash
set -e
rm -rf www && mkdir -p www
cp cms/seed.json cms/index.html cms/manifest.webmanifest cms/icon-192.png cms/icon-512.png www/
cp jameel.woff kasheeda.woff www/ 2>/dev/null || cp pc/jameel.woff pc/kasheeda.woff www/ 2>/dev/null || true
echo '{"appId":"com.salman.cms","appName":"CMS","webDir":"www","server":{"androidScheme":"http","cleartext":true}}' > capacitor.config.json
npm init -y >/dev/null
npm i @capacitor/core@6 @capacitor/cli@6 @capacitor/android@6
mkdir -p ~/.android
mkdir -p ~/.android
if [ -f ci/cms-sign.keystore ]; then cp ci/cms-sign.keystore ~/.android/debug.keystore; else
rm -f ~/.android/debug.keystore
keytool -genkeypair -keystore ~/.android/debug.keystore -storepass android -alias androiddebugkey -keypass android -keyalg RSA -keysize 2048 -validity 10000 -dname "CN=Android Debug,O=Android,C=US"
fi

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
python3 -m pip install pillow >/dev/null 2>&1 || python3 -m pip install --break-system-packages pillow >/dev/null 2>&1 || true
python3 - <<'PY'
from PIL import Image
import os
R='android/app/src/main/res'
im=Image.open('cms/icon-512.png').convert('RGBA')
for n,sz in [('mdpi',48),('hdpi',72),('xhdpi',96),('xxhdpi',144),('xxxhdpi',192)]:
    d=R+'/mipmap-'+n; os.makedirs(d,exist_ok=True)
    r=im.resize((sz,sz),Image.LANCZOS)
    for f in ('ic_launcher.png','ic_launcher_round.png','ic_launcher_foreground.png'): r.save(d+'/'+f)
PY
VC=$(( $(date +%s) / 60 ))
CVN="1.${GITHUB_RUN_NUMBER:-$(date +%m%d)}"
sed -i "s/versionCode [0-9]*/versionCode $VC/; s/versionName \"[^\"]*\"/versionName \"$CVN\"/" android/app/build.gradle
mkdir -p android/app/src/main/java/com/salman/cms
cp ci/cms-java/*.java android/app/src/main/java/com/salman/cms/
grep -q REQUEST_INSTALL_PACKAGES android/app/src/main/AndroidManifest.xml || sed -i 's#<application#<uses-permission android:name="android.permission.REQUEST_INSTALL_PACKAGES" />\n    <application#' android/app/src/main/AndroidManifest.xml
sed -i "s/var CMS_BUILD=0/var CMS_BUILD=$(date +%s)/" www/index.html
npx cap sync android
cd android && chmod +x gradlew
if ! ./gradlew assembleDebug --console=plain > ../gradle.log 2>&1; then
  tail -40 ../gradle.log
  exit 1
fi
cd .. && cp android/app/build/outputs/apk/debug/app-debug.apk CMS.apk
ls -la CMS.apk
