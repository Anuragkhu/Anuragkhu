#!/usr/bin/env node
// Generates Anurag's GitHub profile SVGs, matching the reference reel's
// animation: 880px cards of contribution squares that build fast (pop-in,
// slight fade, scattered order), HOLD complete, then clear ABRUPTLY back
// to sparse dots and rebuild, each card on its own loop. Colour is
// Anurag's purple palette (violet ramp) instead of the reference's.
// Zero dependencies, Node >= 18 (uses global fetch when GITHUB_TOKEN is set).
// Portrait levels come from data/portrait.json (precomputed from his photo,
// downsampled here to a 40x40 grid); stats/languages/streak come from the
// GitHub GraphQL API when a token is available, else data/fallback.json.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const portrait = JSON.parse(readFileSync(join(ROOT, 'data/portrait.json'), 'utf8'));
const fallback = JSON.parse(readFileSync(join(ROOT, 'data/fallback.json'), 'utf8'));

// ---------- theme (guide layout colours, Anurag's purple squares) ----------
const THEMES = {
  dark: {
    // card slightly lighter than the GitHub page, thin border
    card: '#161b22', border: '#30363d', tile: '#0d1117', tileBorder: '#30363d',
    text: '#e6edf3', muted: '#8b949e', faint: '#6e7681',
    ramp: ['#1f1836', '#3b2a6b', '#5b3ea8', '#8b6fe8', '#c4b0ff'],
  },
  light: {
    card: '#ffffff', border: '#d1d9e0', tile: '#f6f8fa', tileBorder: '#d1d9e0',
    text: '#1f2328', muted: '#59636e', faint: '#818c98',
    ramp: ['#ece7f7', '#cdbcf5', '#a58ae6', '#7c5cd6', '#5b3ea8'],
  },
};
const SANS = "system-ui,-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
const MONO = "ui-monospace,'SF Mono',Menlo,Consolas,monospace";
const W = 880, PAD = 24;          // profile width, card internal padding
const SQ = 12, GAP = 3, PITCH = SQ + GAP, RAD = 2; // base contribution square

// ---------- animation ----------
// Reference motion: build fast, HOLD complete, clear ABRUPTLY (complete ->
// sparse dots in ~0.14s, no long fade-out), rebuild. Every element gets a
// class bucketed by its start delay (0.05s steps); its keyframes are timed
// so the clear lands at the same absolute moment for the whole card, while
// the pop-in is quick with a slight overshoot. No slides/flips anywhere.
// Dim base dots are drawn unanimated under the grids, so the cleared state
// is sparse dots, not an empty card.
const f1 = (n) => Math.round(n * 10) / 10;
let ANIM = null;
class Anim {
  constructor(dur, clear) { this.dur = dur; this.clear = clear; this.rules = new Map(); }
  cls(kind, delay) {
    const bucket = Math.max(0, Math.round(delay / 0.05));
    const d = bucket * 0.05, D = this.dur;
    const name = `${kind}${bucket}`;
    if (!this.rules.has(name)) {
      const pc = (t) => f1(Math.min(99, Math.max(0, (t - d) / D * 100)));
      const clearP = pc(this.clear), goneP = pc(this.clear + 0.14);
      const inP = f1(0.16 / D * 100), settleP = f1(0.3 / D * 100);
      let kf;
      if (kind === 'pop') {
        kf = `0%{opacity:0;transform:scale(.25)}${inP}%{opacity:1;transform:scale(1.14)}${settleP}%{opacity:1;transform:scale(1)}${clearP}%{opacity:1;transform:scale(1)}${goneP}%{opacity:0;transform:scale(.4)}100%{opacity:0;transform:scale(.4)}`;
      } else if (kind === 'soft') { // tiles/buttons: pop as a unit
        kf = `0%{opacity:0;transform:scale(.82)}${inP}%{opacity:1;transform:scale(1.03)}${settleP}%{opacity:1;transform:scale(1)}${clearP}%{opacity:1;transform:scale(1)}${goneP}%{opacity:0;transform:scale(.9)}100%{opacity:0;transform:scale(.9)}`;
      } else if (kind === 'pulse') { // streak highlight cluster
        kf = `0%{opacity:0;transform:scale(.25)}${inP}%{opacity:1;transform:scale(1.2)}${settleP}%{opacity:1;transform:scale(1)}`;
        for (let t = d + 1.1; t < this.clear - 0.5; t += 1.1) {
          kf += `${pc(t)}%{opacity:1;transform:scale(1.28)}${pc(t + 0.45)}%{opacity:.75;transform:scale(1)}`;
        }
        kf += `${clearP}%{opacity:1;transform:scale(1)}${goneP}%{opacity:0;transform:scale(.4)}100%{opacity:0;transform:scale(.4)}`;
      } else { // fade
        kf = `0%{opacity:0}${f1(0.35 / D * 100)}%{opacity:1}${clearP}%{opacity:1}${goneP}%{opacity:0}100%{opacity:0}`;
      }
      const tf = kind === 'fade' ? '' : ';transform-box:fill-box;transform-origin:center';
      this.rules.set(name,
        `@keyframes ${name}{${kf}}.${name}{animation:${name} ${D}s ${d.toFixed(2)}s infinite both${tf}}`);
    }
    return name;
  }
  css() { return [...this.rules.values()].join(''); }
}
// class string for an animated element on the current card
const A = (kind, delay) => ANIM.cls(kind, delay);

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// bodyFn builds the card body (registering animation classes via A());
// duration = full loop, clear = absolute second the card abruptly clears.
function svg(w, h, t, duration, clear, bodyFn, label) {
  ANIM = new Anim(duration, clear);
  const body = bodyFn();
  const css = ANIM.css() +
    `@media (prefers-reduced-motion:reduce){*{animation:none!important}}`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}"><style>${css}text{font-family:${SANS}}.mono{font-family:${MONO}}</style><rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="${t.card}" stroke="${t.border}"/>${body}</svg>\n`;
}

// section heading: small square bullet + mono command text, grey-white
function sectionHead(t, name, cmd, x = PAD, y = PAD + 16) {
  return `<g class="${A('fade', 0)}"><rect x="${x}" y="${y - 11}" width="11" height="11" rx="${RAD}" fill="${t.ramp[4]}"/>` +
    `<text class="mono" x="${x + 20}" y="${y}" font-size="15" font-weight="700" fill="${t.text}">${esc(name)}</text>` +
    (cmd ? `<text class="mono" x="${x + 20 + name.length * 9.1 + 10}" y="${y}" font-size="13.5" fill="${t.muted}">${esc(cmd)}</text>` : '') +
    `</g>`;
}

// one contribution square (12px, radius 2) unless sized otherwise
const sq = (x, y, fill, c = '', s = SQ, extra = '') =>
  `<rect ${c ? `class="${c}" ` : ''}x="${f1(x)}" y="${f1(y)}" width="${s}" height="${s}" rx="${s === SQ ? RAD : f1(s * 0.22)}" fill="${fill}" ${extra}/>`;

// ---------- header (240px, 8s loop, ~2.5s build) ----------
const FONT = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
};

// downsample portrait levels to a 40x40 grid (area average)
function portrait40() {
  const n = portrait.size, out = [];
  for (let y = 0; y < 40; y++) {
    const row = [];
    for (let x = 0; x < 40; x++) {
      let sum = 0, count = 0;
      const y0 = Math.floor(y * n / 40), y1 = Math.max(y0 + 1, Math.floor((y + 1) * n / 40));
      const x0 = Math.floor(x * n / 40), x1 = Math.max(x0 + 1, Math.floor((x + 1) * n / 40));
      for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { sum += portrait.levels[yy][xx]; count++; }
      row.push(Math.round(sum / count));
    }
    out.push(row);
  }
  return out;
}

function header(t) {
  const H = 240, DUR = 8, CLEAR = 7.15;
  return svg(W, H, t, DUR, CLEAR, () => {
    let body = '';
    // portrait: sparse dim dots always there; coloured squares pop in at
    // scattered positions densifying over ~2.5s, weighted top-to-bottom
    // (hair first, then face, neck, shoulders), random within that.
    const levels = portrait40();
    const pp = 4.8, ps = 4.1, px = PAD, py = PAD; // 40*4.8 = 192px block
    const randP = rng(112358);
    for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) {
      body += sq(px + x * pp, py + y * pp, t.ramp[0], '', ps, 'opacity="0.55"');
    }
    for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) {
      const lvl = levels[y][x];
      if (lvl === 0) continue;
      const delay = 0.12 + (y / 39) * 1.55 + randP() * 0.85;
      body += sq(px + x * pp, py + y * pp, t.ramp[lvl], A('pop', delay), ps);
    }

    // name: sparse dots across ALL letters first, then solidifies
    // letter-by-letter left-to-right, squares within a letter scattered.
    const name = 'ANURAG';
    const cols = name.length * 6 - 1, rows = 7;
    const nx = 252, ny = 34;
    const lit = new Set();
    [...name].forEach((ch, li) => {
      FONT[ch].forEach((row, ry) => [...row].forEach((bit, rx) => {
        if (bit === '1') lit.add(`${li * 6 + rx},${ry}`);
      }));
    });
    const rand = rng(20261215);
    for (let ry = 0; ry < rows; ry++) for (let rx = 0; rx < cols; rx++) {
      const v = rand();
      body += sq(nx + rx * PITCH, ny + ry * PITCH,
        t.ramp[v < 0.75 ? 0 : 1], '', SQ, 'opacity="0.5"');
    }
    for (let ry = 0; ry < rows; ry++) for (let rx = 0; rx < cols; rx++) {
      if (!lit.has(`${rx},${ry}`)) continue;
      const letter = Math.floor(rx / 6);
      const early = rand() < 0.15; // a few squares of every letter early
      const delay = early ? 0.25 + rand() * 0.5
        : 0.55 + letter * 0.3 + rand() * 0.5;
      body += sq(nx + rx * PITCH, ny + ry * PITCH, t.ramp[4], A('pop', delay));
    }

    // subtitle + location fade in after the name is mostly formed,
    // social icons pop in after that
    const subY = ny + rows * PITCH + 34; // 173
    body += `<g class="${A('fade', 2.6)}">` +
      `<text x="${nx}" y="${subY}" font-size="15" font-weight="700" fill="${t.text}">Full stack developer who builds bots, desktop apps &amp; animated websites</text></g>`;
    body += `<g class="${A('fade', 2.8)}">` +
      sq(nx, subY + 14, t.ramp[4], '', 10) +
      `<text x="${nx + 18}" y="${subY + 24}" font-size="14" fill="${t.muted}">Uttarakhand, India</text></g>`;
    [['github', 0], ['discord', 1]].forEach(([kind, i]) => {
      const ix = nx + 196 + i * 40, iy = subY + 6;
      body += `<g class="${A('soft', 3.0 + i * 0.15)}">` +
        `<rect x="${ix}" y="${iy}" width="30" height="30" rx="7" fill="${t.tile}" stroke="${t.tileBorder}"/>` +
        `<g transform="translate(${ix + 15} ${iy + 15}) scale(0.62)">${LOGOS[kind](t)}</g></g>`;
    });
    return body;
  }, 'Anurag — full stack developer who builds bots, desktop apps and animated websites, Uttarakhand, India');
}

// ---------- about (8s loop, ~1.5s build) ----------
function about(t) {
  const DUR = 8, CLEAR = 7.15, H = 292;
  const commits = [
    ['a41f9c2', '(HEAD -> main)', 'shipping Emilia — music, family system, dashboard', 'today'],
    ['7d03be8', '', 'built App Locker & Screen Recorder for Windows', 'this week'],
    ['c98d1a4', '', 'animated websites with Three.js and liquid glass', 'last week'],
    ['52e77f0', '', 'RO delivery system — customer, employee, owner apps', 'Nov 2026'],
    ['b60c3d9', '', 'anime lyric edits, beat-cut at 60fps', 'Nov 2026'],
    ['09a51e6', '', 'init: full stack developer, Uttarakhand', '2026'],
  ];
  return svg(W, H, t, DUR, CLEAR, () => {
    let body = sectionHead(t, 'about', 'git log --graph');
    const x = PAD + 18, top = 92, step = 36;
    commits.forEach(([hash, head, msg, date], i) => {
      const y = top + i * step, d = 0.3 + i * 0.24;
      // timeline segment + dot appear with their line
      if (i < commits.length - 1) {
        body += `<rect class="${A('fade', d)}" x="${x - 1}" y="${y + 7}" width="2" height="${step - 14}" fill="${t.ramp[3]}"/>`;
      }
      body += sq(x - 5, y - 5, t.ramp[4], A('pop', d), 10);
      let tx = x + 26;
      let line = `<text class="mono" x="${tx}" y="${y + 4.5}" font-size="13.5" fill="${t.ramp[4]}">${hash}</text>`;
      tx += 68;
      if (head) {
        line += `<text class="mono" x="${tx}" y="${y + 4.5}" font-size="13.5" font-weight="700" fill="${t.ramp[4]}">${esc(head)}</text>`;
        tx += head.length * 8.2 + 10;
      }
      line += `<text class="mono" x="${tx}" y="${y + 4.5}" font-size="13.5" fill="${t.text}">${esc(msg)}</text>`;
      line += `<text class="mono" x="${W - PAD}" y="${y + 4.5}" font-size="12" text-anchor="end" fill="${t.faint}">${date}</text>`;
      body += `<g class="${A('fade', d)}">${line}</g>`;
    });
    return body;
  }, 'About Anurag — a git log of projects: Emilia Discord bot, Windows desktop apps, animated websites, an RO water delivery system and anime lyric edits');
}

// ---------- stack (8s loop) ----------
const LOGOS = {
  js: () => `<rect x="-19" y="-19" width="38" height="38" rx="6" fill="#f7df1e"/><text x="14" y="14" font-size="17" font-weight="800" text-anchor="end" fill="#111">JS</text>`,
  ts: () => `<rect x="-19" y="-19" width="38" height="38" rx="6" fill="#3178c6"/><text x="14" y="14" font-size="17" font-weight="800" text-anchor="end" fill="#fff">TS</text>`,
  react: () => `<g fill="none" stroke="#61dafb" stroke-width="2.4"><ellipse rx="19" ry="7.6"/><ellipse rx="19" ry="7.6" transform="rotate(60)"/><ellipse rx="19" ry="7.6" transform="rotate(120)"/></g><circle r="3.6" fill="#61dafb"/>`,
  next: (t) => `<circle r="18" fill="${t.text}"/><path d="M-8 10V-10l16 20V-10" fill="none" stroke="${t.card}" stroke-width="3.4" stroke-linejoin="round"/>`,
  node: () => `<path d="M0-20 17-10v20L0 20-17 10V-10z" fill="none" stroke="#5fa04e" stroke-width="3"/><circle r="4" fill="#5fa04e"/>`,
  python: () => `<rect x="-17" y="-19" width="24" height="24" rx="7" fill="#3776ab"/><rect x="-7" y="-5" width="24" height="24" rx="7" fill="#ffd343"/><circle cx="-9" cy="-12" r="2.6" fill="#fff"/><circle cx="9" cy="12" r="2.6" fill="#fff"/>`,
  csharp: () => `<path d="M0-20 17-10v20L0 20-17 10V-10z" fill="#7b4bb7"/><text y="6" font-size="15" font-weight="800" text-anchor="middle" fill="#fff">C#</text>`,
  three: (t) => `<path d="M0-18 17 13H-17z" fill="none" stroke="${t.text}" stroke-width="2.6" stroke-linejoin="round"/><path d="M0-18v31M-17 13 0-2l17 15" fill="none" stroke="${t.text}" stroke-width="1.6"/>`,
  discord: () => `<path d="M-15-13h30l5 20c-4 4-9 6-13 7l-2-4h-10l-2 4c-4-1-9-3-13-7z" fill="#5865f2"/><circle cx="-8" cy="1" r="3.2" fill="#fff"/><circle cx="8" cy="1" r="3.2" fill="#fff"/>`,
  html: () => `<path d="M-15-18h30l-3 33-12 4-12-4z" fill="#e34f26"/><text y="11" font-size="21" font-weight="800" text-anchor="middle" fill="#fff">5</text>`,
  css: () => `<path d="M-15-18h30l-3 33-12 4-12-4z" fill="#1572b6"/><text y="11" font-size="21" font-weight="800" text-anchor="middle" fill="#fff">3</text>`,
  tailwind: () => `<path d="M-20 4c4-9 10-12 16-8 4 2.6 5 6 9 7 5 1.2 10-1.4 15-7-1 8-5 13-11 14-5 .8-8-2-11-5-3.4-3.4-8-4-13 1-2 2-3.4 1.6-5-2z" fill="#38bdf8" transform="translate(0,-4)"/><path d="M-20 16c4-9 10-12 16-8 4 2.6 5 6 9 7 5 1.2 10-1.4 15-7-1 8-5 13-11 14-5 .8-8-2-11-5-3.4-3.4-8-4-13 1-2 2-3.4 1.6-5-2z" fill="#38bdf8" opacity=".55" transform="translate(0,-4)"/>`,
  vite: () => `<path d="M-19-16 0 19 19-16 8-16 0 2-8-16z" fill="#7c5cff"/><path d="M3-19-7 3h6l-3 13L8-6H2z" fill="#ffd343"/>`,
  git: () => `<rect x="-15" y="-15" width="30" height="30" rx="5" transform="rotate(45)" fill="#f05033"/><g stroke="#fff" stroke-width="2.6" fill="#fff"><path d="M-8 9V-3a6 6 0 0 1 6-6h4" fill="none"/><circle cx="-8" cy="11" r="3"/><circle cx="-8" cy="-3" r="3"/><circle cx="6" cy="-9" r="3"/></g>`,
  github: (t) => `<circle r="18" fill="${t.text}"/><path d="M-11-9-13-17l7 4M11-9l2-8-7 4" fill="${t.text}"/><circle cx="-6" cy="-1" r="2.4" fill="${t.card}"/><circle cx="6" cy="-1" r="2.4" fill="${t.card}"/><path d="M-5 8c2 2 8 2 10 0" fill="none" stroke="${t.card}" stroke-width="2.4" stroke-linecap="round"/>`,
  vscode: () => `<path d="M13-19 4-13-14 1l9 6-9 6 18 14 9-6V-13z" fill="#23a9f2"/><path d="M4-13v26l9 6V-19z" fill="#1477b8"/><path d="M-14 1l9 6V-5z" fill="#0e5a8a"/>`,
};
const STACK = [
  ['JavaScript', 'js'], ['TypeScript', 'ts'], ['React', 'react'], ['Next.js', 'next'],
  ['Node.js', 'node'], ['Python', 'python'], ['C#', 'csharp'], ['Three.js', 'three'],
  ['Discord.js', 'discord'], ['HTML5', 'html'], ['CSS3', 'css'], ['Tailwind', 'tailwind'],
  ['Vite', 'vite'], ['Git', 'git'], ['GitHub', 'github'], ['VS Code', 'vscode'],
];

function stack(t) {
  const DUR = 8, CLEAR = 7.15, H = 300;
  const gap = 12, tw = (W - PAD * 2 - gap * 7) / 8, th = 98, y0 = 68;
  return svg(W, H, t, DUR, CLEAR, () => {
    let body = sectionHead(t, '$ stack', 'ls ~/stack | wc -l 16');
    STACK.forEach(([name, key], i) => {
      const col = i % 8, row = Math.floor(i / 8);
      const x = PAD + col * (tw + gap), y = y0 + row * (th + 12);
      // tiles pop in as a unit (scale/fade, no flip), row 1 then row 2
      body += `<g class="${A('soft', 0.3 + i * 0.12)}">` +
        `<rect x="${f1(x)}" y="${y}" width="${f1(tw)}" height="${th}" rx="12" fill="${t.tile}" stroke="${t.tileBorder}"/>` +
        `<g transform="translate(${f1(x + tw / 2)} ${y + 39})">${LOGOS[key](t)}</g>` +
        `<text x="${f1(x + tw / 2)}" y="${y + 81}" font-size="12.5" font-weight="600" text-anchor="middle" fill="${t.text}">${name}</text></g>`;
    });
    return body;
  }, 'Tech stack: ' + STACK.map(s => s[0]).join(', '));
}

// ---------- stats (half-width 432, 8s loop) ----------
function stats(t, data) {
  const DUR = 8, CLEAR = 7.15, w = 432, H = 232;
  const items = [
    ['commits', data.commits], ['PRs', data.prs], ['issues', data.issues],
    ['stars', data.stars], ['repos', data.repos],
  ];
  return svg(w, H, t, DUR, CLEAR, () => {
    let body = sectionHead(t, 'stats', 'gh api user');
    const base = 188, s = 15, pitch = 18;
    items.forEach(([label, value], i) => {
      const cx = 58 + i * 79;
      const height = Math.max(2, Math.min(7, Math.round(Math.log10(value + 1) * 3) + (value > 0 ? 2 : 0)));
      // towers grow bottom-to-top, sequentially left-to-right;
      // each tower finishes before the next starts
      const t0 = 0.3 + i * 0.7;
      for (let k = 0; k < height; k++) {
        const lvl = k === height - 1 ? 4 : k > height - 4 ? 3 : 2;
        body += sq(cx - s / 2, base - (k + 1) * pitch + 3, t.ramp[lvl],
          A('pop', t0 + k * 0.07), s);
      }
      const topOut = t0 + height * 0.07;
      body += `<text class="mono ${A('fade', topOut)}" x="${cx}" y="${base - height * pitch - 8}" font-size="17" font-weight="800" text-anchor="middle" fill="${t.text}">${value}</text>`;
      body += `<text class="mono ${A('fade', t0)}" x="${cx}" y="${base + 26}" font-size="12" text-anchor="middle" fill="${t.muted}">${label}</text>`;
    });
    return body;
  }, 'GitHub stats: commits, pull requests, issues, stars and repos');
}

// ---------- languages (half-width 432, 8s loop) ----------
const LANG_COLORS = {
  JavaScript: '#f1e05a', TypeScript: '#3178c6', 'C#': '#7b4bb7',
  Python: '#3572A5', CSS: '#663399', HTML: '#e34c26', Shell: '#89e051',
};
function languages(t, langs) {
  const DUR = 8, CLEAR = 7.15, w = 432, H = 232;
  return svg(w, H, t, DUR, CLEAR, () => {
    let body = sectionHead(t, 'languages', 'gh api repos');
    // ~12 columns x 8 rows, fills row-by-row top-to-bottom
    const cols = 12, rows = 8, cells = cols * rows;
    const gx = PAD, gy = 68;
    for (let idx = 0; idx < cells; idx++) {
      body += sq(gx + (idx % cols) * PITCH, gy + Math.floor(idx / cols) * PITCH,
        t.ramp[0], '', SQ, 'opacity="0.55"');
    }
    const total = langs.reduce((a, l) => a + l.percent, 0) || 100;
    const counts = langs.map((lang, li) =>
      li === langs.length - 1
        ? cells - langs.slice(0, -1).reduce((a, l) => a + Math.round(l.percent / total * cells), 0)
        : Math.round(lang.percent / total * cells));
    let idx = 0;
    langs.forEach((lang, li) => {
      const color = LANG_COLORS[lang.name] || t.ramp[4 - Math.min(li, 4)];
      for (let k = 0; k < counts[li] && idx < cells; k++, idx++) {
        body += sq(gx + (idx % cols) * PITCH, gy + Math.floor(idx / cols) * PITCH,
          color, A('pop', 0.25 + idx * 0.017));
      }
    });
    // legend at right fades in
    langs.forEach((lang, li) => {
      const y = gy + 14 + li * 28;
      const color = LANG_COLORS[lang.name] || t.ramp[4 - Math.min(li, 4)];
      body += `<g class="${A('fade', 1.3 + li * 0.18)}">` +
        sq(228, y - 12, color) +
        `<text x="252" y="${y}" font-size="14.5" font-weight="700" fill="${t.text}">${esc(lang.name)}</text>` +
        `<text class="mono" x="${w - PAD}" y="${y}" font-size="13.5" text-anchor="end" fill="${t.muted}">${lang.percent}%</text></g>`;
    });
    return body;
  }, 'Most used languages: ' + langs.map(l => `${l.name} ${l.percent}%`).join(', '));
}

// ---------- streak (8s loop) ----------
function streak(t, data) {
  const DUR = 8, CLEAR = 7.15, H = 252;
  return svg(W, H, t, DUR, CLEAR, () => {
    let body = sectionHead(t, 'streak', 'git log --since="1 year ago" | wc -l');
    // three figures above the graph (honest numbers)
    const figures = [
      [data.total, 'total contributions'],
      [data.current, 'current streak'],
      [data.longest, 'longest streak'],
    ];
    figures.forEach(([value, label], i) => {
      const x = PAD + i * 272;
      body += `<g class="${A('fade', 0.2 + i * 0.18)}">` +
        `<text class="mono" x="${x}" y="82" font-size="24" font-weight="800" fill="${t.text}">${value}</text>` +
        `<text x="${x + String(value).length * 15 + 10}" y="82" font-size="13.5" fill="${t.muted}">${label}</text></g>`;
    });
    // graph fills left-to-right COLUMN by column, squares pop in
    const weeks = data.weeks.slice(-52);
    const pitch = 16, s = 13, gx = PAD, gy = 100;
    const flat = weeks.flat();
    let bestStart = -1, bestLen = 0, runStart = 0, run = 0;
    flat.forEach((c, i) => {
      if (c > 0) { if (run === 0) runStart = i; run++; if (run > bestLen) { bestLen = run; bestStart = runStart; } }
      else run = 0;
    });
    const highlight = new Set();
    if (bestLen > 1) {
      for (let k = 0; k < bestLen; k++) highlight.add(bestStart + k);
    } else if (data.total === 0) {
      // no data yet: a small brighter cluster near right-centre so the
      // pulse is visible; the figures above stay honest zeros
      [[38, 3], [39, 2], [39, 3], [39, 4], [40, 3], [40, 4], [41, 3]]
        .forEach(([wi, di]) => highlight.add(wi * 7 + di));
    }
    const rand = rng(987654);
    weeks.forEach((week, wi) => week.forEach((count, di) => {
      const x = gx + wi * pitch, y = gy + di * pitch;
      body += sq(x, y, t.ramp[0], '', s, 'opacity="0.55"');
      let lvl = count === 0 ? 0 : count < 3 ? 1 : count < 6 ? 2 : count < 10 ? 3 : 4;
      if (data.total === 0 && !highlight.has(wi * 7 + di)) {
        const v = rand(); // varying dim intensity while the graph is empty
        lvl = v < 0.45 ? 0 : v < 0.9 ? 1 : 2;
      }
      if (lvl > 0 && !highlight.has(wi * 7 + di)) {
        body += sq(x, y, t.ramp[lvl], A('pop', 0.35 + wi * 0.032 + di * 0.008), s);
      }
    }));
    // highlighted cluster pulses as the fill reaches it, then keeps pulsing
    [...highlight].forEach((cellIdx) => {
      const wi = Math.floor(cellIdx / 7), di = cellIdx % 7;
      body += sq(gx + wi * pitch, gy + di * pitch, t.ramp[4],
        A('pulse', 0.35 + wi * 0.032 + di * 0.008), s);
    });
    body += `<g class="${A('fade', 2.2)}"><text class="mono" x="${W - PAD - 150}" y="232" font-size="12" fill="${t.faint}">less</text>` +
      t.ramp.map((c, i) => sq(W - PAD - 114 + i * PITCH, 221, c)).join('') +
      `<text class="mono" x="${W - PAD}" y="232" font-size="12" text-anchor="end" fill="${t.faint}">more</text></g>`;
    return body;
  }, `Contribution heatmap: ${data.total} contributions, current streak ${data.current} days, longest streak ${data.longest} days`);
}

// ---------- projects (8s loop, 2x2 grid via README) ----------
const PROJECTS = {
  emilia: ['Sollie Dashboard', 'Multi-site website manager with', 'approvals and AI assistant', 'React · Dashboard · AI'],
  'app-locker': ['Sollie v2 Dashboard', 'Redesigned site dashboard with entry', 'animation and live settings', 'React · Animation · UI'],
  'screen-recorder': ['Katana Samurai', 'Cinematic samurai website with', 'scroll-driven scenes', 'Three.js · WebGL · Website'],
  sollie: ['Muse AI Portfolio', 'Neo-brutalist portfolio with 3D', 'and scroll animation', 'Portfolio · 3D · Motion'],
};
function project(t, key, index) {
  const [title, line1, line2, tech] = PROJECTS[key];
  const DUR = 8, CLEAR = 7.15, w = 432, h = 204;
  const off = 0.25 + index * 0.4; // entries pop in one after another
  return svg(w, h, t, DUR, CLEAR, () => {
    const rand = rng([...key].reduce((a, c) => a + c.charCodeAt(0) * 31, 7));
    let squares = '';
    for (let r = 0; r < 3; r++) for (let c = 0; c < 7; c++) {
      const v = rand();
      squares += sq(24 + c * PITCH, 128 + r * PITCH,
        t.ramp[v < 0.3 ? 0 : v < 0.55 ? 1 : v < 0.78 ? 2 : v < 0.93 ? 3 : 4],
        A('pop', off + 0.25 + (r * 7 + c) * 0.03));
    }
    return `<g class="${A('fade', off)}">` +
      `<rect x="24" y="22" width="10" height="10" rx="${RAD}" fill="${t.ramp[4]}"/>` +
      `<text class="mono" x="42" y="32" font-size="12.5" fill="${t.muted}">projects · synced</text>` +
      `<text x="24" y="66" font-size="20" font-weight="800" fill="${t.ramp[4]}">${title}</text>` +
      `<text x="24" y="92" font-size="14.5" fill="${t.muted}">${esc(line1)}</text>` +
      `<text x="24" y="114" font-size="14.5" fill="${t.muted}">${esc(line2)}</text></g>` +
      squares +
      `<g class="${A('fade', off + 0.7)}"><circle cx="142" cy="166" r="4" fill="${t.ramp[3]}"/>` +
      `<text class="mono" x="154" y="170" font-size="12" fill="${t.faint}">${esc(tech)}</text></g>`;
  }, `${title} — ${line1} ${line2}`);
}

// ---------- links (7s loop) ----------
function link(t, kind, index) {
  const DUR = 7, CLEAR = 6.15, w = 432, h = 84;
  const isGh = kind === 'github';
  const label = isGh ? 'github.com/Anuragkhu' : 'Discord support server';
  return svg(w, h, t, DUR, CLEAR, () =>
    `<g class="${A('soft', 0.25 + index * 0.3)}">` +
    `<rect x="24" y="18" width="48" height="48" rx="10" fill="${t.tile}" stroke="${t.tileBorder}"/>` +
    `<g transform="translate(48 42) scale(0.95)">${LOGOS[kind](t)}</g>` +
    `<text x="90" y="40" font-size="17" font-weight="800" fill="${t.text}">${isGh ? 'GitHub' : 'Discord'}</text>` +
    `<text class="mono" x="90" y="61" font-size="12.5" fill="${t.muted}">${label}</text></g>`,
    isGh ? 'GitHub — github.com/Anuragkhu' : 'Discord — Emilia support server');
}

// ---------- footer (7s loop) ----------
function footer(t) {
  const DUR = 7, CLEAR = 6.15, H = 150;
  return svg(W, H, t, DUR, CLEAR, () => {
    let body = `<text class="mono ${A('fade', 0.2)}" x="${PAD}" y="44" font-size="14.5" fill="${t.text}">$ git push origin main</text>`;
    // row of squares fills strictly left-to-right as a progress bar
    const total = 55;
    for (let i = 0; i < total; i++) {
      body += sq(PAD + i * PITCH, 62, t.ramp[0], '', SQ, 'opacity="0.55"');
    }
    for (let i = 0; i < total; i++) {
      body += sq(PAD + i * PITCH, 62, t.ramp[i < total - 8 ? 4 : i < total - 3 ? 3 : 2],
        A('pop', 0.75 + i * 0.03));
    }
    body += `<g class="${A('fade', 2.55)}">` +
      `<text class="mono" x="${PAD}" y="116" font-size="13.5" fill="${t.muted}">Writing objects: 100% (1,234/1,234), done.</text>` +
      `<text class="mono" x="${W - PAD}" y="116" font-size="12.5" text-anchor="end" fill="${t.ramp[4]}">Everything up-to-date</text></g>`;
    return body;
  }, 'git push origin main — writing objects 100%, everything up-to-date');
}

// ---------- live data (optional) ----------
async function liveData() {
  const token = process.env.GITHUB_TOKEN;
  if (!token) return null;
  // Query the profile owner by login, NOT `viewer`: in GitHub Actions the
  // token belongs to github-actions[bot], whose stats are all zero.
  const query = `query {
    user(login: "Anuragkhu") {
      repositories(ownerAffiliations: OWNER, first: 100, isFork: false) {
        totalCount
        nodes {
          stargazerCount
          languages(first: 8, orderBy: {field: SIZE, direction: DESC}) {
            edges { size node { name } }
          }
        }
      }
      contributionsCollection {
        totalCommitContributions
        totalPullRequestContributions
        totalIssueContributions
        contributionCalendar {
          totalContributions
          weeks { contributionDays { contributionCount } }
        }
      }
    }
  }`;
  try {
    const res = await fetch('https://api.github.com/graphql', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ query }),
    });
    if (!res.ok) throw new Error(`GraphQL ${res.status}`);
    const json = await res.json();
    if (json.errors?.length) throw new Error(`GraphQL ${json.errors[0].message}`);
    const v = json.data.user;
    const cc = v.contributionsCollection;
    const langSizes = new Map();
    let stars = 0;
    for (const repo of v.repositories.nodes) {
      stars += repo.stargazerCount;
      for (const e of repo.languages.edges) {
        // Skip markup/data formats so generated SVG assets don't swamp the card.
        if (['SVG', 'XML', 'JSON', 'Markdown'].includes(e.node.name)) continue;
        langSizes.set(e.node.name, (langSizes.get(e.node.name) || 0) + e.size);
      }
    }
    const langTotal = [...langSizes.values()].reduce((a, b) => a + b, 0);
    const languages = [...langSizes.entries()]
      .sort((a, b) => b[1] - a[1]).slice(0, 5)
      .map(([name, size]) => ({ name, percent: Math.round(size / langTotal * 100) }));
    const weeks = cc.contributionCalendar.weeks.map(w =>
      w.contributionDays.map(d => d.contributionCount));
    const flat = weeks.flat();
    let longest = 0, run = 0;
    for (const c of flat) { run = c > 0 ? run + 1 : 0; longest = Math.max(longest, run); }
    let current = 0;
    for (let i = flat.length - 1; i >= 0; i--) {
      if (flat[i] > 0) current++;
      else if (i === flat.length - 1) continue; // today may still be empty
      else break;
    }
    return {
      stats: {
        commits: cc.totalCommitContributions,
        prs: cc.totalPullRequestContributions,
        issues: cc.totalIssueContributions,
        stars, repos: v.repositories.totalCount,
      },
      languages: languages.length ? languages : fallback.languages,
      streak: {
        total: cc.contributionCalendar.totalContributions,
        current, longest, weeks,
      },
    };
  } catch (err) {
    console.warn(`live data unavailable (${err.message}), using fallback`);
    return null;
  }
}

// ---------- main ----------
const data = (await liveData()) || fallback;
mkdirSync(join(ROOT, 'assets'), { recursive: true });

const builders = {
  header: (t) => header(t),
  about: (t) => about(t),
  stack: (t) => stack(t),
  stats: (t) => stats(t, data.stats),
  languages: (t) => languages(t, data.languages),
  streak: (t) => streak(t, data.streak),
  'project-emilia': (t) => project(t, 'emilia', 0),
  'project-app-locker': (t) => project(t, 'app-locker', 1),
  'project-screen-recorder': (t) => project(t, 'screen-recorder', 2),
  'project-sollie': (t) => project(t, 'sollie', 3),
  'link-github': (t) => link(t, 'github', 0),
  'link-discord': (t) => link(t, 'discord', 1),
  footer: (t) => footer(t),
};

for (const [name, build] of Object.entries(builders)) {
  writeFileSync(join(ROOT, 'assets', `${name}.svg`), build(THEMES.dark));
  writeFileSync(join(ROOT, 'assets', `${name}-light.svg`), build(THEMES.light));
  console.log(`assets/${name}.svg + ${name}-light.svg`);
}
console.log('done');
