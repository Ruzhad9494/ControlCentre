#!/usr/bin/env bash
# bina.sh <folder output build portal> - tambah percubaan di <output>/cuba-checklist/.
# Guna sendiri:  bash tools/build.sh /tmp/cuba && bash percubaan/checklist/bina.sh /tmp/cuba
# Di Cloudflare, tools/build.sh panggil skrip ini hanya untuk branch cuba-checklist.
set -euo pipefail
SINI="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
OUT="${1:?Beri folder output build}"
D="$OUT/cuba-checklist"
rm -rf "$D"
mkdir -p "$D/web" "$D/simulasi"
cp "$SINI"/web/*.js "$SINI"/web/checklist.css "$D/web/"
rm "$D/web/main.js"
cp "$SINI"/simulasi/{contoh,gas-browser,seed,mula}.js "$SINI"/simulasi/cuba.css "$D/simulasi/"
cp "$SINI/simulasi/index.html" "$D/index.html"
node "$SINI/alat/bungkus.mjs" "$D" "$OUT"
echo "Percubaan siap: $D"
