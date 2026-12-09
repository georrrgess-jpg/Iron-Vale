import { buildRig, Pose } from '../ui/rig';
const root = document.getElementById('root')!;
const params = new URLSearchParams(location.search);
const hero = params.get('hero') || 'garrick';
const skin = params.get('skin') || 'garrick_vanguard';
const weapons = (params.get('w') || 'gatekeeper,twin_fangs,cindermaul,dawnspike').split(',');
const poses: Pose[] = ['idle', 'battle', 'attack', 'guard', 'victory'];
for (const w of weapons) for (const p of poses) {
  const c = document.createElement('div'); c.className = 'cell'; c.textContent = `${w} ${p}`;
  const r = buildRig({ hero, skin, weapon: w, pose: p, height: 230 });
  c.appendChild(r); root.appendChild(c);
}
