/** The dense text encoding of the single-file build: assets.ts decode91 must undo encode91 of scripts/build_single.py. */
import { describe, expect, it } from 'vitest';
import { decode91 } from '../src/game/assets';

const bytes = (n: number) => Uint8Array.from({ length: n }, (_, i) => (i * i * 7 + i * 31 + (i >> 3)) & 255);
const ABC = Array.from({ length: 0x7f - 0x21 }, (_, i) => String.fromCharCode(0x21 + i)).filter((c) => !'&<\\'.includes(c)).join('');

/** encode91 of build_single.py, bit by bit. */
function encode(b: Uint8Array): string {
  let s = '';
  for (let i = 0; i < b.length * 8; i += 13) {
    let v = 0;
    for (let k = 0; k < 13; k++) if (((b[(i + k) >> 3] ?? 0) >> ((i + k) & 7)) & 1) v |= 1 << k;
    s += ABC[v % 91] + ABC[Math.floor(v / 91)];
  }
  return s;
}

describe('single-file dense encoding', () => {
  it('decodes what the build script wrote', () => {
    const fromBuild = "t2x)FpGFWX,8{fgFiMvf'y%sU2-]cGp-RfIL)Qh8aF%\"cpM+Qvx|WV!LEe+Bu(~?f!eVo,}Y\"ac^#zFjp('60/lRjgnwdf?N2'E29_DG,K$1A2NIZ|WKG^$1W9%!";
    expect(Array.from(decode91(fromBuild, 100))).toEqual(Array.from(bytes(100)));
    expect(encode(bytes(100))).toBe(fromBuild);
  });
  it('round-trips every length around the 13-bit boundary', () => {
    for (let n = 0; n <= 40; n++) expect(Array.from(decode91(encode(bytes(n)), n))).toEqual(Array.from(bytes(n)));
  });
  it('round-trips all-ones data and never writes a character that could end the data block', () => {
    const ones = new Uint8Array(1000).fill(255);
    const text = encode(ones) + encode(bytes(5000));
    expect(Array.from(decode91(encode(ones), 1000))).toEqual(Array.from(ones));
    expect(/[<&\\\s\u0000-\u0020\u007f-\uffff]/.test(text)).toBe(false);
  });
});
