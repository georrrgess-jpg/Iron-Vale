"""Draws the five item frames (common to mythic) as small SVG plates and writes them into src/ui/css/rarity.css between the
FRAMES markers:  python3 scripts/rarity_frames.py
Tiers climb by build, not only by colour: riveted plate, cut-corner bevel, forged corner caps, crowned molten gold, star-set platinum."""
import re, os

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..')


def rot(d, fill, extra=''):
    """The same corner piece in all four corners, each with its own light (the key light comes from the upper left)."""
    f = fill if isinstance(fill, list) else [fill] * 4
    return ''.join(f"<path d='{d}' fill='{f[i]}'{extra}" + (f" transform='rotate({90 * i} 50 50)'" if i else '') + '/>' for i in range(4))


def grad(i, stops, v="x1='0' y1='0' x2='100' y2='100'"):
    n = len(stops) - 1
    return f"<linearGradient id='{i}' gradientUnits='userSpaceOnUse' {v}>" + ''.join(f"<stop offset='{round(k / n, 2)}' stop-color='{c}'/>" for k, c in enumerate(stops)) + '</linearGradient>'


def svg(defs, body):
    return f"<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100'><defs>{defs}</defs><g fill='none'>{body}</g></svg>"


def octo(i, c):
    return f'M{c} {i}H{100 - c}L{100 - i} {c}V{100 - c}L{100 - c} {100 - i}H{c}L{i} {100 - c}V{c}Z'


F = {}
# common: a plain riveted steel plate, no light of its own
F['common'] = svg(grad('a', ['#aebccd', '#6d7f96', '#42526a']),
    "<rect x='1.6' y='1.6' width='96.8' height='96.8' rx='10' stroke='url(#a)' stroke-width='3.2'/><rect x='4.2' y='4.2' width='91.6' height='91.6' rx='8' stroke='#0b121d' stroke-width='1.6'/>"
    + ''.join(f"<circle cx='{x}' cy='{y}' r='2.6' fill='#0b121d'/><circle cx='{x}' cy='{y - .5}' r='1.9' fill='#8fa0b6'/>" for x, y in ((90, 10), (10, 90), (90, 90))))
# rare: the corners are cut and the edge is bevelled, a bright face and a dark one
F['rare'] = svg(grad('a', ['#e2f2ff', '#58aefc', '#1d62bf', '#123f86']) + grad('b', ['#0c2a58', '#0c2a58', '#7cc2ff']),
    f"<path d='{octo(0, 13)}M0 0V100H100V0Z' fill='#0a1220' fill-rule='evenodd'/><path d='{octo(2.6, 14)}' stroke='url(#a)' stroke-width='5'/><path d='{octo(5.6, 15.4)}' stroke='url(#b)' stroke-width='1.5'/>"
    + rot('M46 2.4H54L50 7.6Z', ['#f0f9ff', '#8ccaff', '#8ccaff', '#cfe9ff']))
# epic: forged caps bolted over cut corners, each ending in a claw that grips the glass
F['epic'] = svg(grad('a', ['#d9b4ff', '#8f4be0', '#54209e', '#2c0f60']) + grad('b', ['#f0dcff', '#b06af4', '#5a22aa'], "x1='3' y1='3' x2='22' y2='22'"),
    f"<path d='{octo(0, 14)}M0 0V100H100V0Z' fill='#0c0818' fill-rule='evenodd'/><path d='{octo(2.6, 15)}' stroke='url(#a)' stroke-width='4.4'/><path d='{octo(5.4, 16.2)}' stroke='#1b0b3a' stroke-width='1.4'/>"
    + rot('M0 40V13L13 0H40L31 8.4H23L21 21L8.4 23V31Z', '#1b0b3a') + rot('M1.4 34.6V14L14 1.4H34.6L29.6 6.2H20.6L18.8 18.8L6.2 20.6V29.6Z', 'url(#b)')
    + rot('M4.4 15.4L15.4 4.4L17 17Z', '#fff', " fill-opacity='.28'") + "<path d='M50 1.4L56 5L50 9L44 5ZM50 91L56 95L50 98.6L44 95Z' fill='#e9d0ff' stroke='#1b0b3a' stroke-width='1.2'/>")
# legendary: heavy molten gold, stepped corners with a finial, and a crowned keystone at the top
gold = ['#ffe9ae', '#ffb23a', '#c8640a', '#6e2f04']
F['legendary'] = svg(grad('a', gold) + grad('b', ['#fff0c0', '#ffb63e', '#c45e08', '#ffa836'], "x1='1' y1='1' x2='24' y2='24'") + grad('c', ['#fff0c4', '#ffae30', '#a64c06'], "x1='0' y1='0' x2='0' y2='16'"),
    f"<rect x='2.8' y='2.8' width='94.4' height='94.4' rx='7' stroke='#3a1804' stroke-width='5.6'/><rect x='2.6' y='2.6' width='94.8' height='94.8' rx='7' stroke='url(#a)' stroke-width='4.4'/><rect x='6.4' y='6.4' width='87.2' height='87.2' rx='4' stroke='#3a1804' stroke-width='1.6'/><rect x='7.8' y='7.8' width='84.4' height='84.4' rx='3' stroke='#ffc766' stroke-opacity='.6' stroke-width='.9'/>"
    + rot('M0 38V0H38L33 9H24.5L20 12.5L21 21L12.5 20L9 24.5V33Z', '#3a1804') + rot('M1.4 33.4V7Q1.4 1.4 7 1.4H33.4L30.4 6.8H22.6L17.4 11L18.2 18.2L11 17.4L6.8 22.6V30.4Z', 'url(#b)') + rot('M4 12V6Q4 4 6 4H12Z', '#fffdf0', " fill-opacity='.7'")
    + "<path d='M31 0H69L62 8.6H57L50 17.6L43 8.6H38Z' fill='#3a1804'/><path d='M34.5 1.2H65.5L60.8 6.8H56L50 14.6L44 6.8H39.2Z' fill='url(#c)'/><path d='M50 2.6L54 6.6L50 11.6L46 6.6Z' fill='#ff6a1e' stroke='#5a2004' stroke-width='1'/><path d='M50 2.8L51.4 6.6L46.4 6.6Z' fill='#ffd9a0'/>"
    + "<path d='M38 100H62L56.4 94H53.6L50 89L46.4 94H43.6Z' fill='#3a1804'/><path d='M41.4 98.8H58.6L55 95.2H52.8L50 91.6L47.2 95.2H45Z' fill='#e88a1c'/>")
# mythic: a slot where the turning prism shows, platinum either side of it, and a cut star set on every corner
star4 = lambda x, y, R, r: f'M{x} {y - R}L{x + r} {y - r}L{x + R} {y}L{x + r} {y + r}L{x} {y + R}L{x - r} {y + r}L{x - R} {y}L{x - r} {y - r}Z'
half = lambda x, y, R, r: ''.join(f'M{x} {y}L{a} {b}L{c} {d}Z' for a, b, c, d in ((x, y - R, x + r, y - r), (x + R, y, x + r, y + r), (x, y + R, x - r, y + r), (x - R, y, x - r, y - r)))
F['mythic'] = svg(grad('a', ['#ffffff', '#c6d6ec', '#8a9cc0', '#eef6ff']),
    f"<rect x='1' y='1' width='98' height='98' rx='9' stroke='url(#a)' stroke-width='1.7'/><rect x='8.1' y='8.1' width='83.8' height='83.8' rx='4' stroke='#0a0d1a' stroke-width='3'/><rect x='7.6' y='7.6' width='84.8' height='84.8' rx='4.6' stroke='url(#a)' stroke-width='1.5'/>"
    + "<path d='M42 7.6L50 12.2L58 7.6ZM42 92.4L50 87.8L58 92.4ZM7.6 42L12.2 50L7.6 58ZM92.4 42L87.8 50L92.4 58Z' fill='#c4d3ea' stroke='#0a0d1a' stroke-width='.9'/>"
    + ''.join(f"<path d='{star4(x, y, 15, 4.4)}' fill='#fff' stroke='#0a0d1a' stroke-width='2.4' stroke-linejoin='round'/><path d='{star4(x, y, 15, 4.4)}' fill='#fff'/><path d='{half(x, y, 15, 4.4)}' fill='{c}'/>" for x, y, c in ((90, 10, '#7fe9ff'), (10, 90, '#ff8fae'), (90, 90, '#8fd8ff'))))

css = ':root {\n' + ''.join(f'  --fr-{k}: url("data:image/svg+xml,' + v.replace('%', '%25').replace('#', '%23').replace('<', '%3C').replace('>', '%3E') + '");\n' for k, v in F.items()) + '}'
p = os.path.join(ROOT, 'src/ui/css/rarity.css')
s = open(p).read()
A, B = '/* FRAMES (generated by scripts/rarity_frames.py) */', '/* END FRAMES */'
s = re.sub(re.escape(A) + '.*?' + re.escape(B), lambda m: f'{A}\n{css}\n{B}', s, flags=re.S) if A in s else s.rstrip('\n') + f'\n\n{A}\n{css}\n{B}\n'
open(p, 'w').write(s)
print({k: len(v) for k, v in F.items()})
