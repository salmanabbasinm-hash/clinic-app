#!/bin/bash
# python: Windows runners may have a broken python3 stub, so test each candidate really runs
PY=""
for c in python3 python py; do if "$c" -c "print(1)" >/dev/null 2>&1; then PY=$c; break; fi; done
echo "python used: ${PY:-none}"
VER=""
[ -n "$PY" ] && VER=$("$PY" -c "import json;print(json.load(open('version.json'))['v'])" 2>/dev/null | tr -d '\r')
[ -z "$VER" ] && VER=$(grep -o '"v"[^,}]*' version.json 2>/dev/null | head -1 | grep -o '[0-9][0-9.]*' | head -1)
[ -z "$VER" ] && VER=$(grep -o 'APP_VER="[0-9.]*"' index.html 2>/dev/null | head -1 | grep -o '[0-9][0-9.]*')
[ -z "$VER" ] && VER=$(grep -o 'APP_VER="[0-9.]*"' pc/app.html 2>/dev/null | head -1 | grep -o '[0-9][0-9.]*')
echo "VER=$VER"
if [ -z "$VER" ]; then echo "ERROR: version not found"; exit 1; fi
export VER
if [ -z "$UPDATE_TOKEN" ]; then echo 'no UPDATE_TOKEN - skipped'; exit 0; fi
gh release view latest -R $UPD_REPO >/dev/null 2>&1 || gh release create latest -R $UPD_REPO -t "Latest" -n "Clinic app"
NAME=$(basename "$1")
DLADD=0
oldc(){ gh release view latest -R $UPD_REPO --json assets -q ".assets[] | select(.name==\"$1\") | .download_count" 2>/dev/null | head -1 | grep -E '^[0-9]+$' || echo 0; }
DLADD=$(( DLADD + $(oldc "$NAME") ))
WANT=$(wc -c < "$1" | tr -d ' ')
OKUP=0
for i in 1 2 3 4 5; do
  gh release delete-asset latest "$NAME" -R $UPD_REPO -y >/dev/null 2>&1 || true
  gh release upload latest "$1" -R $UPD_REPO --clobber || true
  GOT=$(gh release view latest -R $UPD_REPO --json assets -q ".assets[] | select(.name==\"$NAME\") | .size" 2>/dev/null || echo 0)
  echo "upload try $i: want=$WANT got=$GOT"
  if [ "$GOT" = "$WANT" ]; then OKUP=1; break; fi
  sleep 8
done
if [ "$NAME" = "HealthClinic.exe" ] && [ -f dist/HealthClinic-Setup.exe ]; then
  DLADD=$(( DLADD + $(oldc HealthClinic-Setup.exe) ))
  gh release delete-asset latest HealthClinic-Setup.exe -R $UPD_REPO -y >/dev/null 2>&1 || true
  gh release upload latest dist/HealthClinic-Setup.exe -R $UPD_REPO --clobber || true
fi
SETUP_OK=0
gh release view latest -R $UPD_REPO --json assets -q ".assets[].name" 2>/dev/null | grep -qx HealthClinic-Setup.exe && SETUP_OK=1
echo "setup asset present: $SETUP_OK"
if [ "$OKUP" != "1" ]; then echo "ERROR: $NAME was not uploaded to $UPD_REPO"; exit 1; fi
if [ "$NAME" = "HealthClinic.exe" ]; then DLADD=$(( DLADD + $(oldc ClinicSync.exe) )); gh release delete-asset latest ClinicSync.exe -R $UPD_REPO -y >/dev/null 2>&1 || true; fi
ASSETS=$(gh release view latest -R $UPD_REPO --json assets -q ".assets[].name" 2>/dev/null)
EXE=ClinicSync.exe; echo "$ASSETS" | grep -qx HealthClinic.exe && EXE=HealthClinic.exe
git clone -q https://x-access-token:$UPDATE_TOKEN@github.com/$UPD_REPO.git upd && cd upd
B=https://github.com/$UPD_REPO/releases/latest/download
PLAT=exev; case "$NAME" in *.apk) PLAT=apkv;; esac
PCLINK=$B/$EXE; [ "$SETUP_OK" = "1" ] && PCLINK=$B/HealthClinic-Setup.exe
export PLAT B EXE VER DLADD
if [ -z "$PY" ]; then echo 'ERROR: no working python - version.json not written'; exit 1; fi
"$PY" - <<'PY'
import json,os
try: d=json.load(open('version.json'))
except Exception: d={}
n=json.load(open('../version.json')).get('notes','')
d['v']=os.environ['VER']; d['notes']=n
d[os.environ['PLAT']]=os.environ['VER']
d['apk']=os.environ['B']+'/ClinicApp.apk'; d['exe']=os.environ['B']+'/'+os.environ['EXE']
d['dl']=int(d.get('dl',0))+int(os.environ.get('DLADD','0') or 0)
d['web']='https://salmanabbasinm-hash.github.io/clinic-app/'
json.dump(d,open('version.json','w'),ensure_ascii=False)
PY
cat > index.html <<H
<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Salman Herbal Clinic - Downloads</title>
<body dir=rtl style="font-family:sans-serif;max-width:420px;margin:0 auto;padding:24px 16px;text-align:center;background:#f4f7f4">
<h2 style="color:#1b5e20">سلمان ہربل کلینک</h2><p>اپنی مرضی کی ایپ ڈاؤنلوڈ کریں</p>
<a style="display:block;padding:18px;margin:14px 0;background:#2e7d32;color:#fff;border-radius:14px;text-decoration:none;font-size:20px" href="$B/ClinicApp.apk">📱 Android ایپ (APK)</a>
<a style="display:block;padding:18px;margin:14px 0;background:#1565c0;color:#fff;border-radius:14px;text-decoration:none;font-size:20px" href="$PCLINK">💻 Windows ایپ (انسٹالر)</a>
<a style="display:block;padding:18px;margin:14px 0;background:#6a1b9a;color:#fff;border-radius:14px;text-decoration:none;font-size:20px" href="https://salmanabbasinm-hash.github.io/clinic-app/">🍎 iPhone / ویب ایپ</a>
<style>details{background:#fff;border:1px solid #cfd8cf;border-radius:12px;margin:10px 0;padding:10px 14px;text-align:right}summary{font-size:18px;font-weight:700;color:#1b5e20;cursor:pointer}ol{padding-right:20px;line-height:2}li b{color:#b3261e}</style>
<h3 style="color:#1b5e20;margin-top:26px">🛠 انسٹال میں مدد</h3>
<details><summary>💻 Windows: "Windows protected your PC" آئے تو</summary>
<p>یہ ہماری ایپ کے لیے عام پیغام ہے، ایپ محفوظ ہے۔ ونڈوز ہر اس نئی ایپ پر یہ دکھاتا ہے جس کے پاس مہنگا سرکاری سرٹیفکیٹ نہ ہو۔</p>
<ol><li>پیغام میں <b>More info</b> (مزید معلومات) پر کلک کریں۔ <i>(Don't run پر کلک نہ کریں)</i></li>
<li>اب نیچے ایک نیا بٹن <b>Run anyway</b> آ جائے گا، اس پر کلک کریں۔</li>
<li>پھر انسٹالر کھلے گا؛ Next / Install دباتے جائیں۔</li></ol>
<p>ڈاؤنلوڈ کے وقت کروم/ایج "Keep" پوچھے تو <b>Keep</b> دبائیں۔</p></details>
<details><summary>📱 Android: "App not installed" یا Play Protect آئے تو</summary>
<ol><li>اگر پہلے سے کلینک ایپ لگی ہے تو پہلے ایپ میں بیک اپ لیں، پھر پرانی ایپ <b>ان انسٹال</b> کر کے نئی انسٹال کریں (دستخط مختلف ہوں تو اوپر سے انسٹال نہیں ہوتی)۔</li>
<li>Play Protect کا پیغام آئے تو <b>More details</b> ← <b>Install anyway</b> دبائیں۔</li>
<li>پھر بھی نہ ہو تو Play Store ← اپنی تصویر ← Play Protect ← ⚙ ← <b>Scan apps with Play Protect</b> عارضی بند کریں، انسٹال کریں، پھر دوبارہ آن کر دیں۔</li>
<li>پوچھے تو ترتیبات ← <b>Install unknown apps</b> میں اس براؤزر/فائل مینیجر کو اجازت دیں جس سے ایپ کھول رہے ہیں۔</li>
<li>فون میں کم از کم 300 MB جگہ خالی رکھیں؛ فائل ادھوری ڈاؤنلوڈ ہوئی ہو تو دوبارہ ڈاؤنلوڈ کریں۔</li></ol></details>
<details><summary>🍎 iPhone</summary><ol><li>لنک Safari میں کھولیں۔</li><li>شیئر کا بٹن ← <b>Add to Home Screen</b>۔</li></ol></details>
<small dir=ltr>v $VER</small>
H
git config user.name bot; git config user.email bot@users.noreply.github.com
git add -A; git commit -qm "version $VER" || true; for i in 1 2 3; do git pull -q --rebase; git push -q && break; sleep 5; done