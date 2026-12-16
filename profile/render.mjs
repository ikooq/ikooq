// Draws every profile card twice (light and dark) into profile/cards/ and writes README.md.
// Reads profile/config.json and, if present, profile/data/github.json (from fetch.mjs).
// With no fetched data it uses sample data and labels those cards "Sample data".
import fs from 'node:fs/promises';
import fss from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.dirname(HERE);
const CARDS_DIR = path.join(HERE, 'cards');
const DATA_FILE = path.join(HERE, 'data', 'github.json');
const FONT_ROOT = path.join(REPO, 'node_modules', '@fontsource', 'jetbrains-mono');

const config = JSON.parse(await fs.readFile(path.join(HERE, 'config.json'), 'utf8'));
let data = null;
try {
  data = JSON.parse(await fs.readFile(DATA_FILE, 'utf8'));
} catch {
  data = null;
}
const SAMPLE = !data; // sample data is filled in below, once the helpers it needs exist

// ---------------------------------------------------------------- colours
const THEMES = {
  light: {
    name: 'light',
    card: '#FBF3EC',
    border: '#EAD3CC',
    text: '#1E0B0C',
    muted: '#7A5E5A',
    sq: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'],
    lit: '#E1141A',
    accent: '#E1141A',
    langs: ['#9A0B10', '#E1141A', '#F08A80', '#F7C6BF', '#E3D2CC'],
  },
  dark: {
    name: 'dark',
    card: '#140A0B',
    border: '#2E1A1C',
    text: '#FBF3EC',
    muted: '#A98F8B',
    sq: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'],
    lit: '#E1141A',
    accent: '#FF5A5E',
    langs: ['#FF5A5E', '#E1141A', '#9A1218', '#5A0D12', '#3A2325'],
  },
};

// ---------------------------------------------------------------- small helpers
const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const r1 = (n) => Math.round(n * 10) / 10;
const hexToRgb = (h) => [0, 2, 4].map((i) => parseInt(h.replace('#', '').slice(i, i + 2), 16));
const rgbToHex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('').toUpperCase();
const mix = (a, b, t) => {
  const A = hexToRgb(a);
  const B = hexToRgb(b);
  return rgbToHex(A.map((v, i) => v + (B[i] - v) * t));
};
function ramp(stops, n) {
  return Array.from({ length: n }, (_, i) => {
    const t = (i / (n - 1)) * (stops.length - 1);
    const k = Math.min(Math.floor(t), stops.length - 2);
    return mix(stops[k], stops[k + 1], t - k);
  });
}
const sha1 = (s) => crypto.createHash('sha1').update(String(s)).digest('hex');
function rng(seed) {
  let a = parseInt(sha1(seed).slice(0, 8), 16);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const fit = (s, max) => {
  s = String(s);
  return s.length <= max ? s : s.slice(0, Math.max(0, max - 1)).trimEnd() + '…';
};
function wrap(s, max, lines) {
  const words = String(s).split(/\s+/).filter(Boolean);
  const out = [];
  let cur = '';
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (next.length <= max) cur = next;
    else {
      if (cur) out.push(cur);
      cur = w.length > max ? fit(w, max) : w;
    }
  }
  if (cur) out.push(cur);
  if (out.length > lines) {
    const kept = out.slice(0, lines);
    kept[lines - 1] = fit(kept[lines - 1] + ' ' + out[lines], max);
    if (!kept[lines - 1].endsWith('…')) kept[lines - 1] = fit(kept[lines - 1] + '…', max);
    return kept;
  }
  return out;
}
const fmtDay = (iso, year = false) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(year ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  });
function fmtRange(a, b) {
  if (!a) return 'no streak yet';
  const sameYear = a.slice(0, 4) === b.slice(0, 4);
  if (a === b) return fmtDay(a, true);
  return sameYear ? `${fmtDay(a)} – ${fmtDay(b)}, ${b.slice(0, 4)}` : `${fmtDay(a, true)} – ${fmtDay(b, true)}`;
}
const fmtNum = (n) => Number(n).toLocaleString('en-US');

// ---------------------------------------------------------------- font (JetBrains Mono, subset per card)
const FACE_ORDER = ['latin', 'latin-ext', 'cyrillic', 'cyrillic-ext', 'greek', 'vietnamese'];
function loadFaces(weight) {
  const css = fss.readFileSync(path.join(FONT_ROOT, `${weight}.css`), 'utf8');
  const faces = [];
  for (const m of css.matchAll(/@font-face\s*{([^}]*)}/g)) {
    const file = m[1].match(/url\(\.\/files\/([^)]+\.woff2)\)/)?.[1];
    const range = m[1].match(/unicode-range:\s*([^;]+);/)?.[1];
    if (!file || !range) continue;
    const subset = FACE_ORDER.find((s) => file === `jetbrains-mono-${s}-${weight}-normal.woff2`);
    if (!subset) continue;
    const ranges = range.split(',').map((part) => {
      const [a, b] = part.trim().replace(/^U\+/i, '').split('-');
      return [parseInt(a, 16), parseInt(b ?? a, 16)];
    });
    faces.push({ file, subset, ranges });
  }
  return faces.sort((x, y) => FACE_ORDER.indexOf(x.subset) - FACE_ORDER.indexOf(y.subset));
}
const FACES = { 400: loadFaces(400), 700: loadFaces(700) };
const fontFiles = new Map();
const subsetCache = new Map();
function unicodeRange(chars) {
  const cps = [...new Set(chars.map((c) => c.codePointAt(0)))].sort((a, b) => a - b);
  const parts = [];
  for (let i = 0; i < cps.length; i++) {
    let j = i;
    while (j + 1 < cps.length && cps[j + 1] === cps[j] + 1) j++;
    const hex = (n) => n.toString(16).toUpperCase();
    parts.push(i === j ? `U+${hex(cps[i])}` : `U+${hex(cps[i])}-${hex(cps[j])}`);
    i = j;
  }
  return parts.join(',');
}
async function fontCss(charsByWeight) {
  const out = [];
  for (const [weight, set] of Object.entries(charsByWeight)) {
    if (!set.size) continue;
    const groups = new Map();
    for (const ch of set) {
      const cp = ch.codePointAt(0);
      if (cp < 0x20) continue;
      const face = FACES[weight].find((f) => f.ranges.some(([a, b]) => cp >= a && cp <= b));
      if (!face) continue; // falls back to the system monospace font
      if (!groups.has(face)) groups.set(face, []);
      groups.get(face).push(ch);
    }
    for (const [face, chs] of groups) {
      chs.sort();
      const text = chs.join('');
      const key = `${weight}|${face.file}|${text}`;
      let b64 = subsetCache.get(key);
      if (!b64) {
        if (!fontFiles.has(face.file)) fontFiles.set(face.file, await fs.readFile(path.join(FONT_ROOT, 'files', face.file)));
        b64 = (await subsetFont(fontFiles.get(face.file), text, { targetFormat: 'woff2' })).toString('base64');
        subsetCache.set(key, b64);
      }
      out.push(
        `@font-face{font-family:'JBM';font-style:normal;font-weight:${weight};` +
          `src:url(data:font/woff2;base64,${b64}) format('woff2');unicode-range:${unicodeRange(chs)}}`,
      );
    }
  }
  return out.join('\n');
}

// ---------------------------------------------------------------- icons
const ICONS = new Map();
for (const icon of Object.values(simpleIcons)) {
  if (icon && typeof icon === 'object' && icon.slug && icon.path) {
    ICONS.set(icon.slug, icon);
    if (!ICONS.has(icon.title.toLowerCase())) ICONS.set(icon.title.toLowerCase(), icon);
  }
}
const LINE_ICONS = {
  email: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3.5 6.5l8.5 6.5 8.5-6.5"/>',
  linkedin: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M8 10.5V17M8 7.2v.1M12 17v-6.5M12 13.5a2.5 2.5 0 0 1 5 0V17"/>',
  link: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  code: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M10 9l-3 3 3 3M14 9l3 3-3 3"/>',
};
function findIcon(name) {
  const key = String(name).toLowerCase();
  return ICONS.get(key) ?? ICONS.get(key.replace(/\./g, 'dot').replace(/[\s-]/g, '')) ?? null;
}
function iconMarkup(name, x, y, size, color, fallback = 'code') {
  const icon = findIcon(name);
  const k = size / 24;
  if (icon) return `<path d="${icon.path}" transform="translate(${r1(x)} ${r1(y)}) scale(${k})" fill="${color}"/>`;
  const line = LINE_ICONS[String(name).toLowerCase()] ?? LINE_ICONS[fallback];
  return (
    `<g transform="translate(${r1(x)} ${r1(y)}) scale(${k})" fill="none" stroke="${color}" ` +
    `stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${line}</g>`
  );
}

// ---------------------------------------------------------------- 5x7 pixel font for the name
const GLYPHS = {
  A: ['.###.', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  B: ['####.', '#...#', '#...#', '####.', '#...#', '#...#', '####.'],
  C: ['.####', '#....', '#....', '#....', '#....', '#....', '.####'],
  D: ['####.', '#...#', '#...#', '#...#', '#...#', '#...#', '####.'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  F: ['#####', '#....', '#....', '####.', '#....', '#....', '#....'],
  G: ['.####', '#....', '#....', '#..##', '#...#', '#...#', '.###.'],
  H: ['#...#', '#...#', '#...#', '#####', '#...#', '#...#', '#...#'],
  I: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '#####'],
  J: ['..###', '...#.', '...#.', '...#.', '...#.', '#..#.', '.##..'],
  K: ['#...#', '#..#.', '#.#..', '##...', '#.#..', '#..#.', '#...#'],
  L: ['#....', '#....', '#....', '#....', '#....', '#....', '#####'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  N: ['#...#', '##..#', '#.#.#', '#..##', '#...#', '#...#', '#...#'],
  O: ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  Q: ['.###.', '#...#', '#...#', '#...#', '#.#.#', '#..#.', '.##.#'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  V: ['#...#', '#...#', '#...#', '#...#', '#...#', '.#.#.', '..#..'],
  W: ['#...#', '#...#', '#...#', '#.#.#', '#.#.#', '##.##', '#...#'],
  X: ['#...#', '#...#', '.#.#.', '..#..', '.#.#.', '#...#', '#...#'],
  Y: ['#...#', '#...#', '.#.#.', '..#..', '..#..', '..#..', '..#..'],
  Z: ['#####', '....#', '...#.', '..#..', '.#...', '#....', '#####'],
  0: ['.###.', '#...#', '#..##', '#.#.#', '##..#', '#...#', '.###.'],
  1: ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  2: ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  3: ['####.', '....#', '....#', '.###.', '....#', '....#', '####.'],
  4: ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  5: ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  6: ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  7: ['#####', '....#', '...#.', '..#..', '.#...', '.#...', '.#...'],
  8: ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  9: ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  '.': ['.....', '.....', '.....', '.....', '.....', '.....', '..#..'],
  _: ['.....', '.....', '.....', '.....', '.....', '.....', '#####'],
  ' ': ['.....', '.....', '.....', '.....', '.....', '.....', '.....'],
};

// ---------------------------------------------------------------- card builder
class Card {
  constructor(theme, w, h, T = 12) {
    Object.assign(this, { theme, w, h, T });
    this.parts = [];
    this.defs = [];
    this.css = [];
    this.chars = { 400: new Set(), 700: new Set() };
    this.delays = new Map();
  }
  // Animation classes: kind is a keyframe name, delay in seconds (each delay gets one small class).
  a(kind, delay = 0) {
    const v = Math.max(0, Math.round(delay * 100) / 100);
    let cls = this.delays.get(v);
    if (!cls) {
      cls = `d${this.delays.size}`;
      this.delays.set(v, cls);
    }
    return `a ${kind} ${cls}`;
  }
  push(...s) {
    this.parts.push(...s);
  }
  text(x, y, str, o = {}) {
    const { size = 16, weight = 400, fill = this.theme.text, anchor, cls, opacity } = o;
    str = String(str);
    for (const ch of str) this.chars[weight].add(ch);
    const attrs = [`x="${r1(x)}"`, `y="${r1(y)}"`, `font-size="${size}"`, `fill="${fill}"`];
    if (weight !== 400) attrs.push(`font-weight="${weight}"`);
    if (anchor) attrs.push(`text-anchor="${anchor}"`);
    if (cls) attrs.push(`class="${cls}"`);
    if (opacity != null) attrs.push(`opacity="${opacity}"`);
    return `<text ${attrs.join(' ')}>${esc(str)}</text>`;
  }
  frame(title) {
    const t = this.theme;
    const out = [
      `<rect x="0.75" y="0.75" width="${this.w - 1.5}" height="${this.h - 1.5}" rx="16" fill="${t.card}" stroke="${t.border}" stroke-width="1.5"/>`,
    ];
    if (title) {
      [t.sq[2], t.sq[3], t.sq[4]].forEach((c, i) =>
        out.push(`<rect x="${32 + i * 16}" y="27" width="10" height="10" rx="2" fill="${c}"/>`),
      );
      out.push(this.text(92, 37, title, { size: 15, fill: t.muted }));
    }
    return out.join('');
  }
  pill(xRight, y, label, color = this.theme.accent) {
    const w = label.length * 7.8 + 22;
    return (
      `<rect x="${r1(xRight - w)}" y="${y}" width="${r1(w)}" height="24" rx="12" fill="none" stroke="${color}" stroke-width="1.2"/>` +
      this.text(xRight - w / 2, y + 16.5, label, { size: 13, fill: color, anchor: 'middle' })
    );
  }
  sampleLabel() {
    return SAMPLE ? this.pill(this.w - 28, 20, 'Sample data') : '';
  }
  async svg(alt) {
    const T = this.T;
    const delays = [...this.delays].map(([v, c]) => `.${c}{animation-delay:${v}s}`).join('');
    const style = [
      await fontCss(this.chars),
      `text{font-family:'JBM',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}`,
      `.a{animation-duration:${T}s;animation-iteration-count:infinite;animation-fill-mode:both;animation-timing-function:cubic-bezier(.2,.7,.2,1)}`,
      `.pop,.flip{transform-box:fill-box;transform-origin:center}`,
      `.drop{transform-box:fill-box;transform-origin:center bottom}`,
      `.pop{animation-name:pop}.fade{animation-name:fade}.rise{animation-name:rise}.drop{animation-name:drop}`,
      `.flip{animation-name:flip}.ghost{animation-name:ghost}.sweep{animation-name:sweep;animation-timing-function:ease-in-out}`,
      `.draw{animation-name:draw;animation-timing-function:linear}.type{animation-name:type}`,
      `@keyframes pop{0%{opacity:0;transform:scale(.2)}3%{opacity:1;transform:scale(1)}90%{opacity:1;transform:scale(1)}93%,100%{opacity:0;transform:scale(.2)}}`,
      `@keyframes fade{0%{opacity:0}4%{opacity:1}90%{opacity:1}93%,100%{opacity:0}}`,
      `@keyframes rise{0%{opacity:0;transform:translateY(10px)}4%{opacity:1;transform:translateY(0)}90%{opacity:1;transform:translateY(0)}93%,100%{opacity:0;transform:translateY(0)}}`,
      `@keyframes drop{0%{opacity:0;transform:translateY(-80px)}4%{opacity:1;transform:translateY(0)}90%{opacity:1;transform:translateY(0)}93%,100%{opacity:0;transform:translateY(0)}}`,
      `@keyframes flip{0%{transform:scaleX(0)}4%{transform:scaleX(1)}90%{transform:scaleX(1)}93%,100%{transform:scaleX(0)}}`,
      `@keyframes ghost{0%{opacity:0}2.5%{opacity:1}18%{opacity:1}22%,100%{opacity:0}}`,
      ...this.css,
      delays,
      `@media (prefers-reduced-motion:reduce){.a{animation:none!important}}`,
    ].join('\n');
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}" role="img" aria-label="${esc(alt)}">`,
      `<title>${esc(alt)}</title>`,
      `<style>\n${style}\n</style>`,
      this.defs.length ? `<defs>${this.defs.join('')}</defs>` : '',
      ...this.parts,
      `</svg>`,
      '',
    ].join('\n');
  }
}

// ---------------------------------------------------------------- photo -> 40x40 grid
async function loadAvatar() {
  const p = config.photo ?? {};
  const file = path.join(HERE, p.file ?? 'avatar.jpg');
  if (!fss.existsSync(file)) {
    console.warn(`render: no photo at ${path.relative(REPO, file)}, the header will show an empty grid.`);
    return null;
  }
  const N = 40;
  const { data: rotated, info } = await sharp(file).rotate().toBuffer({ resolveWithObject: true });
  const short = Math.min(info.width, info.height);
  const crop = p.crop ?? {};
  const size = Math.max(8, Math.min(short, Math.round(short * (crop.size ?? 1))));
  const left = Math.max(0, Math.min(info.width - size, Math.round(crop.x != null ? info.width * crop.x : (info.width - size) / 2)));
  const top = Math.max(0, Math.min(info.height - size, Math.round(crop.y != null ? info.height * crop.y : (info.height - size) / 2)));
  const { data: px } = await sharp(rotated)
    .extract({ left, top, width: size, height: size })
    .resize(N, N, { kernel: 'lanczos3' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });

  const rgb = (i) => [px[i * 3], px[i * 3 + 1], px[i * 3 + 2]];
  const lum = (c) => (0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) / 255;
  const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) / 441.7;

  // Background: flood fill from the edges over pixels close to the typical edge colour.
  const bg = new Uint8Array(N * N);
  if ((p.background ?? 'auto') === 'auto') {
    const edge = [];
    for (let i = 0; i < N; i++) edge.push(i, (N - 1) * N + i, i * N, i * N + N - 1);
    const median = [0, 1, 2].map((ch) => {
      const v = edge.map((i) => px[i * 3 + ch]).sort((a, b) => a - b);
      return v[v.length >> 1];
    });
    const tol = p.tolerance ?? 0.12;
    const queue = edge.filter((i) => dist(rgb(i), median) < tol);
    queue.forEach((i) => (bg[i] = 1));
    while (queue.length) {
      const i = queue.pop();
      const x = i % N;
      const y = (i / N) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= N || ny >= N) continue;
        const j = ny * N + nx;
        if (!bg[j] && dist(rgb(j), median) < tol) {
          bg[j] = 1;
          queue.push(j);
        }
      }
    }
    const count = bg.reduce((s, v) => s + v, 0);
    if (count > N * N * 0.75) bg.fill(0); // that was not a plain background
  }

  // Foreground lightness, stretched so the face uses all 7 shades.
  const fg = [];
  for (let i = 0; i < N * N; i++) if (!bg[i]) fg.push(lum(rgb(i)));
  fg.sort((a, b) => a - b);
  const lo = fg[Math.floor(fg.length * 0.03)] ?? 0;
  const hi = fg[Math.floor(fg.length * 0.97)] ?? 1;
  const cells = [];
  for (let i = 0; i < N * N; i++) {
    const L = Math.min(1, Math.max(0, (lum(rgb(i)) - lo) / Math.max(0.05, hi - lo)));
    cells.push({ bg: !!bg[i], level: Math.round(L * 6) });
  }
  return cells;
}

// ---------------------------------------------------------------- cards
function headerCard(theme, avatar) {
  const t = theme;
  const W = 1280;
  const H = 420;
  const c = new Card(t, W, H, 14);
  const shades = ramp(t.sq, 8);
  c.css.push(shades.map((col, i) => `.c${i}{fill:${col}}`).join('') + t.sq.map((col, i) => `.g${i}{fill:${col}}`).join(''));
  c.push(c.frame());

  // Photo: 40x40 squares. For a photo, light mode gives dark pixels the dark shades and dark mode gives light pixels
  // the bright ones, so it reads as a face in both. "lightSubject": true (a light drawing on a darker background)
  // gives the light pixels the strongest shades in both modes.
  const N = 40;
  const ax = 40;
  const ay = 40;
  const pitch = 8.5;
  const s = 7.2;
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const cell = avatar?.[j * N + i] ?? { bg: true, level: 0 };
      const flip = t.name === 'light' && !config.photo?.lightSubject;
      const idx = cell.bg ? 0 : flip ? 7 - cell.level : 1 + cell.level;
      c.push(
        `<rect x="${r1(ax + i * pitch)}" y="${r1(ay + j * pitch)}" width="${s}" height="${s}" rx="1.6" class="c${idx} ${c.a('pop', ((i + j) / 78) * 1.6)}"/>`,
      );
    }
  }

  // Name: a random contribution graph whose squares then spell the name.
  const name = String(config.name || config.username).toUpperCase().slice(0, 10);
  const letters = [...name];
  const pad = 2;
  const cols = letters.length * 6 - 1 + pad * 2;
  const rows = 7;
  const gx = 424;
  const gw = W - gx - 40;
  const p = Math.min(24, Math.floor(gw / cols));
  const sz = p - Math.max(2, Math.round(p / 6));
  const gy = 94;
  const on = new Set();
  letters.forEach((ch, k) =>
    (GLYPHS[ch] ?? GLYPHS[' ']).forEach((row, r) =>
      [...row].forEach((v, cc) => {
        if (v === '#') on.add(`${pad + k * 6 + cc},${r}`);
      }),
    ),
  );
  const rand = rng(`name:${name}`);
  const clip = [];
  const rx = Math.max(2, Math.round(sz / 6));
  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < rows; row++) {
      const x = gx + col * p;
      const y = gy + row * p;
      const delay = col * 0.05;
      const geo = `x="${x}" y="${y}" width="${sz}" height="${sz}" rx="${rx}"`;
      c.push(`<rect ${geo} class="g0 ${c.a('pop', delay)}"/>`);
      const roll = rand();
      const level = roll < 0.38 ? 0 : roll < 0.62 ? 1 : roll < 0.8 ? 2 : roll < 0.92 ? 3 : 4;
      if (level > 0) c.push(`<rect ${geo} opacity="0" class="g${level} ${c.a('ghost', delay)}"/>`);
      if (on.has(`${col},${row}`)) {
        c.push(`<rect ${geo} fill="${t.lit}" class="${c.a('pop', 2.3 + delay)}"/>`);
        clip.push(`<rect ${geo}/>`);
      }
    }
  }
  const sweepW = 180;
  const dist = cols * p + sweepW + 40;
  c.defs.push(
    `<linearGradient id="sw" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0"/>` +
      `<stop offset=".5" stop-color="#FFFFFF" stop-opacity=".55"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>` +
      `<clipPath id="nm">${clip.join('')}</clipPath>`,
  );
  c.css.push(`@keyframes sweep{0%{transform:translateX(0)}10%,100%{transform:translateX(${dist}px)}}`);
  c.push(
    `<g clip-path="url(#nm)"><rect x="${gx - sweepW - 20}" y="${gy}" width="${sweepW}" height="${rows * p}" fill="url(#sw)" class="${c.a('sweep', 4.4)}"/></g>`,
  );

  c.push(c.text(gx, 70, '$ whoami', { size: 18, fill: t.muted, cls: c.a('fade', 0.1) }));
  const roleSize = 22;
  const roleLines = wrap(config.role ?? '', Math.floor(gw / (roleSize * 0.6)), 2);
  const roleY = gy + rows * p + 52;
  roleLines.forEach((ln, i) => c.push(c.text(gx, roleY + i * 32, ln, { size: roleSize, cls: c.a('rise', 3.4 + i * 0.15) })));
  const locY = roleY + roleLines.length * 32 + 8;
  const loc = [config.location, `@${config.username}`].filter(Boolean).join('  ·  ');
  c.push(
    `<g class="${c.a('rise', 3.8)}"><rect x="${gx}" y="${locY - 13}" width="12" height="12" rx="2" fill="${t.accent}"/>` +
      c.text(gx + 22, locY - 2, loc, { size: 18, fill: t.muted }) +
      `</g>`,
  );
  return c;
}

function aboutCard(theme) {
  const t = theme;
  const items = config.about ?? [];
  const W = 1280;
  const top = 64;
  const rowH = 54;
  const H = top + items.length * rowH + 22;
  const c = new Card(t, W, H, 12);
  c.push(c.frame(`~/${config.username} $ git log --graph --oneline`));
  const gx = 60;
  const ys = items.map((_, i) => top + i * rowH + rowH / 2);
  const step = 0.5;
  if (items.length > 1) {
    const L = ys.at(-1) - ys[0];
    const pct = Math.min(80, (((items.length - 1) * step) / c.T) * 100).toFixed(2);
    c.css.push(`@keyframes draw{0%{stroke-dashoffset:${L}}${pct}%{stroke-dashoffset:0}90%{stroke-dashoffset:0}93%,100%{stroke-dashoffset:${L}}}`);
    c.push(
      `<line x1="${gx}" y1="${ys[0]}" x2="${gx}" y2="${ys.at(-1)}" stroke="${t.sq[3]}" stroke-width="3" stroke-dasharray="${L}" class="${c.a('draw', 0.4)}"/>`,
    );
  }
  const size = 19;
  const cw = size * 0.6;
  items.forEach((item, i) => {
    const y = ys[i];
    c.push(`<rect x="${gx - 8}" y="${y - 8}" width="16" height="16" rx="3" fill="${t.lit}" class="${c.a('pop', 0.4 + i * step)}"/>`);
    const base = y + 6.5;
    const hash = sha1(item.message).slice(0, 7);
    const hashX = 96;
    let x = hashX + 8 * cw;
    const parts = [c.text(hashX, base, hash, { size, fill: t.accent })];
    if (i === 0) {
      parts.push(c.text(x, base, '(HEAD -> main)', { size, weight: 700, fill: t.accent }));
      x += 15 * cw;
    }
    const date = String(item.date ?? '');
    const maxChars = Math.floor((W - 48 - date.length * cw - 28 - x) / cw);
    parts.push(c.text(x, base, fit(item.message, maxChars), { size }));
    parts.push(c.text(W - 48, base, date, { size, fill: t.muted, anchor: 'end' }));
    c.push(`<g class="${c.a('rise', 0.5 + i * step)}">${parts.join('')}</g>`);
  });
  return c;
}

function stackCard(theme) {
  const t = theme;
  const stack = (config.stack ?? []).slice(0, 16).map((s) => (typeof s === 'string' ? { name: s } : s));
  const W = 1280;
  const perRow = 8;
  const padX = 48;
  const gap = 16;
  const tile = (W - padX * 2 - gap * (perRow - 1)) / perRow;
  const top = 68;
  const rows = Math.max(1, Math.ceil(stack.length / perRow));
  const H = top + rows * (tile + gap) - gap + 32;
  const c = new Card(t, W, H, 12);
  c.push(c.frame(`~/${config.username} $ ls ~/stack`));
  stack.forEach((item, i) => {
    const x = padX + (i % perRow) * (tile + gap);
    const y = top + Math.floor(i / perRow) * (tile + gap);
    const icon = 46;
    c.push(
      `<g class="${c.a('flip', 0.2 + i * 0.09)}">` +
        `<rect x="${r1(x)}" y="${y}" width="${r1(tile)}" height="${r1(tile)}" rx="12" fill="${t.sq[0]}" stroke="${t.border}"/>` +
        iconMarkup(item.icon ?? item.name, x + (tile - icon) / 2, y + 24, icon, t.accent) +
        c.text(x + tile / 2, y + tile - 22, fit(item.name, 14), { size: 14, anchor: 'middle' }) +
        `</g>`,
    );
  });
  return c;
}

function statsCard(theme) {
  const t = theme;
  const W = 630;
  const H = 360;
  const c = new Card(t, W, H, 12);
  c.push(c.frame('~/stats --all-time'), c.sampleLabel());
  const s = data.stats;
  const items = [
    ['commits', s.commits],
    ['PRs', s.prs],
    ['issues', s.issues],
    ['stars', s.stars],
    ['repos', s.repos],
  ];
  const maxV = Math.max(1, ...items.map(([, v]) => v));
  const maxBlocks = 8;
  const bs = 20;
  const bg = 4;
  const baseY = 296;
  const shades = ramp(t.sq, 8);
  items.forEach(([label, v], k) => {
    const cx = 95 + k * 110;
    const blocks = v > 0 ? Math.max(1, Math.round((maxBlocks * Math.log(1 + v)) / Math.log(1 + maxV))) : 0;
    for (let r = 0; r < blocks; r++) {
      const y = baseY - (r + 1) * (bs + bg) + bg;
      const col = shades[t.name === 'light' ? 3 + Math.round((r / (maxBlocks - 1)) * 4) : 3 + Math.round((r / (maxBlocks - 1)) * 4)];
      for (let q = 0; q < 2; q++) {
        c.push(
          `<rect x="${cx - bs - bg / 2 + q * (bs + bg)}" y="${y}" width="${bs}" height="${bs}" rx="3" fill="${col}" class="${c.a('drop', 0.3 + k * 0.28 + r * 0.09)}"/>`,
        );
      }
    }
    if (!blocks) c.push(`<rect x="${cx - bs - bg / 2}" y="${baseY - 4}" width="${bs * 2 + bg}" height="4" rx="2" fill="${t.sq[1]}"/>`);
    const topY = baseY - blocks * (bs + bg) - 12;
    c.push(c.text(cx, topY, fmtNum(v), { size: 20, weight: 700, anchor: 'middle', cls: c.a('rise', 0.5 + k * 0.28 + blocks * 0.09) }));
    c.push(c.text(cx, baseY + 30, label, { size: 15, fill: t.muted, anchor: 'middle' }));
  });
  return c;
}

function languageShares() {
  const langs = (data.languages ?? []).filter((l) => l.size > 0);
  const total = langs.reduce((sum, l) => sum + l.size, 0) || 1;
  const top = langs.slice(0, langs.length > 5 ? 4 : 5).map((l) => ({ name: l.name, size: l.size }));
  const rest = langs.slice(top.length).reduce((sum, l) => sum + l.size, 0);
  if (rest > 0) top.push({ name: 'Other', size: rest });
  // Largest remainder so the squares add up to exactly 100.
  const exact = top.map((l) => (l.size / total) * 100);
  const floors = exact.map(Math.floor);
  let left = 100 - floors.reduce((a, b) => a + b, 0);
  exact
    .map((v, i) => [v - floors[i], i])
    .sort((a, b) => b[0] - a[0])
    .forEach(([, i]) => {
      if (left > 0) {
        floors[i]++;
        left--;
      }
    });
  return top.map((l, i) => ({ ...l, pct: floors[i], exact: exact[i] }));
}

function languagesCard(theme) {
  const t = theme;
  const W = 630;
  const H = 360;
  const c = new Card(t, W, H, 12);
  c.push(c.frame('~/languages --by-size'), c.sampleLabel());
  const shares = languageShares();
  const colours = shares.map((l, i) => (l.name === 'Other' ? t.langs[4] : t.langs[i] ?? t.langs[4]));
  const fill = [];
  shares.forEach((l, i) => {
    for (let k = 0; k < l.pct; k++) fill.push(colours[i]);
  });
  const gx = 48;
  const gy = 76;
  const p = 25;
  const sz = 21;
  for (let k = 0; k < 100; k++) {
    const x = gx + (k % 10) * p;
    const y = gy + Math.floor(k / 10) * p;
    c.push(`<rect x="${x}" y="${y}" width="${sz}" height="${sz}" rx="3" fill="${t.sq[0]}"/>`);
    if (fill[k]) c.push(`<rect x="${x}" y="${y}" width="${sz}" height="${sz}" rx="3" fill="${fill[k]}" class="${c.a('pop', 0.3 + k * 0.022)}"/>`);
  }
  const lx = 330;
  shares.forEach((l, i) => {
    const y = 96 + i * 44;
    c.push(
      `<g class="${c.a('rise', 0.4 + i * 0.25)}">` +
        `<rect x="${lx}" y="${y - 14}" width="16" height="16" rx="3" fill="${colours[i]}"/>` +
        c.text(lx + 28, y, fit(l.name, 13), { size: 17 }) +
        c.text(W - 40, y, `${l.exact < 1 && l.exact > 0 ? '<1' : l.pct}%`, { size: 17, fill: t.muted, anchor: 'end' }) +
        `</g>`,
    );
  });
  c.push(c.text(lx, 316, 'each square is 1%', { size: 13, fill: t.muted }));
  return c;
}

function streakInfo(cal) {
  let longest = { start: -1, len: 0 };
  let run = null;
  cal.forEach((d, i) => {
    if (d.count > 0) {
      if (!run) run = { start: i, len: 0 };
      run.len++;
      if (run.len > longest.len) longest = { ...run };
    } else run = null;
  });
  let end = cal.length - 1;
  if (end >= 0 && cal[end].count === 0) end--; // today may not have a contribution yet
  let start = end;
  while (start >= 0 && cal[start].count > 0) start--;
  const current = end >= 0 && cal[end].count > 0 ? { start: start + 1, len: end - start } : { start: -1, len: 0 };
  return { longest, current };
}

function streakCard(theme) {
  const t = theme;
  const W = 1280;
  const H = 392;
  const c = new Card(t, W, H, 14);
  c.push(c.frame('~/contributions --last-year'), c.sampleLabel());
  const cal = data.calendar ?? [];
  const first = cal.length ? new Date(cal[0].date + 'T00:00:00Z').getUTCDay() : 0;
  const cols = Math.ceil((cal.length + first) / 7);
  const p = 22;
  const sz = 18;
  const gx = Math.round((W - cols * p + (p - sz)) / 2);
  const gy = 98;
  const shades = t.sq;
  const { longest, current } = streakInfo(cal);
  // Month labels.
  let lastMonth = -1;
  let lastCol = -10;
  cal.forEach((d, i) => {
    const col = Math.floor((i + first) / 7);
    const m = Number(d.date.slice(5, 7));
    if (m !== lastMonth && (i + first) % 7 === 0) {
      if (col - lastCol >= 3) {
        c.push(c.text(gx + col * p, gy - 12, fmtDay(d.date).split(' ')[0], { size: 13, fill: t.muted }));
        lastCol = col;
      }
      lastMonth = m;
    }
  });
  cal.forEach((d, i) => {
    const col = Math.floor((i + first) / 7);
    const row = (i + first) % 7;
    c.push(
      `<rect x="${gx + col * p}" y="${gy + row * p}" width="${sz}" height="${sz}" rx="3" fill="${shades[d.level] ?? shades[0]}" class="${c.a('pop', col * 0.025)}"/>`,
    );
  });
  // Longest streak lights up one day at a time.
  if (longest.len > 0) {
    const stepS = Math.min(0.12, 3.2 / longest.len);
    for (let k = 0; k < longest.len; k++) {
      const i = longest.start + k;
      const col = Math.floor((i + first) / 7);
      const row = (i + first) % 7;
      c.push(
        `<rect x="${gx + col * p + 0.75}" y="${gy + row * p + 0.75}" width="${sz - 1.5}" height="${sz - 1.5}" rx="3" fill="${t.lit}" stroke="${t.text}" stroke-width="1.5" class="${c.a('pop', 1.8 + k * stepS)}"/>`,
      );
    }
  }
  const total = data.totalContributions ?? cal.reduce((s, d) => s + d.count, 0);
  const blocks = [
    ['contributions', fmtNum(total), cal.length ? fmtRange(cal[0].date, cal.at(-1).date) : ''],
    ['current streak', `${current.len} ${current.len === 1 ? 'day' : 'days'}`, current.len ? fmtRange(cal[current.start].date, cal[current.start + current.len - 1].date) : 'no streak right now'],
    ['longest streak', `${longest.len} ${longest.len === 1 ? 'day' : 'days'}`, longest.len ? fmtRange(cal[longest.start].date, cal[longest.start + longest.len - 1].date) : 'no streak yet'],
  ];
  blocks.forEach(([label, value, sub], k) => {
    const x = 48 + k * 300;
    c.push(
      `<g class="${c.a('rise', 1.2 + k * 0.3)}">` +
        c.text(x, 296, label, { size: 14, fill: t.muted }) +
        c.text(x, 334, value, { size: 30, weight: 700, fill: k === 2 ? t.accent : t.text }) +
        c.text(x, 360, sub, { size: 13, fill: t.muted }) +
        `</g>`,
    );
  });
  // Legend.
  const lx = W - 48 - 5 * 18 - 44;
  c.push(c.text(lx - 10, 322, 'less', { size: 13, fill: t.muted, anchor: 'end' }));
  shades.forEach((col, i) => c.push(`<rect x="${lx + i * 18}" y="${310}" width="14" height="14" rx="2" fill="${col}"/>`));
  c.push(c.text(lx + 5 * 18 + 6, 322, 'more', { size: 13, fill: t.muted }));
  c.push(`<rect x="${lx}" y="${338}" width="14" height="14" rx="2" fill="${t.lit}" stroke="${t.text}" stroke-width="1.5"/>`);
  c.push(c.text(lx + 24, 350, 'longest streak', { size: 13, fill: t.muted }));
  return c;
}

function projectsHeadingCard(theme) {
  const t = theme;
  const W = 1280;
  const H = 104;
  const c = new Card(t, W, H, 12);
  c.push(c.frame());
  const n = (config.projects ?? []).length;
  c.push(c.text(48, 42, `$ ls ~/projects | head -${n}`, { size: 15, fill: t.muted, cls: c.a('fade', 0.1) }));
  c.push(c.text(48, 78, 'Projects', { size: 28, weight: 700, cls: c.a('rise', 0.3) }));
  const rand = rng('projects-strip');
  const cols = 26;
  const p = 15;
  const x0 = W - 48 - cols * p + 3;
  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < 4; row++) {
      const roll = rand();
      const level = roll < 0.35 ? 0 : roll < 0.6 ? 1 : roll < 0.8 ? 2 : roll < 0.93 ? 3 : 4;
      c.push(`<rect x="${x0 + col * p}" y="${24 + row * p}" width="12" height="12" rx="2" fill="${t.sq[level]}" class="${c.a('pop', col * 0.04)}"/>`);
    }
  }
  return c;
}

function projectCard(theme, project, index) {
  const t = theme;
  const W = 630;
  const H = 230;
  const c = new Card(t, W, H, 12);
  c.push(c.frame());
  const d = index * 0.15;
  const grid = [t.sq[4], t.sq[2], t.sq[3], t.sq[1]];
  grid.forEach((col, i) =>
    c.push(`<rect x="${40 + (i % 2) * 14}" y="${34 + Math.floor(i / 2) * 14}" width="12" height="12" rx="2" fill="${col}" class="${c.a('pop', d + i * 0.08)}"/>`),
  );
  const owner = `${config.username}/`;
  c.push(
    `<g class="${c.a('rise', d + 0.3)}">` +
      c.text(84, 56, owner, { size: 22, fill: t.muted }) +
      c.text(84 + owner.length * 13.2, 56, fit(project.name, 30), { size: 22, weight: 700, fill: t.accent }) +
      `</g>`,
  );
  const lines = wrap(project.description ?? '', Math.floor((W - 80) / 9.6), 3);
  lines.forEach((ln, i) => c.push(c.text(40, 104 + i * 25, ln, { size: 16, cls: c.a('rise', d + 0.5 + i * 0.1) })));
  // Language and tags.
  let x = 40;
  const y = 192;
  const bottom = [];
  if (project.language) {
    bottom.push(`<rect x="${x}" y="${y - 11}" width="12" height="12" rx="2" fill="${t.lit}"/>`);
    bottom.push(c.text(x + 20, y, project.language, { size: 14, fill: t.muted }));
    x += 20 + project.language.length * 8.4 + 20;
  }
  for (const tag of project.tags ?? []) {
    const w = tag.length * 7.8 + 20;
    if (x + w > W - 32) break;
    bottom.push(`<rect x="${r1(x)}" y="${y - 17}" width="${r1(w)}" height="24" rx="12" fill="${t.sq[0]}" stroke="${t.border}"/>`);
    bottom.push(c.text(x + w / 2, y, tag, { size: 13, fill: t.text, anchor: 'middle' }));
    x += w + 8;
  }
  c.push(`<g class="${c.a('fade', d + 0.9)}">${bottom.join('')}</g>`);
  return c;
}

function linkCard(theme, link, index) {
  const t = theme;
  const W = 300;
  const H = 88;
  const c = new Card(t, W, H, 12);
  c.push(c.frame());
  const d = index * 0.2;
  c.push(`<g class="${c.a('pop', d)}">${iconMarkup(link.type, 30, 28, 32, t.accent, 'link')}</g>`);
  c.push(c.text(80, 52, fit(link.label ?? link.type, 13), { size: 22, weight: 700, cls: c.a('rise', d + 0.25) }));
  return c;
}

function footerCard(theme) {
  const t = theme;
  const W = 1280;
  const H = 184;
  const c = new Card(t, W, H, 12);
  c.push(c.frame());
  const prompt = `~/${config.username} $ `;
  const cmd = 'git push origin main';
  const size = 19;
  const cw = size * 0.6;
  c.push(c.text(48, 58, prompt, { size, fill: t.muted }));
  const cx = 48 + prompt.length * cw;
  c.push(c.text(cx, 58, cmd, { size, weight: 700 }));
  // A card-coloured cover slides off the command, one letter at a time (rests off to the right).
  const L = r1(cmd.length * cw + 4);
  c.css.push(
    `@keyframes type{0%{transform:translateX(-${L}px);animation-timing-function:steps(${cmd.length},end)}14%{transform:translateX(0)}90%{transform:translateX(0)}93%,100%{transform:translateX(-${L}px)}}`,
  );
  c.push(`<rect x="${r1(cx + L - 2)}" y="34" width="${L}" height="34" fill="${t.card}" class="${c.a('type', 0.3)}"/>`);
  // Progress bar of squares.
  const by = 100;
  c.push(c.text(48, by, 'Writing objects:', { size: 17, fill: t.muted, cls: c.a('fade', 2.0) }));
  const bx = 48 + 18 * 10.2;
  const n = 40;
  const bp = 17;
  for (let i = 0; i < n; i++) {
    c.push(`<rect x="${r1(bx + i * bp)}" y="${by - 14}" width="13" height="13" rx="2" fill="${t.sq[0]}"/>`);
    c.push(`<rect x="${r1(bx + i * bp)}" y="${by - 14}" width="13" height="13" rx="2" fill="${t.lit}" class="${c.a('pop', 2.1 + i * 0.045)}"/>`);
  }
  c.push(c.text(bx + n * bp + 14, by, '100%, done.', { size: 17, fill: t.muted, cls: c.a('fade', 2.1 + n * 0.045) }));
  c.push(c.text(48, 146, 'Everything up-to-date', { size: 20, weight: 700, fill: t.accent, cls: c.a('rise', 4.2) }));
  return c;
}

// ---------------------------------------------------------------- sample data (only when nothing was fetched)
function sampleData() {
  const rand = rng('sample-data');
  const today = new Date();
  const days = [];
  for (let i = 364; i >= 0; i--) {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - i));
    const roll = rand();
    const count = roll < 0.45 ? 0 : Math.round(rand() * 12) + 1;
    days.push({ date: d.toISOString().slice(0, 10), count, level: count === 0 ? 0 : count < 4 ? 1 : count < 7 ? 2 : count < 10 ? 3 : 4 });
  }
  return {
    stats: { commits: 420, prs: 36, issues: 12, stars: 18, repos: 21, followers: 10 },
    totalContributions: days.reduce((s, d) => s + d.count, 0),
    calendar: days,
    languages: [
      { name: 'TypeScript', size: 48 },
      { name: 'JavaScript', size: 27 },
      { name: 'Python', size: 15 },
      { name: 'HTML', size: 6 },
      { name: 'CSS', size: 4 },
    ],
  };
}

// ---------------------------------------------------------------- build everything
if (SAMPLE) data = sampleData();
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const avatar = await loadAvatar();
const projects = config.projects ?? [];
const links = (config.links ?? [])
  .filter((l) => l.url)
  .map((l) => ({
    ...l,
    href: l.type === 'email' && !/^mailto:/i.test(l.url) ? `mailto:${l.url}` : l.url,
  }));
const sampleNote = SAMPLE ? ' (sample data)' : '';
const display = config.fullName || config.name || config.username;

// Layout: one entry per row of the README.
const rows = [
  [{ id: 'header', w: 100, make: (th) => headerCard(th, avatar), alt: `${display}: ${config.role ?? ''}, ${config.location ?? ''}` }],
  [{ id: 'about', w: 100, make: aboutCard, alt: `About ${display}: ${(config.about ?? []).map((a) => `${a.message} (${a.date})`).join('; ')}` }],
  [{ id: 'stack', w: 100, make: stackCard, alt: `Stack: ${(config.stack ?? []).map((s) => (typeof s === 'string' ? s : s.name)).join(', ')}` }],
  [
    {
      id: 'stats',
      w: 49,
      make: statsCard,
      alt: `GitHub stats${sampleNote}: ${data.stats.commits} commits, ${data.stats.prs} pull requests, ${data.stats.issues} issues, ${data.stats.stars} stars, ${data.stats.repos} repos`,
    },
    { id: 'languages', w: 49, make: languagesCard, alt: `Languages${sampleNote}: ${languageShares().map((l) => `${l.name} ${l.pct}%`).join(', ')}` },
  ],
  [{ id: 'streak', w: 100, make: streakCard, alt: `Contributions in the last year${sampleNote}: ${data.totalContributions}, with current and longest streaks` }],
  [{ id: 'projects', w: 100, make: projectsHeadingCard, alt: 'Projects' }],
];
for (let i = 0; i < projects.length; i += 2) {
  rows.push(
    projects.slice(i, i + 2).map((p, k) => ({
      id: `project-${slug(p.name)}`,
      w: 49,
      href: p.url,
      make: (th) => projectCard(th, p, i + k),
      alt: `${p.name}: ${p.description ?? ''}`,
    })),
  );
}
if (links.length) {
  rows.push(links.map((l, i) => ({ id: `link-${slug(l.type)}`, w: 23, href: l.href, make: (th) => linkCard(th, l, i), alt: l.label ?? l.type })));
}
rows.push([{ id: 'footer', w: 100, make: footerCard, alt: 'git push origin main: Everything up-to-date' }]);

await fs.mkdir(CARDS_DIR, { recursive: true });
for (const f of await fs.readdir(CARDS_DIR)) if (f.endsWith('.svg')) await fs.unlink(path.join(CARDS_DIR, f));

const problems = [];
let written = 0;
let bytes = 0;
for (const row of rows) {
  for (const item of row) {
    for (const theme of Object.values(THEMES)) {
      const svg = await item.make(theme).svg(item.alt);
      const file = path.join(CARDS_DIR, `${item.id}-${theme.name}.svg`);
      await fs.writeFile(file, svg);
      written++;
      bytes += Buffer.byteLength(svg);
      try {
        await sharp(Buffer.from(svg)).png().toBuffer(); // fails on malformed SVG
      } catch (err) {
        problems.push(`${path.basename(file)}: ${err.message}`);
      }
    }
  }
}

// ---------------------------------------------------------------- README.md + local preview page
const picture = (item, base, forceTheme) => {
  const src = (th) => `${base}${item.id}-${th}.svg`;
  const img = `<img src="${src(forceTheme ?? 'light')}" width="${item.w}%" alt="${esc(item.alt)}">`;
  const pic = forceTheme ? img : `<picture><source media="(prefers-color-scheme: dark)" srcset="${src('dark')}">${img}</picture>`;
  return item.href ? `<a href="${esc(item.href)}">${pic}</a>` : pic;
};
const readme = [
  `<!-- Made by profile/render.mjs from profile/config.json. Edit the config, not this file. -->`,
  '',
  ...rows.flatMap((row) => [`<p align="center">`, ...row.map((item) => `  ${picture(item, './profile/cards/')}`), `</p>`, '']),
];
await fs.writeFile(path.join(REPO, 'README.md'), readme.join('\n'));

const column = (th) =>
  rows.map((row) => `<p>${row.map((item) => picture(item, './cards/', th)).join('\n')}</p>`).join('\n');
const preview = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Profile cards preview</title>
<style>
  body { margin: 0; background: #6e7681; font: 14px system-ui, sans-serif; }
  .wrap { display: flex; flex-wrap: wrap; gap: 24px; justify-content: center; padding: 24px; }
  .col { width: 830px; box-sizing: content-box; padding: 24px 32px; border-radius: 12px; }
  .col h2 { margin: 0 0 16px; font-size: 14px; font-weight: 600; }
  .col p { margin: 0 0 12px; text-align: center; line-height: 0; }
  .col p img, .col p a { vertical-align: top; }
  .col p > * + * { margin-left: 0.5%; }
  .light { background: #ffffff; color: #1f2328; }
  .dark { background: #0d1117; color: #e6edf3; }
</style>
</head>
<body>
<div class="wrap">
<div class="col light"><h2>Light (GitHub README width)</h2>
${column('light')}
</div>
<div class="col dark"><h2>Dark (GitHub README width)</h2>
${column('dark')}
</div>
</div>
</body>
</html>
`;
await fs.writeFile(path.join(HERE, 'preview.html'), preview);

console.log(
  `render: ${written} cards (${(bytes / 1024).toFixed(0)} KB) in profile/cards, README.md and profile/preview.html written` +
    (SAMPLE ? ' using sample data (run fetch.mjs with GITHUB_TOKEN for real numbers)' : ` using data fetched ${data.fetchedAt}`),
);
if (problems.length) {
  console.error('render: some SVGs did not parse:\n' + problems.join('\n'));
  process.exit(1);
}
