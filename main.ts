// THE WORLD IN ONE PAGE — a one-page newspaper front page that sums up the
// world news of Saturday 5 December 2026 as a single 1024x1024 PNG.
//
// The program draws every pixel itself: a small software rasteriser over an
// RGB framebuffer, a hand-built 5x7 bitmap typeface, flat-code illustrations
// for each story, and a PNG encoder built on node:zlib. No image assets, no
// network, standard library only, fully deterministic: two runs write the
// same bytes.
//
// Stories (all first reported on 5 December 2026; sources are printed on the
// page beside each story):
//   LEAD  China: truck fire in a Fujian highway tunnel kills 26 (state media)
//   Kyiv: Russian evening attack kills 2, wounds at least 11 (Le Monde)
//   Strait of Hormuz: US F-16 crashes, pilot rescued (wire reports)
//   Pakistan: separatists hold 30 hostage at the Reko Diq mine (wire reports)
//   Russia: blast at the Sarov nuclear research centre kills 5 (Politico)
//   USA: Fort Hood shooter Nidal Hasan executed by firing squad (Reuters)
//   Tunisia: at least 23 migrants die in a boat sinking (wire reports)
//   Sport: Ghana and South Africa advance in the Women's World Cup playoffs
//          (Reuters, 5 Dec 2026 19:15 UTC)
//
// Run locally:  MAKEFUN_OUTPUT_DIR=out node main.ts   (writes out/entry.png)

import { deflateSync } from 'node:zlib';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// ---------------------------------------------------------------- PNG codec

const CRC_TABLE: Int32Array = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c;
  }
  return t;
})();

function crc32(buf: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Uint8Array {
  const out = new Uint8Array(12 + data.length);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, data.length);
  for (let i = 0; i < 4; i++) out[4 + i] = type.charCodeAt(i);
  out.set(data, 8);
  const body = out.subarray(4, 8 + data.length);
  dv.setUint32(8 + data.length, crc32(body));
  return out;
}

function encodePng(w: number, h: number, rgb: Uint8Array): Uint8Array {
  const sig = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = new Uint8Array(13);
  const dv = new DataView(ihdr.buffer);
  dv.setUint32(0, w);
  dv.setUint32(4, h);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // colour type: truecolour RGB
  const raw = new Uint8Array(h * (1 + w * 3));
  for (let y = 0; y < h; y++) {
    raw[y * (1 + w * 3)] = 0; // filter: none
    raw.set(rgb.subarray(y * w * 3, (y + 1) * w * 3), y * (1 + w * 3) + 1);
  }
  const idat = deflateSync(raw, { level: 9 });
  const parts = [sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', new Uint8Array(idat)), pngChunk('IEND', new Uint8Array(0))];
  const total = parts.reduce((a, p) => a + p.length, 0);
  const out = new Uint8Array(total);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

// ------------------------------------------------------------ framebuffer

const W = 1024;
const H = 1024;
const fb = new Uint8Array(W * H * 3);

type Rgb = [number, number, number];
const PAPER: Rgb = [246, 241, 227];
const INK: Rgb = [20, 22, 26];
const RED: Rgb = [179, 39, 30];
const BLUE: Rgb = [29, 78, 137];
const SKY: Rgb = [168, 200, 226];
const SEA: Rgb = [64, 116, 164];
const ORANGE: Rgb = [224, 123, 36];
const YELLOW: Rgb = [240, 183, 49];
const GREY: Rgb = [107, 111, 118];
const LGREY: Rgb = [203, 199, 186];
const TEAL: Rgb = [31, 122, 109];
const GREEN: Rgb = [58, 132, 66];
const BROWN: Rgb = [122, 84, 50];
const WHITE: Rgb = [255, 255, 255];
const BLACK: Rgb = [10, 10, 12];
const SMOKE: Rgb = [88, 90, 96];

function px(x: number, y: number, c: Rgb): void {
  if (x < 0 || y < 0 || x >= W || y >= H) return;
  const i = (y * W + x) * 3;
  fb[i] = c[0];
  fb[i + 1] = c[1];
  fb[i + 2] = c[2];
}

function rect(x: number, y: number, w: number, h: number, c: Rgb): void {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) px(i, j, c);
}

function hline(x: number, y: number, w: number, c: Rgb, t = 1): void {
  rect(x, y, w, t, c);
}

function vline(x: number, y: number, h: number, c: Rgb, t = 1): void {
  rect(x, y, t, h, c);
}

function line(x0: number, y0: number, x1: number, y1: number, c: Rgb, t = 1): void {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const steps = Math.max(Math.abs(dx), Math.abs(dy), 1);
  for (let s = 0; s <= steps; s++) {
    const x = Math.round(x0 + (dx * s) / steps);
    const y = Math.round(y0 + (dy * s) / steps);
    for (let a = 0; a < t; a++) for (let b = 0; b < t; b++) px(x + a, y + b, c);
  }
}

function circle(cx: number, cy: number, r: number, c: Rgb, fill = true): void {
  for (let y = -r; y <= r; y++) {
    for (let x = -r; x <= r; x++) {
      const d = x * x + y * y;
      if (fill ? d <= r * r : d <= r * r && d >= (r - 2) * (r - 2)) px(cx + x, cy + y, c);
    }
  }
}

function tri(x0: number, y0: number, x1: number, y1: number, x2: number, y2: number, c: Rgb): void {
  const minX = Math.max(0, Math.min(x0, x1, x2));
  const maxX = Math.min(W - 1, Math.max(x0, x1, x2));
  const minY = Math.max(0, Math.min(y0, y1, y2));
  const maxY = Math.min(H - 1, Math.max(y0, y1, y2));
  const area = (x1 - x0) * (y2 - y0) - (y1 - y0) * (x2 - x0);
  if (area === 0) return;
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) {
      const w0 = ((x1 - x) * (y2 - y) - (y1 - y) * (x2 - x)) / area;
      const w1 = ((x2 - x) * (y0 - y) - (y2 - y) * (x0 - x)) / area;
      const w2 = 1 - w0 - w1;
      if (w0 >= 0 && w1 >= 0 && w2 >= 0) px(x, y, c);
    }
  }
}

function ring(cx: number, cy: number, rx: number, ry: number, c: Rgb, t = 2): void {
  for (let a = 0; a < 360; a += 1) {
    const rad = (a * Math.PI) / 180;
    const x = Math.round(cx + rx * Math.cos(rad));
    const y = Math.round(cy + ry * Math.sin(rad));
    for (let i = 0; i < t; i++) px(x + i, y, c);
  }
}

// ------------------------------------------------------------- typeface
// A hand-drawn 5x7 bitmap face. Each glyph is 7 rows of 5 bits, top to bottom.

const GLYPHS: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11100', '10010', '10001', '10001', '10001', '10010', '11100'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '01010', '00100', '00100', '01010', '10001', '10001'],
  Y: ['10001', '01010', '00100', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11111', '00010', '00100', '00010', '00001', '10001', '01110'],
  '4': ['00010', '00110', '01010', '10001', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  ',': ['00000', '00000', '00000', '00000', '01100', '00100', '01000'],
  "'": ['00100', '00100', '01000', '00000', '00000', '00000', '00000'],
  '-': ['00000', '00000', '00000', '01110', '00000', '00000', '00000'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  '!': ['00100', '00100', '00100', '00100', '00100', '00000', '00100'],
  '?': ['01110', '10001', '00001', '00110', '00100', '00000', '00100'],
  '(': ['00010', '00100', '01000', '01000', '01000', '00100', '00010'],
  ')': ['01000', '00100', '00010', '00010', '00010', '00100', '01000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '%': ['11001', '11010', '00010', '00100', '01000', '01011', '10011'],
  '+': ['00000', '00100', '00100', '01110', '00100', '00100', '00000'],
  '&': ['01100', '10010', '10100', '01000', '10101', '10010', '01101'],
  '|': ['00100', '00100', '00100', '00100', '00100', '00100', '00100'],
  '$': ['00100', '01111', '10100', '01110', '00101', '11110', '00100'],
  '"': ['01010', '01010', '01010', '00000', '00000', '00000', '00000'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000'],
};

const ADV = 6; // glyph advance in font units (5 px glyph + 1 px gap)

function textWidth(s: string, scale: number): number {
  return s.length * ADV * scale - scale;
}

function drawText(x: number, y: number, s: string, scale: number, c: Rgb, bold = false): void {
  const up = s.toUpperCase();
  for (let n = 0; n < up.length; n++) {
    const g = GLYPHS[up[n]!] ?? GLYPHS[' '];
    const gx = x + n * ADV * scale;
    for (let r = 0; r < 7; r++) {
      const row = g![r]!;
      for (let col = 0; col < 5; col++) {
        if (row[col] !== '1') continue;
        const wdt = bold && scale >= 2 ? scale + 1 : scale;
        rect(gx + col * scale, y + r * scale, wdt, scale, c);
      }
    }
  }
}

function drawCentered(cx: number, y: number, s: string, scale: number, c: Rgb, bold = false): void {
  drawText(Math.round(cx - textWidth(s, scale) / 2), y, s, scale, c, bold);
}

function drawRight(right: number, y: number, s: string, scale: number, c: Rgb, bold = false): void {
  drawText(right - textWidth(s, scale), y, s, scale, c, bold);
}

// Word-wrap `s` into lines of at most `maxChars`; returns the lines.
function wrap(s: string, maxChars: number): string[] {
  const words = s.split(' ');
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (cur === '') cur = w;
    else if (cur.length + 1 + w.length <= maxChars) cur += ' ' + w;
    else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur !== '') lines.push(cur);
  return lines;
}

function drawWrapped(x: number, y: number, s: string, scale: number, c: Rgb, maxChars: number, lineGap: number, bold = false): number {
  const lines = wrap(s, maxChars);
  lines.forEach((ln, i) => drawText(x, y + i * (7 * scale + lineGap), ln, scale, c, bold));
  return y + lines.length * (7 * scale + lineGap);
}

// ---------------------------------------------------------- illustrations
// Every picture is drawn from flat shapes in code: no photos, no assets.

function iconKyiv(x: number, y: number): void {
  rect(x, y, 80, 80, SKY);
  rect(x + 4, y + 34, 16, 42, GREY);
  rect(x + 24, y + 24, 14, 52, SMOKE);
  rect(x + 56, y + 40, 18, 36, GREY);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) rect(x + 8 + i * 5, y + 40 + j * 9, 3, 4, YELLOW);
  const cx = x + 47;
  const cy = y + 22;
  for (let a = 0; a < 8; a++) {
    const rad = (a * Math.PI) / 4;
    line(cx, cy, Math.round(cx + 13 * Math.cos(rad)), Math.round(cy + 13 * Math.sin(rad)), ORANGE, 3);
  }
  circle(cx, cy, 6, YELLOW);
  circle(x + 66, y + 14, 7, SMOKE);
  circle(x + 72, y + 10, 5, SMOKE);
  rect(x, y + 76, 80, 4, INK);
}

function iconJet(x: number, y: number): void {
  rect(x, y, 80, 80, SKY);
  rect(x, y + 56, 80, 24, SEA);
  line(x, y + 62, x + 80, y + 62, WHITE, 2);
  line(x, y + 70, x + 80, y + 70, WHITE, 2);
  // jet silhouette, nose down toward the sea
  tri(x + 14, y + 10, x + 30, y + 16, x + 18, y + 24, INK);
  tri(x + 24, y + 14, x + 44, y + 30, x + 34, y + 34, INK);
  tri(x + 16, y + 20, x + 8, y + 32, x + 22, y + 28, INK);
  // parachute and pilot
  ring(x + 58, y + 18, 13, 7, RED, 3);
  line(x + 47, y + 20, x + 58, y + 32, INK, 2);
  line(x + 69, y + 20, x + 58, y + 32, INK, 2);
  circle(x + 58, y + 36, 4, INK);
  line(x + 58, y + 40, x + 58, y + 48, INK, 2);
}

function iconMine(x: number, y: number): void {
  rect(x, y, 80, 80, SKY);
  tri(x - 4, y + 56, x + 26, y + 22, x + 52, y + 56, BROWN);
  tri(x + 30, y + 56, x + 56, y + 28, x + 84, y + 56, GREY);
  rect(x, y + 56, 80, 24, BROWN);
  // headframe tower
  line(x + 40, y + 58, x + 47, y + 26, INK, 3);
  line(x + 62, y + 58, x + 55, y + 26, INK, 3);
  line(x + 44, y + 40, x + 58, y + 40, INK, 2);
  circle(x + 51, y + 24, 6, INK, false);
  line(x + 51, y + 30, x + 51, y + 46, INK, 2);
  rect(x + 46, y + 46, 10, 8, RED);
}

function iconAtom(x: number, y: number): void {
  rect(x, y, 80, 80, [226, 232, 238]);
  rect(x + 6, y + 52, 68, 24, GREY);
  rect(x + 30, y + 38, 20, 14, SMOKE);
  ring(x + 40, y + 26, 30, 11, BLUE, 3);
  ring(x + 40, y + 26, 11, 30, BLUE, 3);
  circle(x + 40, y + 26, 6, RED);
  // blast flash above the roofline
  tri(x + 58, y + 34, x + 66, y + 44, x + 54, y + 44, ORANGE);
  tri(x + 63, y + 30, x + 72, y + 42, x + 60, y + 42, YELLOW);
  circle(x + 16, y + 44, 6, SMOKE);
  circle(x + 22, y + 40, 5, SMOKE);
}

function iconFlag(x: number, y: number): void {
  rect(x, y, 80, 80, SKY);
  rect(x + 10, y + 12, 60, 40, WHITE);
  for (let i = 0; i < 4; i++) rect(x + 10, y + 12 + i * 11, 60, 5, RED);
  rect(x + 10, y + 12, 26, 21, BLUE);
  for (let r = 0; r < 3; r++) for (let cix = 0; cix < 4; cix++) rect(x + 13 + cix * 6, y + 15 + r * 6, 3, 3, WHITE);
  vline(x + 10, y + 12, 62, INK, 3);
  rect(x, y + 74, 80, 6, INK);
}

function iconBoat(x: number, y: number): void {
  rect(x, y, 80, 80, SKY);
  rect(x, y + 48, 80, 32, SEA);
  for (let wv = 0; wv < 4; wv++) line(x + 4 + wv * 20, y + 58, x + 14 + wv * 20, y + 58, WHITE, 2);
  for (let wv = 0; wv < 3; wv++) line(x + 12 + wv * 24, y + 68, x + 22 + wv * 24, y + 68, WHITE, 2);
  // small boat, low in the water
  tri(x + 16, y + 44, x + 64, y + 44, x + 54, y + 56, BROWN);
  tri(x + 16, y + 44, x + 26, y + 56, x + 54, y + 56, BROWN);
  vline(x + 40, y + 20, 24, INK, 2);
  tri(x + 42, y + 21, x + 42, y + 42, x + 58, y + 42, RED);
  circle(x + 30, y + 38, 3, INK);
  circle(x + 48, y + 38, 3, INK);
}

function iconBall(x: number, y: number): void {
  rect(x, y, 80, 80, GREEN);
  hline(x, y + 40, 80, WHITE, 2);
  circle(x + 40, y + 40, 26, WHITE);
  circle(x + 40, y + 40, 8, INK);
  circle(x + 40, y + 22, 4, INK);
  circle(x + 40, y + 58, 4, INK);
  circle(x + 24, y + 40, 4, INK);
  circle(x + 56, y + 40, 4, INK);
}

function leadArt(x: number, y: number, w: number, h: number): void {
  rect(x, y, w, h, BLACK);
  // tunnel bore: a stepped arch of pale concrete on dark rock
  rect(x + 108, y + 10, w - 216, 12, [52, 54, 60]);
  rect(x + 68, y + 20, w - 136, 12, [52, 54, 60]);
  rect(x + 28, y + 30, w - 56, h - 30, [52, 54, 60]);
  rect(x + 122, y + 24, w - 244, 12, [30, 31, 36]);
  rect(x + 86, y + 34, w - 172, 12, [30, 31, 36]);
  rect(x + 48, y + 44, w - 96, h - 44, [30, 31, 36]);
  // road and centre line
  rect(x + 46, y + h - 22, w - 92, 4, [70, 72, 78]);
  for (let d = 0; d < 9; d++) rect(x + 70 + d * 44, y + h - 13, 22, 3, YELLOW);
  // the burning truck: trailer, cab, wheels
  const tx = x + 120;
  const ty = y + h - 62;
  rect(tx, ty, 190, 40, [214, 216, 220]);
  rect(tx + 190, ty + 12, 44, 28, RED);
  rect(tx + 202, ty + 16, 16, 10, SKY);
  circle(tx + 34, y + h - 22, 10, BLACK);
  circle(tx + 160, y + h - 22, 10, BLACK);
  circle(tx + 214, y + h - 22, 10, BLACK);
  // flames along the trailer roof
  for (let f = 0; f < 7; f++) {
    const fx = tx + 12 + f * 26;
    tri(fx, ty, fx + 12, ty - 30 - (f % 3) * 8, fx + 24, ty, ORANGE);
    tri(fx + 5, ty, fx + 12, ty - 18 - (f % 2) * 6, fx + 19, ty, YELLOW);
  }
  tri(tx + 196, ty + 10, tx + 210, ty - 16, tx + 224, ty + 10, RED);
  // smoke rolling to the tunnel mouth
  circle(x + 90, y + 34, 16, SMOKE);
  circle(x + 120, y + 26, 12, SMOKE);
  circle(x + w - 96, y + 30, 14, SMOKE);
  circle(x + w - 70, y + 38, 10, SMOKE);
  // a second car, headlights on, stopped behind
  rect(x + w - 150, y + h - 48, 56, 24, BLUE);
  circle(x + w - 138, y + h - 24, 8, BLACK);
  circle(x + w - 108, y + h - 24, 8, BLACK);
  circle(x + w - 148, y + h - 40, 3, YELLOW);
  circle(x + w - 98, y + h - 40, 3, YELLOW);
}

// ---------------------------------------------------------------- layout

function panel(x: number, y: number, strip: Rgb, label: string, head: string[], body: string, icon: (ix: number, iy: number) => void): void {
  const w = 304;
  hline(x, y, w, INK, 2);
  rect(x, y + 4, w, 24, strip);
  drawText(x + 8, y + 9, label, 2, WHITE, true);
  head.forEach((ln, i) => drawText(x + 2, y + 38 + i * 26, ln, 3, INK, true));
  icon(x + 2, y + 96);
  drawWrapped(x + 94, y + 98, body, 2, INK, 17, 3);
}

function drawPage(): void {
  rect(0, 0, W, H, PAPER);
  // double frame
  for (let i = 0; i < W; i++) {
    px(i, 10, INK);
    px(i, 13, INK);
    px(i, H - 11, INK);
    px(i, H - 14, INK);
  }
  for (let j = 0; j < H; j++) {
    px(10, j, INK);
    px(13, j, INK);
    px(W - 11, j, INK);
    px(W - 14, j, INK);
  }

  // masthead
  drawCentered(512, 28, 'THE WORLD IN ONE PAGE', 7, INK, true);
  hline(40, 86, 944, INK, 3);
  drawCentered(512, 96, 'ALL THE NEWS OF ONE DAY - DRAWN IN CODE, NO PHOTOS', 2, GREY);
  hline(40, 118, 944, INK, 1);

  // date band
  rect(40, 126, 944, 44, INK);
  drawText(58, 140, 'EST. 2026', 2, LGREY);
  drawCentered(512, 137, 'SATURDAY 5 DECEMBER 2026', 3, WHITE, true);
  drawRight(966, 140, 'ONE IMAGE', 2, LGREY);

  // lead story
  drawText(40, 186, 'LEAD STORY - CHINA', 3, RED, true);
  drawRight(984, 190, 'FUJIAN PROVINCE, SOUTH CHINA', 2, GREY);
  drawText(40, 216, 'TUNNEL FIRE KILLS 26', 6, INK, true);
  drawText(40, 268, 'AS TRUCK BURNS IN FUJIAN', 6, INK, true);
  leadArt(40, 326, 452, 128);
  drawWrapped(
    516,
    326,
    'A SEMI-TRAILER CAUGHT FIRE INSIDE A HIGHWAY TUNNEL IN FUJIAN ON FRIDAY EVENING. THE BLAZE SPREAD TO OTHER VEHICLES AND 26 PEOPLE DIED, MOST FROM SMOKE INHALATION. THE DRIVER WAS ARRESTED.',
    2,
    INK,
    38,
    4,
  );
  drawText(516, 440, 'SOURCE: STATE MEDIA, 5 DEC', 2, GREY);
  hline(40, 466, 944, INK, 3);

  // six panels, two rows of three
  panel(40, 480, BLUE, 'UKRAINE - LE MONDE', ['RUSSIAN ATTACK', 'HITS KYIV AGAIN'], 'AN EVENING ATTACK KILLED TWO AND WOUNDED AT LEAST 11.', iconKyiv);
  panel(360, 480, TEAL, 'HORMUZ - WIRE NEWS', ['US F-16 CRASHES', 'NEAR HORMUZ'], 'A US F-16 CRASHED NEAR THE STRAIT. THE PILOT WAS RESCUED.', iconJet);
  panel(680, 480, BROWN, 'PAKISTAN - WIRE NEWS', ['30 HOSTAGES HELD', 'AT REKO DIQ MINE'], 'SEPARATISTS TOOK 30 HOSTAGE AT THE MINE, TWO AUSTRALIAN.', iconMine);
  panel(40, 660, SMOKE, 'RUSSIA - POLITICO', ['BLAST KILLS FIVE', 'AT SAROV CENTRE'], 'EXPLOSION AT THE SAROV NUCLEAR CENTRE KILLS FIVE.', iconAtom);
  panel(360, 660, BLUE, 'USA - REUTERS', ['FORT HOOD SHOOTER', 'IS EXECUTED'], 'FIRST US MILITARY EXECUTION SINCE 1961, BY FIRING SQUAD.', iconFlag);
  panel(680, 660, SEA, 'TUNISIA - WIRE NEWS', ['23 MIGRANTS DIE', 'IN BOAT SINKING'], 'A MIGRANT BOAT SANK: 23 DEAD, FOUR OF THEM CHILDREN.', iconBoat);
  hline(40, 846, 944, INK, 3);

  // bottom strip: sport + also today
  rect(40, 854, 596, 24, GREEN);
  drawText(48, 859, 'SPORT - REUTERS, MOROCCO', 2, WHITE, true);
  iconBall(40, 886);
  drawText(132, 886, 'GHANA + SOUTH AFRICA', 3, INK, true);
  drawText(132, 912, 'NEAR WORLD CUP 2027', 3, INK, true);
  drawWrapped(132, 942, "ZAKARIA HIT FIVE AS GHANA WON 7-0; SOUTH AFRICA WON 3-0.", 2, INK, 42, 3);

  vline(652, 854, 112, INK, 2);
  drawText(668, 856, 'ALSO TODAY', 3, RED, true);
  drawText(668, 886, '- US JOBS -6,000 IN NOV.', 2, INK);
  drawText(668, 908, '- JOBLESS RATE FALLS TO 4.0%', 2, INK);
  drawText(668, 930, '- S+P 500 -1.5%, NASDAQ -2.4%', 2, INK);
  drawText(668, 952, '- BOLTON JAILED 6 MONTHS', 2, INK);

  // footer: date and sources, stated plainly for the reader
  drawCentered(512, 978, 'EVERY STORY ON THIS PAGE WAS REPORTED ON SATURDAY 5 DECEMBER 2026', 2, INK, true);
  drawCentered(512, 997, 'SOURCES: REUTERS - LE MONDE - POLITICO - STATE MEDIA - WIRES', 1, GREY);
}

// ------------------------------------------------------------------ main

drawPage();
const outDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, 'entry.png'), encodePng(W, H, fb));
