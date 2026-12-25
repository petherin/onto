#!/bin/sh
# Renders every view and converts it for the page. Needs: pip install bpy pillow
# Takes around 20 minutes on two CPU cores.
set -e
cd "$(dirname "$0")"
mkdir -p out
for v in home q1 flood; do
  for s in "" _sign; do
    python3 scene.py "$v$s" 900 1200 56 "out/$v$s.png"
  done
  python3 -c "from PIL import Image
for p, n in (('p', '$v'), ('s', '${v}_sign')):
    Image.open(f'out/{n}.png').convert('RGB').save(f'{p}_$v.jpg', quality=87)"
done
