#!/usr/bin/env python3
"""Pack the Vite build in dist/ into one self-contained HTML file: dist-single/index.html.

Why: the Claude iOS app does not open artifacts published as many files, so this
inlines the JS, CSS, woff2 fonts, every image and every sound.
A page published as one document is capped at 16 MiB, so the art and music are
recompressed for this build (the multi-file build keeps the originals).

Run after `npx vite build`:  python3 -I scripts/build_single.py [--report]

  --report        also print the bytes of every asset group and of the code
  IV_DIST=dir     Vite build to read            (default dist)
  IV_OUT=dir      where index.html is written   (default dist-single)
  IV_ENC=data     assets as plain data: URIs    (default; the host can review the art and sound)
  IV_ENC=b91      assets as 13 bits per two printable characters: about 7.5 % smaller than data: URIs, but opaque to
                  the host's review for sharing outside the owner's organisation. Use only if the size leaves no choice.
  IV_CACHE=dir    recompressed files, by content hash (default node_modules/.cache/iv-single)

Formats: the host cannot review pages that embed AVIF, HEIC or M4A, and then nobody outside the owner's organisation can
open them. Keep WebP and MP3. The same goes for a page with several hundred data: URIs, so short sounds share one block.
"""
import base64, collections, glob, hashlib, io, json, os, re, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, os.environ.get('IV_DIST', 'dist'))
OUT_DIR = os.path.join(ROOT, os.environ.get('IV_OUT', 'dist-single'))
CACHE = os.path.join(ROOT, os.environ.get('IV_CACHE', 'node_modules/.cache/iv-single'))
ENC = os.environ.get('IV_ENC', 'data')
LIMIT = 16 * 1024 * 1024
URI_WARN = 250                           # data: URIs in the page; "several hundred" stop the host's review

BG_Q, SPRITE_Q, ALPHA_Q = 62, 76, 75     # WebP qualities
KEEP_GAIN = 0.88                         # a file is recompressed only when that saves at least 12 % (art already delivered at its final size stays as is)
MAX_PORTRAIT_W = 828                     # full-screen portrait art: 2.1x a 390 px phone
MAX_BATTLE_W = 1024                      # battle backdrops: 2.1x the 477 px they cover on the largest phone
# Longest side of the painted figures: about 2.3x the largest CSS size any screen shows them at (430 px wide phone; 2.5x on a 390 px one).
FIGURE_MAX = [
    (re.compile(r'_idle$'), 612),            # 266 px on Home and the title
    (re.compile(r'_victory$'), 720),         # 330 px on Victory
    (re.compile(r'^enemy_'), 526),           # 228 px in battle
    (re.compile(r'_(battle|guard|attack)$'), 516),  # 200 px in battle
]
# Characters and weapons have hard ink edges: alpha noise near 0 and 255 is snapped (it costs a fifth of the file). Glows and fog are left alone.
SNAP = re.compile(r'^(enemy_|wpn_|crest_|logo$)|_(idle|battle|guard|attack|victory)$')
# No screen shows these (assets.ts UNSHOWN): not shipped in the single file.
UNSHOWN = {'app_icon', 'bg_hall', 'bg_title'}
# 32 kHz, 42 kbps average, 12 kHz bandwidth: the same band levels as 44.1 kHz at 48 kbps (which LAME cuts at 11 kHz) in 17 % fewer bytes.
MUSIC_ARGS = ['-ac', '1', '-ar', '32000', '-b:a', '42k', '-abr', '1', '-cutoff', '12000', '-compression_level', '0', '-map_metadata', '-1']
# Art the title / first screens can touch before the page has finished parsing: emitted ahead of the app script.
CRITICAL = re.compile(r'img/(title_|logo$|.*_idle$|wpn_)')
ALPHABET = bytes(c for c in range(0x21, 0x7f) if c not in b'&<\\')   # assets.ts D91
MIME = {'webp': 'image/webp', 'mp3': 'audio/mpeg', 'woff2': 'font/woff2', 'png': 'image/png'}


def b64(data: bytes, ext: str) -> str:
    return f'data:{MIME[ext]};base64,' + base64.b64encode(data).decode('ascii')


def encode91(data: bytes) -> str:
    """13 bits per pair of characters, lowest bits first. Never contains '<', '&', a backslash, a space or a control character."""
    import numpy as np
    bits = np.unpackbits(np.frombuffer(data, np.uint8), bitorder='little')
    bits = np.pad(bits, (0, -len(bits) % 13)).reshape(-1, 13)
    v = bits @ (1 << np.arange(13))
    a = np.frombuffer(ALPHABET, np.uint8)
    return np.stack([a[v % 91], a[v // 91]], 1).tobytes().decode('ascii')


def cached(tag: str, path: str, make) -> bytes:
    """make(path) by content hash, so a rebuild only recompresses what changed."""
    orig = open(path, 'rb').read()
    f = os.path.join(CACHE, hashlib.sha1(tag.encode() + orig).hexdigest())
    if os.path.exists(f):
        return open(f, 'rb').read()
    data = make(path)
    os.makedirs(CACHE, exist_ok=True)
    tmp = f'{f}.{os.getpid()}'
    with open(tmp, 'wb') as fh:
        fh.write(data)
    os.replace(tmp, f)
    return data


def webp(path: str) -> bytes:
    name = os.path.basename(path)[:-5]
    bg = name.startswith(('bg_', 'title_'))
    limit = next((m for rx, m in FIGURE_MAX if rx.search(name)), 0)
    q = BG_Q if bg else SPRITE_Q

    def make(p: str) -> bytes:
        orig = open(p, 'rb').read()
        im = Image.open(p)
        w, h = im.size
        s = min(1.0, limit / max(w, h) if limit else 1.0)
        if bg:
            s = min(s, (MAX_PORTRAIT_W if h > w else MAX_BATTLE_W) / w)
        if s < 1:
            im = im.resize((round(w * s), round(h * s)), Image.LANCZOS)
        if im.mode == 'RGBA' and SNAP.search(name):
            im.putalpha(im.getchannel('A').point(lambda v: 0 if v < 10 else 255 if v > 245 else v))
        buf = io.BytesIO()
        im.save(buf, 'WEBP', quality=q, method=6, alpha_quality=ALPHA_Q)
        return buf.getvalue() if s < 1 or buf.tell() < len(orig) * KEEP_GAIN else orig
    return cached(f'webp {q} {ALPHA_Q} {limit} {bg} {MAX_PORTRAIT_W} {MAX_BATTLE_W} {KEEP_GAIN} {bool(SNAP.search(name))}', path, make)


def music(path: str) -> bytes:
    def make(p: str) -> bytes:
        with tempfile.TemporaryDirectory() as td:
            out = os.path.join(td, 'm.mp3')
            subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', p, *MUSIC_ARGS, out], check=True)
            data = open(out, 'rb').read()
        orig = open(p, 'rb').read()
        return data if len(data) < len(orig) * KEEP_GAIN else orig
    return cached('music ' + ' '.join(MUSIC_ARGS), path, make)


def group(key: str) -> str:
    """Asset group for the report: 'img/enemy', 'audio/music', 'audio/vo'."""
    kind, name = key.split('/', 1)
    if kind == 'audio':
        return 'audio/' + (name.split('/')[0] if '/' in name else 'music')
    return 'img/' + re.split(r'[_\d-]', name)[0]


def main() -> None:
    if ENC not in ('data', 'b91'):
        sys.exit('IV_ENC must be data or b91')
    html = open(os.path.join(DIST, 'index.html'), encoding='utf-8').read()

    def files(pattern: str) -> list[str]:
        return sorted(glob.glob(os.path.join(DIST, 'assets', pattern)))

    def stem(p: str) -> str:
        return os.path.basename(p).rsplit('.', 1)[0]
    raw: dict[str, bytes] = {}
    art = [p for p in files('img/*.webp') if stem(p) not in UNSHOWN]
    with ThreadPoolExecutor(2) as ex:
        raw.update(zip(['img/' + stem(p) for p in art], ex.map(webp, art)))
        tunes = files('audio/*.mp3')
        raw.update(zip(['audio/' + stem(p) for p in tunes], ex.map(music, tunes)))
    # Short sounds: many small files, one block per folder. MP3 frames simply follow each other, so a pack is itself a valid MP3.
    packs: dict[str, bytes] = {}
    index: dict[str, tuple[str, int, int]] = {}
    for folder in ('sfx', 'vo'):
        name, buf = f'audio/pack_{folder}', bytearray()
        for p in files(f'audio/{folder}/*.mp3'):
            key, data = f'audio/{folder}/{stem(p)}', open(p, 'rb').read()
            raw[key] = data
            index[key] = (name, len(buf), len(data))
            buf += data
        if buf:
            packs[name] = bytes(buf)

    # CSS: inline the woff2 fonts and drop the .woff fallbacks (every target browser reads woff2).
    css_href = re.search(r'<link rel="stylesheet"[^>]*href="\./(assets/[^"]+\.css)">', html)
    css = open(os.path.join(DIST, css_href.group(1)), encoding='utf-8').read()
    css = re.sub(r',\s*url\(\./[^)]+\.woff\)\s*format\("woff"\)', '', css)
    code = {'css': len(css.encode()), 'fonts': 0}

    def font(m: re.Match) -> str:
        uri = b64(open(os.path.join(DIST, 'assets', m.group(1)), 'rb').read(), 'woff2')
        code['fonts'] += len(uri)
        return f'url({uri})'
    css = re.sub(r'url\(\./([^)]+\.woff2)\)', font, css)
    if re.search(r'url\(\./', css):
        sys.exit('unresolved url() left in CSS')

    js_src = re.search(r'<script type="module" crossorigin src="\./(assets/[^"]+\.js)"></script>', html)
    js = open(os.path.join(DIST, js_src.group(1)), encoding='utf-8').read()
    js = js.replace('</script', '<\\/script')
    code['js'] = len(js.encode())

    icon = b64(open(os.path.join(DIST, 'icon-192.png'), 'rb').read(), 'png')
    html = re.sub(r'<link rel="icon"[^>]*>', f'<link rel="icon" href="{icon}">', html)
    html = re.sub(r'\s*<link rel="apple-touch-icon"[^>]*>', '', html)
    html = re.sub(r'\s*<link rel="manifest"[^>]*>', '', html)
    html = html.replace(css_href.group(0), '')
    html = html.replace(js_src.group(0), '')

    # Assets live in inert data blocks (never parsed as JS) that assets.ts reads lazily by id on first use.
    def block(k: str, data: bytes) -> str:
        if ENC == 'b91':
            return f'<script type="application/x-iv" data-e="91" data-n="{len(data)}" id="iv:{k}">{encode91(data)}</script>\n'
        return f'<script type="application/x-iv" id="iv:{k}">{b64(data, "webp" if k.startswith("img/") else "mp3")}</script>\n'
    blocks = {**{k: v for k, v in raw.items() if k not in index}, **packs}
    early = ''.join(block(k, v) for k, v in blocks.items() if CRITICAL.match(k))
    late = ''.join(block(k, v) for k, v in blocks.items() if not CRITICAL.match(k))
    # The app is a classic IIFE (the bundle has no import/export) so it runs while the parser is still
    # reading the large late blocks, instead of waiting for the whole document like a module would.
    flags = f'window.__IV_SINGLE=1;window.__IV_PACK={json.dumps(index, separators=(",", ":"))};'
    app = f'<script>{flags}</script>\n{early}<script>(function(){{"use strict";{js}}})();</script>\n'
    html = html.replace('</head>', f'<style>{css}</style>\n</head>', 1)
    # keep the original position of the module tag (after #stage); the boot-fail script follows it
    html = html.replace('</body>', f'{late}</body>', 1)
    html = html.replace('<script>\n  // If the game code fails', app + '<script>\n  // If the game code fails', 1)
    if app not in html:
        sys.exit('could not place the app script')
    if 'id="boot"' not in html or '__ivBoot' not in html:
        sys.exit('boot splash (index.html #boot + __ivBoot loader) missing from the build')

    os.makedirs(OUT_DIR, exist_ok=True)
    out = os.path.join(OUT_DIR, 'index.html')
    open(out, 'w', encoding='utf-8').write(html)
    size = os.path.getsize(out)
    uris = len(re.findall(r'data:(?:image/(?:webp|png)|audio|font)', html))
    if '--report' in sys.argv:
        total, count = collections.Counter(), collections.Counter()
        for k, v in raw.items():
            total[group(k)] += len(v)
            count[group(k)] += 1
        inflate = {'data': 4 / 3, 'b91': 16 / 13}[ENC]
        print(f'{"group":<16}{"files":>6}{"raw":>12}{"in page":>12}')
        for g, n in total.most_common():
            print(f'{g:<16}{count[g]:>6}{n:>12,}{round(n * inflate):>12,}')
        print(f'{"all assets":<16}{len(raw):>6}{sum(total.values()):>12,}{round(sum(total.values()) * inflate):>12,}')
        for g, n in code.items():
            print(f'{g:<16}{"":>18}{n:>12,}')
    print(f'{out}: {size / 1e6:.2f} MB ({ENC}), {len(raw)} inlined assets, {uris} data: URIs, limit {LIMIT / 1e6:.2f} MB, free {(LIMIT - size) / 1e6:.2f} MB')
    if uris > URI_WARN:
        print(f'warning: {uris} data: URIs; the host may refuse to review the page for viewers outside the organisation')
    if size > LIMIT:
        sys.exit('over the single-document limit')


if __name__ == '__main__':
    main()
