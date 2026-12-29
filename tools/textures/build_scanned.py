"""Builds the ground, rock and bark textures from Poly Haven photo scans (CC0, https://polyhaven.com/license).

Run:  python tools/textures/build_scanned.py <cache-dir>     (needs numpy, pillow)
*_a.webp  albedo with scanned occlusion    *_n.webp  R,G = tangent normal, B = roughness
Colours are pulled towards a target mean so all layers sit together under the jungle light.
"""
import json
import os
import sys
import urllib.request

import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../public/assets/textures")
# name: (asset, target mean sRGB, target mean roughness, saturation kept)
SETS = {
    "mud": ("brown_mud_03", (0.25, 0.18, 0.12), 0.60, 1.0),
    "litter": ("forest_leaves_02", (0.20, 0.155, 0.065), 0.86, 0.72),
    "grass": ("forrest_ground_01", (0.135, 0.155, 0.055), 0.82, 0.9),
    "rock": ("rock_face_03", (0.285, 0.265, 0.235), 0.76, 0.55),
    "bark": ("bark_brown_02", (0.20, 0.165, 0.115), 0.88, 0.75),
}


def fetch(asset, kind, tag, cache):
    path = f"{cache}/{asset}_{tag}.jpg"
    if not os.path.exists(path):
        head = {"User-Agent": "texture-fetch"}
        files = json.load(urllib.request.urlopen(urllib.request.Request(f"https://api.polyhaven.com/files/{asset}", headers=head)))
        data = urllib.request.urlopen(urllib.request.Request(files[kind]["1k"]["jpg"]["url"], headers=head)).read()
        with open(path, "wb") as f:
            f.write(data)
    return np.asarray(Image.open(path).convert("RGB")) / 255.0


def main(cache):
    os.makedirs(cache, exist_ok=True)
    for name, (asset, mean, rough, sat) in SETS.items():
        a = fetch(asset, "Diffuse", "d", cache) * (0.35 + 0.65 * fetch(asset, "AO", "a", cache))
        n, r = fetch(asset, "nor_gl", "n", cache), fetch(asset, "Rough", "r", cache)[..., 0]
        lum = a.mean(-1, keepdims=True)
        a = lum + (a - lum) * sat
        a = np.clip(a * (np.array(mean) / a.mean((0, 1))), 0, 1)
        r = np.clip(r * (rough / r.mean()), 0.05, 1)
        im = lambda x: Image.fromarray((np.clip(x, 0, 1) * 255 + 0.5).astype(np.uint8))
        im(a).save(f"{OUT}/{name}_a.webp", quality=88, method=5)
        im(np.dstack([n[..., 0], n[..., 1], r])).save(f"{OUT}/{name}_n.webp", quality=88, method=5)
        print(name, asset, "contrast", a.std().round(3))


if __name__ == "__main__":
    main(sys.argv[1])
