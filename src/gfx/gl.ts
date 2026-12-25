/** Small WebGL2 helpers for the living stage: programs with cached uniforms, textures, layers, CSS filter -> colour matrix. */
import { img, dims } from '../game/assets';

export type GL = WebGL2RenderingContext;
export type RGB = [number, number, number];
export type RGBA = [number, number, number, number];

export class Prog {
  readonly p: WebGLProgram;
  private loc = new Map<string, WebGLUniformLocation | null>();
  constructor(private gl: GL, vs: string, fs: string) {
    const p = gl.createProgram()!;
    const add = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); return s; };
    const a = add(gl.VERTEX_SHADER, vs), b = add(gl.FRAGMENT_SHADER, fs);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`[gfx] ${gl.getShaderInfoLog(a) || ''} ${gl.getShaderInfoLog(b) || ''} ${gl.getProgramInfoLog(p) || ''}`);
    this.p = p;
  }
  use(): this { this.gl.useProgram(this.p); return this; }
  private u(n: string): WebGLUniformLocation | null {
    let l = this.loc.get(n);
    if (l === undefined) { l = this.gl.getUniformLocation(this.p, n); this.loc.set(n, l); }
    return l;
  }
  i(n: string, v: number): this { this.gl.uniform1i(this.u(n), v); return this; }
  f(n: string, a: number): this { this.gl.uniform1f(this.u(n), a); return this; }
  v2(n: string, a: number, b: number): this { this.gl.uniform2f(this.u(n), a, b); return this; }
  v3(n: string, v: ArrayLike<number>): this { this.gl.uniform3f(this.u(n), v[0], v[1], v[2]); return this; }
  v4(n: string, a: number, b: number, c: number, d: number): this { this.gl.uniform4f(this.u(n), a, b, c, d); return this; }
  a3(n: string, v: Float32Array): this { this.gl.uniform3fv(this.u(n), v); return this; }
  a4(n: string, v: Float32Array): this { this.gl.uniform4fv(this.u(n), v); return this; }
}

/** An offscreen layer (premultiplied RGBA). */
export interface Layer { fb: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }
export function layer(gl: GL, w: number, h: number): Layer {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const fb = gl.createFramebuffer()!;
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  return { fb, tex, w, h };
}
export function freeLayer(gl: GL, l: Layer | null): void { if (l) { gl.deleteFramebuffer(l.fb); gl.deleteTexture(l.tex); } }

/** A loaded sprite: its texture, plus opaque sample points with their colours (particles are born on the figure itself). */
export interface Sprite { key: string; tex: WebGLTexture; w: number; h: number; pts: Array<[number, number]>; cols: RGB[] }

export function upload(gl: GL, src: TexImageSource, mip = true): WebGLTexture {
  const tex = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
  if (mip) gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return tex;
}

/** Decode an art key and turn it into a sprite. Rejects when the art is missing or the page may not read it. */
const idle = (fn: () => void): void => { if (typeof requestIdleCallback === 'function') requestIdleCallback(fn, { timeout: 1500 }); else setTimeout(fn, 400); };
export async function loadSprite(gl: GL, key: string, sample: boolean): Promise<Sprite> {
  const src = img(key), d = dims(key);
  if (!src) throw new Error(`[gfx] no art "${key}"`);
  const im = new Image();
  im.decoding = 'async';
  im.src = src;
  await im.decode();
  const w = im.naturalWidth || d?.w || 512, hh = im.naturalHeight || d?.h || 512;
  let from: TexImageSource = im;
  if (src.startsWith('data:image/svg')) { // vector art is rasterised at its catalogue size first
    const c = document.createElement('canvas');
    c.width = d?.w ?? w; c.height = d?.h ?? hh;
    c.getContext('2d')!.drawImage(im, 0, 0, c.width, c.height);
    from = c;
  }
  const pts: Array<[number, number]> = [], cols: RGB[] = [];
  // the points and colours only feed sparks, so they are read back when the page is idle: a readback stalls the fight's opening
  if (sample) idle(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 40;
    const x = c.getContext('2d', { willReadFrequently: true })!;
    x.drawImage(from as CanvasImageSource, 0, 0, 40, 40);
    const px = x.getImageData(0, 0, 40, 40).data;
    for (let i = 0; i < 1600; i++) if (px[i * 4 + 3] > 200) { pts.push([((i % 40) + 0.5) / 40, (Math.floor(i / 40) + 0.5) / 40]); cols.push([px[i * 4] / 255, px[i * 4 + 1] / 255, px[i * 4 + 2] / 255]); }
  });
  if (gl.isContextLost()) throw new Error('[gfx] context lost');
  return { key, tex: upload(gl, from), w: d?.w ?? w, h: d?.h ?? hh, pts, cols };
}

// ---------------------------------------------------------------- CSS filters as a colour matrix (canvas filters are not everywhere)
/** Rows r, g, b of a 3x4 colour matrix (last column is an offset). */
export type Mat = Float32Array;
export const IDENT = (): Mat => new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);
/** b after a */
export function mul(a: Mat, b: ArrayLike<number>): Mat {
  const o = new Float32Array(12);
  for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++) o[r * 4 + c] = b[r * 4] * a[c] + b[r * 4 + 1] * a[4 + c] + b[r * 4 + 2] * a[8 + c] + (c === 3 ? b[r * 4 + 3] : 0);
  return o;
}
const sat = (s: number) => [0.213 + 0.787 * s, 0.715 - 0.715 * s, 0.072 - 0.072 * s, 0, 0.213 - 0.213 * s, 0.715 + 0.285 * s, 0.072 - 0.072 * s, 0, 0.213 - 0.213 * s, 0.715 - 0.715 * s, 0.072 + 0.928 * s, 0];
const mixId = (m: number[], k: number) => m.map((v, i) => v * k + (i % 5 === 0 ? 1 - k : 0));

export function parseColor(s: string): RGBA | null {
  const m = /rgba?\(([^)]+)\)/.exec(s);
  if (m) { const v = m[1].split(/[\s,/]+/).filter(Boolean).map(Number); return [v[0] / 255, v[1] / 255, v[2] / 255, v[3] ?? 1]; }
  const x = /#([0-9a-f]{6})/i.exec(s);
  if (x) { const n = parseInt(x[1], 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1]; }
  return null;
}

/** Colour matrix of a CSS filter list; the strongest coloured drop-shadow comes back as `glow`. */
export function parseFilter(css: string): { m: Mat; glow: RGBA | null } {
  let m = IDENT(), glow: RGBA | null = null;
  const re = /([a-z-]+)\(((?:[^()]|\([^()]*\))*)\)/g;
  for (let r = re.exec(css); r; r = re.exec(css)) {
    const [, fn, arg] = r;
    const n = parseFloat(arg) / (arg.trim().endsWith('%') ? 100 : 1);
    if (fn === 'drop-shadow') {
      const c = parseColor(arg);
      if (c && Math.max(c[0], c[1], c[2]) > 0.25 && (!glow || c[3] > glow[3])) glow = c;
    } else if (fn === 'saturate') m = mul(m, sat(n));
    else if (fn === 'grayscale') m = mul(m, sat(1 - Math.min(1, n)));
    else if (fn === 'brightness') m = mul(m, [n, 0, 0, 0, 0, n, 0, 0, 0, 0, n, 0]);
    else if (fn === 'contrast') { const o = 0.5 - 0.5 * n; m = mul(m, [n, 0, 0, o, 0, n, 0, o, 0, 0, n, o]); }
    else if (fn === 'sepia') m = mul(m, mixId([0.393, 0.769, 0.189, 0, 0.349, 0.686, 0.168, 0, 0.272, 0.534, 0.131, 0], Math.min(1, n)));
    else if (fn === 'hue-rotate') {
      const a = ((arg.includes('rad') ? (n * 180) / Math.PI : n) * Math.PI) / 180, c = Math.cos(a), s = Math.sin(a);
      m = mul(m, [0.213 + c * 0.787 - s * 0.213, 0.715 - c * 0.715 - s * 0.715, 0.072 - c * 0.072 + s * 0.928, 0, 0.213 - c * 0.213 + s * 0.143, 0.715 + c * 0.285 + s * 0.14, 0.072 - c * 0.072 - s * 0.283, 0, 0.213 - c * 0.213 - s * 0.787, 0.715 - c * 0.715 + s * 0.715, 0.072 + c * 0.928 + s * 0.072, 0]);
    }
  }
  return { m, glow };
}

/** 64 px tiling random texture used by every noise lookup (linear + repeat). */
export function noiseTexture(gl: GL): WebGLTexture {
  const n = 64, d = new Uint8Array(n * n);
  let s = 1234567;
  for (let i = 0; i < d.length; i++) { s = (Math.imul(s, 1103515245) + 12345) >>> 0; d[i] = (s >>> 16) & 255; }
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, n, n, 0, gl.RED, gl.UNSIGNED_BYTE, d);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  return t;
}
