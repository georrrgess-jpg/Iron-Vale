"""Pack the chest renders (chests.py) into the game's art folder and record their sizes in art/processed.json.

  python3 scripts/blender/chests_pack.py RENDER_DIR [tier ..]
Per tier: chest_<t> (hero still, cropped), chest_<t>_sm (icon), chest_<t>_seq (4 x 3 cells of the opening).
Sheet cells: 0..9 = scene frames 6-14 and 16. Cell 10: the turning seal, five feathered crops (3 per row, LOCK px each).
The vault has no seal, so its cells 10 and 11 are the whole frames 2 and 4 (its rings line up while it charges).
Prints the CHEST_BOX lines for src/ui/chest_art.ts.
"""
import json, os, sys
from PIL import Image, ImageChops, ImageEnhance, ImageFilter

SRC = sys.argv[1]; ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public', 'assets', 'img'); LOG = os.path.join(ROOT, 'art', 'processed.json')
CELL, COLS, LOCK = 520, 4, 160
OPEN = [6, 7, 8, 9, 10, 11, 12, 13, 14, 16]
SEAL = {'victory': (.42, .632), 'epic': (.42, .635), 'free': (.413, .645)}   # centre of the seal in the frame
ASPECT = {'vault': 1.0}                                                      # width / height of the still (default 1.12)
Q = {'still': 88, 'sm': 86, 'seq': 66, 'vault': 58}


def resize(im, size):
    """premultiplied resize: no fringes at the soft edge"""
    r, g, b, a = im.split(); p = Image.merge('RGBA', [ImageChops.multiply(c, a) for c in (r, g, b)] + [a]).resize(size, Image.LANCZOS)
    px = [(0, 0, 0, 0) if q[3] == 0 else tuple(min(255, round(c * 255 / q[3])) for c in q[:3]) + (q[3],) for q in p.getdata()]
    p.putdata(px); return p


def save(im, name, q, log):
    path = os.path.join(OUT, name + '.webp'); im.save(path, 'WEBP', quality=q, method=6, alpha_quality=80)
    log[name] = {'alpha': True, 'bytes': os.path.getsize(path), 'h': im.height, 'kind': 'sprite', 'w': im.width}; return log[name]['bytes']


def icon(im, w, lift=1.16):
    """reads at 44 px: brighter, more saturated, a firm dark edge around the silhouette"""
    s = resize(im, (w - 8, round((w - 8) * im.height / im.width))); base = Image.new('RGBA', (w, s.height + 8), (0, 0, 0, 0)); base.paste(s, (4, 4))
    a = base.getchannel('A'); c = ImageEnhance.Contrast(ImageEnhance.Color(ImageEnhance.Brightness(base.convert('RGB')).enhance(lift)).enhance(1.2)).enhance(1.06)
    c = c.filter(ImageFilter.UnsharpMask(1.4, 70, 2)); c.putalpha(a)
    edge = a.filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(.7)); ink = Image.new('RGBA', base.size, (6, 11, 22, 255)); ink.putalpha(edge)
    ink.alpha_composite(c); return ink


new = {}; total = 0
for t in sys.argv[2:] or ('victory', 'epic', 'free', 'vault'):
    d = os.path.join(SRC, t); st = Image.open(os.path.join(d, 'still.png')).convert('RGBA'); n = st.width
    x0, y0, x1, y1 = st.getchannel('A').point(lambda v: 255 if v > 12 else 0).getbbox(); x0 -= 4; y0 -= 4; x1 += 4; y1 += 4
    asp = ASPECT.get(t, 1.12); w, h = x1 - x0, y1 - y0
    if w / h < asp: k = round(h * asp) - w; x0 -= k // 2; x1 = x0 + w + k
    else: k = round(w / asp) - h; y0 -= k; y1 = y0 + h + k          # keep the feet on the ground
    crop = Image.new('RGBA', (x1 - x0, y1 - y0), (0, 0, 0, 0)); crop.paste(st, (-x0, -y0))
    b = [save(crop, 'chest_' + t, Q['still'], new), save(icon(crop, 144, 1.4 if t == 'epic' else 1.2), f'chest_{t}_sm', Q['sm'], new)]
    sheet = Image.new('RGBA', (CELL * COLS, CELL * 3), (0, 0, 0, 0))
    cell = lambda im, i: sheet.paste(resize(im, (CELL, CELL)), (i % COLS * CELL, i // COLS * CELL))
    for i, f in enumerate(OPEN): cell(Image.open(os.path.join(d, f'f{f:02d}.png')).convert('RGBA'), i)
    if t == 'vault':
        for i, f in enumerate((2, 4)): cell(Image.open(os.path.join(d, f'f{f:02d}.png')).convert('RGBA'), 10 + i)
    else:
        cx, cy = SEAL[t]
        for i in range(5):
            im = Image.open(os.path.join(SRC, 'lock_' + t, f'f{i + 1:02d}.png')).convert('RGBA'); s = im.width; r = .15 * s
            c = resize(im.crop((round(cx * s - r), round(cy * s - r), round(cx * s + r), round(cy * s + r))), (LOCK, LOCK))
            m = Image.new('L', (LOCK, LOCK), 0); m.putdata([max(0, min(255, round(255 * (1 - ((x - LOCK / 2) ** 2 + (y - LOCK / 2) ** 2) ** .5 / (LOCK / 2)) / .16))) for y in range(LOCK) for x in range(LOCK)])
            c.putalpha(ImageChops.multiply(c.getchannel('A'), m)); sheet.paste(c, (2 * CELL + i % 3 * LOCK, 2 * CELL + i // 3 * LOCK))
    b.append(save(sheet, f'chest_{t}_seq', Q.get(t, Q['seq']), new)); total += sum(b)
    print(f"  {t}: [{x0 / n:.4f}, {y0 / n:.4f}, {(x1 - x0) / n:.4f}, {(y1 - y0) / n:.4f}],   // bytes {b}")
log = json.load(open(LOG)); log.update(new)
for old in ('chest_closed', 'chest_open'):
    log.pop(old, None); p = os.path.join(OUT, old + '.webp')
    if os.path.exists(p): os.remove(p)
open(LOG, 'w').write(json.dumps(log, indent=1, sort_keys=True) + '\n'); print('total', total)
