#!/usr/bin/env node
/*
 * Ironvale layout audit: automated bounds checks over the real running build.
 *
 * Usage (dev server must be running):
 *   node scripts/layout_audit.cjs [--url http://127.0.0.1:5173/] [--out DIR] [--vp 390x844,320x568]
 *                                 [--only home,collection] [--no-shots] [--json FILE] [--text 125]
 *   --text N   sets the root font size to N% (increased text size; the menu type roles are rem-based)
 *
 * For every viewport (320x568, 360x740, 390x844, 430x932) it drives the game through a fresh save and a
 * stress save (long names, 99999 tokens, every item owned, NEW badges, chests, locked cards) and checks:
 *   small-target       control shorter than 48 px (or narrower than 44 px)
 *   unreachable        control that no scroll position brings fully on screen and uncovered
 *   overflow           text or control past the left/right edge of the game viewport
 *   offscreen          text past the top/bottom edge with no scroll container to reach it
 *   clipped-text       text cut off by a non-scrolling overflow ancestor
 *   text-overlap       glyph boxes of two different text runs overlap
 *   text-over-control  text that does not belong to a control overlaps it
 *   control-overlap    two unrelated controls overlap
 *   list-end-covered   the last item of a scroll list is covered at maximum scroll (fixed nav, drawers)
 *   text-overflow      a control's own label spills outside the control
 *   truncated          (warning) text shortened with an ellipsis
 * Safe areas are simulated on notched sizes by overriding --safe-t / --safe-b.
 * Intentional layering is permitted only through the ALLOW list below, each entry with a reason.
 * Screenshots of every state go to OUT/<vp>/<state>.png for manual inspection.
 * Exit code 1 when any unallowed error is found.
 */
const { chromium } = require('playwright');
const fs = require('fs');
const path = require('path');
const os = require('os');

const args = process.argv.slice(2);
const arg = (name, def) => { const i = args.indexOf('--' + name); return i >= 0 ? args[i + 1] : def; };
const flag = (name) => args.includes('--' + name);
const BASE = arg('url', 'http://127.0.0.1:5173/');
const OUT = arg('out', path.join(os.tmpdir(), 'ironvale-layout-audit'));
const SHOTS = !flag('no-shots');
const ONLY = arg('only', '') ? arg('only', '').split(',') : null;
const TEXT = Number(arg('text', '100'));
const ALL_VP = [
  { w: 320, h: 568, safe: null },
  { w: 360, h: 740, safe: { t: 24, b: 0 } },
  { w: 390, h: 844, safe: { t: 47, b: 34 } },
  { w: 430, h: 932, safe: { t: 59, b: 34 } },
];
const VPS = arg('vp', '') ? ALL_VP.filter((v) => arg('vp').split(',').includes(`${v.w}x${v.h}`)) : ALL_VP;

/**
 * Explicit allowlist. `sel` is matched with Element.closest() against either element of a finding.
 * Keep each entry narrow and give the reason it is intentional.
 */
const ALLOW = [
  { kind: '*', sel: '.toast', reason: 'transient status toast floats above content by design' },
  { kind: '*', sel: '.ik-toast', reason: 'transient reward toast (ui/itemkit.ts) floats above content by design and never takes taps (pointer-events: none)' },
  { kind: '*', sel: '.ft-toast', reason: 'feat-complete toast: transient, non-blocking, auto-dismisses after 2.6 s (tap opens Feats)' },
  { kind: 'small-target', sel: '.toggle', reason: 'switch hit area is extended to 48 px by its ::before box' },
  { kind: 'clipped-text', sel: '.title-screen .logo-wrap', reason: 'logo crest art' },
  { kind: '*', sel: '.ar-scroll, .ar-dock, .ar-tabs, .ar-stage, .ar-runes, .ar-head', when: '.armory-screen.sheet-open', reason: 'Armory detail sheet is open: the inert screen behind it is covered by design until the sheet closes (one tap)' },
  { kind: 'control-overlap', sel: '.ar-card', reason: 'card selection hint and badges sit on the card they belong to' },
  { kind: '*', sel: '.jn, .jn *', reason: 'the campaign map scrolls under its header, mode keys and dock: a stop at the edge of the window is part of the road, one swipe away' },
  { kind: 'text-overlap', sel: '.mb-slot > b', reason: 'hero and weapon names are line-clamped to 2 lines with their own overflow hidden: the clamped-away line is never painted, but its glyph box is still measured' },
  { kind: '*', sel: '.lnd-card:not(.on), .lnd-card:not(.on) *', reason: 'gallery of the lands: the neighbouring cards peek in from the sides on purpose' },
];

const STATES = {
  fresh: [
    'title', 'home', 'campaign-c1', 'campaign-locked', 'collection', 'collection-locked', 'collection-catalog', 'armory-top', 'armory-filtered', 'armory-detail', 'armory-skins', 'armory-crests', 'armory-sort', 'armory-detail-locked',
    'heroes', 'heroes-locked', 'heroes-ladder', 'heroes-pushed', 'skins', 'skins-tryon', 'preview', 'settings', 'settings-progress', 'save-code', 'save-import', 'save-reset', 'save-note', 'pause', 'armory', 'journal-tab', 'journal-crests', 'journal-guide', 'damage-sheet', 'damage-sheet-guard', 'damage-guide', 'mastery', 'mastery-ladder', 'level-top', 'level-guide',
    'title-intro', 'feats-top',
    'league-locked', 'armory-power', 'armory-collection', 'forge-intro',
    'lands', 'story-open', 'journal-story',
  ],
  stress: [
    'title', 'home', 'campaign-c1', 'campaign-c5', 'campaign-c10', 'collection', 'collection-filter', 'collection-detail', 'armory-top', 'armory-filtered', 'armory-detail', 'armory-skins', 'armory-crests', 'armory-sort', 'armory-detail-locked',
    'collection-catalog', 'heroes', 'heroes-ladder', 'heroes-pushed', 'skins', 'skins-locked', 'skins-tryon', 'preview-boss', 'settings', 'settings-progress', 'save-code', 'pause', 'journal', 'victory',
    'armory', 'journal-tab', 'journal-contracts', 'journal-crests', 'challenges', 'challenges-end', 'mastery', 'mastery-ladder', 'mastery-rankup', 'victory-mastery', 'victory-xp', 'victory-next', 'home-goals', 'today-sheet', 'rewards-hub', 'home-claim', 'unlock-road', 'victory-details', 'campaign-rewards', 'levelup', 'levelup-band', 'defeat-xp', 'level-top', 'level-mid', 'level-guide', 'level-max', 'level-end',
    'title-resume', 'feats-top', 'feats-claimable', 'feats-detail', 'feat-toast',
    'victory-loot', 'reward-toast', 'chest-odds', 'buy-confirm',
    'climb-hub', 'climb-map', 'climb-draft', 'climb-end',
    'lands', 'story-boss', 'story-join', 'land-freed', 'journal-story',
    'armory-power', 'armory-collection', 'forge', 'forge-end', 'forge-cast',
    'league-hub', 'league-hub-end', 'league-standings', 'league-result', 'league-season',
  ],
};
/** Screens owned by other workstreams: findings are reported for their owners, not fixed here. */
const OWNER = { pause: 'combat', victory: 'rewards', 'damage-sheet': 'damage', 'damage-sheet-guard': 'damage', 'damage-guide': 'damage', 'journal-guide': 'damage' };

// ------------------------------------------------------------------ in-page audit
function pageAudit(allow) {
  const app = document.getElementById('app');
  const vp = app.getBoundingClientRect();
  const W = Math.min(vp.right, innerWidth), H = Math.min(vp.bottom, innerHeight);
  const view = { left: Math.max(0, vp.left), top: Math.max(0, vp.top), right: W, bottom: H };
  const modal = app.querySelector(':scope > .modal-back, :scope > .lvu');
  const screens = [...app.querySelectorAll(':scope > .screen')].filter((s) => s.style.display !== 'none' && !s.classList.contains('screen-exit'));
  const scope = modal || screens[screens.length - 1] || app;
  // The shared bottom bar lives beside the screens: it is audited with the visible screen (not under a modal).
  const nav = !modal ? app.querySelector(':scope > .navbar:not(.hidden)') : null;
  const scopes = [scope, nav].filter(Boolean);
  const qsa = (sel) => scopes.flatMap((sc) => [...sc.querySelectorAll(sel)]);

  const desc = (el) => {
    if (!el) return '(none)';
    let s = el.tagName.toLowerCase();
    if (el.classList.length) s += '.' + [...el.classList].slice(0, 3).join('.');
    const t = (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 32);
    return t ? `${s} "${t}"` : s;
  };
  const allowed = (kind, a, b) => allow.find((r) => (r.kind === '*' || r.kind === kind) && (!r.when || document.querySelector(r.when)) && [a, b].some((e) => e && e.closest && e.closest(r.sel)));
  const findings = [];
  const seen = new Set();
  const add = (kind, a, b, detail, sev = 'error') => {
    const key = kind + '|' + desc(a) + '|' + desc(b);
    if (seen.has(key)) return;
    seen.add(key);
    const al = allowed(kind, a, b);
    findings.push({ kind, sev: al ? (al.note ? 'note' : 'allowed') : sev, a: desc(a), b: b ? desc(b) : undefined, detail, allow: al ? al.reason : undefined });
  };
  const visible = (el) => el.checkVisibility ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : !!el.offsetParent;
  const inter = (a, b) => ({ w: Math.min(a.right, b.right) - Math.max(a.left, b.left), h: Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) });
  const scrollers = (el, axis) => {
    const out = [];
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const cs = getComputedStyle(p);
      const ov = axis === 'y' ? cs.overflowY : cs.overflowX;
      const can = axis === 'y' ? p.scrollHeight > p.clientHeight + 1 : p.scrollWidth > p.clientWidth + 1;
      if ((ov === 'auto' || ov === 'scroll') && can) out.push(p);
    }
    return out;
  };
  const hitOk = (el, x, y) => {
    if (x < view.left || x > view.right - 1 || y < view.top || y > view.bottom - 1) return false;
    const hit = document.elementFromPoint(x, y);
    return !!hit && (el === hit || el.contains(hit) || hit.contains(el) && hit !== app && !hit.classList.contains('screen'));
  };
  const coverAt = (el) => { const r = el.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); };
  /** True when `top`'s own layer (its ancestor just below the common ancestor with `other`) is opaque
   *  and is the one hit at the overlap: a drawer or panel intentionally drawn over a list. */
  const layered = (top, other, o) => {
    const cx = o.x, cy = o.y;
    const hit = document.elementFromPoint(cx, cy);
    for (const [x, y] of [[top, other], [other, top]]) {
      let root = x; while (root.parentElement && !root.parentElement.contains(y)) root = root.parentElement;
      if (!hit || !root.contains(hit)) continue;
      const cs = getComputedStyle(root);
      const m = /rgba?\(([^)]+)\)/.exec(cs.backgroundColor); const alpha = m ? (m[1].split(',')[3] ?? 1) * 1 : 0;
      if (cs.backgroundImage !== 'none' || alpha > 0.5) return true;
    }
    return false;
  };
  const ov = (a, b) => { const w = Math.min(a.right, b.right) - Math.max(a.left, b.left), h = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
    return { w, h, x: Math.max(a.left, b.left) + w / 2, y: Math.max(a.top, b.top) + h / 2 }; };
  const inView = (r) => r.left >= view.left - 1 && r.right <= view.right + 1 && r.top >= view.top - 1 && r.bottom <= view.bottom + 1;

  // ---- controls
  const CTRL = 'button, a[href], input, select, textarea, [role=button], [role=switch], [role=tab]';
  const controls = qsa(CTRL).filter((c) => visible(c) && c.getBoundingClientRect().width > 0);
  for (const c of controls) {
    const r = c.getBoundingClientRect();
    if (r.height < 47.5 || r.width < 43.5) add('small-target', c, null, `${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  const reachable = (c) => {
    const sy = scrollers(c, 'y'), sx = scrollers(c, 'x');
    const all = [...sy, ...sx];
    const saved = all.map((s) => [s.scrollLeft, s.scrollTop]);
    const ok = () => { const r = c.getBoundingClientRect(); if (!inView(r)) return false;
      for (const s of all) { const sr = s.getBoundingClientRect(); if (r.top < sr.top - 1 || r.bottom > sr.bottom + 1 || r.left < sr.left - 1 || r.right > sr.right + 1) return false; }
      return hitOk(c, r.left + r.width / 2, r.top + r.height / 2); };
    let good = ok();
    // Only real scroll containers are moved (scrollIntoView would also shift overflow:hidden screens).
    const place = (sc, axis, f) => {
      if (!sc) return;
      const r = c.getBoundingClientRect(), sr = sc.getBoundingClientRect();
      if (axis === 'y') { const off = r.top - sr.top + sc.scrollTop; sc.scrollTop = off - (sc.clientHeight - r.height) * f; }
      else { const off = r.left - sr.left + sc.scrollLeft; sc.scrollLeft = off - (sc.clientWidth - r.width) * f; }
    };
    // The Armory stage folds in its scroll listener, which has not run yet inside this synchronous probe: fold it the same way.
    const arm = c.closest('.armory-screen'), wasFolded = !!arm && arm.classList.contains('ar-folded');
    const fold = () => { if (arm && sy[0] && sy[0].classList.contains('ar-scroll')) arm.classList.toggle('ar-folded', sy[0].scrollTop > 40); };
    const fr = Array.from({ length: 21 }, (_, i) => i / 20);
    for (const fx of sx[0] ? [0.5, 0, 1] : [null]) {
      for (const fy of sy[0] ? fr : [null]) {
        if (good) break;
        if (fx !== null) place(sx[0], 'x', fx);
        if (fy !== null) { place(sy[0], 'y', fy); fold(); place(sy[0], 'y', fy); }
        good = ok();
      }
    }
    const cover = good ? null : coverAt(c);
    if (arm) arm.classList.toggle('ar-folded', wasFolded);
    all.forEach((s, i) => { s.scrollLeft = saved[i][0]; s.scrollTop = saved[i][1]; });
    return { good, cover };
  };
  for (const c of controls) {
    // Disabled controls (pointer-events:none or [disabled]) are not tap targets.
    if (c.disabled || getComputedStyle(c).pointerEvents === 'none') continue;
    const { good, cover } = reachable(c);
    if (!good) add('unreachable', c, cover && cover !== c && !c.contains(cover) ? cover : null, 'no scroll position shows it uncovered');
  }

  // ---- text runs
  /** The part of a glyph box left visible by its scroll / overflow ancestors (null when fully clipped).
   *  Overlap checks use it: text scrolled out of a list's box cannot collide with anything drawn outside it. */
  const clipToAncestors = (owner, r) => {
    let l = r.left, t = r.top, rt = r.right, b = r.bottom;
    for (let p = owner.parentElement; p && p !== app.parentElement; p = p.parentElement) {
      const cs = getComputedStyle(p);
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue;
      const pr = p.getBoundingClientRect();
      const cl = pr.left + p.clientLeft, ct = pr.top + p.clientTop;
      if (cs.overflowX !== 'visible') { l = Math.max(l, cl); rt = Math.min(rt, cl + p.clientWidth); }
      if (cs.overflowY !== 'visible') { t = Math.max(t, ct); b = Math.min(b, ct + p.clientHeight); }
    }
    return rt - l > 1 && b - t > 1 ? DOMRect.fromRect({ x: l, y: t, width: rt - l, height: b - t }) : null;
  };
  const texts = [];
  const range = document.createRange();
  for (const root of scopes) for (let walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT), n = walker.nextNode(); n; n = walker.nextNode()) {
    if (!n.nodeValue.trim()) continue;
    const owner = n.parentElement;
    if (!owner || !visible(owner)) continue;
    if (owner.closest('svg, style, script, .sr')) continue;
    range.selectNodeContents(n);
    // Text its own element deliberately clips (ellipsis) is measured inside that element's box.
    const ocs = getComputedStyle(owner);
    const ob = owner.getBoundingClientRect();
    const own = ocs.overflowX !== 'visible' && ocs.textOverflow === 'ellipsis';
    for (const r0 of range.getClientRects()) {
      const r = own ? DOMRect.fromRect({ x: Math.max(r0.left, ob.left), y: r0.top, width: Math.min(r0.right, ob.right) - Math.max(r0.left, ob.left), height: r0.height }) : r0;
      if (r.width > 1 && r.height > 1) texts.push({ owner, r, vr: clipToAncestors(owner, r), text: n.nodeValue.trim().slice(0, 24) });
    }
  }
  for (const t of texts) {
    const { owner, r } = t;
    const sx = scrollers(owner, 'x'), sy = scrollers(owner, 'y');
    if ((r.left < view.left - 1 || r.right > view.right + 1) && !sx.length) add('overflow', owner, null, `x ${Math.round(r.left)}..${Math.round(r.right)}`);
    if ((r.top < view.top - 1 || r.bottom > view.bottom + 1) && !sy.length) add('offscreen', owner, null, `y ${Math.round(r.top)}..${Math.round(r.bottom)}`);
    // Once a scroll container is crossed on an axis, content beyond it on that axis is reachable by scrolling.
    let scrolledX = false, scrolledY = false;
    for (let p = owner.parentElement; p && p !== app.parentElement; p = p.parentElement) {
      const cs = getComputedStyle(p);
      const pr = p.getBoundingClientRect();
      const cl = { left: pr.left + p.clientLeft, top: pr.top + p.clientTop }; cl.right = cl.left + p.clientWidth; cl.bottom = cl.top + p.clientHeight;
      const scrX = cs.overflowX === 'auto' || cs.overflowX === 'scroll', scrY = cs.overflowY === 'auto' || cs.overflowY === 'scroll';
      const clipX = !scrolledX && cs.overflowX !== 'visible' && !scrX;
      const clipY = !scrolledY && cs.overflowY !== 'visible' && !scrY;
      if (scrX) scrolledX = true;
      if (scrY) scrolledY = true;
      if (clipX && (r.left < cl.left - 1.5 || r.right > cl.right + 1.5)) { add('clipped-text', owner, p, `x by ${Math.round(Math.max(cl.left - r.left, r.right - cl.right))}px`); break; }
      if (clipY && (r.top < cl.top - 3 || r.bottom > cl.bottom + 3)) { add('clipped-text', owner, p, `y by ${Math.round(Math.max(cl.top - r.top, r.bottom - cl.bottom))}px`); break; }
      if (cs.clipPath && cs.clipPath !== 'none') {
        // Shaped plaques (ribbons) cut their corners: text must stay inside the padded content box.
        const pl = parseFloat(cs.paddingLeft) * 0.6, prr = parseFloat(cs.paddingRight) * 0.6;
        if (r.left < cl.left + pl - 1 || r.right > cl.right - prr + 1) { add('clipped-text', owner, p, 'past clip-path plaque edge'); break; }
      }
    }
    const ctl = owner.closest(CTRL);
    let clippedInside = false;
    for (let q = owner; ctl && q && q !== ctl; q = q.parentElement) if (getComputedStyle(q).overflowX !== 'visible') clippedInside = true;
    if (ctl && scopes.some((sc) => sc.contains(ctl)) && !clippedInside) {
      const cr = ctl.getBoundingClientRect();
      if (r.left < cr.left - 1 || r.right > cr.right + 1 || r.top < cr.top - 2 || r.bottom > cr.bottom + 2) add('text-overflow', owner, ctl, 'label spills out of its control');
    }
    const cs = getComputedStyle(owner);
    if (cs.textOverflow === 'ellipsis' && owner.scrollWidth > owner.clientWidth + 1) add('truncated', owner, null, 'ellipsis', 'warn');
    if (cs.webkitLineClamp && cs.webkitLineClamp !== 'none' && owner.scrollHeight > owner.clientHeight + 2) add('truncated', owner, null, 'line clamp', 'warn');
  }
  // visible = its centre is not hidden under another layer
  const tv = texts.filter((t) => t.vr && hitOk(t.owner, t.vr.left + t.vr.width / 2, t.vr.top + t.vr.height / 2));
  for (let i = 0; i < tv.length; i++) {
    for (let j = i + 1; j < tv.length; j++) {
      const a = tv[i], b = tv[j];
      if (a.owner === b.owner) continue;
      const o = inter(a.vr, b.vr);
      if (o.w > 3 && o.h > 0.38 * Math.min(a.r.height, b.r.height)) add('text-overlap', a.owner, b.owner, `"${a.text}" / "${b.text}" ${Math.round(o.w)}x${Math.round(o.h)}`);
    }
  }
  const cv = controls.filter((c) => { const r = c.getBoundingClientRect(); return hitOk(c, r.left + r.width / 2, r.top + r.height / 2); });
  for (const t of tv) {
    for (const c of cv) {
      if (c.contains(t.owner) || t.owner.contains(c)) continue;
      const cr = clipToAncestors(c, c.getBoundingClientRect()); if (!cr) continue;
      const o = ov(t.vr, cr);
      if (o.w > 4 && o.h > 4 && !layered(t.owner, c, o)) add('text-over-control', t.owner, c, `"${t.text}" ${Math.round(o.w)}x${Math.round(o.h)}`);
    }
  }
  for (let i = 0; i < cv.length; i++) {
    for (let j = i + 1; j < cv.length; j++) {
      const a = cv[i], b = cv[j];
      if (a.contains(b) || b.contains(a)) continue;
      const ar = clipToAncestors(a, a.getBoundingClientRect()), br = clipToAncestors(b, b.getBoundingClientRect());
      if (!ar || !br) continue;
      const o = ov(ar, br);
      if (o.w > 4 && o.h > 4 && !layered(a, b, o)) add('control-overlap', a, b, `${Math.round(o.w)}x${Math.round(o.h)}`);
    }
  }
  // ---- last list item at max scroll
  const lists = qsa('*').filter((e) => { const cs = getComputedStyle(e); return (cs.overflowY === 'auto' || cs.overflowY === 'scroll') && e.scrollHeight > e.clientHeight + 1 && visible(e); });
  for (const s of lists) {
    const before = s.scrollTop;
    s.scrollTop = s.scrollHeight;
    const inner = texts.filter((t) => s.contains(t.owner)).map((t) => ({ ...t, r: t.owner.getBoundingClientRect() }));
    const maxB = Math.max(...inner.map((t) => t.r.bottom));
    for (const t of inner.filter((x) => x.r.bottom >= maxB - 4)) {
      const rr = (() => { range.selectNodeContents(t.owner); return range.getBoundingClientRect(); })();
      if (!hitOk(t.owner, rr.left + rr.width / 2, rr.top + rr.height / 2)) add('list-end-covered', t.owner, coverAt(t.owner), 'at max scroll');
    }
    s.scrollTop = before;
  }
  return { findings, scope: desc(scope) };
}

// ------------------------------------------------------------------ driving the game
async function settle(page, ms = 250) {
  await page.waitForTimeout(ms);
  await page.evaluate(async () => {
    await document.fonts.ready;
    const t0 = performance.now();
    while (performance.now() - t0 < 3000) {
      const running = document.getAnimations().filter((a) => a.playState === 'running' && a.effect && a.effect.getComputedTiming().endTime !== Infinity);
      const imgs = [...document.images].filter((i) => !i.complete);
      if (!running.length && !imgs.length) break;
      await new Promise((r) => setTimeout(r, 60));
    }
    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
  });
}

/** Import an app module by the exact URL the app loaded (HMR may append ?t=). */
async function mod(page, file) {
  return page.evaluate(async (f) => {
    const e = performance.getEntriesByType('resource').map((x) => x.name).filter((n) => n.includes(f));
    return e.length ? e[e.length - 1] : f;
  }, file);
}

async function buildStress(page) {
  const items = await mod(page, '/src/core/content/items.ts');
  const camp = await mod(page, '/src/core/content/campaign.ts');
  const bal = await mod(page, '/src/core/balance.ts');
  await page.evaluate(async ({ items, camp, bal }) => {
    const I = await import(items); const C = await import(camp); const B = await import(bal);
    const { store } = window.__iv;
    const s = JSON.parse(JSON.stringify(store.save));
    const progress = {};
    for (const m of C.MISSIONS) if (m.chapter < 10 || m.index <= 3) progress[m.id] = { cleared: true, stars: m.index % 3 + 1 };
    const keepLocked = ['crownfall', 'queens_kiss', 'thunderpeal'];
    s.progress = progress;
    s.ownedWeapons = I.WEAPONS.map((w) => w.id).filter((id) => !keepLocked.includes(id));
    s.ownedSkins = I.SKINS.map((k) => k.id).filter((id) => id !== 'nyx_ashen_exile' && id !== 'garrick_duskguard');
    s.unlockedHeroes = I.HEROES.map((h) => h.id).filter((h) => h !== 'nyx');
    s.tokens = 99999;
    s.newItems = ['riftbreaker', 'cindermaul', 'dawnspike', 'garrick_blackguard', 'kite', 'bast_bronzeshell'];
    s.chests = [1, 2, 3].map((i) => ({ id: 'audit' + i, chapter: 3, pool: ['riftbreaker', 'cindermaul', 'garrick_wayfarer'], source: 'mission' }));
    s.mastery = { gatekeeper: 999, riftbreaker: 12 };
    s.selectedMission = 'c10m4';
    s.crests = ['crest_bell']; s.profileCrest = 'crest_bell';
    s.challenges = { chal_bell: { cleared: true, mastered: true, bestTurns: 9, bestHp: 61 }, chal_briar: { cleared: true, mastered: false, bestTurns: 14, bestHp: 22 } };
    s.loadout = { ...s.loadout, weapon: 'riftbreaker' };
    s.flags.saveNoteSeen = true;
    // Player level 22 with levels 2..20 claimed: Home shows the Claim gem, the Warden path has claimable and big-reward nodes.
    const xpFloor = B.LEVEL_XP[21] + 200;
    s.xp = xpFloor;
    const words = [0, 0];
    for (let l = 2; l <= 20; l++) words[Math.floor((l - 1) / 30)] += 2 ** ((l - 1) % 30);
    s.levelClaims = words;
    s.flags.levelWelcome = true; s.flags.levelSeen = true;
    for (const k of Object.keys(s.flags)) if (/^star:|^stars?_/.test(k)) delete s.flags[k];
    store.set(s);
  }, { items, camp, bal });
}

async function longNames(page) {
  const items = await mod(page, '/src/core/content/items.ts');
  const camp = await mod(page, '/src/core/content/campaign.ts');
  await page.evaluate(async ({ items, camp }) => {
    const I = await import(items); const C = await import(camp);
    const ren = (o, k, v) => { try { o[k] = v; } catch { /* frozen */ } };
    ren(I.getWeapon('riftbreaker'), 'name', 'Ruin of the Hollow Crown');
    ren(I.getWeapon('gatekeeper'), 'name', 'Gatekeeper Vanguard Greatblade');
    ren(I.getHero('garrick'), 'name', 'Garrick Ironheart the Steadfast');
    ren(I.getSkin('garrick_blackguard'), 'name', 'Blackguard of the Bell Tower');
    for (const ch of C.CHAPTERS) ren(ch, 'region', ch.region + ' Outskirts');
    for (const m of C.MISSIONS) if (m.index === 4 || m.index === 8) ren(m, 'name', m.name + ' Beneath the Old Walls');
  }, { items, camp });
}

async function gotoState(page, name) {
  const ev = (fn, a) => page.evaluate(fn, a);
  const reset = (scr, params) => ev(([s, p]) => window.__iv.app.reset(s, p), [scr, params]);
  const click = async (sel) => { await page.waitForSelector(sel, { state: 'attached', timeout: 3000 }); await page.evaluate((s) => document.querySelector(s).click(), sel); };
  const selMission = (id) => ev((m) => { const { store } = window.__iv; store.set({ ...store.save, selectedMission: m }); }, id);
  switch (name) {
    case 'title': await reset('title'); await settle(page, 2600); return;
    // first-launch cinematic played to the end (a fresh page load with ?intro), so the composed first-run title is audited after the sequence
    case 'title-intro': await page.goto(BASE + (BASE.includes('?') ? '&' : '?') + 'intro', { waitUntil: 'load' }); await page.waitForFunction(() => window.__iv && window.__iv.app && window.__iv.store, null, { timeout: 15000 }); await settle(page, 4300); return;
    // returning player with a fight in progress: Play becomes "Resume fight" with its mission line (state is cleaned up after)
    case 'title-resume': await reset('home'); await settle(page, 300); await ev(() => window.__iv.app.push('combat', { missionId: 'c10m4' })); await settle(page, 2200);
      await reset('title'); await settle(page, 2400); return;
    case 'home': await reset('home'); return settle(page, 500);
    case 'campaign-c1': await selMission('c1m1'); await reset('campaign'); return settle(page, 500);
    case 'campaign-c5': await selMission('c5m4'); await reset('campaign'); return settle(page, 500);
    case 'campaign-c10': await selMission('c10m4'); await reset('campaign'); return settle(page, 500);
    case 'campaign-locked': await selMission('c1m1'); await reset('campaign'); await settle(page, 400); await click('.jn.locked'); return settle(page);
    case 'collection': case 'armory-top': await reset('collection', { tab: 'weapons', family: 'all' }); return settle(page, 700);
    case 'collection-locked': await reset('collection', { tab: 'weapons', family: 'all' }); await settle(page, 500); await click('.ar-grid .ar-card.locked'); return settle(page, 500);
    case 'collection-filter': case 'armory-filtered': await reset('collection', { tab: 'weapons', family: 'all' }); await settle(page, 500); await click('.col-filters .chip[data-fam="bow"]'); return settle(page, 500);
    case 'collection-detail': case 'armory-detail': await reset('collection', { tab: 'weapons', family: 'all' }); await settle(page, 500); await click('.ar-grid .ar-card:nth-of-type(5)'); await settle(page, 300); await click('.ar-info'); return settle(page, 600);
    case 'armory-detail-locked': await reset('collection', { tab: 'weapons', family: 'all' }); await settle(page, 500); await click('.ar-grid .ar-card.locked'); await settle(page, 300); await click('.ar-info'); return settle(page, 600);
    case 'forge': await reset('collection'); await settle(page, 400); await ev(() => window.__iv.app.push('forge')); return settle(page, 900);
    case 'forge-intro': await ev(() => { const st = window.__iv.store; st.set({ ...st.save, progress: { ...st.save.progress, c1m8: { cleared: true, stars: 1 } } }); }); await reset('collection'); await settle(page, 400); await ev(() => window.__iv.app.push('forge')); return settle(page, 900);
    case 'forge-end': await reset('collection'); await settle(page, 400); await ev(() => window.__iv.app.push('forge')); await settle(page, 700); await ev(() => { const b = document.querySelector('.fg-scroll'); b.scrollTop = b.scrollHeight; }); return settle(page, 300);
    case 'forge-cast': await reset('collection'); await settle(page, 400); await ev(() => window.__iv.app.push('forge')); await settle(page, 700); await click('.fg-castbtn'); return settle(page, 500);
    case 'armory-power': await reset('collection', { tab: 'weapons', family: 'all' }); await settle(page, 500); await click('.ar-power'); return settle(page, 500);
    case 'armory-collection': await reset('collection'); await settle(page, 500); await click('.ar-coll'); return settle(page, 500);
    case 'armory-skins': await reset('collection', { tab: 'skins' }); await settle(page, 700); await click('.ar-grid .ar-card:nth-of-type(3)'); return settle(page, 900);
    case 'armory-crests': await reset('collection', { tab: 'crests' }); return settle(page, 700);
    case 'armory-sort': await reset('collection', { tab: 'weapons', family: 'all' }); await settle(page, 500); await click('.ar-sortbtn'); return settle(page, 400);
    case 'collection-catalog': await reset('collection'); await settle(page, 500); await click('.token-pill'); return settle(page);
    case 'heroes': await reset('heroes'); return settle(page, 500);
    case 'heroes-locked': await reset('heroes'); await settle(page, 400); await click('.he-card.locked'); return settle(page);
    case 'heroes-ladder': await reset('heroes'); await settle(page, 500); await ev(() => { const b = document.querySelector('.he-scroll'); b.scrollTop = b.scrollHeight; }); return settle(page);
    case 'heroes-pushed': await reset('home'); await settle(page, 300); await ev(() => window.__iv.app.push('heroes', { pushed: true, hero: 'kite' })); return settle(page, 800);
    case 'skins-tryon': await reset('heroes', { tab: 'skins' }); await settle(page, 600); await click('.he-skin:nth-of-type(2)'); return settle(page, 900);
    case 'skins': await reset('heroes', { tab: 'skins' }); return settle(page, 1000);
    case 'skins-locked': await reset('heroes', { tab: 'skins' }); await settle(page, 400); await click('.he-skin.locked'); return settle(page, 1000);
    case 'preview': await reset('home'); await settle(page, 300); await ev(() => window.__iv.app.push('preview', { missionId: 'c1m1' })); return settle(page, 600);
    case 'preview-boss': await reset('home'); await settle(page, 300); await ev(() => window.__iv.app.push('preview', { missionId: 'c3m8' })); return settle(page, 600);
    case 'settings': await reset('home'); await settle(page, 400); await click('button[aria-label=Settings]'); return settle(page);
    case 'save-note': await reset('home'); await settle(page, 400); await ev(async () => { const m = await import('/src/ui/save_ui.ts'); m.openSaveNote(); }); return settle(page, 500);
    case 'settings-progress': await reset('home'); await settle(page, 400); await click('button[aria-label=Settings]'); await settle(page, 400);
      await ev(() => { const b = document.querySelector('.set-panel .sh-body') || document.querySelector('.set-body'); b.scrollTop = b.scrollHeight; }); return settle(page);
    case 'save-code': await reset('home'); await settle(page, 400); await click('button[aria-label=Settings]'); await settle(page, 300);
      await ev(() => { const b = document.querySelector('.set-panel .sh-body') || document.querySelector('.set-body'); b.scrollTop = b.scrollHeight; }); await click('.save-sec .sv-actions .btn:nth-child(2)'); return settle(page, 700);
    case 'save-import': await reset('home'); await settle(page, 400); await click('button[aria-label=Settings]'); await settle(page, 300);
      await ev(() => { const b = document.querySelector('.set-panel .sh-body') || document.querySelector('.set-body'); b.scrollTop = b.scrollHeight; }); await click('.save-sec .sv-actions .btn:nth-child(2)'); await settle(page, 500);
      await click('.sc-tab:nth-child(2)'); return settle(page, 500);
    case 'save-reset': await reset('home'); await settle(page, 400); await click('button[aria-label=Settings]'); await settle(page, 300);
      await ev(() => { document.querySelectorAll('details.set-adv').forEach((d) => { d.open = true; }); const b = document.querySelector('.set-panel .sh-body') || document.querySelector('.set-body'); b.scrollTop = b.scrollHeight; }); await click('.set-adv .btn.danger'); return settle(page, 500);
    case 'pause': await reset('home'); await settle(page, 300); await ev(() => window.__iv.app.push('combat', { practice: 'gatekeeper' })); await settle(page, 1200);
      await click('button[aria-label=Pause]'); return settle(page);
    case 'damage-guide': await reset('home'); await settle(page, 300); await ev(() => window.__iv.app.push('combat', { practice: 'gatekeeper' })); await settle(page, 1200);
      await click('button[aria-label=Pause]'); await settle(page, 300);
      await ev(() => { [...document.querySelectorAll('.pause-panel .btn')].find((b) => /Damage guide/.test(b.textContent)).click(); }); return settle(page, 500);
    case 'damage-sheet': case 'damage-sheet-guard': await reset('home'); await settle(page, 300);
      await ev(async (tab) => {
        const c = await import('/src/core/combat.ts'); const it = await import('/src/core/content/items.ts'); const en = await import('/src/core/content/enemies.ts'); const dh = await import('/src/ui/damage_help.ts');
        const enc = { enemy: en.ROSTER[0].regulars[1], startCells: [] };
        const w = it.getWeapon('gatekeeper');
        const s = c.createCombat(enc, { hero: 'garrick', weapon: w, maxHp: 120, seed: 11 });
        s.bank.clears = [{ placementIndex: 0, rows: [1, 2], cols: [], units: 3 }, { placementIndex: 1, rows: [5], cols: [], units: 1 }];
        s.bank.strikeUnits = 5; s.bank.armorBreak = 6; s.bank.guard = 9; s.bank.abilityGuard = 6; s.bank.perkLog = [{ source: 'trait', units: 1, label: 'Streak x4: +1 Attack' }]; s.bank.perkUnits = 1; s.bank.armorBreak = 5;
        s.enemy.intent = { name: 'Cleave', damage: 22, hits: 1, interruptible: true };
        dh.openDamageSheet({ state: s, weapon: w, hero: 'garrick', attackMultiplier: 1.06, tab });
      }, name === 'damage-sheet-guard' ? 'guard' : 'attack'); return settle(page, 500);
    case 'armory': await reset('armory'); return settle(page, 500);
    case 'mastery': await reset('home'); await settle(page, 300); await ev(() => window.__iv.app.push('mastery', { weapon: 'gatekeeper' })); return settle(page, 700);
    case 'mastery-ladder': await reset('home'); await settle(page, 300); await ev(() => window.__iv.app.push('mastery', { weapon: 'gatekeeper' })); await settle(page, 700); await ev(() => { const b = document.querySelector('.mp-body'); b.scrollTop = b.scrollHeight; }); return settle(page);
    case 'mastery-rankup': await reset('home'); await settle(page, 300);
      await ev(async () => { const { store } = window.__iv; store.set({ ...store.save, mastery: { ...store.save.mastery, gatekeeper: 30 } }); const m = await import('/src/ui/mastery.ts'); m.rankUpMoment('gatekeeper', 3, 6); }); return settle(page, 1400);
    case 'victory-mastery': await reset('home'); await settle(page, 300);
      await ev(async () => { const { store, app } = window.__iv; const p = await import('/src/core/progression.ts'); const t = p.allocateTx(store.save);
        const r = p.completeMission(t.save, 'c1m1', { txId: t.txId, hpFraction: 0.9, stats: { perfectStrikes: 3, perfectGuards: 2, maxLinesOneTray: 3, maxLinesOnePlacement: 2, damageTaken: 5, turns: 6 }, weapon: 'gatekeeper', nowMs: Date.now() });
        store.set(r.save); app.push('victory', { missionId: 'c1m1', summary: r.summary, hp: 80, maxHp: 100, weapon: 'gatekeeper', contractsBefore: {}, fightStats: null }); }); return settle(page, 5200);
    case 'victory-xp': await reset('home'); await settle(page, 300);
      await ev(async () => { const { store, app } = window.__iv; const p = await import('/src/core/progression.ts'); const lv = await import('/src/core/level.ts');
        store.set({ ...store.save, xp: lv.levelXpFloor(12) + 40 }); const t = p.allocateTx(store.save);
        const r = p.completeMission(t.save, 'c1m1', { txId: t.txId, hpFraction: 0.9, stats: { perfectStrikes: 3, perfectGuards: 2, maxLinesOnePlacement: 3, damageTaken: 0, turns: 6 }, weapon: 'gatekeeper', nowMs: Date.now() });
        store.set(r.save); app.push('victory', { missionId: 'c1m1', summary: r.summary, hp: 80, maxHp: 100, weapon: 'gatekeeper', contractsBefore: {}, fightStats: null }); });
      await settle(page, 4600); await ev(() => document.querySelector('.lvu-later')?.click()); return settle(page, 1400);
    case 'home-goals': await reset('home'); return settle(page, 900);
    case 'today-sheet': await reset('home'); await settle(page, 700);
      // Today lives behind the Rewards hub once the league card takes the Home row (critic A3); the chip stays on early saves
      await ev(async () => { const m = await import('/src/ui/goals.ts'); m.openToday(); });
      return settle(page, 700);
    // Home's one Rewards entry collects at once when something waits; the hub is what it opens otherwise
    case 'rewards-hub': await reset('home'); await settle(page, 700); await ev(async () => { const m = await import('/src/ui/retention.ts'); m.openRewards(); }); return settle(page, 700);
    case 'home-claim': await reset('home'); await settle(page, 700); await click('.hub-rewards'); return settle(page, 1500);
    case 'unlock-road': await reset('home'); await settle(page, 700); await ev(async () => { const m = await import('/src/ui/hub.ts'); m.openUnlockRoad(); }); return settle(page, 700);
    case 'victory-details': await gotoState(page, 'victory-mastery'); await ev(() => { document.querySelectorAll('.lvu-later').forEach((x) => x.click()); }); await settle(page, 600); await ev(() => document.querySelector('.vs-more').click()); return settle(page, 700);
    // Story and the lands (src/ui/story_flow.ts, dialogue.ts, screens/campaign.ts)
    case 'lands': await selMission('c1m1'); await reset('campaign'); await settle(page, 400); await click('.jm-title'); return settle(page, 700);
    case 'story-open': case 'story-boss': await reset('home'); await settle(page, 200); await ev((id) => window.__iv.app.push('story', { scene: id, replay: true }), name === 'story-open' ? 'open' : 'c10_boss'); return settle(page, 2600);
    case 'story-join': await reset('home'); await settle(page, 200); await ev(() => window.__iv.app.push('story', { scene: 'c4_end', next: 'home' })); await settle(page, 700); await click('.dl-skip'); return settle(page, 1200);
    case 'land-freed': await reset('home'); await settle(page, 200); await ev(() => window.__iv.app.push('landclear', { chapter: 9 })); return settle(page, 4200);
    case 'journal-story': await reset('journal', { tab: 'story' }); return settle(page, 500);
    case 'campaign-rewards': await selMission('c1m5'); await reset('campaign'); return settle(page, 700);
    case 'victory-next': await reset('home'); await settle(page, 300);
      await ev(async () => { const { store, app } = window.__iv; const p = await import('/src/core/progression.ts');
        const t = p.allocateTx(store.save); const r = p.completeMission(t.save, 'c1m1', { txId: t.txId, hpFraction: 0.9, stats: { perfectStrikes: 1, perfectGuards: 0, maxLinesOnePlacement: 1, damageTaken: 20, turns: 8 }, weapon: 'gatekeeper', nowMs: Date.now() });
        store.set(r.save); app.push('victory', { missionId: 'c1m1', summary: r.summary, hp: 80, maxHp: 100, weapon: 'gatekeeper', contractsBefore: {}, fightStats: null }); });
      await settle(page, 4600); for (let i = 0; i < 4; i++) { await ev(() => { document.querySelector('.lvu-later')?.click(); }); await settle(page, 600); }
      await ev(() => { const v = document.querySelector('.victory-screen'); if (v) v.scrollTop = 99999; }); return settle(page, 600);
    case 'levelup': await reset('home'); await settle(page, 300); await ev(() => window.__lvl.up(4, 5)); return settle(page, 2600);
    case 'levelup-band': await reset('home'); await settle(page, 300); await ev(() => window.__lvl.up(9, 11)); return settle(page, 3600);
    case 'defeat-xp': await reset('home'); await settle(page, 300);
      await ev(async () => { const { store, app } = window.__iv; const p = await import('/src/core/progression.ts'); const lv = await import('/src/core/level.ts');
        store.set({ ...store.save, xp: lv.levelXpFloor(6) + 30 }); const r = p.recordLoss(store.save, 'c1m1', Date.now()); store.set(r.save);
        app.replace('defeat', { missionId: 'c1m1', xp: r.xp, reason: 'hp', enemy: 'Cultist', cause: 'Cleave', causeKind: 'attack' }); }); return settle(page, 2600);
    case 'journal-tab': await reset('journal'); return settle(page, 600);
    case 'journal-contracts': await reset('journal', { tab: 'contracts' }); return settle(page, 600);
    case 'journal-crests': await reset('journal', { tab: 'crests' }); return settle(page, 600);
    case 'journal-guide': await reset('journal', { tab: 'guide' }); return settle(page, 600);
    case 'challenges': await selMission('c1m1'); await reset('campaign'); await settle(page, 400); await click('.bc-chip'); return settle(page, 500);
    case 'challenges-end': await selMission('c1m1'); await reset('campaign'); await settle(page, 400); await click('.bc-chip'); await settle(page, 400);
      await ev(() => { const m = document.querySelector('.modal'); m.scrollTop = m.scrollHeight; }); return settle(page);
    case 'level-top': await reset('home'); await settle(page, 300); await ev(() => window.__iv.app.push('level')); await settle(page, 700); await ev(() => { document.querySelector('.lv-scroll').scrollTop = 0; }); return settle(page, 300);
    case 'level-guide': await reset('home'); await settle(page, 300); await ev(() => window.__iv.app.push('level')); await settle(page, 700);
      await ev(() => { const sc = document.querySelector('.lv-scroll'); sc.scrollTop = 0; const t = document.querySelector('.lvg-toggle'); if (t.getAttribute('aria-expanded') !== 'true') t.click(); }); return settle(page, 400);
    case 'level-mid': await reset('home'); await settle(page, 300); await ev(() => window.__iv.app.push('level', { focus: 22 })); return settle(page, 900);
    case 'level-max': case 'level-end': await reset('home'); await settle(page, 300);
      await ev(async () => { const { store } = window.__iv; const m = await import('/src/core/balance.ts'); store.set({ ...store.save, xp: m.LEVEL_XP[m.LEVEL_MAX - 1], levelClaims: [2 ** 30 - 1, 2 ** 30 - 1] }); });
      await ev(() => window.__iv.app.push('level')); await settle(page, 700);
      await ev((end) => { const sc = document.querySelector('.lv-scroll'); sc.scrollTop = end ? sc.scrollHeight : 0; }, name === 'level-end'); return settle(page, 400);
    case 'journal': await reset('home'); await settle(page, 300); await ev(() => window.__iv.app.push('journal')); return settle(page, 600);
    case 'victory': await reset('home'); await settle(page, 300); await ev(() => window.__iv.app.push('victory', { chestOnly: true })); return settle(page, 900);
    // Feats (ui/feats.ts): the screen, the Ready filter, a detail sheet, and the feat-complete toast on Home
    case 'feats-top': await reset('home'); await settle(page, 300); await ev(() => window.__iv.app.push('feats')); return settle(page, 700);
    case 'feats-claimable': await reset('home'); await settle(page, 300); await ev(() => window.__iv.app.push('feats', { filter: 'ready' })); return settle(page, 700);
    case 'feats-detail': await reset('home'); await settle(page, 300); await ev(() => window.__iv.app.push('feats')); await settle(page, 600); await click('.ft-row .ft-main'); return settle(page, 600);
    case 'feat-toast': await reset('home'); await settle(page, 900);
      await ev(async () => { const { store } = window.__iv; const f = await import('/src/core/feats.ts'); store.set(f.markSeen(store.save)); store.set({ ...store.save, chestsOpened: Math.max(10, (store.save.chestsOpened || 0) * 4 + 80) }); });
      await page.waitForSelector('.ft-toast', { timeout: 4000 }).catch(() => {}); return settle(page, 700);
    // Items & rewards kit (ui/itemkit.ts): the victory loot row (new item, duplicate, trophy, bounty) after its flips, the reward toast,
    // the chest odds modal with the pity meter, and the buy confirm
    case 'victory-loot': await reset('home'); await settle(page, 300);
      await ev(async () => { const { store, app } = window.__iv; const p = await import('/src/core/progression.ts'); const t = p.allocateTx(store.save);
        const r = p.completeMission(t.save, 'c1m1', { txId: t.txId, hpFraction: 0.9, stats: { perfectStrikes: 3, perfectGuards: 2, maxLinesOnePlacement: 3, damageTaken: 0, turns: 6 }, weapon: 'gatekeeper', nowMs: Date.now() });
        store.set(r.save);
        const summary = { ...r.summary, firstClear: true, trophies: ['trophy_c3'], bountyTokens: 150, heroesUnlocked: [],
          fixedRewards: [{ kind: 'weapon', id: 'kingsforge', duplicate: false, masteryGain: 0, tokenGain: 0 }, { kind: 'weapon', id: 'cindermaul', duplicate: true, masteryGain: 25, tokenGain: 15 }] };
        app.push('victory', { missionId: 'c1m1', summary, hp: 80, maxHp: 100, weapon: 'gatekeeper', contractsBefore: {}, fightStats: null }); });
      await settle(page, 4600); for (let i = 0; i < 4; i++) { await ev(() => { document.querySelector('.lvu-later')?.click(); }); await settle(page, 600); }
      await page.waitForFunction(() => !document.querySelector('.ik-tile.face-down'), null, { timeout: 9000 }).catch(() => {});
      await ev(() => document.querySelector('.ik-lootrow')?.scrollIntoView({ block: 'center' })); return settle(page, 900);
    case 'reward-toast': await reset('home'); await settle(page, 900); await ev(() => { document.querySelectorAll('.lvu-later').forEach((b) => b.click()); });
      await ev(async () => { const u = performance.getEntriesByType('resource').map((x) => x.name).filter((n) => n.includes('/src/ui/dom.ts')).pop() || '/src/ui/dom.ts'; const d = await import(u); d.toast('Claimed 3: +120 tokens, 1 chest to open, +80 XP'); });
      return settle(page, 500);
    case 'chest-odds': await reset('home'); await settle(page, 300);
      await ev(async () => { const r = await import('/src/ui/screens/rewards.ts'); const c = await import('/src/core/chest.ts'); const { store } = window.__iv; r.oddsModal(c.computeOdds(store.save, c.makeChest(store.save, 'probe', 3, 'probe'))); }); return settle(page, 600);
    case 'buy-confirm': await reset('armory'); await settle(page, 500);
      await ev(async () => { const c = await import('/src/ui/screens/collection.ts'); c.confirmBuy('crownfall', 900, () => undefined); }); return settle(page, 600);
    // Proving Grounds (src/ui/screens/league.ts): locked preview, hub (top, bottom, standings sheet), a bout result, last week's results
    case 'league-locked': await reset('league'); return settle(page, 600);
    case 'league-hub': case 'league-hub-end': case 'league-standings': case 'league-result': case 'league-season': {
      await ev(async (st) => {
        const L = await import('/src/core/league.ts'); const { store, app } = window.__iv;
        const now = Date.now();
        let s = { ...store.save, flags: { ...store.save.flags, 'climb:announced': true, 'league:announced': true } };
        s = { ...s, league: { glory: 640, streak: 3, shield: true, bestTier: 2, titles: ['Steelsworn'] } };
        if (st === 'league-season') s = { ...s, league: { ...s.league, glory: 760, seed: 99, season: { key: '2026-W40', startGlory: 700, high: 7, fights: 5, wins: 4 } } };
        else s = L.syncLeague(s, now).save;
        if (st === 'league-result') {
          s = L.startLeagueFight(s, 'rival', now).save;
          const f = L.activeLeagueFight(s); const cs = JSON.parse(JSON.stringify(f.combat)); cs.phase = 'victory';
          s = L.finishLeagueFight(s, cs, now).save;
        }
        store.set(s);
        if (st === 'league-result') app.reset('leagueresult'); else app.reset('league');
      }, name);
      await settle(page, name === 'league-result' ? 3600 : 900);
      if (name === 'league-hub-end') { await ev(() => { const b = document.querySelector('.lg-body'); b.scrollTop = b.scrollHeight; }); await settle(page, 400); }
      if (name === 'league-standings') { await click('.lg-season .lg-link'); await settle(page, 500); }
      return;
    }
    case 'climb-hub': case 'climb-map': case 'climb-draft': case 'climb-end': {
      // Belfry run states are built straight in the save through the run core (no fights played)
      await ev(async (st) => {
        const R = await import('/src/core/run.ts'); const { store } = window.__iv;
        let s = { ...store.save, flags: { ...store.save.flags, 'climb:announced': true } };
        if (s.climb) s = { ...s, climb: { ...s.climb, run: null } };
        if (st !== 'climb-hub') {
          s = R.startRun(s, { hero: s.unlockedHeroes[0], weapon: s.ownedWeapons[0], nowMs: Date.now(), seed: 7 }).save;
          const run = s.climb.run; run.floor = 5; run.path = R.floorPlan(run.seed).slice(0, 5).map((o) => o[0]);
          run.boons = ['whetstone', 'cleaver', 'buckler', 'tuning', 'chime', 'flask', 'oath'];
          run.stats = { kills: 5, elites: 1, bosses: 1, perfects: 12, noHit: 2, damage: 800, turns: 26 };
          if (st === 'climb-draft') { run.stage = 'draft'; run.offer = { ids: R.offerFor(run, 'elite'), source: 'elite', floor: 5 }; }
          if (st === 'climb-end') { run.stage = 'end'; run.end = { won: false, reason: 'fall', floor: 5 }; }
        }
        store.set(s);
      }, name);
      await reset(name === 'climb-hub' ? 'climb' : 'climbrun'); return settle(page, name === 'climb-end' ? 2600 : 900);
    }
    default: throw new Error('unknown state ' + name);
  }
}

async function run() {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch();
  const report = [];
  for (const v of VPS) {
    const tag = `${v.w}x${v.h}`;
    fs.mkdirSync(path.join(OUT, tag), { recursive: true });
    for (const profile of Object.keys(STATES)) {
      const ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      const page = await ctx.newPage();
      await page.addInitScript(({ safe, text }) => {
        performance.setResourceTimingBufferSize(10000);
        if (text !== 100) document.addEventListener('DOMContentLoaded', () => { document.documentElement.style.fontSize = text + '%'; });
        if (safe) document.addEventListener('DOMContentLoaded', () => {
          const st = document.createElement('style');
          st.textContent = `:root{--safe-t:${safe.t}px !important;--safe-b:${safe.b}px !important}`;
          document.head.appendChild(st);
        });
      }, { safe: v.safe, text: TEXT });
      page.on('pageerror', (e) => report.push({ vp: tag, profile, state: '(page)', findings: [{ kind: 'page-error', sev: 'error', a: String(e.message).slice(0, 160) }] }));
      await page.goto(BASE, { waitUntil: 'load' });
      await page.waitForFunction(() => window.__iv && window.__iv.store && window.__iv.store.save, null, { timeout: 15000 });
      await page.evaluate(() => { window.__iv.store.reset(); });
      if (profile === 'stress') {
        await buildStress(page);
        await page.reload({ waitUntil: 'load' });
        await page.waitForFunction(() => window.__iv && window.__iv.store && window.__iv.store.save, null, { timeout: 15000 });
        await longNames(page);
      } else {
        await page.reload({ waitUntil: 'load' });
        await page.waitForFunction(() => window.__iv && window.__iv.store, null, { timeout: 15000 });
      }
      for (const st of STATES[profile]) {
        if (ONLY && !ONLY.includes(st)) continue;
        const name = `${profile}-${st}`;
        let res;
        // Other work may hot-reload the page mid-run: wait for the app and retry the state once.
        const attempt = async () => {
          await page.waitForFunction(() => window.__iv && window.__iv.app && window.__iv.store, null, { timeout: 15000 });
          await page.evaluate(() => { const { app } = window.__iv; if (app.modalLayer) { app.modalLayer.remove(); app.modalLayer = null; } });
          await gotoState(page, st);
          return page.evaluate(pageAudit, ALLOW);
        };
        try {
          try { res = await attempt(); } catch (e) {
            if (!/destroyed|__iv|navigation|undefined/.test(String(e.message))) throw e;
            await page.waitForLoadState('load'); await page.waitForTimeout(800);
            if (profile === 'stress') await longNames(page).catch(() => undefined);
            res = await attempt();
          }
        } catch (e) {
          res = { findings: [{ kind: 'scenario-error', sev: OWNER[st] ? 'note' : 'error', a: String(e.message).split('\n')[0].slice(0, 160) }] };
        }
        if (SHOTS) await page.screenshot({ path: path.join(OUT, tag, `${name}.png`) }).catch(() => undefined);
        // Findings on screens owned by other workstreams are kept as notes for their owners.
        if (OWNER[st]) res.findings.forEach((f) => { if (f.sev === 'error' || f.sev === 'warn') { f.sev = 'owner'; f.owner = OWNER[st]; } });
        report.push({ vp: tag, profile, state: st, findings: res.findings });
      }
      await ctx.close();
    }
  }
  await browser.close();

  let errors = 0;
  const lines = [];
  for (const v of VPS) {
    const tag = `${v.w}x${v.h}`;
    const rows = report.filter((r) => r.vp === tag);
    const count = (s) => rows.reduce((n, r) => n + r.findings.filter((f) => f.sev === s).length, 0);
    lines.push(`\n== ${tag}${TEXT !== 100 ? ` text ${TEXT}%` : ''}${v.safe ? ` (safe t${v.safe.t}/b${v.safe.b})` : ''}: ${count('error')} errors, ${count('warn')} warnings, ${count('allowed')} allowed, ${count('owner')} for other owners`);
    errors += count('error');
    for (const r of rows) for (const f of r.findings) {
      if (f.sev === 'allowed' || f.sev === 'note') continue;
      lines.push(`  [${f.sev}] ${r.profile}/${r.state} ${f.kind}${f.owner ? ` (${f.owner})` : ''}: ${f.a}${f.b ? ` <> ${f.b}` : ''}${f.detail ? ` — ${f.detail}` : ''}`);
    }
  }
  console.log(lines.join('\n'));
  console.log(`\nScreenshots: ${OUT}`);
  const json = arg('json', path.join(OUT, 'report.json'));
  fs.writeFileSync(json, JSON.stringify({ allow: ALLOW, report }, null, 1));
  console.log(`Report: ${json}`);
  process.exitCode = errors ? 1 : 0;
}

run().catch((e) => { console.error(e); process.exit(2); });
