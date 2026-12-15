#!/usr/bin/env node
// generate.mjs — builds every SVG section of Anurag's GitHub profile README.
//
// Concept: everything is made of GitHub contribution squares. Each section is
// a self-contained animated SVG (dark + light) whose squares build themselves,
// hold, clear and rebuild on a loop via CSS animations inside the SVG — the
// only kind of animation GitHub renders inside a README <img>.
//
// Data: real numbers are fetched from the GitHub API when possible
// (GITHUB_TOKEN enables GraphQL; the public REST user endpoint is tried either
// way). Any failure falls back to data/fallback.json — this script never
// crashes because the network did. Output is deterministic for the same data
// (seeded RNG), so the daily Actions run only commits when something changed.
//
// Node >= 20, zero external dependencies. Run: node scripts/generate.mjs

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const USERNAME = 'Anuragkhu';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ASSETS_DIR = path.join(ROOT, 'assets');
// PORTRAIT_PATH lets tests point at a dummy portrait without touching data/.
const PORTRAIT_PATH = process.env.PORTRAIT_PATH
  ? path.resolve(process.env.PORTRAIT_PATH)
  : path.join(ROOT, 'data', 'portrait.json');
const FALLBACK_PATH = path.join(ROOT, 'data', 'fallback.json');

/* ------------------------------------------------------------------ themes */

const THEMES = {
  dark: {
    bg: '#0d0a14',
    panel: '#171126',
    border: '#2a2145',
    text: '#ece7fa',
    muted: '#a79cc4',
    accent: '#a78bfa',
    levels: ['#1f1836', '#3b2a63', '#5b3ea8', '#7c5cd6', '#c4b0ff'],
    threeJs: '#e6e1f5',
  },
  light: {
    bg: '#ffffff',
    panel: '#f6f2fd',
    border: '#e2d9f5',
    text: '#241b3a',
    muted: '#6b6285',
    accent: '#6d3fd4',
    levels: ['#eae4f7', '#c9b6f2', '#9a7ede', '#7c5cd6', '#4c2a9e'],
    threeJs: '#241b3a',
  },
};

const FONT =
  "ui-monospace, SFMono-Regular, Menlo, Consolas, 'Liberation Mono', monospace";

/* ----------------------------------------------------------------- helpers */

const r1 = (n) => Math.round(n * 10) / 10; // coords: 1 decimal keeps files small
const delay = (s) => `animation-delay:${Math.round(s * 100) / 100}s`;
const esc = (s) =>
  String(s)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');

// mulberry32: tiny seeded RNG so "random" square fields are identical on
// every run with the same data (clean git diffs in Actions).
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const hexRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function mix(a, b, t) {
  const [ar, ag, ab] = hexRgb(a);
  const [br, bg, bb] = hexRgb(b);
  const c = (x, y) => Math.round(x + (y - x) * t).toString(16).padStart(2, '0');
  return `#${c(ar, br)}${c(ag, bg)}${c(ab, bb)}`;
}
// Colour at position t (0..1) along the theme's L0..L4 square ramp.
function ramp(theme, t) {
  const clamped = Math.min(1, Math.max(0, t));
  const pos = clamped * (theme.levels.length - 1);
  const i = Math.min(theme.levels.length - 2, Math.floor(pos));
  return mix(theme.levels[i], theme.levels[i + 1], pos - i);
}

const fmt = (n) => Math.max(0, Math.round(n || 0)).toLocaleString('en-US');

/* ------------------------------------------------------------- SVG building */

// One contribution square. `cls` picks the animation flavour (see styleFor).
function sq(x, y, size, fill, d = 0, cls = 'pop', rx = 2, extra = '') {
  return `<rect class="${cls}" style="${delay(d)}" x="${r1(x)}" y="${r1(y)}" width="${r1(size)}" height="${r1(size)}" rx="${r1(rx)}" fill="${fill}"${extra}/>`;
}

function text(x, y, content, { cls = 't', size = 14, weight = 400, anchor = 'start', d = 0, anim = 'slide', spacing = 0 } = {}) {
  const ls = spacing ? ` letter-spacing="${spacing}"` : '';
  return `<text class="${anim} ${cls}" style="${delay(d)}" x="${r1(x)}" y="${r1(y)}" font-size="${size}" font-weight="${weight}" text-anchor="${anchor}"${ls}>${esc(content)}</text>`;
}

// Animation system: every element's base (no-animation) state is its final
// visible state, so static renderers still show a finished card. The loop is
// build (pop in by ~6% of the cycle, staggered by per-element delay) -> hold
// -> clear (88%-96%) -> rebuild. With fill-mode both, the delay also shifts
// the clear phase, producing a clearing wave — intended.
function styleFor(theme, cycle) {
  const anim = (name) => `animation:${name} ${cycle}s ease-in-out infinite both`;
  return `<style>
text{font-family:${FONT}}
.t{fill:${theme.text}}.m{fill:${theme.muted}}.a{fill:${theme.accent}}
.pop{transform-box:fill-box;transform-origin:center;${anim('pop')}}
.slide{${anim('slide')}}
.flip{transform-box:fill-box;transform-origin:center;${anim('flip')}}
.drop{transform-box:fill-box;transform-origin:center;${anim('drop')}}
.field{transform-box:fill-box;transform-origin:center;${anim('field')}}
.pulse{${anim('pulse')}}
@keyframes pop{0%{opacity:0;transform:scale(.3)}4%{opacity:1;transform:scale(1.15)}6%{opacity:1;transform:scale(1)}88%{opacity:1;transform:scale(1)}96%,100%{opacity:0;transform:scale(.3)}}
@keyframes slide{0%{opacity:0;transform:translateX(-14px)}6%{opacity:1;transform:translateX(0)}88%{opacity:1;transform:translateX(0)}96%,100%{opacity:0;transform:translateX(10px)}}
@keyframes flip{0%{opacity:0;transform:perspective(600px) rotateX(90deg)}6%{opacity:1;transform:perspective(600px) rotateX(0deg)}88%{opacity:1;transform:perspective(600px) rotateX(0deg)}96%,100%{opacity:0;transform:perspective(600px) rotateX(-90deg)}}
@keyframes drop{0%{opacity:0;transform:translateY(-26px)}6%{opacity:1;transform:translateY(0)}88%{opacity:1;transform:translateY(0)}96%,100%{opacity:0;transform:translateY(14px)}}
@keyframes field{0%,12%{opacity:var(--o,.3);transform:scale(1)}30%,88%{opacity:0;transform:scale(.4)}96%,100%{opacity:var(--o,.3);transform:scale(1)}}
@keyframes pulse{0%{opacity:0}6%{opacity:.9}30%{opacity:.35}45%{opacity:.9}60%{opacity:.35}75%{opacity:.9}88%{opacity:.9}96%,100%{opacity:0}}
@media (prefers-reduced-motion:reduce){*{animation:none!important}}
</style>`;
}

function svgCard(theme, width, height, cycle, title, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(title)}">
<title>${esc(title)}</title>
${styleFor(theme, cycle)}
<rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="16" fill="${theme.bg}" stroke="${theme.border}"/>
${body}
</svg>
`;
}

// Small section heading: three squares + letterspaced mono label.
function sectionTitle(theme, x, y, label) {
  const squares = [1, 2, 3]
    .map((level, i) => sq(x + i * 13, y - 10, 10, theme.levels[level], i * 0.08))
    .join('');
  return squares + text(x + 48, y, label, { cls: 'm', size: 13, weight: 700, spacing: 3, d: 0.15 });
}

/* ------------------------------------------------------------------- header */

// 5x7 pixel glyphs for the name, drawn with contribution squares.
const GLYPHS = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01110'],
};

function header(theme, portrait) {
  const parts = [];

  // Portrait: 40x40 grid, cell 6 + gap 1.6 = 302.4px. Brightness is mapped
  // onto the purple ramp in 9 steps; in the light theme the ramp runs
  // light->dark, so bright pixels become dark ink and the face still reads.
  const px = 24;
  const py = 9;
  const cell = 6;
  const pitch = 7.6;
  for (let row = 0; row < portrait.height; row++) {
    for (let col = 0; col < portrait.width; col++) {
      const b = portrait.cells[row * portrait.width + col] ?? 0;
      const stepped = Math.round(Math.min(1, Math.max(0, b)) * 8) / 8;
      // Diagonal build wave across the face.
      const d = ((row + col) / (portrait.width + portrait.height - 2)) * 1.8;
      parts.push(
        sq(px + col * pitch, py + row * pitch, cell, ramp(theme, stepped), d, 'pop', 1.2),
      );
    }
  }

  // Name in square pixel-letters, right of the portrait.
  const name = 'ANURAG';
  const nCell = 9;
  const nPitch = 12; // cell 9 + gap 3
  const letterW = 5 * nPitch - 3;
  const letterGap = 15;
  const nameW = name.length * letterW + (name.length - 1) * letterGap;
  const areaX = 350;
  const areaW = 860 - areaX - 28;
  const nameX = areaX + (areaW - nameW) / 2;
  const nameY = 72;
  const centreX = areaX + areaW / 2;

  // Faint random-square field behind/around the letters. It starts visible,
  // fades out as the letters pop in column by column, stays gone through the
  // hold, and returns during the clear phase so the loop restarts cleanly
  // (see the `field` keyframes — the reverse of `pop`).
  const rng = mulberry32(0xa17a6);
  const fieldCols = Math.floor((areaW + 24) / nPitch);
  const fieldRows = 10;
  const fieldX = centreX - (fieldCols * nPitch - 3) / 2;
  const fieldY = nameY - nPitch;
  for (let row = 0; row < fieldRows; row++) {
    for (let col = 0; col < fieldCols; col++) {
      if (rng() > 0.34) continue;
      const level = 1 + Math.floor(rng() * 2); // L1 or L2, kept faint
      const opacity = r1(0.16 + rng() * 0.34);
      parts.push(
        // opacity="0" is the base state: with animations off (reduced motion
        // or a static renderer) the field stays gone and the name is clean.
        `<rect class="field" style="--o:${opacity}" opacity="0" x="${r1(fieldX + col * nPitch)}" y="${r1(fieldY + row * nPitch)}" width="${nCell}" height="${nCell}" rx="2" fill="${theme.levels[level]}"/>`,
      );
    }
  }

  // Letters light up column by column across the whole name.
  [...name].forEach((ch, li) => {
    const glyph = GLYPHS[ch];
    const lx = nameX + li * (letterW + letterGap);
    glyph.forEach((rowBits, row) => {
      [...rowBits].forEach((bit, col) => {
        if (bit !== '1') return;
        const globalCol = li * 6 + col;
        const d = 0.3 + globalCol * 0.055 + row * 0.012;
        const t = 0.55 + 0.45 * (globalCol / (name.length * 6 - 2));
        parts.push(sq(lx + col * nPitch, nameY + row * nPitch, nCell, ramp(theme, t), d));
      });
    });
  });

  parts.push(
    text(centreX, 192, 'I build bots, desktop apps & animated websites', {
      size: 14.5,
      anchor: 'middle',
      d: 1.7,
    }),
  );

  // Divider: a row of contribution squares, brightest in the middle.
  const divCount = 24;
  const divW = divCount * 13 - 3;
  for (let i = 0; i < divCount; i++) {
    const t = 1 - Math.abs(i - (divCount - 1) / 2) / ((divCount - 1) / 2);
    parts.push(
      sq(centreX - divW / 2 + i * 13, 212, 10, ramp(theme, 0.25 + 0.75 * t), 1.9 + i * 0.04),
    );
  }

  parts.push(
    text(centreX, 252, `github.com/${USERNAME}`, {
      cls: 'm',
      size: 13,
      anchor: 'middle',
      d: 2.3,
    }),
  );

  return svgCard(theme, 860, 320, 14, 'Anurag — I build bots, desktop apps and animated websites', parts.join('\n'));
}

/* -------------------------------------------------------------------- about */

const ABOUT_LINES = [
  { hash: 'a3f9c1e', ref: '(HEAD -> main) ', date: '2026-12', msg: 'Emilia — Discord bot: music, family, leveling, dashboard' },
  { hash: '7b21d04', ref: '', date: '2026-12', msg: 'App Locker & Screen Recorder — Windows desktop apps in C#' },
  { hash: 'c84e6a2', ref: '', date: '2026-11', msg: 'Animated websites & dashboards — React, Three.js, motion-first UI' },
  { hash: '51f0b9d', ref: '', date: '2026-10', msg: 'RO water delivery — customer app, employee app & owner admin panel' },
  { hash: '9d3a771', ref: '', date: '2026-09', msg: "Anime lyric edits — beat-cut, 60fps, lyrics in the song's language" },
  { hash: '0000001', ref: '', date: '2025-01', msg: 'init: first commit — started building for the web' },
];

function about(theme) {
  const parts = [];
  // Terminal title bar.
  parts.push(
    `<rect class="slide" style="${delay(0)}" x="1" y="1" width="858" height="44" rx="16" fill="${theme.panel}"/>`,
    `<rect x="1" y="30" width="858" height="15" fill="${theme.panel}"/>`,
  );
  [2, 3, 4].forEach((level, i) => {
    parts.push(
      `<circle class="pop" style="${delay(0.1 + i * 0.1)}" cx="${34 + i * 22}" cy="23" r="6" fill="${theme.levels[level]}"/>`,
    );
  });
  parts.push(text(112, 28, '~/anurag — git log', { cls: 'm', size: 13, d: 0.25 }));

  const x = 36;
  let y = 92;
  parts.push(
    `<text class="slide" style="${delay(0.35)}" x="${x}" y="${y}" font-size="13.5"><tspan class="a" font-weight="700">$</tspan><tspan class="t"> git log --graph --oneline --all</tspan></text>`,
  );
  ABOUT_LINES.forEach((line, i) => {
    y += 31;
    const d = 0.6 + i * 0.3;
    parts.push(
      `<text class="slide" style="${delay(d)}" x="${x}" y="${y}" font-size="13">` +
        `<tspan class="a" font-weight="700">* </tspan>` +
        `<tspan class="a">${esc(line.hash)}</tspan>` +
        (line.ref ? `<tspan class="m"> ${esc(line.ref.trim())}</tspan>` : '') +
        `<tspan class="m"> ${esc(line.date)} · </tspan>` +
        `<tspan class="t">${esc(line.msg)}</tspan></text>`,
    );
  });

  return svgCard(theme, 860, 300, 14, 'About Anurag — git log of projects', parts.join('\n'));
}

/* -------------------------------------------------------------------- stack */

const STACK = [
  { glyph: 'JS', label: 'JavaScript', color: '#f7df1e' },
  { glyph: 'TS', label: 'TypeScript', color: '#3178c6' },
  { glyph: 'Re', label: 'React', color: '#61dafb' },
  { glyph: 'No', label: 'Node.js', color: '#5fa04e' },
  { glyph: 'Py', label: 'Python', color: '#ffd43b' },
  { glyph: 'C#', label: 'C#', color: '#9b4f96' },
  { glyph: '3D', label: 'Three.js', color: null }, // theme-dependent, see below
  { glyph: 'D.js', label: 'Discord.js', color: '#5865f2' },
];

function stack(theme) {
  const parts = [sectionTitle(theme, 36, 46, 'STACK')];
  const margin = 36;
  const gap = 16;
  const blockW = (860 - margin * 2 - gap * 3) / 4; // 185
  const blockH = 82;
  const rng = mulberry32(0x57ac);

  STACK.forEach((item, i) => {
    const col = i % 4;
    const row = Math.floor(i / 4);
    const x = margin + col * (blockW + gap);
    const y = 66 + row * (blockH + gap);
    const d = 0.25 + i * 0.16;
    const color = item.color ?? theme.threeJs;
    const glyphSize = item.glyph.length > 2 ? 23 : 28;
    // Mini row of 5 squares, seeded levels, bottom-right of the block.
    let mini = '';
    for (let s = 0; s < 5; s++) {
      const level = 1 + Math.floor(rng() * 4);
      mini += sq(x + blockW - 18 - (5 - s) * 13 + 3, y + blockH - 24, 10, theme.levels[level], d + 0.25 + s * 0.06);
    }
    parts.push(
      `<g class="flip" style="${delay(d)}">` +
        `<rect x="${r1(x)}" y="${r1(y)}" width="${r1(blockW)}" height="${blockH}" rx="12" fill="${theme.panel}" stroke="${theme.border}"/>` +
        `<text x="${r1(x + 18)}" y="${r1(y + 42)}" font-size="${glyphSize}" font-weight="700" fill="${color}">${esc(item.glyph)}</text>` +
        `<text class="t" x="${r1(x + 18)}" y="${r1(y + 64)}" font-size="14">${esc(item.label)}</text>` +
        `</g>` +
        mini,
    );
  });

  return svgCard(theme, 860, 280, 12, 'Tech stack', parts.join('\n'));
}

/* -------------------------------------------------------------------- stats */

// Tower height from a count: log-scaled so 0 still shows a deliberate
// 2-square stub and big numbers cap at 10.
const towerHeight = (value) =>
  Math.min(10, Math.max(2, Math.round(2 + (Math.log10(Math.max(0, value) + 1) / 3) * 8)));

function stats(theme, data) {
  const parts = [sectionTitle(theme, 36, 42, 'STATS')];
  const towers = [
    ['Commits', data.stats.commits],
    ['Pull Requests', data.stats.prs],
    ['Issues', data.stats.issues],
    ['Stars', data.stats.stars],
    ['Repos', data.stats.repos],
  ];
  const cell = 14;
  const pitch = 18; // cell 14 + gap 4
  const baseY = 216; // bottom edge of the lowest tower square

  // Baseline row of squares the towers stand on.
  const baseCount = 60;
  const baseW = baseCount * 13 - 3;
  for (let i = 0; i < baseCount; i++) {
    parts.push(sq(430 - baseW / 2 + i * 13, 222, 10, theme.levels[1], 0.1 + i * 0.012));
  }

  towers.forEach(([label, value], ti) => {
    const cx = 140 + ti * 145;
    const height = towerHeight(value);
    for (let level = 0; level < height; level++) {
      const y = baseY - cell - level * pitch;
      // Squares drop in bottom-first so the tower stacks up.
      const d = 0.3 + ti * 0.15 + level * 0.13;
      parts.push(sq(cx - cell / 2, y, cell, ramp(theme, 0.3 + 0.7 * (level / 9)), d, 'drop', 3));
    }
    parts.push(
      text(cx, 262, fmt(value), { size: 24, weight: 700, anchor: 'middle', d: 0.7 + ti * 0.15, anim: 'pop' }),
      text(cx, 284, label.toUpperCase(), { cls: 'm', size: 11.5, anchor: 'middle', d: 0.85 + ti * 0.15, spacing: 1.5 }),
    );
  });

  return svgCard(theme, 860, 300, 12, 'GitHub stats', parts.join('\n'));
}

/* ---------------------------------------------------------------- languages */

const LANGUAGE_COLORS = {
  JavaScript: '#f7df1e',
  TypeScript: '#3178c6',
  'C#': '#9b4f96',
  Python: '#3572a5',
  CSS: '#a074c4',
  HTML: '#e34c26',
  Other: '#8b949e',
};

// Split 100 squares between languages by share (largest-remainder method,
// so the squares always add up to exactly 100).
function allocateSquares(languages) {
  const total = languages.reduce((sum, l) => sum + Math.max(0, l.percent), 0) || 1;
  const exact = languages.map((l) => (Math.max(0, l.percent) / total) * 100);
  const counts = exact.map(Math.floor);
  let left = 100 - counts.reduce((a, b) => a + b, 0);
  const byRemainder = exact
    .map((v, i) => [v - Math.floor(v), i])
    .sort((a, b) => b[0] - a[0]);
  for (const [, i] of byRemainder) {
    if (left <= 0) break;
    counts[i]++;
    left--;
  }
  return counts;
}

function languages(theme, data) {
  const parts = [sectionTitle(theme, 36, 46, 'LANGUAGES')];
  const langs = data.languages.length
    ? data.languages
    : [{ name: 'Other', percent: 100 }];
  const counts = allocateSquares(langs);

  // 100 squares = 100%: 20 x 5, cell 16 + gap 5, centred.
  const cols = 20;
  const cell = 16;
  const pitch = 21;
  const gridW = cols * pitch - 5;
  const gridX = (860 - gridW) / 2;
  const gridY = 66;
  let index = 0;
  langs.forEach((lang, li) => {
    const color = LANGUAGE_COLORS[lang.name] ?? LANGUAGE_COLORS.Other;
    for (let n = 0; n < counts[li]; n++, index++) {
      const col = index % cols;
      const row = Math.floor(index / cols);
      const d = 0.2 + (col + row) * 0.055;
      parts.push(sq(gridX + col * pitch, gridY + row * pitch, cell, color, d, 'pop', 3));
    }
  });

  // Legend: colour chip + "Name NN%", centred as one row.
  const labels = langs.map((lang) => {
    const pct = lang.percent < 1 && lang.percent > 0 ? '<1' : String(Math.round(lang.percent));
    return `${lang.name} ${pct}%`;
  });
  const itemW = labels.map((label) => 22 + label.length * 7.8);
  const legendW = itemW.reduce((a, b) => a + b, 0) + (labels.length - 1) * 22;
  let lx = (860 - legendW) / 2;
  langs.forEach((lang, li) => {
    const color = LANGUAGE_COLORS[lang.name] ?? LANGUAGE_COLORS.Other;
    const d = 1.1 + li * 0.14;
    parts.push(sq(lx, 198, 12, color, d, 'pop', 3));
    parts.push(text(lx + 20, 209, labels[li], { size: 13, d }));
    lx += itemW[li] + 22;
  });

  return svgCard(theme, 860, 240, 12, 'Most used languages', parts.join('\n'));
}

/* ------------------------------------------------------------------- streak */

function streak(theme, data) {
  const parts = [sectionTitle(theme, 36, 46, 'CONTRIBUTIONS')];
  const { weeks, total, current, longest, longestCells } = data.streak;
  const cell = 11;
  const pitch = 14.4; // cell 11 + gap 3.4
  const gridW = 53 * pitch - 3.4;
  const gridX = (860 - gridW) / 2;
  const gridY = 72;

  // Month labels, when the API gave us week dates (fallback has none).
  const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  let lastMonth = -1;
  weeks.forEach((week, wi) => {
    if (!week.firstDay) return;
    const month = Number(week.firstDay.slice(5, 7)) - 1;
    if (month !== lastMonth && wi < 50) {
      lastMonth = month;
      parts.push(text(gridX + wi * pitch, gridY - 8, MONTHS[month], { cls: 'm', size: 10, d: 0.2 + wi * 0.02 }));
    }
  });

  weeks.forEach((week, wi) => {
    week.days.forEach((day, di) => {
      const x = gridX + wi * pitch;
      const y = gridY + di * pitch;
      const d = 0.2 + wi * 0.032 + di * 0.02; // wave by column
      parts.push(sq(x, y, cell, theme.levels[day.level] ?? theme.levels[0], d, 'pop', 2.5));
      // Longest-streak run: accent outline with a gentle pulse on top.
      if (longestCells.has(wi * 7 + di)) {
        parts.push(
          `<rect class="pulse" style="${delay(d)}" x="${r1(x - 1)}" y="${r1(y - 1)}" width="${cell + 2}" height="${cell + 2}" rx="3.5" fill="none" stroke="${theme.accent}" stroke-width="1.6"/>`,
        );
      }
    });
  });

  const figures = [
    ['Total contributions', total],
    ['Current streak', current],
    ['Longest streak', longest],
  ];
  figures.forEach(([label, value], i) => {
    const cx = 180 + i * 250;
    parts.push(
      text(cx, 212, fmt(value), { size: 24, weight: 700, anchor: 'middle', d: 1.2 + i * 0.18, anim: 'pop' }),
      text(cx, 236, label, { cls: 'm', size: 12.5, anchor: 'middle', d: 1.35 + i * 0.18 }),
    );
  });

  return svgCard(theme, 860, 260, 12, 'Contribution streak', parts.join('\n'));
}

/* ----------------------------------------------------------------- projects */

const PROJECTS = {
  'project-emilia': {
    title: 'Emilia',
    lines: ['Discord bot with music, family system, leveling,', 'invite tracker & web dashboard.'],
    tags: ['Node.js', 'Discord.js', 'Lavalink'],
    seed: 0xe111a,
  },
  'project-app-locker': {
    title: 'App Locker',
    lines: ['Windows app lock with password & pattern layers.', 'Locked apps never open unasked.'],
    tags: ['C#', 'WinForms', 'WebView2'],
    seed: 0xa9910,
  },
  'project-screen-recorder': {
    title: 'Screen Recorder',
    lines: ['Windows recorder with instant replay, 4K60', 'capture & global hotkeys.'],
    tags: ['C#', 'FFmpeg', 'NVENC'],
    seed: 0x5c2ee,
  },
  'project-sollie': {
    title: 'Sollie',
    lines: ['Multi-site dashboard with AI assistant and', 'live site management.'],
    tags: ['React', 'TypeScript', 'AI'],
    seed: 0x50111,
  },
};

function projectCard(theme, project) {
  const parts = [];
  // Corner square-cluster decoration, top-right, seeded per project.
  const rng = mulberry32(project.seed);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 4; col++) {
      if (rng() > 0.62) continue;
      const level = 1 + Math.floor(rng() * 4);
      parts.push(sq(424 - 28 - (4 - col) * 13 + 3, 22 + row * 13, 10, theme.levels[level], 0.5 + (col + row) * 0.07));
    }
  }
  // 2x2 cluster beside the title.
  [[3, 0, 0], [4, 1, 0], [2, 0, 1], [3, 1, 1]].forEach(([level, col, row], i) => {
    parts.push(sq(28 + col * 13, 34 + row * 13, 10, theme.levels[level], 0.15 + i * 0.08));
  });
  parts.push(text(66, 54, project.title, { size: 22, weight: 700, d: 0.3 }));
  project.lines.forEach((line, i) => {
    parts.push(text(28, 92 + i * 24, line, { cls: 'm', size: 13.5, d: 0.55 + i * 0.18 }));
  });

  // Tag chips: small square + text inside a panel pill.
  let tx = 28;
  project.tags.forEach((tag, i) => {
    const w = 40 + tag.length * 7.8;
    const d = 0.95 + i * 0.15;
    parts.push(
      `<g class="slide" style="${delay(d)}">` +
        `<rect x="${r1(tx)}" y="140" width="${r1(w)}" height="26" rx="8" fill="${theme.panel}" stroke="${theme.border}"/>` +
        `<rect x="${r1(tx + 10)}" y="148" width="10" height="10" rx="2" fill="${theme.levels[2 + (i % 3)]}"/>` +
        `<text class="t" x="${r1(tx + 27)}" y="157.5" font-size="12.5">${esc(tag)}</text></g>`,
    );
    tx += w + 10;
  });

  return svgCard(theme, 424, 190, 12, `${project.title} — ${project.lines.join(' ')}`, parts.join('\n'));
}

/* -------------------------------------------------------------------- links */

const LINKS = {
  'link-github': {
    label: 'GitHub',
    sub: `github.com/${USERNAME}`,
    seed: 0x617,
    brand: null, // purple ramp
  },
  'link-discord': {
    label: 'Discord',
    sub: 'Emilia support server',
    seed: 0xd15c,
    brand: '#5865f2',
  },
};

function linkButton(theme, link) {
  const parts = [];
  // 3x3 squares icon cluster.
  const rng = mulberry32(link.seed);
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 3; col++) {
      const fill = link.brand
        ? mix(link.brand, theme.levels[4], rng() * 0.45)
        : theme.levels[1 + Math.floor(rng() * 4)];
      parts.push(sq(20 + col * 13, 13 + row * 13, 10, fill, 0.15 + (col + row) * 0.08));
    }
  }
  parts.push(
    text(72, 32, link.label, { size: 16, weight: 700, d: 0.4 }),
    text(72, 51, link.sub, { cls: 'm', size: 11.5, d: 0.55 }),
  );
  return svgCard(theme, 260, 64, 12, link.label, parts.join('\n'));
}

/* ------------------------------------------------------------------- footer */

function footer(theme) {
  const parts = [];
  parts.push(
    `<text class="slide" style="${delay(0.2)}" x="36" y="44" font-size="13.5"><tspan class="a" font-weight="700">$</tspan><tspan class="t"> git push origin main</tspan></text>`,
  );
  // Progress bar of squares filling left to right.
  const count = 40;
  for (let i = 0; i < count; i++) {
    parts.push(sq(36 + i * 18, 60, 14, ramp(theme, 0.3 + 0.7 * (i / (count - 1))), 0.5 + i * 0.045, 'pop', 3));
  }
  parts.push(text(824, 73, '100%', { cls: 'a', size: 13, weight: 700, anchor: 'end', d: 2.4 }));
  parts.push(
    `<text class="slide" style="${delay(2.6)}" x="36" y="106" font-size="13.5"><tspan class="a">Everything up-to-date.</tspan></text>`,
    text(36, 130, 'Built from contribution squares · auto-updated daily', { cls: 'm', size: 12, d: 2.85 }),
  );
  return svgCard(theme, 860, 150, 12, 'Everything up-to-date', parts.join('\n'));
}

/* --------------------------------------------------------------------- data */

// Honest fallbacks (data/fallback.json): the account is new, so stats and
// streak start at zero and the towers' minimum height keeps the card looking
// intentional. The languages fallback is Anurag's real stack mix — it is only
// shown until the API can report actual repository language bytes.
const DEFAULT_FALLBACK = {
  stats: { commits: 0, prs: 0, issues: 0, stars: 0, repos: 0 },
  languages: [
    { name: 'JavaScript', percent: 38 },
    { name: 'TypeScript', percent: 22 },
    { name: 'C#', percent: 18 },
    { name: 'Python', percent: 12 },
    { name: 'CSS', percent: 10 },
  ],
  streak: { total: 0, current: 0, longest: 0, weeks: [] },
};

async function loadJson(file, label) {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (err) {
    console.warn(`warning: could not read ${label} (${err.code ?? err.message})`);
    return null;
  }
}

async function loadPortrait() {
  const portrait = await loadJson(PORTRAIT_PATH, 'data/portrait.json');
  const valid =
    portrait &&
    Number.isInteger(portrait.width) &&
    Number.isInteger(portrait.height) &&
    Array.isArray(portrait.cells) &&
    portrait.cells.length >= portrait.width * portrait.height;
  if (!valid) {
    // Graceful blank grid: the header still renders, just without a face.
    console.warn('warning: portrait missing or invalid — using a blank 40x40 grid');
    return { width: 40, height: 40, cells: new Array(40 * 40).fill(0.08) };
  }
  return portrait;
}

// Normalise fallback/API streak data into 53 weeks x 7 days and derive the
// figures + longest-run cells the heatmap highlights.
function normaliseStreak(raw) {
  let weeks = (raw?.weeks ?? []).map((week) => {
    if (Array.isArray(week)) {
      // Fallback shape: a week is just 7 level numbers.
      return { firstDay: null, days: week.map((level) => ({ level, count: level > 0 ? 1 : 0 })) };
    }
    return week;
  });
  weeks = weeks.slice(-53);
  while (weeks.length < 53) {
    weeks.unshift({ firstDay: null, days: Array.from({ length: 7 }, () => ({ level: 0, count: 0 })) });
  }
  weeks = weeks.map((week) => ({
    firstDay: week.firstDay ?? null,
    days: Array.from({ length: 7 }, (_, i) => {
      const day = week.days?.[i] ?? { level: 0, count: 0 };
      return {
        level: Math.min(4, Math.max(0, Math.round(day.level ?? 0))),
        count: Math.max(0, day.count ?? 0),
      };
    }),
  }));

  const flat = weeks.flatMap((week) => week.days);
  const active = flat.map((day) => day.count > 0 || day.level > 0);
  let longest = 0;
  let longestEnd = -1;
  let run = 0;
  active.forEach((on, i) => {
    run = on ? run + 1 : 0;
    if (run > longest) {
      longest = run;
      longestEnd = i;
    }
  });
  const longestCells = new Set();
  for (let i = longestEnd - longest + 1; i <= longestEnd && longest > 0; i++) {
    longestCells.add(i);
  }
  // Current streak: trailing active days; a still-empty today doesn't break it.
  let current = 0;
  for (let i = flat.length - 1; i >= 0; i--) {
    if (active[i]) current++;
    else if (i === flat.length - 1 && current === 0) continue;
    else break;
  }
  const countedTotal = flat.reduce((sum, day) => sum + day.count, 0);
  return {
    weeks,
    total: raw?.total ?? countedTotal,
    // Trust explicit figures only when the calendar itself is all-empty
    // (e.g. fallback zeros); otherwise the calendar is the source of truth.
    current: longest > 0 ? current : (raw?.current ?? 0),
    longest: longest > 0 ? longest : (raw?.longest ?? 0),
    longestCells,
  };
}

function normaliseData(raw) {
  const stats = { ...DEFAULT_FALLBACK.stats, ...(raw?.stats ?? {}) };
  for (const key of Object.keys(stats)) stats[key] = Math.max(0, Math.round(stats[key] || 0));
  const languages = (raw?.languages ?? DEFAULT_FALLBACK.languages)
    .filter((l) => l && typeof l.name === 'string' && l.percent > 0)
    .slice(0, 6);
  return {
    stats,
    languages: languages.length ? languages : DEFAULT_FALLBACK.languages,
    streak: normaliseStreak(raw?.streak ?? DEFAULT_FALLBACK.streak),
  };
}

/* -------------------------------------------------------------- GitHub API */

async function fetchJson(url, options = {}) {
  const res = await fetch(url, {
    ...options,
    signal: AbortSignal.timeout(10_000),
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': `${USERNAME}-profile-readme`,
      ...(process.env.GITHUB_TOKEN
        ? { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` }
        : {}),
      ...(options.headers ?? {}),
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status} for ${url}`);
  return res.json();
}

const LEVEL_MAP = { NONE: 0, FIRST_QUARTILE: 1, SECOND_QUARTILE: 2, THIRD_QUARTILE: 3, FOURTH_QUARTILE: 4 };

async function fetchGraphQL() {
  const query = `query($login: String!) {
    user(login: $login) {
      contributionsCollection {
        totalCommitContributions
        totalPullRequestContributions
        totalIssueContributions
        contributionCalendar {
          totalContributions
          weeks {
            firstDay
            contributionDays { date contributionCount contributionLevel }
          }
        }
      }
      repositories(first: 100, ownerAffiliations: OWNER, privacy: PUBLIC, isFork: false) {
        totalCount
        nodes {
          stargazerCount
          languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
            edges { size node { name } }
          }
        }
      }
    }
  }`;
  const json = await fetchJson('https://api.github.com/graphql', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query, variables: { login: USERNAME } }),
  });
  const user = json?.data?.user;
  if (!user) throw new Error('GraphQL returned no user');

  const contrib = user.contributionsCollection;
  const calendar = contrib.contributionCalendar;
  const repos = user.repositories.nodes ?? [];

  // Language share by bytes across owned public repos: top 5 + Other.
  const bytes = new Map();
  for (const repo of repos) {
    for (const edge of repo.languages?.edges ?? []) {
      bytes.set(edge.node.name, (bytes.get(edge.node.name) ?? 0) + edge.size);
    }
  }
  const totalBytes = [...bytes.values()].reduce((a, b) => a + b, 0);
  let languages = null;
  if (totalBytes > 0) {
    const sorted = [...bytes.entries()].sort((a, b) => b[1] - a[1]);
    languages = sorted.slice(0, 5).map(([name, size]) => ({
      name,
      percent: (size / totalBytes) * 100,
    }));
    const rest = sorted.slice(5).reduce((sum, [, size]) => sum + size, 0);
    if (rest > 0) languages.push({ name: 'Other', percent: (rest / totalBytes) * 100 });
  }

  return {
    stats: {
      commits: contrib.totalCommitContributions,
      prs: contrib.totalPullRequestContributions,
      issues: contrib.totalIssueContributions,
      stars: repos.reduce((sum, repo) => sum + (repo.stargazerCount ?? 0), 0),
      repos: user.repositories.totalCount,
    },
    languages,
    streak: {
      total: calendar.totalContributions,
      weeks: calendar.weeks.map((week) => ({
        firstDay: week.firstDay,
        days: week.contributionDays.map((day) => ({
          level: LEVEL_MAP[day.contributionLevel] ?? 0,
          count: day.contributionCount,
        })),
      })),
    },
  };
}

// Merge live data over the fallback piece by piece: whatever the API could
// not provide keeps its fallback value. Never throws.
async function loadData(fallback) {
  const merged = {
    stats: { ...fallback.stats },
    languages: fallback.languages,
    streak: fallback.streak,
  };

  if (process.env.GITHUB_TOKEN) {
    try {
      const live = await fetchGraphQL();
      merged.stats = { ...merged.stats, ...live.stats };
      if (live.languages) merged.languages = live.languages;
      if (live.streak) merged.streak = live.streak;
      console.log('data: GitHub GraphQL');
    } catch (err) {
      console.warn(`warning: GraphQL fetch failed (${err.message}) — using fallback data`);
    }
  }

  // REST user endpoint works unauthenticated and is the authority on
  // public_repos (GraphQL above counts owned non-fork public repos).
  try {
    const user = await fetchJson(`https://api.github.com/users/${USERNAME}`);
    if (Number.isInteger(user.public_repos)) merged.stats.repos = user.public_repos;
    if (!process.env.GITHUB_TOKEN) console.log('data: GitHub REST (public_repos) + fallback');
  } catch (err) {
    console.warn(`warning: REST fetch failed (${err.message}) — keeping fallback repo count`);
  }

  return normaliseData(merged);
}

/* --------------------------------------------------------------------- main */

async function main() {
  const fallbackRaw = (await loadJson(FALLBACK_PATH, 'data/fallback.json')) ?? DEFAULT_FALLBACK;
  const fallback = {
    stats: { ...DEFAULT_FALLBACK.stats, ...(fallbackRaw.stats ?? {}) },
    languages: fallbackRaw.languages ?? DEFAULT_FALLBACK.languages,
    streak: fallbackRaw.streak ?? DEFAULT_FALLBACK.streak,
  };
  const [portrait, data] = await Promise.all([loadPortrait(), loadData(fallback)]);

  const sections = {
    header: (theme) => header(theme, portrait),
    about: (theme) => about(theme),
    stack: (theme) => stack(theme),
    stats: (theme) => stats(theme, data),
    languages: (theme) => languages(theme, data),
    streak: (theme) => streak(theme, data),
    ...Object.fromEntries(
      Object.entries(PROJECTS).map(([name, project]) => [name, (theme) => projectCard(theme, project)]),
    ),
    ...Object.fromEntries(
      Object.entries(LINKS).map(([name, link]) => [name, (theme) => linkButton(theme, link)]),
    ),
    footer: (theme) => footer(theme),
  };

  await mkdir(ASSETS_DIR, { recursive: true });
  const written = [];
  for (const [name, build] of Object.entries(sections)) {
    for (const [suffix, theme] of [['', THEMES.dark], ['-light', THEMES.light]]) {
      const file = path.join(ASSETS_DIR, `${name}${suffix}.svg`);
      const svg = build(theme);
      await writeFile(file, svg);
      written.push(`${path.relative(ROOT, file)} (${(svg.length / 1024).toFixed(1)} KB)`);
    }
  }
  console.log(`wrote ${written.length} SVGs:\n  ${written.join('\n  ')}`);
}

main().catch((err) => {
  console.error(`generate.mjs failed: ${err.stack ?? err}`);
  process.exitCode = 1;
});
