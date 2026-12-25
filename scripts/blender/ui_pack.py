"""Pack the UI renders (ui_icons.py, ui_emblems.py) into the game's art folder and record their sizes.

  python3 scripts/blender/ui_pack.py RENDER_DIR
ui_kit      one atlas, 6 columns of 96 px cells, in the order of KIT below (src/ui/uiart.ts holds the same list)
lg_0..lg_5  league crests, 224 px     ms_iron..ms_aurora  mastery medallions, 192 px
ui_level    the Warden shield once more at 256 px for the level-up moment (render it with --size 512 into RENDER_DIR/big)
"""
import json, os, sys
from PIL import Image, ImageChops

SRC = sys.argv[1]; ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'public', 'assets', 'img'); LOG = os.path.join(ROOT, 'art', 'processed.json')
KIT = '''token xp glory star_on star_off level gift settings belfry grounds challenge feats contract today key lock
nav_home nav_campaign nav_armory nav_heroes nav_journal nav_home_off nav_campaign_off nav_armory_off nav_heroes_off nav_journal_off'''.split()
COLS, CELL = 6, 96


def load(name, size):
    im = Image.open(os.path.join(SRC, name + '.png')).convert('RGBA')
    r, g, b, a = im.split()  # premultiplied resize: no fringe at the soft edge
    p = Image.merge('RGBA', [ImageChops.multiply(c, a) for c in (r, g, b)] + [a]).resize((size, size), Image.LANCZOS)
    p.putdata([(0, 0, 0, 0) if q[3] == 0 else tuple(min(255, round(c * 255 / q[3])) for c in q[:3]) + (q[3],) for q in p.getdata()])
    return p


log, total = json.load(open(LOG)), 0


def save(name, im, q):
    global total
    p = os.path.join(OUT, name + '.webp'); im.save(p, 'WEBP', quality=q, alpha_quality=84, method=6)
    n = os.path.getsize(p); total += n
    log[name] = {'alpha': True, 'bytes': n, 'h': im.height, 'kind': 'sprite', 'w': im.width}; print(f'{name:10s} {im.width}x{im.height} {n}')


at = Image.new('RGBA', (COLS * CELL, -(-len(KIT) // COLS) * CELL))
for i, n in enumerate(KIT):
    at.paste(load(n, CELL), (i % COLS * CELL, i // COLS * CELL))
save('ui_kit', at, 82)
for i, n in enumerate('iron bronze steel sapphire ember frost'.split()):
    save(f'lg_{i}', load('league_' + n, 224), 78)
for n in 'iron bronze steel ember aurora'.split():
    save('ms_' + n, load('mastery_' + n, 192), 78)
if os.path.exists(os.path.join(SRC, 'big', 'level.png')):
    save('ui_level', load('big/level', 256), 78)
json.dump(log, open(LOG, 'w'), indent=1, sort_keys=True)
print('total', total)
