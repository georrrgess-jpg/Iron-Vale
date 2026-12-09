#!/usr/bin/env python3
"""Process generated art in art/raw into game-ready WebP files in public/assets/img.

- Sprites (RGBA): alpha-fringe cleanup, trim to the opaque bounding box (+pad), resize so the
  longest side is <= target, save lossy WebP with alpha.
- Backgrounds (RGB): resize to target width, save WebP.
Writes art/processed.json with output dimensions for the asset manifest.
Usage: python3 -I scripts/process_art.py [name ...]
"""
import json
import os
import sys

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'art', 'raw')
OUT = os.path.join(ROOT, 'public', 'assets', 'img')
SPEC = os.path.join(ROOT, 'art', 'spec.json')
LOG = os.path.join(ROOT, 'art', 'processed.json')


def clean_alpha(im: Image.Image) -> Image.Image:
    """Zero out near-transparent fringe pixels so edges stay crisp on dark UI."""
    r, g, b, a = im.split()
    a = a.point(lambda v: 0 if v < 12 else v)
    return Image.merge('RGBA', (r, g, b, a))


def process(name: str, spec: dict, log: dict) -> None:
    src = os.path.join(RAW, name + '.png')
    if not os.path.exists(src):
        print('missing', name)
        return
    im = Image.open(src)
    kind = spec.get('kind', 'sprite')
    target = spec.get('max', 768)
    out_name = spec.get('out', name)
    dst = os.path.join(OUT, out_name + '.webp')
    if kind == 'sprite':
        im = clean_alpha(im.convert('RGBA'))
        bbox = im.getchannel('A').getbbox()
        if 'like' in spec:  # share the base pose's crop so rig anchors line up across skins
            base = clean_alpha(Image.open(os.path.join(RAW, spec['like'] + '.png')).convert('RGBA'))
            bbox = base.getchannel('A').getbbox()
            if base.size != im.size:
                im = im.resize(base.size, Image.LANCZOS)
        if bbox:
            pad = 6
            x0, y0, x1, y1 = bbox
            im = im.crop((max(0, x0 - pad), max(0, y0 - pad), min(im.width, x1 + pad), min(im.height, y1 + pad)))
        scale = min(1.0, target / max(im.size))
        if scale < 1:
            im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
        im.save(dst, 'WEBP', quality=spec.get('q', 86), method=6)
    elif kind == 'layer':  # full-canvas transparent parallax layer: keep the frame so layers align
        im = clean_alpha(im.convert('RGBA'))
        scale = min(1.0, target / im.width)
        if scale < 1:
            im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
        im.save(dst, 'WEBP', quality=spec.get('q', 84), method=6)
    else:
        im = im.convert('RGB')
        if 'crop' in spec:  # [x0,y0,x1,y1] fractions
            c = spec['crop']
            im = im.crop((int(c[0] * im.width), int(c[1] * im.height), int(c[2] * im.width), int(c[3] * im.height)))
        scale = min(1.0, target / im.width)
        if scale < 1:
            im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
        im.save(dst, 'WEBP', quality=spec.get('q', 80), method=6)
    log[out_name] = {'w': im.width, 'h': im.height, 'bytes': os.path.getsize(dst), 'kind': kind,
                     'alpha': kind in ('sprite', 'layer')}
    print(f'{out_name}: {im.width}x{im.height} {os.path.getsize(dst)//1024}KB')


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    spec = json.load(open(SPEC))
    log = json.load(open(LOG)) if os.path.exists(LOG) else {}
    names = sys.argv[1:] or list(spec.keys())
    for n in names:
        process(n, spec.get(n, {}), log)
    json.dump(log, open(LOG, 'w'), indent=1, sort_keys=True)


if __name__ == '__main__':
    main()
