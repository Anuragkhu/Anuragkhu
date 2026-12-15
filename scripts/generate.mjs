#!/usr/bin/env node
// Generates Anurag's GitHub profile SVGs, following the reference guide's
// spec: 880px cards, everything made of contribution squares, every card
// builds itself, holds, clears and rebuilds on its own loop. Colour is
// Anurag's purple palette (violet ramp) instead of the guide's, with green
// kept only for commit squares / branch line / success states.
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
const GREEN = '#3fb950';
const THEMES = {
  dark: {
    card: '#0d1117', border: '#30363d', tile: '#161b22', tileBorder: '#30363d',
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
// Every card loops build -> hold -> clear -> rebuild with its own duration.
// Elements share keyframes (percentages of the card's loop) and stagger via
// delay classes d0..d80 (0.1s steps), so the wave timing is precise while
// the CSS stays small. Clear starts at 82% of the loop for every element;
// build delays are kept well under that so the finished card holds.
const KEYFRAMES = {
  pop:   '0%{opacity:0;transform:scale(0)}5%{opacity:1;transform:scale(1.18)}8%{opacity:1;transform:scale(1)}82%{opacity:1;transform:scale(1)}90%{opacity:0;transform:scale(0)}100%{opacity:0;transform:scale(0)}',
  fade:  '0%{opacity:0}6%{opacity:1}82%{opacity:1}90%{opacity:0}100%{opacity:0}',
  rise:  '0%{opacity:0;transform:translateY(10px)}7%{opacity:1;transform:translateY(0)}82%{opacity:1;transform:translateY(0)}90%{opacity:0;transform:translateY(-6px)}100%{opacity:0;transform:translateY(-6px)}',
  slide: '0%{opacity:0;transform:translateX(-16px)}7%{opacity:1;transform:translateX(0)}82%{opacity:1;transform:translateX(0)}90%{opacity:0;transform:translateX(10px)}100%{opacity:0;transform:translateX(10px)}',
  drop:  '0%{opacity:0;transform:translateY(-42px)}6%{opacity:1;transform:translateY(3px)}8.5%{opacity:1;transform:translateY(0)}82%{opacity:1;transform:translateY(0)}90%{opacity:0;transform:translateY(12px)}100%{opacity:0;transform:translateY(12px)}',
  flip:  '0%{opacity:0;transform:rotateY(90deg) scale(.92)}8%{opacity:1;transform:rotateY(0deg) scale(1)}82%{opacity:1;transform:rotateY(0deg) scale(1)}90%{opacity:0;transform:rotateY(-90deg) scale(.92)}100%{opacity:0;transform:rotateY(-90deg) scale(.92)}',
  pulse: '0%{transform:scale(1)}4%{transform:scale(1.045)}8%{transform:scale(1)}12%{transform:scale(1.045)}16%{transform:scale(1)}82%{transform:scale(1)}90%{transform:scale(.96)}100%{transform:scale(1)}',
  twinkle: '0%{opacity:.25}10%{opacity:1}20%{opacity:.35}30%{opacity:.95}40%{opacity:.4}55%{opacity:1}70%{opacity:.45}82%{opacity:.9}90%{opacity:0}100%{opacity:0}',
  ghost: '0%{opacity:0}8%{opacity:.92}34%{opacity:.92}48%{opacity:.13}82%{opacity:.13}90%{opacity:0}100%{opacity:0}',
  blink: '0%{opacity:0}30%{opacity:0}34%{opacity:1}40%{opacity:1}44%{opacity:0}50%{opacity:0}54%{opacity:1}60%{opacity:1}64%{opacity:0}70%{opacity:0}74%{opacity:1}80%{opacity:1}84%{opacity:0}100%{opacity:0}',
};
const TRANSFORMED = ['pop', 'flip', 'pulse'];

function cssFor(duration, kinds, extra = '') {
  let css = '';
  for (const k of kinds) {
    css += `@keyframes ${k}{${KEYFRAMES[k]}}.${k}{animation:${k} ${duration}s infinite both}`;
    if (TRANSFORMED.includes(k)) css += `.${k}{transform-box:fill-box;transform-origin:center}`;
  }
  for (let i = 1; i <= 80; i++) css += `.d${i}{animation-delay:${(i / 10).toFixed(1)}s}`;
  css += extra;
  css += `@media (prefers-reduced-motion:reduce){*{animation:none!important}}`;
  return css;
}
// class string for an animated element: kind + delay bucket
const A = (kind, delay) => delay > 0.04 ? `${kind} d${Math.min(80, Math.round(delay * 10))}` : kind;

function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const f1 = (n) => Math.round(n * 10) / 10;

function svg(w, h, t, duration, kinds, body, label, extraCss = '') {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="${esc(label)}"><style>${cssFor(duration, kinds, extraCss)}text{font-family:${SANS}}.mono{font-family:${MONO}}</style><rect x="0.5" y="0.5" width="${w - 1}" height="${h - 1}" rx="12" fill="${t.card}" stroke="${t.border}"/>${body}</svg>\n`;
}

// section header: small purple square + bold name + grey mono command
function sectionHead(t, name, cmd, x = PAD, y = PAD + 16) {
  return `<g class="${A('rise', 0)}"><rect x="${x}" y="${y - 11}" width="11" height="11" rx="${RAD}" fill="${t.ramp[4]}"/>` +
    `<text x="${x + 20}" y="${y}" font-size="17" font-weight="700" fill="${t.text}">${esc(name)}</text>` +
    `<text class="mono" x="${x + 20 + name.length * 10.6 + 12}" y="${y}" font-size="13" fill="${t.muted}">${esc(cmd)}</text></g>`;
}

// one contribution square (12px, radius 2) unless sized otherwise
const sq = (x, y, fill, c = '', s = SQ, extra = '') =>
  `<rect ${c ? `class="${c}" ` : ''}x="${f1(x)}" y="${f1(y)}" width="${s}" height="${s}" rx="${s === SQ ? RAD : f1(s * 0.22)}" fill="${fill}" ${extra}/>`;

// ---------- header (~240px, 8s loop) ----------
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
  const H = 240, DUR = 8;
  // portrait: 40x40 squares, pop in scale-from-0, wave sweeping L->R
  const levels = portrait40();
  const pp = 4.8, ps = 4.1, px = PAD, py = PAD; // 40*4.8 = 192px block
  let body = '';
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) {
    body += sq(px + x * pp, py + y * pp, t.ramp[levels[y][x]],
      A('pop', 0.1 + x * 0.04 + y * 0.004), ps);
  }

  // name: starts as a random contribution graph, correct squares light up
  // letter by letter, blinking square cursor after it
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
  let ghost = '', letters = '';
  for (let ry = 0; ry < rows; ry++) for (let rx = 0; rx < cols; rx++) {
    const x = nx + rx * PITCH, y = ny + ry * PITCH;
    if (lit.has(`${rx},${ry}`)) {
      const letter = Math.floor(rx / 6), inLetter = rx % 6;
      letters += sq(x, y, t.ramp[4], A('pop', 0.7 + letter * 0.3 + inLetter * 0.035));
    } else {
      const v = rand();
      ghost += sq(x, y, t.ramp[v < 0.45 ? 0 : v < 0.72 ? 1 : 2]);
    }
  }
  body += `<g class="ghost" opacity="0.13">${ghost}</g>${letters}`;
  // blinking square cursor just after the name, baseline row
  body += sq(nx + cols * PITCH + 6, ny + (rows - 1) * PITCH, t.ramp[4], 'blink', SQ, 'opacity="0"');

  const subY = ny + rows * PITCH + 34; // 173
  body += `<g class="${A('fade', 2.7)}">` +
    `<text x="${nx}" y="${subY}" font-size="15" font-weight="700" fill="${t.text}">Full stack developer who builds bots, desktop apps &amp; animated websites</text></g>`;
  body += `<g class="${A('fade', 3.0)}">` +
    sq(nx, subY + 14, t.ramp[4], '', 10) +
    `<text x="${nx + 18}" y="${subY + 24}" font-size="14" fill="${t.muted}">Uttarakhand, India</text></g>`;
  // square social icons slide in, right of the location line
  const icons = [['github', 0], ['discord', 1]];
  icons.forEach(([kind, i]) => {
    const ix = nx + 196 + i * 40, iy = subY + 6;
    body += `<g class="${A('slide', 3.2 + i * 0.25)}">` +
      `<rect x="${ix}" y="${iy}" width="30" height="30" rx="7" fill="${t.tile}" stroke="${t.tileBorder}"/>` +
      `<g transform="translate(${ix + 15} ${iy + 15}) scale(0.62)">${LOGOS[kind](t)}</g></g>`;
  });
  return svg(W, H, t, DUR, ['pop', 'fade', 'slide', 'ghost', 'blink'], body,
    'Anurag — full stack developer who builds bots, desktop apps and animated websites, Uttarakhand, India');
}

// ---------- about (10s loop) ----------
function about(t) {
  const DUR = 10, H = 296;
  const commits = [
    ['a41f9c2', '(HEAD -> main)', 'shipping Emilia, a Discord bot with music, family system & dashboard', 'today'],
    ['7d03be8', '', 'built App Locker & Screen Recorder, Windows apps people actually use', 'this week'],
    ['c98d1a4', '', 'animated websites with Three.js, GSAP-style motion and liquid glass', 'last week'],
    ['52e77f0', '', 'RO water delivery system — customer app, employee app, owner panel', 'Nov 2026'],
    ['b60c3d9', '', 'anime lyric edits, beat-cut at 60fps with background-absorbing text', 'Nov 2026'],
    ['09a51e6', '', 'init: full stack developer, Uttarakhand', '2026'],
  ];
  let body = sectionHead(t, 'about', 'git log --graph');
  const x = PAD + 18, top = 88, step = 36;
  const lineTop = top - 6, lineH = step * (commits.length - 1) + 12;
  // branch line draws downward in sync with the lines appearing,
  // a small square travels down it
  const drawCss =
    `@keyframes draw{0%{transform:scaleY(0);opacity:1}30%{transform:scaleY(1);opacity:1}82%{transform:scaleY(1);opacity:1}90%{opacity:0}100%{transform:scaleY(0);opacity:0}}` +
    `.draw{animation:draw ${DUR}s .3s infinite both;transform-origin:top;transform-box:fill-box}` +
    `@keyframes travel{0%{transform:translateY(0);opacity:0}3%{opacity:1}30%{transform:translateY(${lineH - 10}px);opacity:1}36%{opacity:0}100%{transform:translateY(${lineH - 10}px);opacity:0}}` +
    `.travel{animation:travel ${DUR}s .3s infinite both}`;
  body += `<rect class="draw" x="${x - 1}" y="${lineTop}" width="2" height="${lineH}" fill="${GREEN}"/>`;
  body += sq(x - 5, lineTop, GREEN, 'travel', 10, 'opacity="0"');
  commits.forEach(([hash, head, msg, date], i) => {
    const y = top + i * step, d = 0.4 + i * 0.5;
    body += sq(x - 6, y - 6, i === 0 ? t.card : GREEN, A('pop', d), SQ,
      i === 0 ? `stroke="${GREEN}" stroke-width="2.5"` : '');
    let tx = x + 26;
    let line = `<text class="mono" x="${tx}" y="${y + 4.5}" font-size="13" fill="${t.muted}">${hash}</text>`;
    tx += 66;
    if (head) {
      line += `<text class="mono" x="${tx}" y="${y + 4.5}" font-size="13" font-weight="700" fill="${GREEN}">${esc(head)}</text>`;
      tx += head.length * 7.9 + 10;
    }
    line += `<text x="${tx}" y="${y + 4.5}" font-size="14.5" fill="${t.text}">${esc(msg)}</text>`;
    line += `<text class="mono" x="${W - PAD}" y="${y + 4.5}" font-size="12" text-anchor="end" fill="${t.faint}">${date}</text>`;
    body += `<g class="${A('rise', d)}">${line}</g>`;
  });
  return svg(W, H, t, DUR, ['pop', 'rise'], body,
    'About Anurag — a git log of projects: Emilia Discord bot, Windows desktop apps, animated websites, an RO water delivery system and anime lyric edits',
    drawCss);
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
  const DUR = 8, H = 300;
  const gap = 12, tw = (W - PAD * 2 - gap * 7) / 8, th = 98, y0 = 68;
  let body = sectionHead(t, 'stack', 'ls ~/stack | wc -l  16');
  STACK.forEach(([name, key], i) => {
    const col = i % 8, row = Math.floor(i / 8);
    const x = PAD + col * (tw + gap), y = y0 + row * (th + 12);
    body += `<g class="${A('flip', 0.25 + i * 0.17)}">` +
      `<rect x="${f1(x)}" y="${y}" width="${f1(tw)}" height="${th}" rx="12" fill="${t.tile}" stroke="${t.tileBorder}"/>` +
      `<g transform="translate(${f1(x + tw / 2)} ${y + 39})">${LOGOS[key](t)}</g>` +
      `<text x="${f1(x + tw / 2)}" y="${y + 81}" font-size="12.5" font-weight="600" text-anchor="middle" fill="${t.text}">${name}</text></g>`;
  });
  return svg(W, H, t, DUR, ['flip', 'rise'], body,
    'Tech stack: ' + STACK.map(s => s[0]).join(', '));
}

// ---------- stats (8s loop) ----------
function stats(t, data) {
  const DUR = 8, H = 316;
  const items = [
    ['commits', data.commits], ['pull requests', data.prs], ['issues', data.issues],
    ['stars', data.stars], ['repos', data.repos],
  ];
  let body = sectionHead(t, 'stats', 'gh api user --jq .stats');
  let countCss = '';
  const base = 238, s = 15, pitch = 18;
  items.forEach(([label, value], i) => {
    const cx = 112 + i * 164;
    const height = Math.max(2, Math.min(8, Math.round(Math.log10(value + 1) * 3) + (value > 0 ? 2 : 0)));
    const t0 = 0.3 + i * 0.25;
    for (let k = 0; k < height; k++) {
      const lvl = k === height - 1 ? 4 : k > height - 4 ? 3 : 2;
      body += sq(cx - s / 2, base - (k + 1) * pitch, t.ramp[lvl],
        A('drop', t0 + k * 0.16), s);
    }
    // number counts up in sync with the tower growing
    const growEnd = t0 + height * 0.16 + 0.4;
    const steps = Math.max(1, Math.min(10, value));
    for (let k = 0; k <= steps; k++) {
      const shown = Math.round(value * k / steps);
      const from = (t0 + (growEnd - t0) * k / (steps + 1)) / DUR * 100;
      const to = k === steps ? 82 : (t0 + (growEnd - t0) * (k + 1) / (steps + 1)) / DUR * 100;
      const name = `cs${i}_${k}`;
      countCss += `@keyframes ${name}{0%{opacity:0}${f1(Math.max(0.1, from))}%{opacity:1}${f1(to)}%{opacity:${k === steps ? 1 : 0}}${k === steps ? '90%{opacity:0}' : ''}100%{opacity:0}}` +
        `.${name}{animation:${name} ${DUR}s infinite both}`;
      body += `<text class="mono ${name}" x="${cx}" y="${base + 32}" font-size="20" font-weight="800" text-anchor="middle" fill="${t.text}" opacity="${k === steps ? 1 : 0}">${shown}</text>`;
    }
    body += `<g class="${A('fade', t0 + 0.2)}">` +
      `<text class="mono" x="${cx}" y="${base + 54}" font-size="12" text-anchor="middle" fill="${t.muted}">${label}</text></g>`;
  });
  return svg(W, H, t, DUR, ['drop', 'fade', 'rise'], body,
    'GitHub stats: commits, pull requests, issues, stars and repos', countCss);
}

// ---------- languages (8s loop) ----------
const LANG_COLORS = {
  JavaScript: '#f1e05a', TypeScript: '#3178c6', 'C#': '#7b4bb7',
  Python: '#3572A5', CSS: '#663399', HTML: '#e34c26', Shell: '#89e051',
};
function languages(t, langs) {
  const DUR = 8, H = 252;
  let body = sectionHead(t, 'languages', 'gh api repos --jq .language');
  const gx = PAD + 8, gy = 72;
  let idx = 0;
  const total = langs.reduce((a, l) => a + l.percent, 0) || 100;
  const counts = langs.map((lang, li) =>
    li === langs.length - 1 ? 100 - langs.slice(0, -1).reduce((a, l) => a + Math.round(l.percent / total * 100), 0)
      : Math.round(lang.percent / total * 100));
  langs.forEach((lang, li) => {
    const color = LANG_COLORS[lang.name] || t.ramp[4 - Math.min(li, 4)];
    for (let k = 0; k < counts[li] && idx < 100; k++, idx++) {
      const col = idx % 10, row = Math.floor(idx / 10);
      body += sq(gx + col * PITCH, gy + row * PITCH, color, A('pop', 0.2 + idx * 0.022));
    }
  });
  langs.forEach((lang, li) => {
    const y = gy + 16 + li * 30;
    const color = LANG_COLORS[lang.name] || t.ramp[4 - Math.min(li, 4)];
    body += `<g class="${A('fade', 1.2 + li * 0.3)}">` +
      sq(232, y - 12, color) +
      `<text x="256" y="${y}" font-size="15.5" font-weight="700" fill="${t.text}">${esc(lang.name)}</text>` +
      `<text class="mono" x="${W - PAD}" y="${y}" font-size="14" text-anchor="end" fill="${t.muted}">${lang.percent}%</text></g>`;
  });
  return svg(W, H, t, DUR, ['pop', 'fade', 'rise'], body,
    'Most used languages: ' + langs.map(l => `${l.name} ${l.percent}%`).join(', '));
}

// ---------- streak (8s loop) ----------
function streak(t, data) {
  const DUR = 8, H = 262;
  let body = sectionHead(t, 'streak', 'git log --since="1 year ago" --oneline | wc -l');
  const weeks = data.weeks.slice(-52);
  const gx = PAD + 4, gy = 72;
  // longest run of contributing days, to light up in sequence
  const flat = weeks.flat();
  let bestStart = -1, bestLen = 0, runStart = 0, run = 0;
  flat.forEach((c, i) => {
    if (c > 0) { if (run === 0) runStart = i; run++; if (run > bestLen) { bestLen = run; bestStart = runStart; } }
    else run = 0;
  });
  const inStreak = new Set(bestLen > 1 ? Array.from({ length: bestLen }, (_, k) => bestStart + k) : []);
  weeks.forEach((week, wi) => week.forEach((count, di) => {
    const lvl = count === 0 ? 0 : count < 3 ? 1 : count < 6 ? 2 : count < 10 ? 3 : 4;
    const dim = inStreak.size && !inStreak.has(wi * 7 + di);
    body += sq(gx + wi * PITCH, gy + di * PITCH, t.ramp[lvl],
      A('pop', 0.15 + wi * 0.03 + di * 0.02), SQ, dim ? 'opacity="0.45"' : '');
  }));
  // longest-streak squares light up day by day on top, rest stays dim
  [...inStreak].forEach((cellIdx, k) => {
    const wi = Math.floor(cellIdx / 7), di = cellIdx % 7;
    body += sq(gx + wi * PITCH, gy + di * PITCH, t.ramp[4],
      A('pop', 2.2 + k * 0.12), SQ, 'opacity="0"');
  });
  const totals = [
    [`${data.total}`, 'contributions in the last year'],
    [`${data.current}`, 'day current streak'],
    [`${data.longest}`, 'day longest streak'],
  ];
  totals.forEach(([value, label], i) => {
    const x = gx + i * 238;
    body += `<g class="${A('rise', 1.8 + i * 0.3)}">` +
      sq(x, 196, t.ramp[4]) +
      `<text class="mono" x="${x + 22}" y="208" font-size="17" font-weight="800" fill="${t.text}">${value}</text>` +
      `<text x="${x + 22 + value.length * 10.5 + 8}" y="208" font-size="13.5" fill="${t.muted}">${label}</text></g>`;
  });
  body += `<g class="${A('fade', 2.8)}"><text class="mono" x="${W - PAD - 154}" y="208" font-size="12" fill="${t.faint}">less</text>` +
    t.ramp.map((c, i) => sq(W - PAD - 118 + i * PITCH, 197, c)).join('') +
    `<text class="mono" x="${W - PAD}" y="208" font-size="12" text-anchor="end" fill="${t.faint}">more</text></g>`;
  return svg(W, H, t, DUR, ['pop', 'fade', 'rise'], body,
    `Contribution heatmap: ${data.total} contributions, current streak ${data.current} days, longest streak ${data.longest} days`);
}

// ---------- projects (8s loop, 2x2 grid via README) ----------
const PROJECTS = {
  emilia: ['Emilia', 'Discord bot — music, family system,', 'leveling, invite tracker, web dashboard', 'Node.js · Discord.js · Lavalink'],
  'app-locker': ['App Locker', 'Windows app lock with password &', 'pattern layers on every launch', 'C# · WinForms · WebView2'],
  'screen-recorder': ['Screen Recorder', 'Windows recorder — instant replay,', '4K60 capture, global hotkeys', 'C# · FFmpeg · NVENC'],
  sollie: ['Sollie', 'Multi-site dashboard with AI assistant', 'and live site management', 'React · TypeScript · Node.js'],
};
function project(t, key, index) {
  const [title, line1, line2, tech] = PROJECTS[key];
  const DUR = 8, w = 432, h = 196, off = index * 0.22;
  const rand = rng([...key].reduce((a, c) => a + c.charCodeAt(0) * 31, 7));
  let squares = '';
  for (let r = 0; r < 4; r++) for (let c = 0; c < 7; c++) {
    const v = rand();
    squares += sq(24 + c * PITCH, 122 + r * PITCH,
      t.ramp[v < 0.3 ? 0 : v < 0.55 ? 1 : v < 0.78 ? 2 : v < 0.93 ? 3 : 4],
      A('twinkle', off + 0.6 + ((c * 7 + r * 3) % 10) * 0.13));
  }
  const body = `<g class="${A('rise', off + 0.1)}">` +
    `<rect x="24" y="24" width="11" height="11" rx="${RAD}" fill="${t.ramp[4]}"/>` +
    `<text x="44" y="35" font-size="20" font-weight="800" fill="${t.text}">${title}</text>` +
    `<text x="24" y="66" font-size="14.5" fill="${t.muted}">${esc(line1)}</text>` +
    `<text x="24" y="88" font-size="14.5" fill="${t.muted}">${esc(line2)}</text></g>` +
    squares +
    `<g class="${A('fade', off + 1.2)}"><text class="mono" x="${w - 24}" y="170" font-size="12" text-anchor="end" fill="${t.faint}">${esc(tech)}</text></g>`;
  return svg(w, h, t, DUR, ['rise', 'fade', 'twinkle'], body,
    `${title} — ${line1} ${line2}`);
}

// ---------- links (6s loop) ----------
function link(t, kind, index) {
  const DUR = 6, w = 432, h = 84;
  const isGh = kind === 'github';
  const label = isGh ? 'github.com/Anuragkhu' : 'Discord support server';
  const body = `<g class="${A('pop', 0.2 + index * 0.35)}"><g class="pulse">` +
    `<rect x="24" y="18" width="48" height="48" rx="10" fill="${t.tile}" stroke="${t.tileBorder}"/>` +
    `<g transform="translate(48 42) scale(0.95)">${LOGOS[kind](t)}</g>` +
    `<text x="90" y="40" font-size="17" font-weight="800" fill="${t.text}">${isGh ? 'GitHub' : 'Discord'}</text>` +
    `<text class="mono" x="90" y="61" font-size="12.5" fill="${t.muted}">${label}</text></g></g>`;
  return svg(w, h, t, DUR, ['pop', 'pulse'], body,
    isGh ? 'GitHub — github.com/Anuragkhu' : 'Discord — Emilia support server');
}

// ---------- footer (6s loop) ----------
function footer(t) {
  const DUR = 6, H = 156;
  const cmd = '$ git push origin main';
  let body = '';
  // command types out character by character, square cursor follows
  [...cmd].forEach((ch, i) => {
    body += `<text class="mono ${A('fade', 0.15 + i * 0.07)}" x="${PAD + i * 8.7}" y="46" font-size="14.5" fill="${t.muted}">${esc(ch === ' ' ? ' ' : ch)}</text>`;
  });
  const cursorCss =
    `@keyframes typecursor{0%{transform:translateX(0);opacity:0}4%{opacity:1}30%{transform:translateX(${cmd.length * 8.7}px);opacity:1}38%{opacity:0}46%{opacity:1}54%{opacity:0}82%{opacity:0}100%{transform:translateX(${cmd.length * 8.7}px);opacity:0}}` +
    `.typecursor{animation:typecursor ${DUR}s infinite both}`;
  body += sq(PAD, 35, t.ramp[4], 'typecursor', 9, 'opacity="0"');
  // progress bar of squares fills left to right
  const total = 55;
  for (let i = 0; i < total; i++) {
    body += sq(PAD + i * PITCH, 68, t.ramp[i < total - 8 ? 4 : i < total - 3 ? 3 : 2],
      A('pop', 1.7 + i * 0.028));
  }
  body += `<g class="${A('fade', 3.5)}">` +
    `<text class="mono" x="${PAD}" y="122" font-size="13.5" font-weight="700" fill="${GREEN}">Everything up-to-date</text>` +
    `<text class="mono" x="${W - PAD}" y="122" font-size="12" text-anchor="end" fill="${t.faint}">built from contribution squares · auto-updated daily</text></g>`;
  return svg(W, H, t, DUR, ['pop', 'fade'], body,
    'Everything up-to-date — built from contribution squares, auto-updated daily',
    cursorCss);
}

// ---------- live data (optional) ----------
async function liveData() {
  const token = process.env.GITHUB_TOKEN;
  if (!token) return null;
  const query = `query {
    viewer {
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
    const v = json.data.viewer;
    const cc = v.contributionsCollection;
    const langSizes = new Map();
    let stars = 0;
    for (const repo of v.repositories.nodes) {
      stars += repo.stargazerCount;
      for (const e of repo.languages.edges) {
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
