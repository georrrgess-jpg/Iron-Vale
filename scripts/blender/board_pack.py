"""Pack the board renders (board_blocks.py) into the game's art folder as small WebPs and record their sizes.

  python3 scripts/blender/board_pack.py RENDER_DIR
bk_1..bk_4 rest, bk_1h..bk_4h charged, bk_well / bk_hex sockets, bk_stone / bk_crack, bk_gem / bk_heart, bk_thorn,
bk_shards (8 tumble frames x 12 rows: 3 shapes per element), bk_frame (board frame), sw_house / sw_car (timing sweep).
"""
import json, os, sys
from PIL import Image, ImageChops, ImageEnhance

SRC = sys.argv[1]; ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public', 'assets', 'img'); LOG = os.path.join(ROOT, 'art', 'processed.json')
load = lambda n: Image.open(os.path.join(SRC, n + '.png')).convert('RGBA')


def resize(im, size):
    """premultiplied resize: no dark or light fringes at the soft edge"""
    r, g, b, a = im.split(); p = Image.merge('RGBA', [ImageChops.multiply(c, a) for c in (r, g, b)] + [a]).resize(size, Image.LANCZOS)
    px = [(0, 0, 0, 0) if q[3] == 0 else tuple(min(255, round(c * 255 / q[3])) for c in q[:3]) + (q[3],) for q in p.getdata()]
    p.putdata(px); return p


def tint(im, rgb, sat=1.0, bright=1.0):
    a = im.getchannel('A'); c = ImageChops.multiply(im.convert('RGB'), Image.new('RGB', im.size, rgb))
    c = ImageEnhance.Brightness(ImageEnhance.Color(c).enhance(sat)).enhance(bright); c.putalpha(a); return c


def warm(im):
    """the storm element stays amber: pull the greens down a little so its light never reads as yellow"""
    r, g, b, a = im.split(); return Image.merge('RGBA', (r, g.point(lambda v: round(v * .90)), b, a))


total = 0
log = json.load(open(LOG))


def save(name, im, q=80, aq=80):
    global total
    p = os.path.join(OUT, name + '.webp'); im.save(p, 'WEBP', quality=q, alpha_quality=aq, method=6, exact=False); n = os.path.getsize(p); total += n
    log[name] = {'alpha': True, 'bytes': n, 'h': im.height, 'kind': 'sprite', 'w': im.width}; print(f'{name:10s} {im.width}x{im.height} {n}')


S = 120
for e in (1, 2, 3, 4):
    for h in ('', 'h'):
        im = load(f'b{e}{h}'); im = warm(im) if e == 3 else im
        save(f'bk_{e}{h}', resize(im, (S, S)), 90 if not h else 84)
save('bk_well', resize(tint(load('socket'), (122, 186, 236), .72, 1.1), (S, S)), 74)
save('bk_hex', resize(load('hex'), (S, S)), 76)
save('bk_stone', resize(tint(load('stone'), (236, 244, 255), 1.0, 1.12), (S, S)), 76)
save('bk_crack', resize(load('crack'), (S, S)), 76)
save('bk_gem', resize(load('gem'), (S, S)), 80)
save('bk_heart', resize(load('heart'), (S, S)), 80)
save('bk_thorn', resize(load('thorn'), (S, S)), 72)
F = 56
sh = Image.new('RGBA', (F * 8, F * 12))
for e in (1, 2, 3, 4):
    for s in range(3):
        for f in range(8):
            im = load(f'sh{e}_{s}{f}').crop((4, 4, 92, 92)); im = warm(im) if e == 3 else im
            sh.paste(resize(im, (F, F)), (f * F, ((e - 1) * 3 + s) * F))
save('bk_shards', sh, 72, 70)
save('bk_frame', load('frame').resize((800, 800), Image.LANCZOS), 84, 88)
save('sw_house', tint(load('housing'), (156, 194, 226), .8, 1.0), 82, 88)
save('sw_car', resize(load('carriage'), (84, 84)), 82)
json.dump(log, open(LOG, 'w'), indent=1, sort_keys=True)
print('total', total)
