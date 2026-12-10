/**
 * Title particles: one small pooled 2D canvas (at most 60 live particles, backing store at DPR 1, additive sprites,
 * no per-frame allocation). Ambient dust, embers and fireflies loop forever at 30 fps once the title is idle; the logo
 * slam borrows free slots for a spark burst. Stops with the tab (visibility) and when the screen is hidden.
 */
export const MAX_PARTICLES = 60;
const AMBIENT = { dust: 18, ember: 12, firefly: 10 };

const enum K { Dead = 0, Dust = 1, Ember = 2, Firefly = 3, Spark = 4 }

export interface TitleFx {
  resize(): void;
  start(): void;
  stop(): void;
  /** Spark burst from a point (CSS px inside the canvas). */
  burst(x: number, y: number, n?: number): void;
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
    dust: sprite('rgba(255,252,240,1)', 'rgba(255,240,255,.7)'),
    ember: sprite('rgba(255,248,210,1)', 'rgba(255,160,60,.85)'),
    firefly: sprite('rgba(250,255,200,1)', 'rgba(170,245,110,.75)'),
    spark: sprite('rgba(255,255,245,1)', 'rgba(255,196,80,.95)'),
  };
  const N = MAX_PARTICLES;
  const kind = new Uint8Array(N);
  const x = new Float32Array(N), y = new Float32Array(N), vx = new Float32Array(N), vy = new Float32Array(N);
  const life = new Float32Array(N), age = new Float32Array(N), size = new Float32Array(N), phase = new Float32Array(N);
  let W = 0, H = 0, dpr = 1;
  let raf = 0, last = 0, running = false, idle = false, intensity = 0, skipFrame = false, acc = 0;

  let cloth: ReturnType<typeof createCloth> | null = null;
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);

  function spawn(i: number, k: K, initial: boolean): void {
    kind[i] = k; age[i] = initial ? rnd(0, 6) : 0; phase[i] = rnd(0, 6.28);
    if (k === K.Dust) {
      x[i] = rnd(0, W); y[i] = rnd(0.05, 0.85) * H; vx[i] = rnd(-5, 9); vy[i] = rnd(-5, 3); life[i] = rnd(7, 14); size[i] = rnd(4, 9);
    } else if (k === K.Ember) {
      x[i] = rnd(0, W); y[i] = initial ? rnd(0.5, 1) * H : rnd(0.85, 1.02) * H; vx[i] = rnd(3, 14); vy[i] = -rnd(18, 46); life[i] = rnd(5, 10); size[i] = rnd(8, 15);
    } else {
      x[i] = rnd(0.05, 0.95) * W; y[i] = rnd(0.5, 0.9) * H; vx[i] = rnd(-8, 8); vy[i] = rnd(-8, 4); life[i] = rnd(8, 16); size[i] = rnd(16, 26);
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
      if (k === K.Spark) {
        const drag = Math.pow(0.3, dt);
        vx[i] *= drag; vy[i] = vy[i] * drag + 260 * dt;
        x[i] += vx[i] * dt; y[i] += vy[i] * dt;
        alpha = (1 - a01) * (1 - a01); img = sprites.spark;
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
        x[i] += vx[i] * dt; y[i] += vy[i] * dt;
        alpha = env * (0.35 + 0.35 * Math.sin(t * 1.3 + phase[i]));
        img = sprites.dust;
      } else if (k === K.Ember) {
        x[i] += (vx[i] + Math.sin(t * 1.4 + phase[i]) * 10) * dt; y[i] += vy[i] * dt;
        alpha = env * (0.55 + 0.4 * Math.sin(t * 7 + phase[i] * 3));
        s = size[i] * (1 - a01 * 0.5);
        img = sprites.ember;
      } else {
        x[i] += (vx[i] + Math.sin(t * 0.7 + phase[i]) * 14) * dt; y[i] += (vy[i] + Math.cos(t * 0.9 + phase[i]) * 10) * dt;
        const blink = 0.5 + 0.5 * Math.sin(t * 1.9 + phase[i] * 2);
        alpha = env * blink * blink * 0.95;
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
        age[slot] = 0; life[slot] = rnd(0.8, 1.6); size[slot] = rnd(18, 38); phase[slot] = 0;
      }
      if (!running && wantRun && !document.hidden) begin();
    },
    setIntensity(v) { intensity = v; if (W) fill(intensity > 0 && kind.every((k) => k === K.Dead)); },
    setIdle(v) { idle = v; },
    setCloth(art, layer) { cloth?.destroy(); cloth = createCloth(art, layer); },
    destroy() { wantRun = false; pause(); cloth?.destroy(); document.removeEventListener('visibilitychange', onVis); },
  };
}
