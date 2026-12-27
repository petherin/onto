#!/bin/sh
# Renders the street view's pictures into internal/interface/web/static/street/.
# Needs: pip install bpy pillow. Takes around 20 minutes on two CPU cores.
set -e
cd "$(dirname "$0")"
mkdir -p out
dest=../../internal/interface/web/static/street
for v in home flood gaslight; do
  python3 scene.py "$v" 900 1200 56 "out/$v.png"
  python3 -c "from PIL import Image; Image.open('out/$v.png').convert('RGB').save('$dest/p_$v.jpg', quality=87)"
done
python3 front.py out/gaslight.png out/gaslight.png.front.png "$dest/f_gaslight.webp"
python3 scene.py overlays 900 1200 56 out/overlays
python3 cutout.py out/overlays "$dest"
