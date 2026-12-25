/**
 * The rendered board set (scripts/blender/board_blocks.py, packed by board_pack.py) and how it reaches the page.
 *
 * Each sprite is referenced once, from one injected stylesheet, so a data URI (single-file build) is parsed a single
 * time and every tile shares it. The rules are gated behind `html.bk-on`, which is only set once the four blocks have
 * decoded: until then (and if anything fails to load) the CSS crystal material in combat_frost.css draws the board.
 * The same images feed the clear canvas (board_fx.ts).
 */
import { has, img } from '../game/assets';

const BLOCKS = [1, 2, 3, 4] as const;
/** selector (inside html.bk-on) -> sprite */
const RULES: ReadonlyArray<readonly [string, string]> = [
  ...BLOCKS.map((c) => [`.tile.c${c}`, `bk_${c}`] as const),
  ...BLOCKS.map((c) => [`.tile.c${c}::before,.bk-on .ghost.ok.c${c}`, `bk_${c}h`] as const),
  ['.board .cell:not(.tile)', 'bk_well'],
  ['.board .cell.stone:not(.tile)', 'bk_stone'],
  ['.board .cell.stone.cracked:not(.tile)', 'bk_crack'],
  ['.board .cell.reserved:not(.tile):not(.stone)', 'bk_hex'],
  ['.cell .gem.gem', 'bk_gem'],
  ['.cell .gem.heart', 'bk_heart'],
  ['.cell .thorn', 'bk_thorn'],
  ['.board::before', 'bk_frame'],
];

export interface BoardSprites {
  /** charged (lit) block per colour id 1..4; index 0 unused */
  hot: (HTMLImageElement | null)[];
  /** 8 tumble frames across, 12 rows: three shapes per element */
  shards: HTMLImageElement | null;
}
/** frame size of the shard atlas, in atlas px */
export const SHARD_PX = 56;
const sprites: BoardSprites = { hot: [null, null, null, null, null], shards: null };
let started: Promise<boolean> | null = null;
let ready = false;

const load = (key: string): Promise<HTMLImageElement | null> => {
  const src = img(key);
  if (!src) return Promise.resolve(null);
  return new Promise((res) => {
    const im = new Image();
    im.onload = () => { (im.decode ? im.decode().catch(() => undefined) : Promise.resolve()).then(() => res(im)); };
    im.onerror = () => res(null);
    im.src = src;
  });
};

/** Loads and installs the set once; safe to call from anywhere, any number of times. Resolves true when the renders are on screen. */
export function ensureBoardArt(): Promise<boolean> {
  if (started) return started;
  if (typeof Image === 'undefined' || typeof document === 'undefined' || !has('bk_1')) return Promise.resolve(false);
  // single-file build: the data blocks may not be parsed yet, so a first call that finds nothing tries again later
  if (!img('bk_1') || !img('sw_car')) return Promise.resolve(false);
  started = (async () => {
    const [plain, hot, shards] = await Promise.all([
      Promise.all(BLOCKS.map((c) => load(`bk_${c}`))), Promise.all(BLOCKS.map((c) => load(`bk_${c}h`))), load('bk_shards'),
      load('bk_well'), load('bk_frame'),
    ]);
    if (plain.some((x) => !x)) { started = null; return false; }
    hot.forEach((im, i) => { sprites.hot[i + 1] = im ?? plain[i]; });
    sprites.shards = shards;
    const css = RULES.filter(([, key]) => has(key)).map(([sel, key]) => `.bk-on ${sel}{background-image:url("${img(key)}")!important}`);
    if (has('sw_house')) css.push(`.bk-on .tscale.sw .thouse{border-image-source:url("${img('sw_house')}")}`);
    if (has('sw_car')) css.push(`.bk-on .tscale.sw .tgem{background-image:url("${img('sw_car')}")!important}`);
    const st = document.createElement('style');
    st.id = 'board-art';
    st.textContent = css.join('\n');
    document.head.appendChild(st);
    document.documentElement.classList.add('bk-on');
    ready = true;
    return true;
  })();
  return started;
}

/** The decoded sprites, or null while the fallback material is in use. */
export function boardSprites(): BoardSprites | null { return ready ? sprites : null; }
