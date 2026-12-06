#!/bin/bash
# Build guard: fails the build if the PC self-update could break again.
set -e
cd "$(dirname "$0")/.."
f=0
grep -q 'function exeUrl(){return UPD.exe||REL_BASE+' pc/app.html || { echo "GUARD: exeUrl changed"; f=1; }
grep -q 'cands = \[url\]' pc/clinic_sync.py || { echo "GUARD: self_update fallback list missing"; f=1; }
grep -q 'ClinicSync.exe' pc/clinic_sync.py || { echo "GUARD: ClinicSync fallback missing"; f=1; }
grep -q "UPDST.update(state=\"err\"" pc/clinic_sync.py || { echo "GUARD: error state missing"; f=1; }
python3 -m py_compile pc/clinic_sync.py || f=1
[ $f = 0 ] && echo "guard OK" || exit 1
