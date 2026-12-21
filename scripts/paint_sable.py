#!/usr/bin/env python3
"""Painterly pass for Sable's rasterised poses (see scripts/render_sable.cjs).

  paint_sable.py <in.png> <out.webp> <w> <h>       paint one pose
  paint_sable.py --register <processed.json> <webp...>   record sizes in art/processed.json

The SVG render is crisp vector; the painted cast is soft and textured. This pass:
  - downsamples the 2x render to the layout size (LANCZOS: soft, anti-aliased edges),
  - softens the shading a touch (a light blur mixed back in, edges kept),
  - blooms the bright cyan (runes, eyes, ice) and the ember gem,
  - adds a fine canvas grain and a low-frequency paint mottling inside the figure only,
  - lifts the saturation slightly so she is as vibrant as the cast.
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageFilter, ImageEnhance

Q, ALPHA_Q = 84, 90


def paint(src: str, dst: str, w: int, h: int) -> None:
    im = Image.open(src).convert('RGBA').resize((w, h), Image.LANCZOS)
    a = np.asarray(im).astype(np.float32) / 255.0
    rgb, al = a[..., :3], a[..., 3:4]

    # soft shading: mix in a light blur (premultiplied so the edges do not darken)
    pm = Image.fromarray((np.concatenate([rgb * al, al], -1) * 255).astype(np.uint8), 'RGBA').filter(ImageFilter.GaussianBlur(1.2))
    b = np.asarray(pm).astype(np.float32) / 255.0
    brgb = b[..., :3] / np.maximum(b[..., 3:4], 1e-4)
    rgb = rgb * 0.72 + np.clip(brgb, 0, 1) * 0.28

    # bloom: bright cyan and ember regions glow outward a little
    lum = rgb @ np.array([0.3, 0.59, 0.11], np.float32)
    cyan = np.clip((rgb[..., 2] - rgb[..., 0] - 0.25) * 3, 0, 1) * np.clip((lum - 0.55) * 3, 0, 1)
    ember = np.clip((rgb[..., 0] - rgb[..., 2] - 0.35) * 3, 0, 1)
    glow_src = np.stack([cyan * 0.45 + ember, cyan * 0.9 + ember * 0.55, cyan + ember * 0.25], -1) * al
    g = Image.fromarray((np.clip(glow_src, 0, 1) * 255).astype(np.uint8), 'RGB').filter(ImageFilter.GaussianBlur(6))
    glow = np.asarray(g).astype(np.float32) / 255.0
    rgb = 1 - (1 - rgb) * (1 - glow * 0.55)                       # screen
    al = np.maximum(al, (glow.max(-1, keepdims=True) * 0.55))    # a faint halo past the outline

    # canvas grain and paint mottling (inside the figure)
    rng = np.random.default_rng(7)
    grain = rng.normal(0, 1, (h, w)).astype(np.float32)
    small = Image.fromarray((rng.random((h // 24 + 2, w // 24 + 2)) * 255).astype(np.uint8))
    mott = np.asarray(small.resize((w, h), Image.BICUBIC)).astype(np.float32) / 255 - 0.5
    tex = (grain * 0.018 + mott * 0.06)[..., None]
    rgb = np.clip(rgb * (1 + tex), 0, 1)

    out = Image.fromarray((np.concatenate([rgb, np.clip(al, 0, 1)], -1) * 255).round().astype(np.uint8), 'RGBA')
    r, gg, bb, aa = out.split()
    out = Image.merge('RGB', (r, gg, bb))
    out = ImageEnhance.Color(out).enhance(1.12)
    out.putalpha(aa)
    out.save(dst, 'WEBP', quality=Q, method=6, alpha_quality=ALPHA_Q)
    print(f'{dst}: {w}x{h} {os.path.getsize(dst) / 1024:.0f} KB')


def register(pj: str, files: list[str]) -> None:
    data = json.load(open(pj))
    for f in files:
        k = os.path.basename(f)[:-5]
        im = Image.open(f)
        data[k] = {'alpha': True, 'bytes': os.path.getsize(f), 'h': im.height, 'kind': 'sprite', 'w': im.width}
    with open(pj, 'w') as fh:
        json.dump(data, fh, indent=1, sort_keys=True)
        fh.write('\n')


if __name__ == '__main__':
    if sys.argv[1] == '--register':
        register(sys.argv[2], sys.argv[3:])
    else:
        paint(sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]))
