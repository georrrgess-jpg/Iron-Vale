"""Build docs/asset_manifest.md from art/jobs.tsv, art/prompts.json, art/processed.json and src/ui/rig.ts.

Run: python3 scripts/build_manifest.py
"""
import json, os, re

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
P = lambda *a: os.path.join(ROOT, *a)

jobs = [l.split('\t') for l in open(P('art', 'jobs.tsv')).read().splitlines() if l.strip()]
job_of = {}
for name, jid in jobs:
    job_of[name] = jid  # last generation wins (re-rolls overwrite)
prompts = json.load(open(P('art', 'prompts.json')))
processed = json.load(open(P('art', 'processed.json')))
rig = open(P('src', 'ui', 'rig.ts')).read()

# Attachment points: weapon grips and hero hand anchors from rig.ts
grips = {m.group(1): f"grip ({m.group(2)}, {m.group(3)}), length {m.group(4)}× hero height"
         for m in re.finditer(r"key: '(wpn_[a-z_]+)', gx: ([\d.]+), gy: ([\d.]+), len: ([\d.]+)", rig)}
hands = {}
for hero_m in re.finditer(r"\n  (\w+): \{(.*?)\n  \},|\n  (\w+): \{ \.\.\.idleOnly\(([^)]*)\)(.*?)\},\n", rig, re.S):
    pass
for m in re.finditer(r"(\w+): \{ aspect: [^,]+, figH: [\d.]+, ax: ([\d.]+), ay: ([\d.]+)", rig):
    hands.setdefault(m.group(1), (m.group(2), m.group(3)))

def category(k):
    for pre, cat in [('title_', 'Title layer'), ('fx_', 'Combat VFX'), ('bg_', 'Background'), ('enemy_', 'Enemy'), ('wpn_', 'Weapon'), ('chest', 'Chest'), ('trophy', 'Trophy'), ('logo', 'Logo'), ('app_icon', 'App icon')]:
        if k.startswith(pre): return cat
    return 'Hero'

def purpose(k):
    if k.startswith('bg_battle_c'): return f"Battle arena backdrop, chapter {k[11:]}"
    if k.startswith('bg_map_c'): return f"Campaign map, chapter {k[8:]} (path matches node layout of chapter 1)"
    if k == 'bg_title': return 'Title / startup backdrop'
    if k == 'bg_hall': return 'Home and Heroes stage'
    if k.startswith('enemy_'): return 'Enemy combat sprite'
    if k.startswith('wpn_'): return 'Weapon icon, reveal art and in-hand rig sprite'
    if k.startswith('chest_'): return 'Victory chest (' + k[6:] + ')'
    if k.startswith('trophy'): return 'Boss trophy'
    if k.startswith('title_'): return 'Startup parallax layer (' + k[6:] + ')'
    if k.startswith('fx_'): return 'Combat impact/trail sprite (' + k[3:].replace('_', ' ') + ')'
    if k == 'logo': return 'Ironvale wordmark'
    if k == 'app_icon': return 'App / home-screen icon'
    parts = k.split('_')
    return f"{parts[0].title()} body sprite, {parts[-1]} pose" + (f", {' '.join(parts[1:-1]).title()} skin" if len(parts) > 2 else '')

def pivot(k):
    if k in grips: return grips[k]
    if k.startswith('enemy_'): return 'bottom-centre (feet)'
    if k.startswith('bg_'): return 'cover-fit, centre'
    parts = k.split('_')
    if category(k) == 'Hero':
        return 'bottom-centre (feet); hand anchors in src/ui/rig.ts POSES'
    return 'centre'

rows = []
for k in sorted(processed):
    d = processed[k]
    ALIAS = {'enemy_c1_bell_tyrant': 'boss_bell_tyrant', 'enemy_c1_bell_tyrant_p2': 'boss_bell_tyrant_p2', 'enemy_c1_ward_cultist': 'enemy_c1_cultist',
             'enemy_c1_iron_sentry': 'enemy_c1_sentry', 'wpn_twin_main': 'wpn_twin_fangs', 'wpn_twin_off': 'wpn_twin_fangs', 'wpn_twin_fangs_pair': 'wpn_twin_fangs'}
    jid = job_of.get(k) or job_of.get(ALIAS.get(k, ''))
    pr = prompts.get(jid or '', {})
    text = ('(split from the pair sprite) ' if k in ('wpn_twin_main', 'wpn_twin_off') else '') + (pr.get('prompt') or 'Derived from another generation').replace('|', '/').replace('\n', ' ')
    refs = ', '.join(r[:8] for r in pr.get('refs') or []) or '—'
    rows.append(f"| `{k}` | {category(k)} | {purpose(k)} | {d['w']}×{d['h']} | {'yes' if d.get('alpha') else 'no'} | {pivot(k)} | Higgsfield `{pr.get('model') or 'gpt_image_2_6'}` job `{jid or '—'}` (refs {refs}) | {text} |")

audio_meta = json.load(open(P('art', 'audio_meta.json')))
sfx_meta = json.load(open(P('art', 'sfx_meta.json')))
CUE_USE = {'mus_title': 'Title screen loop', 'mus_home': 'Home / hub / menus loop', 'mus_battle_plan': 'Battle loop (standard encounters)',
           'mus_battle_action': 'Battle loop (elite and final encounters)', 'mus_boss': 'Boss loop, phase one', 'mus_boss_p2': 'Boss loop, phase two',
           'mus_logo': 'Startup logo stinger', 'mus_victory': 'Victory stinger', 'mus_discovery': 'Rare/epic discovery stinger', 'mus_defeat': 'Defeat stinger'}
def jid_prompt(name):
    jid = job_of.get(name, '')
    pr = prompts.get(jid, {}) if jid in prompts else next((v for k, v in prompts.items() if jid and k.startswith(jid)), {})
    return jid, (pr.get('prompt') or '').replace('|', '/').replace('\n', ' ')
audio = []
for k in sorted(audio_meta):
    m = audio_meta[k]; jid, pr = jid_prompt(k)
    loop = f"loop {m['loopStart']:.3f}–{m['loopEnd']:.3f} s" if m.get('loop') else 'one-shot'
    audio.append(f"| `{k}.mp3` | {CUE_USE.get(k, '')} | {m['duration']:.1f} s, {loop}, {m.get('bpm', 0):.0f} BPM | {m['outLUFS']} LUFS / {m['outPeak']} dBTP | Higgsfield `elevenlabs_music_v2_5` job `{jid[:8] or '—'}` | {pr} |")
sfx_rows = []
for k in sorted(sfx_meta):
    m = sfx_meta[k]; jid, pr = jid_prompt(k)
    sfx_rows.append(f"| `sfx/{k}.mp3` | {m.get('group', '')} | {m.get('dur', m.get('duration', 0))} s | {m.get('gainDb', '')} dB | Higgsfield `mirelo_text_to_audio` job `{jid[:8] or '—'}` | {pr} |")

out = f"""# Ironvale asset manifest

Generated by `python3 scripts/build_manifest.py` from `art/jobs.tsv` (asset → generation job), `art/prompts.json`
(job → prompt, model, references), `art/processed.json` (output dimensions) and `src/ui/rig.ts` (attachment points).

* **Source / licence:** every image was generated for this project with Higgsfield (`gpt_image_2_6`, high quality) using the
  account of the project owner; music with Higgsfield's ElevenLabs music model. No third-party stock or fan art is used.
  Usage rights follow the Higgsfield plan terms of the generating account.
* **Pipeline:** raw PNGs in `art/raw/` (git-ignored) → `scripts/process_art.py` (trim, max-size, WebP q≈86) → `public/assets/img/*.webp`.
* **Reference images:** `503663b4` (enemy/battle style sheet), `41b43fe7` (Garrick hero reference), `b1d48280` (weapon sheet),
  `b21bf099` (chest), `0c57052a` (Bell Tyrant); prior jobs (e.g. `2ad0b04a` chapter-1 map, `2c1cb02a` chapter-1 battle) are
  reused as references to keep later chapters consistent.
* **Coordinates:** pivots/grips are fractions of the sprite box (x right, y down). Weapon sprites are drawn vertically with the
  business end up; `len` is weapon length relative to the hero's standing height. Hero hand anchors per pose live in
  `POSES` in `src/ui/rig.ts`.
* **Music** masters: `scripts/master_audio.py` (loudness to target LUFS, true peak ≤ −1.5 dBTP, beat-aligned loop with
  equal-power seam and 0.5 s pre/post roll). **SFX**: `scripts/master_sfx.py` (onset isolation, fades, per-group peak).
  Five generated SFX (pick, ui press, reel tick, guard, cue) and two (windup, phase) were rejected on inspection as
  near-silent or noisy; those events keep procedural Web Audio voices in `src/game/audio.ts`.

## Images ({len(rows)})

| ID | Type | Purpose | Size (px) | Alpha | Pivot / attachment | Source | Generation prompt |
| --- | --- | --- | --- | --- | --- | --- | --- |
""" + "\n".join(rows) + f"""

## Music cues ({len(audio)})

| File | Use | Length / loop | Level | Source | Prompt |
| --- | --- | --- | --- | --- | --- |
""" + "\n".join(audio) + f"""

## Sound effects ({len(sfx_rows)})

| File | Mix group | Length | Gain applied | Source | Prompt |
| --- | --- | --- | --- | --- | --- |
""" + "\n".join(sfx_rows) + "\n"
open(P('docs', 'asset_manifest.md'), 'w').write(out)
print('rows', len(rows))
