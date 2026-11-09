#!/usr/bin/env python3
"""Fetch and bake the walk view's surface textures (make textures).

The 3D world (static/world/gl-three.js) gives brick, stone, slate, grass,
paving and wood real surfaces: CC0 photo-scanned textures from Poly Haven
(https://polyhaven.com), baked small for the web. Each becomes two 512 px
JPEGs in static/world/textures/:

  <name>.detail.jpg   the surface's colour as detail round its average, so
                      the reality's own palette still sets the hue: each
                      channel is (colour x ambient occlusion) / its mean, in
                      linear light, stored as 0.5 * detail^(1/2.2)
  <name>.surface.jpg  R, G: the normal map's x and y (OpenGL convention);
                      B: roughness

Needs Python 3 and Pillow, and network access to api.polyhaven.com and
dl.polyhaven.org. The baked files are committed, so this is only run to
change them.
"""
import io
import json
import os
import sys
import urllib.request

from PIL import Image

SIZE = 512
OUT = os.path.join(os.path.dirname(__file__), "..", "internal", "interface", "web", "static", "world", "textures")

# name in the game → Poly Haven asset. The order is the layer order in
# gl-three.js's TEXTURES.
TEXTURES = [
    ("brick", "red_brick_03"),
    ("stone", "castle_wall_slates"),
    ("roof", "roof_slates_02"),
    ("grass", "sparse_grass"),
    ("paving", "large_grey_tiles"),
    ("wood", "weathered_planks"),
    ("plaster", "blue_plaster_weathered"),
    ("sheet", "box_profile_metal_sheet"),
    ("concrete", "concrete_panels"),
]


def fetch(url):
    req = urllib.request.Request(url, headers={"User-Agent": "onto-texture-bake/1.0"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def image(files, key):
    return Image.open(io.BytesIO(fetch(files[key]["1k"]["jpg"]["url"]))).convert("RGB").resize((SIZE, SIZE), Image.LANCZOS)


def bake(name, asset):
    files = json.loads(fetch(f"https://api.polyhaven.com/files/{asset}"))
    info = json.loads(fetch(f"https://api.polyhaven.com/info/{asset}"))
    colour = image(files, "Diffuse")
    ao = image(files, "AO").convert("L") if "AO" in files else None
    normal = image(files, "nor_gl")
    rough = image(files, "Rough").convert("L")

    # Colour as detail round its mean, per channel, in linear light.
    raw = colour.tobytes()
    px = [raw[i:i + 3] for i in range(0, len(raw), 3)]
    occ = list(ao.tobytes()) if ao else [255] * len(px)
    lin = [[((c / 255) ** 2.2) * (o / 255) for c in p] for p, o in zip(px, occ)]
    mean = [sum(p[k] for p in lin) / len(lin) or 1 for k in range(3)]
    detail = Image.new("RGB", colour.size)
    detail.putdata([tuple(min(255, round(255 * 0.5 * (p[k] / mean[k]) ** (1 / 2.2))) for k in range(3)) for p in lin])
    detail.save(os.path.join(OUT, f"{name}.detail.jpg"), quality=86, optimize=True)

    surface = Image.merge("RGB", (*normal.split()[:2], rough))
    surface.save(os.path.join(OUT, f"{name}.surface.jpg"), quality=90, optimize=True)
    width = info["dimensions"][0] / 1000
    print(f"{name:7} {asset:20} {width:.2f} m across")


def main():
    os.makedirs(OUT, exist_ok=True)
    for name, asset in TEXTURES:
        bake(name, asset)


if __name__ == "__main__":
    sys.exit(main())
