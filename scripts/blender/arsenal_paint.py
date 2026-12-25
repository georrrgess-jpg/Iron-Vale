"""Paints the arsenal from the buffers of arsenal.py:  python arsenal_paint.py BUF_DIR OUT_DIR name [name...]"""
import sys, os, math
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from ars_paint import *

BUF, OUT = sys.argv[1], sys.argv[2]
P = lambda *a: [(x, z) for x, z in a]


def frostbrand():
    a = Art(f'{BUF}/frostbrand')
    a.base()
    # cold light climbing the blade
    a.tint(['blade'], '1a62b4', lambda x, z: .5 * sm(330, 180, z))
    a.tint(['blade'], 'ffffff', lambda x, z: .3 * sm(430, 505, z))
    a.gleam(['blade', 'channel'], P((-40, 300), (40, 372), (40, 392), (-40, 320)), .42)
    a.gleam(['blade', 'channel'], P((-40, 328), (40, 400), (40, 407), (-40, 335)), .35)
    a.inlay([P((0, 190), (0, 430))], '8ff0ff', 2.2, ['channel'], halo=7)
    # frost runes in the channel
    a.bloom(['channel', 'gem'], '3cc4ff', 8, .30)
    a.ink()
    a.spark(-16, 404, 22)
    a.spark(20, 214, 15, 'c8f6ff')
    a.save(f'{OUT}/wpn_frostbrand', 512, grip=(0, 82))


if __name__ == '__main__':
    for n in sys.argv[3:]:
        globals()[n]()
