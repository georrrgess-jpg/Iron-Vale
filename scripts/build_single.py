#!/usr/bin/env python3
"""Pack the Vite build in dist/ into one self-contained HTML file: dist-single/index.html.

Why: the Claude iOS app does not open artifacts published as many files, so this
inlines the JS, CSS, woff2 fonts, every image and every sound as data URIs.
A page published as one document is capped at 16 MiB, so the art and music are
recompressed for this build (the multi-file build keeps the originals).

Run after `npx vite build`:  python3 -I scripts/build_single.py
"""
import base64, glob, io, os, re, subprocess, sys, tempfile
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DIST = os.path.join(ROOT, 'dist')
OUT_DIR = os.path.join(ROOT, 'dist-single')
LIMIT = 16 * 1024 * 1024

BG_Q, SPRITE_Q, ALPHA_Q = 62, 72, 75     # WebP qualities
MUSIC_KBPS = 48                          # mono MP3 for music; SFX are kept as they are
MAX_PORTRAIT_W = 828                     # full-screen portrait art (bg_hall, bg_title, bg_map_c1): 2.1x a 390 px phone
# Art the title / first screens can touch before the page has finished parsing: emitted ahead of the app script.
CRITICAL = re.compile(r'img/(title_|logo$|bg_title$|bg_hall$|.*_idle$|wpn_)')


def b64(data: bytes, mime: str) -> str:
    return f'data:{mime};base64,' + base64.b64encode(data).decode('ascii')


def webp(path: str) -> bytes:
    name = os.path.basename(path)
    im = Image.open(path)
    if im.height > im.width and im.width > MAX_PORTRAIT_W:
        im = im.resize((MAX_PORTRAIT_W, round(im.height * MAX_PORTRAIT_W / im.width)), Image.LANCZOS)
    q = BG_Q if name.startswith(('bg_', 'title_')) else SPRITE_Q
    buf = io.BytesIO()
    im.save(buf, 'WEBP', quality=q, method=6, alpha_quality=ALPHA_Q)
    orig = open(path, 'rb').read()
    return buf.getvalue() if (buf.tell() < len(orig) or im.width != Image.open(path).width) else orig


def music(path: str) -> bytes:
    with tempfile.TemporaryDirectory() as td:
        out = os.path.join(td, 'm.mp3')
        subprocess.run(['ffmpeg', '-loglevel', 'error', '-y', '-i', path, '-ac', '1',
                        '-b:a', f'{MUSIC_KBPS}k', '-map_metadata', '-1', out], check=True)
        data = open(out, 'rb').read()
    orig = open(path, 'rb').read()
    return data if len(data) < len(orig) else orig


def main() -> None:
    html = open(os.path.join(DIST, 'index.html'), encoding='utf-8').read()
    assets: dict[str, str] = {}

    for p in sorted(glob.glob(os.path.join(DIST, 'assets/img/*.webp'))):
        assets['img/' + os.path.basename(p)[:-5]] = b64(webp(p), 'image/webp')
    for p in sorted(glob.glob(os.path.join(DIST, 'assets/audio/*.mp3'))):
        assets['audio/' + os.path.basename(p)[:-4]] = b64(music(p), 'audio/mpeg')
    for p in sorted(glob.glob(os.path.join(DIST, 'assets/audio/sfx/*.mp3'))):
        assets['audio/sfx/' + os.path.basename(p)[:-4]] = b64(open(p, 'rb').read(), 'audio/mpeg')
    for p in sorted(glob.glob(os.path.join(DIST, 'assets/audio/vo/*.mp3'))):
        assets['audio/vo/' + os.path.basename(p)[:-4]] = b64(open(p, 'rb').read(), 'audio/mpeg')

    # CSS: inline the woff2 fonts and drop the .woff fallbacks (every target browser reads woff2).
    css_href = re.search(r'<link rel="stylesheet"[^>]*href="\./(assets/[^"]+\.css)">', html)
    css = open(os.path.join(DIST, css_href.group(1)), encoding='utf-8').read()
    css = re.sub(r',\s*url\(\./[^)]+\.woff\)\s*format\("woff"\)', '', css)

    def font(m: re.Match) -> str:
        data = open(os.path.join(DIST, 'assets', m.group(1)), 'rb').read()
        return 'url(' + b64(data, 'font/woff2') + ')'
    css = re.sub(r'url\(\./([^)]+\.woff2)\)', font, css)
    if re.search(r'url\(\./', css):
        sys.exit('unresolved url() left in CSS')

    js_src = re.search(r'<script type="module" crossorigin src="\./(assets/[^"]+\.js)"></script>', html)
    js = open(os.path.join(DIST, js_src.group(1)), encoding='utf-8').read()
    js = js.replace('</script', '<\\/script')

    icon = b64(open(os.path.join(DIST, 'icon-192.png'), 'rb').read(), 'image/png')
    html = re.sub(r'<link rel="icon"[^>]*>', f'<link rel="icon" href="{icon}">', html)
    html = re.sub(r'\s*<link rel="apple-touch-icon"[^>]*>', '', html)
    html = re.sub(r'\s*<link rel="manifest"[^>]*>', '', html)
    html = html.replace(css_href.group(0), '')
    html = html.replace(js_src.group(0), '')

    # Assets live in inert data blocks (never parsed as JS) that assets.ts reads lazily by id on first use.
    def block(k: str, v: str) -> str:
        return f'<script type="application/x-iv" id="iv:{k}">{v}</script>\n'
    early = ''.join(block(k, v) for k, v in assets.items() if CRITICAL.match(k))
    late = ''.join(block(k, v) for k, v in assets.items() if not CRITICAL.match(k))
    # The app is a classic IIFE (the bundle has no import/export) so it runs while the parser is still
    # reading the large late blocks, instead of waiting for the whole 15 MB document like a module would.
    app = f'<script>window.__IV_SINGLE=1;</script>\n{early}<script>(function(){{"use strict";{js}}})();</script>\n'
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
    print(f'{out}: {size / 1e6:.2f} MB, {len(assets)} inlined assets, limit {LIMIT / 1e6:.2f} MB')
    if size > LIMIT:
        sys.exit('over the single-document limit')


if __name__ == '__main__':
    main()
