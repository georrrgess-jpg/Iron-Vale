/** DEV contact sheet (scripts/rig_sheet.cjs): one row per weapon, one column per pose, with grip overlays. */
import { buildRig, resolvePose } from '../ui/rig';
import type { Pose } from '../ui/rig_data';
import { WEAPONS } from '../core/content/items';

const q = new URLSearchParams(location.search);
const hero = q.get('hero') || 'garrick';
const skin = q.get('skin') || `${hero}_vanguard`;
const family = q.get('family') || '';
const ids = (q.get('w') || '').split(',').filter(Boolean);
const flip = q.get('flip') === '1';
const debug = q.get('debug') !== '0';
const H = Number(q.get('h') || 360);
const poses = (q.get('poses') || 'idle,battle,attack,guard,victory').split(',') as Pose[];
const weapons = WEAPONS.filter((w) => (ids.length ? ids.includes(w.id) : !family || w.family === family));
// only columns that draw a distinct sprite (others fall back to battle/idle) unless forced
const cols = q.get('all') === '1' ? poses : poses.filter((p, i) => resolvePose(hero, skin, p) === p || i === 0 || p === 'guard');
const root = document.getElementById('root')!;
const CW = Math.round(H * 1.45), CH = Math.round(H * 1.6);
root.style.gridTemplateColumns = `repeat(${cols.length}, ${CW}px)`;
for (const w of weapons) for (const p of cols) {
  const c = document.createElement('div'); c.className = 'cell'; c.style.width = `${CW}px`; c.style.height = `${CH}px`;
  const lab = document.createElement('b'); lab.textContent = `${w.id} / ${p}${resolvePose(hero, skin, p) !== p ? ' (sprite ' + resolvePose(hero, skin, p) + ')' : ''}`; c.appendChild(lab);
  const r = buildRig({ hero, skin, weapon: w.id, pose: p, height: H, flip, debug });
  r.style.left = `${(CW - parseFloat(r.style.width)) * 0.3}px`; r.style.bottom = `${CH * 0.02}px`;
  c.appendChild(r); root.appendChild(c);
}
document.title = 'ready';
(window as unknown as { __ready: boolean }).__ready = true;
