/**
 * Title particles (Frostforge): one small pooled 2D canvas (at most 64 live particles, backing store at DPR 1, additive
 * sprites, no per-frame allocation). Ambient snow, forge embers and frost glints loop forever at 30 fps once the title is
 * idle. The logo forge-in borrows free slots: ice shards converge on the logo and land with it, then burst out as
 * glacier and ember sparks. Stops with the tab (visibility) and when the screen is hidden.
 */
export const MAX_PARTICLES = 64;
const AMBIENT = { dust: 20, ember: 9, firefly: 9 };

/** Dust = falling snow, Ember = rising forge sparks, Firefly = frost glints, Spark = burst, Shard = converging ice shard. */
const enum K { Dead = 0, Dust = 1, Ember = 2, Firefly = 3, Spark = 4, Shard = 5 }

export interface TitleFx {
  resize(): void;
  start(): void;
  stop(): void;
  /** Spark burst from a point (CSS px inside the canvas). */
  burst(x: number, y: number, n?: number): void;
  /** Ice shards fly in from around the screen and arrive at (x, y) in `ms` (the logo forge-in). */
  converge(x: number, y: number, ms: number, n?: number): void;
  /** 0..1 amount of ambient life (ramps up during the intro). */
  setIntensity(v: number): void;
  /** Idle mode draws at 30 fps. */
  setIdle(idle: boolean): void;
  /** Sway the painted banners: redraws them from the decoded ruins art as rippling strips (call once the image has loaded). */
  setCloth(art: HTMLImageElement, layer: HTMLElement): void;
  destroy(): void;
}

function sprite(inner: string, mid: string, size = 48): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  const r = size / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, inner);
  grad.addColorStop(0.28, mid);
  grad.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

/** Banner cloths in the 752x1344 ruins frame (source px): where the strips are redrawn, where the rod ends, how far the hem swings. */
const CLOTHS = [
  { x: 4, y: 522, w: 116, h: 212, fix: 52, amp: 4.2, ph: 0 },
  { x: 528, y: 562, w: 96, h: 160, fix: 30, amp: 3.6, ph: 1.9 },
];
const ART_W = 752, ART_H = 1344, ROW = 5;

/**
 * Redraws each banner as horizontal strips shifted by a travelling wave (pinned at the rod); edges feather into the static art.
 * The banner pieces are cut once into small ImageBitmaps (off the main thread), so the first draw never pays a 750x1344 decode.
 */
function createCloth(art: HTMLImageElement, layer: HTMLElement): { draw(t: number): void; destroy(): void } {
  const k = (art.naturalWidth || ART_W) / ART_W;
  let dead = false;
  const items = CLOTHS.map((c) => {
    const cv = document.createElement('canvas');
    cv.width = Math.round(c.w * k); cv.height = Math.round(c.h * k);
    Object.assign(cv.style, { position: 'absolute', left: `${(c.x / ART_W) * 100}%`, top: `${(c.y / ART_H) * 100}%`, width: `${(c.w / ART_W) * 100}%`, height: `${(c.h / ART_H) * 100}%`, pointerEvents: 'none' });
    cv.className = 'ti-cloth';
    const g = cv.getContext('2d')!;
    const hg = g.createLinearGradient(0, 0, cv.width, 0), edge = Math.min(0.2, 12 * k / cv.width);
    hg.addColorStop(0, 'rgba(0,0,0,0)'); hg.addColorStop(edge, '#000'); hg.addColorStop(1 - edge, '#000'); hg.addColorStop(1, 'rgba(0,0,0,0)');
    const vg = g.createLinearGradient(0, 0, 0, cv.height), vedge = 14 * k / cv.height;
    vg.addColorStop(0, '#000'); vg.addColorStop(1 - vedge, '#000'); vg.addColorStop(1, 'rgba(0,0,0,0)');
    const it = { c, cv, g, hg, vg, bmp: null as ImageBitmap | null };
    if (typeof createImageBitmap === 'function') {
      createImageBitmap(art, Math.round(c.x * k), Math.round(c.y * k), cv.width, cv.height).then((b) => {
        if (dead) { b.close(); return; }
        it.bmp = b; layer.appendChild(cv);
      }).catch(() => undefined);
    }
    return it;
  });
  let t0 = -1;
  return {
    draw(t) {
      if (t0 < 0) t0 = t;
      const ramp = Math.min(1, (t - t0) / 1.4);
      for (const { c, cv, g, hg, vg, bmp } of items) {
        if (!bmp) continue;
        g.globalCompositeOperation = 'source-over';
        g.clearRect(0, 0, cv.width, cv.height);
        for (let r = 0; r * ROW < c.h; r++) {
          const sy = r * ROW, q = Math.max(0, (sy - c.fix) / (c.h - c.fix));
          const sway = Math.sin(t * 2.1 - sy * 0.04 + c.ph) + 0.45 * Math.sin(t * 3.6 - sy * 0.075 + c.ph * 2);
          const dx = c.amp * ramp * Math.pow(q, 1.2) * sway;
          g.drawImage(bmp, 0, sy * k, c.w * k, (ROW + 0.6) * k, dx * k, sy * k, c.w * k, (ROW + 0.6) * k);
        }
        g.globalCompositeOperation = 'destination-in';
        g.fillStyle = hg; g.fillRect(0, 0, cv.width, cv.height);
        g.fillStyle = vg; g.fillRect(0, 0, cv.width, cv.height);
      }
    },
    destroy() { dead = true; items.forEach((i) => { i.cv.remove(); i.bmp?.close(); }); },
  };
}

export function createFx(canvas: HTMLCanvasElement, host: HTMLElement, lite = false): TitleFx {
  const ctx = canvas.getContext('2d', { alpha: true })!;
  const sprites = {
    dust: sprite('rgba(250,253,255,1)', 'rgba(214,240,255,.75)', 32),
    ember: sprite('rgba(255,236,214,1)', 'rgba(255,138,76,.9)'),
    firefly: sprite('rgba(240,252,255,1)', 'rgba(98,216,255,.8)'),
    spark: sprite('rgba(245,253,255,1)', 'rgba(98,216,255,.95)'),
    hot: sprite('rgba(255,246,232,1)', 'rgba(255,138,76,.95)'),
  };
  const N = MAX_PARTICLES;
  const kind = new Uint8Array(N);
  const x = new Float32Array(N), y = new Float32Array(N), vx = new Float32Array(N), vy = new Float32Array(N);
  const life = new Float32Array(N), age = new Float32Array(N), size = new Float32Array(N), phase = new Float32Array(N);
  // shards: start point and target (they ease in along a slight arc)
  const sx = new Float32Array(N), sy = new Float32Array(N), tx = new Float32Array(N), ty = new Float32Array(N);
  let W = 0, H = 0, dpr = 1;
  let raf = 0, last = 0, running = false, idle = false, intensity = 0, skipFrame = false, acc = 0;

  let cloth: ReturnType<typeof createCloth> | null = null;
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);

  function spawn(i: number, k: K, initial: boolean): void {
    kind[i] = k; age[i] = initial ? rnd(0, 6) : 0; phase[i] = rnd(0, 6.28);
    if (k === K.Dust) {
      // snow: falls slowly and sways; a few big soft flakes close to the camera
      const near = Math.random() < 0.18;
      x[i] = rnd(-0.05, 1.05) * W; y[i] = initial ? rnd(0, 0.95) * H : rnd(-0.06, 0.1) * H; vx[i] = rnd(-8, 6); vy[i] = near ? rnd(38, 62) : rnd(14, 30);
      life[i] = rnd(14, 26); size[i] = near ? rnd(9, 14) : rnd(3, 7);
    } else if (k === K.Ember) {
      // forge sparks rising off the plateau
      x[i] = rnd(0.12, 0.88) * W; y[i] = initial ? rnd(0.55, 1) * H : rnd(0.8, 1.02) * H; vx[i] = rnd(-6, 12); vy[i] = -rnd(22, 52); life[i] = rnd(4, 8); size[i] = rnd(7, 13);
    } else {
      // frost glints: brief cyan twinkles in the air and on the stones
      x[i] = rnd(0.05, 0.95) * W; y[i] = rnd(0.12, 0.85) * H; vx[i] = rnd(-4, 4); vy[i] = rnd(-3, 3); life[i] = rnd(5, 10); size[i] = rnd(12, 22);
    }
  }

  function counts(): { dust: number; ember: number; firefly: number } {
    const s = Math.max(0, Math.min(lite ? 0.5 : 1, intensity));
    return { dust: Math.round(AMBIENT.dust * s), ember: Math.round(AMBIENT.ember * s), firefly: Math.round(AMBIENT.firefly * s) };
  }

  function fill(initial: boolean): void {
    // ambient ones keep to their quota; free slots stay free for sparks
    const want = counts();
    const have = { dust: 0, ember: 0, firefly: 0 };
    for (let i = 0; i < N; i++) {
      if (kind[i] === K.Dust) have.dust++; else if (kind[i] === K.Ember) have.ember++; else if (kind[i] === K.Firefly) have.firefly++;
    }
    const need: Array<[K, number]> = [[K.Dust, want.dust - have.dust], [K.Ember, want.ember - have.ember], [K.Firefly, want.firefly - have.firefly]];
    for (const [k, n] of need) {
      for (let c = 0; c < n; c++) {
        const slot = kind.indexOf(K.Dead);
        if (slot < 0) return;
        spawn(slot, k, initial);
        if (!initial) age[slot] = 0;
      }
    }
  }

  function resize(): void {
    W = host.clientWidth || 390; H = host.clientHeight || 844;
    dpr = 1;   // soft glow sprites: a 1x backing store is indistinguishable and a third of the fill cost of a 3x phone
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    canvas.style.width = `${W}px`; canvas.style.height = `${H}px`;
  }

  function step(dt: number, t: number): void {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    for (let i = 0; i < N; i++) {
      const k = kind[i];
      if (k === K.Dead) continue;
      ctx.globalCompositeOperation = k === K.Ember ? 'lighter' : 'source-over';
      age[i] += dt;
      const a01 = age[i] / life[i];
      if (a01 >= 1) {
        kind[i] = K.Dead;
        continue;
      }
      let alpha = 0, s = size[i], img = sprites.dust;
      if (k === K.Shard) {
        // ease-in flight to the target along a slight arc; brightens as it closes in, gone on arrival
        const p = a01 * a01 * a01;
        const px = x[i], py = y[i];
        const bend = Math.sin(a01 * Math.PI) * phase[i];
        x[i] = sx[i] + (tx[i] - sx[i]) * p - (ty[i] - sy[i]) * bend * 0.12;
        y[i] = sy[i] + (ty[i] - sy[i]) * p + (tx[i] - sx[i]) * bend * 0.12;
        const ddx = x[i] - px, ddy = y[i] - py, len = Math.hypot(ddx, ddy) || 1;
        const s2 = size[i] * (0.55 + 0.45 * a01);
        ctx.globalCompositeOperation = 'lighter';
        for (let q = 3; q >= 0; q--) {
          ctx.globalAlpha = Math.min(1, 0.25 + a01) * (1 - q * 0.22);
          const back = q * Math.min(26, len * 2.2);
          ctx.drawImage(sprites.spark, x[i] - (ddx / len) * back - s2 / 2, y[i] - (ddy / len) * back - s2 / 2, s2, s2);
        }
        continue;
      }
      if (k === K.Spark) {
        const drag = Math.pow(0.3, dt);
        vx[i] *= drag; vy[i] = vy[i] * drag + 260 * dt;
        x[i] += vx[i] * dt; y[i] += vy[i] * dt;
        alpha = (1 - a01) * (1 - a01); img = phase[i] > 0.5 ? sprites.hot : sprites.spark;
        const sp = Math.hypot(vx[i], vy[i]);
        s = size[i] * (0.6 + 0.4 * (1 - a01));
        // short streak along the velocity: three stamped copies
        const ux = vx[i] / (sp || 1), uy = vy[i] / (sp || 1);
        ctx.globalAlpha = alpha * 0.55;
        ctx.drawImage(img, x[i] - ux * sp * 0.025 - s / 2, y[i] - uy * sp * 0.025 - s / 2, s, s);
        ctx.drawImage(img, x[i] - ux * sp * 0.05 - s / 3, y[i] - uy * sp * 0.05 - s / 3, s * 0.66, s * 0.66);
        ctx.globalAlpha = alpha;
        ctx.drawImage(img, x[i] - s / 2, y[i] - s / 2, s, s);
        continue;
      }
      const fadeIn = Math.min(1, age[i] / 1.2), fadeOut = Math.min(1, (1 - a01) * 4);
      const env = Math.min(fadeIn, fadeOut) * Math.max(0.15, intensity);
      if (k === K.Dust) {
        x[i] += (vx[i] + Math.sin(t * 0.9 + phase[i]) * 12) * dt; y[i] += vy[i] * dt;
        alpha = env * (size[i] > 8 ? 0.42 : 0.7);
        img = sprites.dust;
      } else if (k === K.Ember) {
        x[i] += (vx[i] + Math.sin(t * 1.4 + phase[i]) * 10) * dt; y[i] += vy[i] * dt;
        alpha = env * (0.55 + 0.4 * Math.sin(t * 7 + phase[i] * 3));
        s = size[i] * (1 - a01 * 0.5);
        img = sprites.ember;
      } else {
        x[i] += (vx[i] + Math.sin(t * 0.7 + phase[i]) * 14) * dt; y[i] += (vy[i] + Math.cos(t * 0.9 + phase[i]) * 10) * dt;
        const blink = Math.max(0, Math.sin(t * 2.4 + phase[i] * 2));
        alpha = env * Math.pow(blink, 6) * 0.95;
        s = size[i] * (0.5 + 0.5 * blink);
        img = sprites.firefly;
      }
      if (x[i] < -20 || x[i] > W + 20 || y[i] < -20 || y[i] > H + 20) { kind[i] = K.Dead; continue; }
      if (alpha < 0.02) continue;
      ctx.globalAlpha = Math.min(1, alpha);
      ctx.drawImage(img, x[i] - s / 2, y[i] - s / 2, s, s);
    }
    ctx.globalAlpha = 1;
  }

  function frame(now: number): void {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    if (!last) last = now;
    acc += Math.min(0.1, (now - last) / 1000);
    last = now;
    if (idle) { skipFrame = !skipFrame; if (skipFrame) return; }
    const dt = acc; acc = 0;
    cloth?.draw(now / 1000);
    if (Math.random() < dt * 4) fill(false);
    step(dt, now / 1000);
  }

  const onVis = () => { if (document.hidden) pause(); else if (wantRun) begin(); };
  let wantRun = false;
  function begin(): void { if (running) return; running = true; last = 0; acc = 0; raf = requestAnimationFrame(frame); }
  function pause(): void { running = false; cancelAnimationFrame(raf); }
  document.addEventListener('visibilitychange', onVis);

  return {
    resize,
    start() { wantRun = true; if (!W) resize(); if (!document.hidden) begin(); },
    stop() { wantRun = false; pause(); ctx.clearRect(0, 0, canvas.width, canvas.height); },
    burst(bx, by, n = 26) {
      for (let c = 0; c < n; c++) {
        let slot = kind.indexOf(K.Dead);
        if (slot < 0) { slot = kind.indexOf(K.Dust); if (slot < 0) break; }
        const ang = Math.random() * Math.PI * 2, sp = rnd(140, 520) * (0.4 + Math.random() * 0.7);
        kind[slot] = K.Spark; x[slot] = bx + Math.cos(ang) * 6; y[slot] = by + Math.sin(ang) * 4;
        vx[slot] = Math.cos(ang) * sp * 1.15; vy[slot] = Math.sin(ang) * sp * 0.8 - 60;
        // one spark in four is ember-hot; the rest are glacier
        age[slot] = 0; life[slot] = rnd(0.8, 1.6); size[slot] = rnd(18, 38); phase[slot] = c % 4 === 0 ? 1 : 0;
      }
      if (!running && wantRun && !document.hidden) begin();
    },
    converge(cx, cy, ms, n = 16) {
      if (!W) resize();
      const T = Math.max(0.12, ms / 1000);
      for (let c = 0; c < (lite ? Math.ceil(n / 2) : n); c++) {
        let slot = kind.indexOf(K.Dead);
        if (slot < 0) { slot = kind.indexOf(K.Dust); if (slot < 0) break; }
        const ang = (c / n) * Math.PI * 2 + rnd(-0.2, 0.2), r = Math.max(W, H) * rnd(0.42, 0.7);
        kind[slot] = K.Shard;
        sx[slot] = cx + Math.cos(ang) * r; sy[slot] = cy + Math.sin(ang) * r * 0.75;
        tx[slot] = cx + rnd(-0.16, 0.16) * W; ty[slot] = cy + rnd(-18, 18);
        x[slot] = sx[slot]; y[slot] = sy[slot];
        age[slot] = 0; life[slot] = T * rnd(0.86, 1); size[slot] = rnd(16, 26); phase[slot] = rnd(-1, 1);
      }
      if (!running && wantRun && !document.hidden) begin();
    },
    setIntensity(v) { intensity = v; if (W) fill(intensity > 0 && kind.every((k) => k === K.Dead)); },
    setIdle(v) { idle = v; },
    setCloth(art, layer) { cloth?.destroy(); cloth = createCloth(art, layer); },
    destroy() { wantRun = false; pause(); cloth?.destroy(); document.removeEventListener('visibilitychange', onVis); },
  };
}
