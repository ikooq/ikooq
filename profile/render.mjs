// Draws the profile cards (light and dark) into profile/cards/ and writes README.md.
// Reads profile/config.json and, if present, profile/data/github.json (from fetch.mjs).
// Only the header moves: it builds once when the page opens and then stays. Everything else is static.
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
const SAMPLE = !data;
if (SAMPLE) {
  data = {
    languages: [
      { name: 'TypeScript', size: 48 },
      { name: 'JavaScript', size: 27 },
      { name: 'Python', size: 15 },
      { name: 'HTML', size: 6 },
      { name: 'CSS', size: 4 },
    ],
  };
}

// ---------------------------------------------------------------- colours
const PALETTES = {
  // GitHub's own colours: neutral cards, contribution-graph greens, link blue.
  green: {
    light: {
      card: '#FFFFFF', border: '#D1D9E0', text: '#1F2328', muted: '#59636E', tile: '#F6F8FA',
      sq: ['#EFF2F5', '#ACEEBB', '#4AC26B', '#2DA44E', '#116329'], lit: '#2DA44E',
      link: '#0969DA', tagBg: '#DDF4FF', tagText: '#0969DA', other: '#8C959F',
    },
    dark: {
      card: '#0D1117', border: '#3D444D', text: '#F0F6FC', muted: '#9198A1', tile: '#151B23',
      sq: ['#151B23', '#033A16', '#196C2E', '#2EA043', '#56D364'], lit: '#2EA043',
      link: '#4493F8', tagBg: '#111D2E', tagText: '#4493F8', other: '#656C76',
    },
  },
  red: {
    light: {
      card: '#FBF3EC', border: '#EAD3CC', text: '#1E0B0C', muted: '#7A5E5A', tile: '#F1E2DD',
      sq: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'], lit: '#E1141A',
      link: '#C0121A', tagBg: '#F1E2DD', tagText: '#1E0B0C', other: '#C9B5AF',
    },
    dark: {
      card: '#140A0B', border: '#2E1A1C', text: '#FBF3EC', muted: '#A98F8B', tile: '#24100F',
      sq: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'], lit: '#E1141A',
      link: '#FF5A5E', tagBg: '#24100F', tagText: '#FBF3EC', other: '#5C4447',
    },
  },
};
const palette = PALETTES[config.palette] ?? PALETTES.green;
const THEMES = {
  light: { name: 'light', ...palette.light },
  dark: { name: 'dark', ...palette.dark },
};
// GitHub's language colours, used when the fetched data has none.
const LANG_COLOURS = {
  TypeScript: '#3178C6', JavaScript: '#F1E05A', Python: '#3572A5', HTML: '#E34C26', CSS: '#663399',
  Vue: '#41B883', Go: '#00ADD8', Rust: '#DEA584', Java: '#B07219', 'C++': '#F34B7D', 'C#': '#178600',
  Shell: '#89E051', PLpgSQL: '#336790', Kotlin: '#A97BFF', Swift: '#F05138', Dart: '#00B4AB',
};
const langColour = (name) => data.languages?.find((l) => l.name === name)?.color ?? LANG_COLOURS[name] ?? '#8C959F';

// ---------------------------------------------------------------- small helpers
const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const r1 = (n) => Math.round(n * 10) / 10;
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
    kept[lines - 1] = fit(`${kept[lines - 1]} ${out[lines]}`, max);
    if (!kept[lines - 1].endsWith('…')) kept[lines - 1] = fit(`${kept[lines - 1]}…`, max);
    return kept;
  }
  return out;
}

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
const CODE_ICON = '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M10 9l-3 3 3 3M14 9l3 3-3 3"/>';
function findIcon(name) {
  const key = String(name).toLowerCase();
  return ICONS.get(key) ?? ICONS.get(key.replace(/\./g, 'dot').replace(/[\s-]/g, '')) ?? null;
}
function iconMarkup(name, x, y, size, color) {
  const icon = findIcon(name);
  const k = size / 24;
  if (icon) return `<path d="${icon.path}" transform="translate(${r1(x)} ${r1(y)}) scale(${k})" fill="${color}"/>`;
  return (
    `<g transform="translate(${r1(x)} ${r1(y)}) scale(${k})" fill="none" stroke="${color}" ` +
    `stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${CODE_ICON}</g>`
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
  constructor(theme, w, h) {
    Object.assign(this, { theme, w, h });
    this.parts = [];
    this.defs = [];
    this.css = [];
    this.chars = { 400: new Set(), 700: new Set() };
    this.delays = new Map();
  }
  // Plays once: `kind` is a keyframe name, `delay` in seconds (each distinct delay gets one small class).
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
    const { size = 16, weight = 400, fill = this.theme.text, anchor, cls } = o;
    str = String(str);
    for (const ch of str) this.chars[weight].add(ch);
    const attrs = [`x="${r1(x)}"`, `y="${r1(y)}"`, `font-size="${size}"`, `fill="${fill}"`];
    if (weight !== 400) attrs.push(`font-weight="${weight}"`);
    if (anchor) attrs.push(`text-anchor="${anchor}"`);
    if (cls) attrs.push(`class="${cls}"`);
    return `<text ${attrs.join(' ')}>${esc(str)}</text>`;
  }
  frame() {
    const t = this.theme;
    return `<rect x="0.75" y="0.75" width="${this.w - 1.5}" height="${this.h - 1.5}" rx="12" fill="${t.card}" stroke="${t.border}" stroke-width="1.5"/>`;
  }
  pill(xRight, y, label) {
    const t = this.theme;
    const w = label.length * 7.8 + 22;
    return (
      `<rect x="${r1(xRight - w)}" y="${y}" width="${r1(w)}" height="24" rx="12" fill="none" stroke="${t.muted}" stroke-width="1.2"/>` +
      this.text(xRight - w / 2, y + 16.5, label, { size: 13, fill: t.muted, anchor: 'middle' })
    );
  }
  async svg(alt) {
    const style = [await fontCss(this.chars), `text{font-family:'JBM',ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}`, ...this.css];
    if (this.delays.size) {
      style.push(
        `.a{animation-iteration-count:1;animation-fill-mode:both;animation-timing-function:cubic-bezier(.2,.7,.2,1)}`,
        `.pop{animation-name:pop;animation-duration:.45s;transform-box:fill-box;transform-origin:center}`,
        `.fade{animation-name:fade;animation-duration:.7s}`,
        `.ghost{animation-name:ghost;animation-duration:2.4s}`,
        `.sweep{animation-name:sweep;animation-duration:1.3s;animation-timing-function:ease-in-out}`,
        `@keyframes pop{from{opacity:0;transform:scale(.2)}to{opacity:1;transform:scale(1)}}`,
        `@keyframes fade{from{opacity:0}to{opacity:1}}`,
        `@keyframes ghost{0%{opacity:0}12%{opacity:1}75%{opacity:1}100%{opacity:0}}`,
        [...this.delays].map(([v, c]) => `.${c}{animation-delay:${v}s}`).join(''),
        `@media (prefers-reduced-motion:reduce){.a{animation:none!important}}`,
      );
    }
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${this.w}" height="${this.h}" viewBox="0 0 ${this.w} ${this.h}" role="img" aria-label="${esc(alt)}">`,
      `<title>${esc(alt)}</title>`,
      `<style>\n${style.join('\n')}\n</style>`,
      this.defs.length ? `<defs>${this.defs.join('')}</defs>` : '',
      ...this.parts,
      `</svg>`,
      '',
    ].join('\n');
  }
}

// ---------------------------------------------------------------- optional photo -> 40x40 grid
async function loadAvatar() {
  const p = config.photo;
  if (!p) return null;
  const file = path.join(HERE, p.file ?? 'avatar.jpg');
  if (!fss.existsSync(file)) {
    console.warn(`render: no photo at ${path.relative(REPO, file)}, the header is drawn without one.`);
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
    if (bg.reduce((s, v) => s + v, 0) > N * N * 0.75) bg.fill(0); // that was not a plain background
  }
  const fg = [];
  for (let i = 0; i < N * N; i++) if (!bg[i]) fg.push(lum(rgb(i)));
  fg.sort((a, b) => a - b);
  const lo = fg[Math.floor(fg.length * 0.03)] ?? 0;
  const hi = fg[Math.floor(fg.length * 0.97)] ?? 1;
  return Array.from({ length: N * N }, (_, i) => ({
    bg: !!bg[i],
    level: Math.round(Math.min(1, Math.max(0, (lum(rgb(i)) - lo) / Math.max(0.05, hi - lo))) * 6),
  }));
}

// ---------------------------------------------------------------- cards
function headerCard(theme, avatar) {
  const t = theme;
  const W = 1280;
  const H = avatar ? 420 : 280;
  const c = new Card(t, W, H);
  c.css.push(t.sq.map((col, i) => `.g${i}{fill:${col}}`).join(''));
  c.push(c.frame());

  if (avatar) {
    // 40x40 photo. Light mode gives dark pixels the dark shades, dark mode gives light pixels the bright ones.
    const shades = [0, 1, 2, 3, 4, 5, 6, 7].map((i) => {
      const k = (i / 7) * 4;
      const lo = Math.min(3, Math.floor(k));
      const mixHex = (a, b, f) => '#' + [0, 2, 4].map((j) => Math.round(parseInt(a.slice(1 + j, 3 + j), 16) * (1 - f) + parseInt(b.slice(1 + j, 3 + j), 16) * f).toString(16).padStart(2, '0')).join('');
      return mixHex(t.sq[lo], t.sq[lo + 1], k - lo);
    });
    const flip = t.name === 'light' && !config.photo?.lightSubject;
    for (let j = 0; j < 40; j++) {
      for (let i = 0; i < 40; i++) {
        const cell = avatar[j * 40 + i];
        const idx = cell.bg ? 0 : flip ? 7 - cell.level : 1 + cell.level;
        c.push(`<rect x="${r1(40 + i * 8.5)}" y="${r1(40 + j * 8.5)}" width="7.2" height="7.2" rx="1.6" fill="${shades[idx]}"/>`);
      }
    }
  }

  // The name: a random contribution graph whose squares then light up to spell it (plays once).
  const name = String(config.name || config.username).toUpperCase().slice(0, 10);
  const letters = [...name];
  const pad = 2;
  const cols = letters.length * 6 - 1 + pad * 2;
  const rows = 7;
  const gx = avatar ? 424 : 48;
  const gy = avatar ? 70 : 63;
  const p = avatar ? Math.min(24, Math.floor((W - gx - 40) / cols)) : Math.min(22, Math.floor(700 / cols));
  const sz = p - Math.max(2, Math.round(p / 6));
  const rx = Math.max(2, Math.round(sz / 6));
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
  for (let col = 0; col < cols; col++) {
    for (let row = 0; row < rows; row++) {
      const geo = `x="${gx + col * p}" y="${gy + row * p}" width="${sz}" height="${sz}" rx="${rx}"`;
      const delay = col * 0.035;
      c.push(`<rect ${geo} class="g0"/>`);
      const roll = rand();
      const level = roll < 0.4 ? 0 : roll < 0.64 ? 1 : roll < 0.82 ? 2 : roll < 0.93 ? 3 : 4;
      if (level > 0) c.push(`<rect ${geo} opacity="0" class="g${level} ${c.a('ghost', delay)}"/>`);
      if (on.has(`${col},${row}`)) {
        c.push(`<rect ${geo} fill="${t.lit}" class="${c.a('pop', 1.7 + delay)}"/>`);
        clip.push(`<rect ${geo}/>`);
      }
    }
  }
  const sweepW = 160;
  const dist = cols * p + sweepW + 40;
  c.defs.push(
    `<linearGradient id="sw" x1="0" x2="1" y1="0" y2="0"><stop offset="0" stop-color="#FFFFFF" stop-opacity="0"/>` +
      `<stop offset=".5" stop-color="#FFFFFF" stop-opacity=".5"/><stop offset="1" stop-color="#FFFFFF" stop-opacity="0"/></linearGradient>` +
      `<clipPath id="nm">${clip.join('')}</clipPath>`,
  );
  c.css.push(`@keyframes sweep{from{transform:translateX(0)}to{transform:translateX(${dist}px)}}`);
  c.push(
    `<g clip-path="url(#nm)"><rect x="${gx - sweepW - 20}" y="${gy}" width="${sweepW}" height="${rows * p}" fill="url(#sw)" class="${c.a('sweep', 3.1)}"/></g>`,
  );

  // Text: readable from the first moment, no animation.
  const full = config.fullName || config.username;
  if (avatar) {
    const ty = gy + rows * p + 56;
    c.push(c.text(gx, ty, full, { size: 30, weight: 700 }));
    const roleLines = wrap(config.role ?? '', Math.floor((W - gx - 40) / 12), 2);
    roleLines.forEach((ln, i) => c.push(c.text(gx, ty + 38 + i * 28, ln, { size: 20, fill: t.muted })));
    c.push(c.text(gx, ty + 38 + roleLines.length * 28 + 6, config.location ?? '', { size: 17, fill: t.muted }));
  } else {
    const tx = gx + cols * p + 48;
    const tw = W - 48 - tx;
    c.push(c.text(tx, 108, full, { size: 34, weight: 700 }));
    const roleLines = wrap(config.role ?? '', Math.floor(tw / 11.4), 2);
    roleLines.forEach((ln, i) => c.push(c.text(tx, 150 + i * 28, ln, { size: 19 })));
    const locY = 150 + roleLines.length * 28 + 14;
    c.push(`<rect x="${tx}" y="${locY - 12}" width="12" height="12" rx="2" fill="${t.lit}"/>`);
    c.push(c.text(tx + 22, locY, [config.location, `@${config.username}`].filter(Boolean).join('  ·  '), { size: 17, fill: t.muted }));
  }
  return c;
}

function projectCard(theme, project) {
  const t = theme;
  const W = 630;
  const H = 220;
  const c = new Card(t, W, H);
  c.push(c.frame());
  [t.sq[4], t.sq[2], t.sq[3], t.sq[1]].forEach((col, i) =>
    c.push(`<rect x="${36 + (i % 2) * 13}" y="${32 + Math.floor(i / 2) * 13}" width="11" height="11" rx="2" fill="${col}"/>`),
  );
  c.push(c.text(74, 53, fit(project.name, 34), { size: 24, weight: 700, fill: t.link }));
  wrap(project.description ?? '', Math.floor((W - 72) / 10.8), 3).forEach((ln, i) =>
    c.push(c.text(36, 100 + i * 27, ln, { size: 18, fill: t.text })),
  );
  let x = 36;
  const y = 190;
  if (project.language) {
    c.push(`<circle cx="${x + 7}" cy="${y - 6}" r="7" fill="${langColour(project.language)}"/>`);
    c.push(c.text(x + 22, y, project.language, { size: 16, fill: t.muted }));
    x += 22 + project.language.length * 9.6 + 22;
  }
  for (const tag of project.tags ?? []) {
    const w = tag.length * 8.4 + 24;
    if (x + w > W - 28) break;
    c.push(`<rect x="${r1(x)}" y="${y - 20}" width="${r1(w)}" height="28" rx="14" fill="${t.tagBg}"/>`);
    c.push(c.text(x + w / 2, y - 1, tag, { size: 14, fill: t.tagText, anchor: 'middle' }));
    x += w + 8;
  }
  return c;
}

function languageShares() {
  const langs = (data.languages ?? []).filter((l) => l.size > 0);
  const total = langs.reduce((sum, l) => sum + l.size, 0) || 1;
  const top = langs.slice(0, langs.length > 6 ? 5 : 6).map((l) => ({ name: l.name, size: l.size }));
  const rest = langs.slice(top.length).reduce((sum, l) => sum + l.size, 0);
  if (rest > 0) top.push({ name: 'Other', size: rest });
  return top.map((l) => ({ ...l, pct: (l.size / total) * 100 }));
}

function stackCard(theme) {
  const t = theme;
  const stack = (config.stack ?? []).slice(0, 16).map((s) => (typeof s === 'string' ? { name: s } : s));
  const W = 1280;
  const perRow = 8;
  const padX = 48;
  const gap = 14;
  const tileW = (W - padX * 2 - gap * (perRow - 1)) / perRow;
  const tileH = 100;
  const top = 40;
  const rows = Math.max(1, Math.ceil(stack.length / perRow));
  const tilesEnd = top + rows * (tileH + gap) - gap;
  const shares = languageShares();
  const H = tilesEnd + (shares.length ? 150 : 40);
  const c = new Card(t, W, H);
  c.push(c.frame());
  stack.forEach((item, i) => {
    const x = padX + (i % perRow) * (tileW + gap);
    const y = top + Math.floor(i / perRow) * (tileH + gap);
    c.push(
      `<rect x="${r1(x)}" y="${y}" width="${r1(tileW)}" height="${tileH}" rx="10" fill="${t.tile}" stroke="${t.border}"/>` +
        iconMarkup(item.icon ?? item.name, x + (tileW - 34) / 2, y + 18, 34, t.text) +
        c.text(x + tileW / 2, y + 82, fit(item.name, 14), { size: 15, anchor: 'middle' }),
    );
  });
  if (shares.length) {
    const ly = tilesEnd + 52;
    c.push(c.text(padX, ly, 'Languages, by code size in public repos', { size: 15, fill: t.muted }));
    if (SAMPLE) c.push(c.pill(W - padX, ly - 18, 'Sample data'));
    const by = ly + 18;
    const bw = W - padX * 2;
    c.defs.push(`<clipPath id="bar"><rect x="${padX}" y="${by}" width="${bw}" height="12" rx="6"/></clipPath>`);
    let x = padX;
    const segs = shares.map((l) => {
      const w = (l.pct / 100) * bw;
      const seg = `<rect x="${r1(x)}" y="${by}" width="${r1(w + 0.5)}" height="12" fill="${l.name === 'Other' ? t.other : langColour(l.name)}"/>`;
      x += w;
      return seg;
    });
    c.push(`<g clip-path="url(#bar)">${segs.join('')}</g>`);
    // Legend in one row.
    let lx = padX;
    const legendY = by + 50;
    for (const l of shares) {
      const label = l.name;
      const pct = `${l.pct < 0.1 ? '<0.1' : l.pct.toFixed(1)}%`;
      const w = 22 + label.length * 9 + 8 + pct.length * 9 + 34;
      if (lx + w > W - padX + 34) break;
      c.push(`<circle cx="${lx + 6}" cy="${legendY - 5}" r="6" fill="${l.name === 'Other' ? t.other : langColour(l.name)}"/>`);
      c.push(c.text(lx + 20, legendY, label, { size: 15, weight: 700 }));
      c.push(c.text(lx + 20 + label.length * 9 + 8, legendY, pct, { size: 15, fill: t.muted }));
      lx += w;
    }
  }
  return c;
}

// ---------------------------------------------------------------- build everything
const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const avatar = await loadAvatar();
const projects = config.projects ?? [];
const links = (config.links ?? [])
  .filter((l) => l.url)
  .map((l) => ({ ...l, href: l.type === 'email' && !/^mailto:/i.test(l.url) ? `mailto:${l.url}` : l.url }));
const full = config.fullName || config.name || config.username;
const mdLink = (label, href) => `[${label.replace(/[[\]]/g, '')}](${href})`;

// The README, top to bottom: card rows and markdown text.
const blocks = [
  { cards: [{ id: 'header', w: 100, make: (th) => headerCard(th, avatar), alt: `${full}: ${config.role ?? ''}, ${config.location ?? ''}` }] },
];
if (config.intro) blocks.push({ md: config.intro });
if (projects.length) {
  blocks.push({ md: '### Projects' });
  for (let i = 0; i < projects.length; i += 2) {
    blocks.push({
      cards: projects.slice(i, i + 2).map((p) => ({
        id: `project-${slug(p.name)}`,
        w: 49,
        href: p.url,
        make: (th) => projectCard(th, p),
        alt: `${p.name}: ${p.description ?? ''}`,
      })),
    });
  }
  const demos = projects.filter((p) => p.demo).map((p) => mdLink(p.name, p.demo));
  const note = [demos.length ? `**Live demos:** ${demos.join(' · ')}` : '', config.projectsNote ?? ''].filter(Boolean);
  if (note.length) blocks.push({ md: note.join('<br>\n') });
}
if (config.stack?.length) {
  blocks.push({ md: '### Stack' });
  const langAlt = languageShares().map((l) => `${l.name} ${l.pct.toFixed(1)}%`).join(', ');
  blocks.push({
    cards: [
      {
        id: 'stack',
        w: 100,
        make: stackCard,
        alt: `Stack: ${config.stack.map((s) => (typeof s === 'string' ? s : s.name)).join(', ')}. Languages${SAMPLE ? ' (sample data)' : ''}: ${langAlt}`,
      },
    ],
  });
}
if (links.length) blocks.push({ md: `**Contact:** ${links.map((l) => mdLink(l.label ?? l.type, l.href)).join(' · ')}` });

await fs.mkdir(CARDS_DIR, { recursive: true });
for (const f of await fs.readdir(CARDS_DIR)) if (f.endsWith('.svg')) await fs.unlink(path.join(CARDS_DIR, f));

const problems = [];
let written = 0;
let bytes = 0;
for (const block of blocks) {
  for (const item of block.cards ?? []) {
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
  ...blocks.flatMap((b) =>
    b.cards ? [`<p align="center">`, ...b.cards.map((item) => `  ${picture(item, './profile/cards/')}`), `</p>`, ''] : [b.md, ''],
  ),
];
await fs.writeFile(path.join(REPO, 'README.md'), readme.join('\n'));

// Just enough markdown for the preview: headings, bold, links, <br>.
const mdToHtml = (md) => {
  const inline = (s) =>
    esc(s)
      .replace(/&lt;br&gt;/g, '<br>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>');
  const h = md.match(/^(#{1,6})\s+(.*)$/);
  return h ? `<h${h[1].length}>${inline(h[2])}</h${h[1].length}>` : `<div class="md">${inline(md)}</div>`;
};
const column = (th) =>
  blocks.map((b) => (b.cards ? `<p class="cards">${b.cards.map((item) => picture(item, './cards/', th)).join('\n')}</p>` : mdToHtml(b.md))).join('\n');
const preview = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Profile cards preview</title>
<style>
  body { margin: 0; background: #6e7681; font: 16px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans", Helvetica, Arial, sans-serif; }
  .wrap { display: flex; flex-wrap: wrap; gap: 24px; justify-content: center; padding: 24px; }
  .col { width: 830px; padding: 24px 32px; border-radius: 12px; }
  .col > .label { margin: 0 0 16px; font-size: 12px; opacity: .6; }
  .cards { margin: 0 0 16px; text-align: center; line-height: 0; }
  .cards > * + * { margin-left: 0.5%; }
  .md { margin: 0 0 16px; }
  h3 { font-size: 1.25em; margin: 24px 0 16px; }
  .light { background: #ffffff; color: #1f2328; } .light a { color: #0969da; }
  .dark { background: #0d1117; color: #f0f6fc; } .dark a { color: #4493f8; }
</style>
</head>
<body>
<div class="wrap">
<div class="col light"><div class="label">Light, GitHub README width</div>
${column('light')}
</div>
<div class="col dark"><div class="label">Dark, GitHub README width</div>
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
