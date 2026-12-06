#!/bin/bash
# Build guard: fails the build if the PC self-update could break again.
set -e
cd "$(dirname "$0")/.."
f=0
grep -q 'function exeUrl(){return UPD.exe||REL_BASE+' pc/app.html || { echo "GUARD: exeUrl changed"; f=1; }
grep -q 'cands = \[url\]' pc/clinic_sync.py || { echo "GUARD: self_update fallback list missing"; f=1; }
grep -q 'ClinicSync.exe' pc/clinic_sync.py || { echo "GUARD: ClinicSync fallback missing"; f=1; }
grep -q "UPDST.update(state=\"err\"" pc/clinic_sync.py || { echo "GUARD: error state missing"; f=1; }
grep -q 'async function vecPdf' pc/app.html || { echo "GUARD: vector PDF function missing"; f=1; }
grep -q 'var vp=await vecPdf(pages)' pc/app.html || { echo "GUARD: buildPdf must try vector first"; f=1; }
grep -q 'def make_pdf_vector' pc/clinic_sync.py || { echo "GUARD: PC vector PDF missing"; f=1; }
grep -q 'public void printPdf' ci/java/AppNative.java || { echo "GUARD: Android printPdf missing"; f=1; }
[ -f ci/java/android_print/PdfExport.java ] || { echo "GUARD: PdfExport.java missing"; f=1; }
python3 -m py_compile pc/clinic_sync.py || f=1
[ $f = 0 ] && echo "guard OK" || exit 1
