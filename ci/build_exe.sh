#!/bin/bash
set -e
bash ci/guard.sh
python3 - <<'PY'
h=open('index.html',encoding='utf-8').read()
for f in ['manifest.webmanifest','icon.svg','icon-192.png','apple-touch-icon.png']:
    h=h.replace('href="'+f+'"','href="/'+f+'"')
open('pc/app.html','w',encoding='utf-8').write(h)
PY
python3 -m pip install cryptography >/dev/null 2>&1 || python -m pip install cryptography >/dev/null 2>&1 || true
pyinstaller --hidden-import cryptography.hazmat.primitives.ciphers.aead --onefile --noupx --noconfirm --version-file ci/version_info.txt --noconsole --icon pc/icon.ico --name HealthClinic \
  --add-data "pc/app.html;." --add-data "pc/sw.js;." --add-data "pc/manifest.webmanifest;." \
  --add-data "pc/icon.svg;." --add-data "pc/jameel.woff;." --add-data "kasheeda.woff;." \
  --add-data "pc/icon-192.png;." --add-data "pc/icon-512.png;." --add-data "pc/icon-maskable-512.png;." --add-data "pc/apple-touch-icon.png;." \
  pc/clinic_sync.py

# ---- make a real installer (Setup wizard, Start-menu + desktop shortcut, uninstaller) ----
export CLINIC_VER=$(python -c "import json;print(json.load(open('version.json'))['v'])")
mkdir -p build_app && cp dist/HealthClinic.exe build_app/HealthClinic.exe
ISCC="/c/Program Files (x86)/Inno Setup 6/ISCC.exe"
if [ ! -f "$ISCC" ]; then choco install innosetup -y --no-progress || true; fi
if [ -f "$ISCC" ]; then
  "$ISCC" ci/clinic.iss && echo "installer built" || { echo "installer failed"; "$ISCC" ci/clinic.iss 2>&1 | tail -20; }
else
  echo "Inno Setup missing"
fi
# keep old file name too so an older workflow file still finds the exe
cp -f dist/HealthClinic.exe dist/ClinicSync.exe
ls -la dist
