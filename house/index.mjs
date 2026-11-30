#!/usr/bin/env node
// Build the public talks index (_site/index.html) from non-draft house decks
// (*/deck.json) and external or archived entries listed in talks.json.
// Matches the Porch Morning watercolour design system of cailmdaley.github.io.
//
//   node house/index.mjs [--out _site]

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const HOUSE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.dirname(HOUSE);
const NM = path.join(REPO, 'node_modules');
const PAINT = path.join(HOUSE, 'paint');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

const TOPICS = {
  agentic: { label: 'Agentic science', wash: '196, 154, 74' },
  lensing: { label: 'Weak lensing', wash: '58, 118, 112' },
  cmb:     { label: 'CMB & SPT-3G', wash: '138, 116, 186' },
  cross:   { label: 'Cross-correlations', wash: '92, 128, 168' },
};

const esc = s => String(s ?? '')
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const rich = s => esc(s).replace(/[₀₁₂₃₄₅₆₇₈₉]/g, c => `<sub>${c.charCodeAt(0) - 0x2080}</sub>`);

function parseDate(s, source) {
  if (typeof s !== 'string' || !ISO_DATE.test(s))
    throw new Error(`${source}: date "${s}" must be YYYY-MM-DD`);
  const [y, m, d] = s.split('-').map(Number);
  if (m < 1 || m > 12 || d < 1 || d > 31)
    throw new Error(`${source}: invalid date "${s}"`);
  return { iso: s, year: y, short: `${d} ${MONTHS[m - 1]}` };
}

function externalHost(href) {
  if (!/^https?:\/\//.test(href)) return null;
  try { return new URL(href).host; }
  catch { return null; }
}

function garamondFaces() {
  const dir = path.join(NM, '@fontsource-variable/eb-garamond/files');
  const face = (file, range) => {
    const b64 = fs.readFileSync(path.join(dir, file)).toString('base64');
    return `@font-face{font-family:'EB Garamond';font-style:normal;font-weight:400 800;font-display:swap;src:url(data:font/woff2;base64,${b64}) format('woff2');unicode-range:${range};}`;
  };
  const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
  const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';
  return [
    face('eb-garamond-latin-wght-normal.woff2', LATIN),
    face('eb-garamond-latin-ext-wght-normal.woff2', LATIN_EXT),
  ].join('\n');
}

function resolveDeckImage(deckDir, rel) {
  if (!rel) return null;
  const p = path.resolve(deckDir, rel);
  return fs.existsSync(p) ? p : null;
}

export function collectTalks(repoRoot = REPO) {
  const items = [];
  const catalogFile = path.join(repoRoot, 'talks.json');
  if (fs.existsSync(catalogFile)) {
    const raw = JSON.parse(fs.readFileSync(catalogFile, 'utf8'));
    if (!Array.isArray(raw)) throw new Error('talks.json must be an array');
    for (const [i, t] of raw.entries()) {
      const src = `talks.json[${i}]`;
      if (!t.title) throw new Error(`${src}: missing "title"`);
      if (!t.href) throw new Error(`${src}: missing "href"`);
      const date = parseDate(t.date, src);
      const editions = (t.editions || []).map((e, j) => ({
        date: parseDate(e.date, `${src}.editions[${j}]`),
        venue: e.venue || '',
        kind: e.kind || '',
        href: e.href,
      }));
      const imagePath = t.image ? path.resolve(repoRoot, t.image) : null;
      if (imagePath && !fs.existsSync(imagePath))
        throw new Error(`${src}: missing image "${t.image}"`);
      items.push({
        title: t.title,
        venue: t.venue || '',
        kind: t.kind || '',
        note: t.note || '',
        topic: t.topic && TOPICS[t.topic] ? t.topic : 'lensing',
        href: t.href,
        report: t.report || null,
        host: externalHost(t.href),
        date,
        dateLabel: t.dateLabel || date.short,
        editions,
        imagePath,
        imageMode: t.imageMode || 'multiply',
        imageAlt: t.imageAlt || t.title,
      });
    }
  }

  for (const name of fs.readdirSync(repoRoot)) {
    const deckDir = path.join(repoRoot, name);
    const file = path.join(deckDir, 'deck.json');
    if (!fs.existsSync(file)) continue;
    const m = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (m.draft) continue;
    if (m.noindex)
      throw new Error(`${name}/deck.json: public deck (draft is not true) cannot also set noindex: true`);
    const date = parseDate(m.date, `${name}/deck.json`);
    const imagePath = resolveDeckImage(deckDir, m.preview);
    items.push({
      title: m.title,
      venue: m.venue || '',
      kind: m.kind || '',
      note: m.note || '',
      topic: m.topic && TOPICS[m.topic] ? m.topic : 'lensing',
      href: `./${name}/index.html`,
      report: `./${name}/report.html`,
      host: null,
      date,
      dateLabel: date.short,
      editions: [],
      imagePath,
      imageMode: m.previewMode || 'photo',
      imageAlt: m.previewAlt || m.title,
    });
  }

  items.sort((a, b) => b.date.iso.localeCompare(a.date.iso) || a.title.localeCompare(b.title));
  return items;
}

async function emitThumb(imagePath, thumbDir) {
  if (!imagePath) return null;
  fs.mkdirSync(thumbDir, { recursive: true });
  const ext = path.extname(imagePath).toLowerCase();
  const buf = fs.readFileSync(imagePath);
  const hash = crypto.createHash('sha1').update(buf).digest('hex').slice(0, 10);
  const base = path.basename(imagePath, ext).replace(/[^a-zA-Z0-9_-]+/g, '-');
  if (ext === '.svg') {
    const outName = `${base}-${hash}.svg`;
    fs.writeFileSync(path.join(thumbDir, outName), buf);
    return `./thumbs/${outName}`;
  }
  const { default: sharp } = await import('sharp');
  const outName = `${base}-${hash}.webp`;
  const outFile = path.join(thumbDir, outName);
  if (!fs.existsSync(outFile)) {
    await sharp(buf)
      .resize({ width: 960, withoutEnlargement: true })
      .webp({ quality: 88 })
      .toFile(outFile);
  }
  return `./thumbs/${outName}`;
}

function copyPaint(outRoot) {
  const dest = path.join(outRoot, 'paint');
  fs.mkdirSync(dest, { recursive: true });
  if (!fs.existsSync(PAINT)) return;
  for (const f of fs.readdirSync(PAINT))
    fs.copyFileSync(path.join(PAINT, f), path.join(dest, f));
}

function renderCard(t, { spread = false } = {}) {
  const topic = TOPICS[t.topic] || TOPICS.lensing;
  const ext = t.host ? ` target="_blank" rel="noopener"` : '';
  const cls = ['card', 'wash', `topic-${t.topic}`];
  if (spread) cls.push('spread');
  if (t.editions.length) cls.push('multi');

  const plate = t.thumb
    ? `<a class="plate plate-${esc(t.imageMode)}" href="${esc(t.href)}"${ext} tabindex="-1" aria-hidden="true">
        <img src="${esc(t.thumb)}" alt="${esc(t.imageAlt)}" loading="lazy">
      </a>`
    : '';

  const kicker = [
    `<time class="date" datetime="${esc(t.date.iso)}">${esc(t.dateLabel)}</time>`,
    !t.editions.length && t.kind ? `<span class="kind">${esc(t.kind)}</span>` : '',
  ].filter(Boolean).join('');

  const editionsHTML = t.editions.length
    ? `<ul class="editions">
        ${t.editions.map(e => `<li>
          <a href="${esc(e.href)}">
            <time datetime="${esc(e.date.iso)}">${esc(e.date.short)}</time>
            <span class="ed-venue">${rich(e.venue)}</span>
            ${e.kind ? `<span class="ed-kind">${esc(e.kind)}</span>` : ''}
          </a>
        </li>`).join('\n        ')}
      </ul>`
    : '';

  const actions = !t.editions.length
    ? `<div class="actions">
        <a class="action primary" href="${esc(t.href)}"${ext}>Slides${t.host ? '&nbsp;&#8599;' : ''}</a>
        ${t.report ? `<a class="action" href="${esc(t.report)}">Report</a>` : ''}
        ${t.host ? `<span class="host">${esc(t.host)}</span>` : ''}
      </div>`
    : '';

  return `<article class="${cls.join(' ')}" data-topic="${esc(t.topic)}" style="--wash: ${topic.wash}">
  ${plate}
  <div class="copy">
    <div class="kicker">${kicker}</div>
    <h3 class="title"><a href="${esc(t.href)}"${ext}>${rich(t.title)}</a></h3>
    ${!t.editions.length && t.venue ? `<p class="venue">${rich(t.venue)}</p>` : ''}
    ${t.note ? `<p class="note">${rich(t.note)}</p>` : ''}
    ${editionsHTML}
    ${actions}
  </div>
</article>`;
}

export function indexHTML(items) {
  const byYear = new Map();
  for (const t of items) {
    if (!byYear.has(t.date.year)) byYear.set(t.date.year, []);
    byYear.get(t.date.year).push(t);
  }

  const usedTopics = [...new Set(items.map(t => t.topic))];
  const filters = usedTopics.length > 1
    ? `<div class="filters" role="group" aria-label="Filter talks by topic">
      <button type="button" class="tag active" data-filter="all">All</button>
      ${usedTopics.map(k => `<button type="button" class="tag" data-filter="${esc(k)}" style="--wash: ${TOPICS[k].wash}">${esc(TOPICS[k].label)}</button>`).join('\n      ')}
    </div>`
    : '';

  const sections = [...byYear.entries()].map(([year, talks]) => {
    const archiveMode = talks.length <= 3;
    const promoteFirst = !archiveMode && talks.length % 2 === 1;
    const cards = talks.map((t, i) => renderCard(t, {
      spread: archiveMode || (promoteFirst && i === 0),
    })).join('\n');
    return `<section class="year-section" data-year="${year}" aria-labelledby="y-${year}">
  <h2 id="y-${year}">${year}</h2>
  <div class="grid${archiveMode ? ' archive' : ''}">
${cards}
  </div>
</section>`;
  }).join('\n');

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Talks — Cail Daley</title>
<meta name="description" content="Public talks, colloquia and tutorials by Cail Daley in observational cosmology and agentic scientific workflows.">
<meta property="og:title" content="Talks — Cail Daley">
<meta property="og:description" content="Public talks, colloquia and tutorials in observational cosmology and agentic scientific workflows.">
<meta property="og:type" content="website">
<meta property="og:url" content="https://cailmdaley.github.io/talks/">
<meta name="theme-color" content="#F2EDE3">
<link rel="icon" type="image/svg+xml" href="./paint/favicon.svg">
<link rel="preload" as="image" href="./paint/landscape.webp" type="image/webp">
<style>
${garamondFaces()}
:root {
  --paper: #F2EDE3;
  --paper-deep: #E8E0D2;
  --text-primary: #2E2A26;
  --text-secondary: #4A4540;
  --text-muted: #6E675F;
  --border: #B9AC9A;
  --border-light: #D9CFBF;
  --creek: #476B6B;
  --creek-wet: #34544F;
  --font-serif: 'EB Garamond', Garamond, Georgia, serif;
  --sheet-top: clamp(2rem, 6vh, 4rem);
}

* { box-sizing: border-box; margin: 0; padding: 0; }

html {
  font-size: 18px;
  background: var(--paper);
}

body {
  font-family: var(--font-serif);
  font-weight: 400;
  color: var(--text-primary);
  line-height: 1.65;
  min-height: 100vh;
  font-feature-settings: "liga" 1, "kern" 1;
  font-variant-numeric: oldstyle-nums proportional-nums;
  -webkit-font-smoothing: antialiased;
  overflow-x: hidden;
}

.landscape {
  position: fixed;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  background: var(--paper) url('./paint/landscape.webp') no-repeat 50% 100% / cover;
}

.container {
  position: relative;
  z-index: 2;
  max-width: 112ch;
  margin: var(--sheet-top) auto 4rem;
  padding: 1.4rem 3.2rem 2.2rem;
  background: var(--paper) url('./paint/paper.webp') repeat;
  background-size: 512px;
  min-height: calc(100vh - 2 * var(--sheet-top));
  border-radius: 2px;
  box-shadow:
    0 0 0 1px rgba(110, 100, 88, 0.08),
    0 1px 2px rgba(46, 42, 38, 0.06),
    0 10px 40px -12px rgba(46, 42, 38, 0.22);
}

nav {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 2rem;
  padding: 0.5rem 0 0.7rem;
  margin-bottom: 1.8rem;
  border-bottom: 1px solid var(--border-light);
}

nav a {
  position: relative;
  font-size: 1.1rem;
  font-variant-caps: all-small-caps;
  letter-spacing: 0.1em;
  color: var(--text-secondary);
  text-decoration: none;
  padding: 0.1rem 0.15rem;
  transition: color 0.2s ease;
}

nav a::after {
  content: '';
  position: absolute;
  left: -0.2rem;
  right: -0.4rem;
  bottom: 0.05rem;
  height: 0.75rem;
  background: url('./paint/stroke.webp') no-repeat 0 50% / 100% 100%;
  opacity: 0;
  z-index: -1;
  transition: opacity 0.2s ease;
}

nav a:hover { color: var(--text-primary); }
nav a:hover::after { opacity: 0.18; }
nav a.active { color: var(--text-primary); }
nav a.active::after { opacity: 0.38; }

.page-head {
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  align-items: flex-end;
  gap: 1rem 2rem;
  margin-bottom: 2.1rem;
}

h1 {
  font-size: 2.55rem;
  font-weight: 500;
  line-height: 1.15;
  letter-spacing: 0.04em;
  font-variant-caps: small-caps;
  color: var(--text-primary);
}

.subtitle {
  font-variant-caps: all-small-caps;
  letter-spacing: 0.08em;
  font-size: 1.05rem;
  color: var(--text-muted);
  margin-top: 0.15rem;
}

.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 0.45rem;
  align-items: center;
}

.tag {
  --wash: 71, 107, 107;
  font-family: var(--font-serif);
  font-size: 0.85rem;
  font-variant-caps: all-small-caps;
  letter-spacing: 0.07em;
  padding: 0.18em 0.75em 0.24em;
  color: var(--text-secondary);
  background: rgba(var(--wash), 0.10);
  border: 1px solid rgba(var(--wash), 0.22);
  border-radius: 40% 55% 45% 60% / 60% 45% 55% 40%;
  cursor: pointer;
  transition: background 0.18s ease, color 0.18s ease, border-color 0.18s ease;
}

.tag:hover {
  background: rgba(var(--wash), 0.20);
  color: var(--text-primary);
}

.tag.active {
  background: rgba(var(--wash), 0.26);
  border-color: rgba(var(--wash), 0.48);
  color: var(--text-primary);
  font-weight: 600;
}

.year-section + .year-section { margin-top: 3rem; }

.year-section h2 {
  font-size: 1.45rem;
  font-weight: 600;
  font-variant-numeric: lining-nums;
  letter-spacing: 0.06em;
  color: var(--text-secondary);
  margin-bottom: 1.25rem;
  padding-bottom: 0.45rem;
  background: url('./paint/stroke.webp') no-repeat 0 100% / 3.2rem auto;
}

.grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 1.4rem;
}

.grid.archive {
  grid-template-columns: 1fr;
  gap: 1.15rem;
}

/* Glazed watercolour panel — matches cailmdaley.github.io/research */
.wash {
  --wash: 71, 107, 107;
  background:
    radial-gradient(ellipse 70% 50% at 22% 8%, rgba(255, 252, 245, 0.48), transparent 70%),
    radial-gradient(ellipse 60% 40% at 85% 100%, rgba(var(--wash), 0.08), transparent 70%),
    linear-gradient(172deg, rgba(var(--wash), 0.10), rgba(var(--wash), 0.032) 50%, rgba(var(--wash), 0.075));
  border-radius: 10px 14px 9px 13px / 13px 9px 14px 10px;
  box-shadow:
    inset 0 0 0 1px rgba(var(--wash), 0.20),
    inset 0 0 7px rgba(var(--wash), 0.09);
}

.card {
  display: flex;
  flex-direction: column;
  padding: 1.15rem 1.25rem 1.2rem;
  transition: box-shadow 0.2s ease, transform 0.2s ease;
}

.card:hover {
  box-shadow:
    inset 0 0 0 1px rgba(var(--wash), 0.36),
    inset 0 0 10px rgba(var(--wash), 0.12),
    0 6px 20px -10px rgba(46, 42, 38, 0.18);
}

.card.spread {
  grid-column: 1 / -1;
  display: grid;
  grid-template-columns: minmax(250px, 42%) 1fr;
  gap: 0.4rem 1.8rem;
  align-items: center;
  padding: 1.25rem 1.55rem 1.3rem;
}

.grid.archive .card.spread {
  grid-template-columns: minmax(210px, 34%) 1fr;
  padding: 1.05rem 1.35rem;
}

.plate {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  aspect-ratio: 16 / 10;
  margin-bottom: 0.9rem;
  overflow: hidden;
  border-radius: 6px;
  text-decoration: none;
  border-bottom: none;
}

.card.spread .plate {
  margin-bottom: 0;
  aspect-ratio: 16 / 10;
}

.grid.archive .card.spread .plate {
  aspect-ratio: 16 / 10;
  max-height: 195px;
}

.plate img {
  display: block;
  max-width: 100%;
  max-height: 100%;
}

.plate-multiply {
  padding: 0.45rem 0.65rem;
}

.plate-multiply img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  mix-blend-mode: multiply;
}

.plate-photo,
.plate-screen {
  background: rgba(46, 42, 38, 0.05);
  box-shadow:
    0 0 0 1px rgba(46, 42, 38, 0.11),
    0 5px 16px -8px rgba(46, 42, 38, 0.28);
}

.plate-screen,
.card.spread .plate-screen {
  aspect-ratio: 16 / 9;
}

.plate-photo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
  object-position: center;
}

.plate-screen img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  background: #FAF8F3;
}

.plate-globe {
  padding: 0.35rem;
}

.plate-globe img {
  height: 94%;
  width: auto;
  aspect-ratio: 1;
  object-fit: cover;
  border-radius: 50%;
  clip-path: circle(46.8%);
  filter: drop-shadow(0 6px 12px rgba(46, 42, 38, 0.28));
}

.copy {
  display: flex;
  flex-direction: column;
  flex: 1;
  min-width: 0;
}

.kicker {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.2rem 0.65rem;
  margin-bottom: 0.3rem;
}

.date {
  font-size: 0.85rem;
  font-variant-caps: all-small-caps;
  font-variant-numeric: lining-nums tabular-nums;
  letter-spacing: 0.09em;
  color: var(--text-muted);
}

.kind {
  font-size: 0.8rem;
  font-variant-caps: all-small-caps;
  letter-spacing: 0.08em;
  font-weight: 600;
  color: color-mix(in srgb, rgb(var(--wash)) 62%, var(--text-primary));
}

.title {
  font-size: 1.24rem;
  font-weight: 500;
  line-height: 1.26;
  color: var(--text-primary);
}

.card.spread .title {
  font-size: 1.42rem;
}

.grid.archive .card.spread .title {
  font-size: 1.26rem;
}

.title a {
  color: inherit;
  text-decoration: none;
  background-image: linear-gradient(var(--creek), var(--creek));
  background-position: 0 100%;
  background-repeat: no-repeat;
  background-size: 0% 1px;
  transition: color 0.18s ease, background-size 0.22s ease;
}

.title a:hover {
  color: var(--creek-wet);
  background-size: 100% 1px;
}

.venue {
  margin-top: 0.32rem;
  font-size: 0.94rem;
  font-variant-caps: all-small-caps;
  letter-spacing: 0.07em;
  color: var(--text-secondary);
}

.note {
  margin-top: 0.18rem;
  font-size: 0.92rem;
  color: var(--text-muted);
}

.editions {
  list-style: none;
  margin-top: 0.65rem;
  border-top: 1px solid rgba(var(--wash), 0.20);
  padding-top: 0.5rem;
  display: flex;
  flex-direction: column;
  gap: 0.32rem;
}

.editions a {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.1rem 0.7rem;
  color: var(--text-secondary);
  text-decoration: none;
  padding: 0.15rem 0;
  transition: color 0.15s ease;
}

.editions a:hover { color: var(--creek-wet); }
.editions a:hover .ed-venue { text-decoration: underline; text-underline-offset: 3px; text-decoration-color: rgba(71, 107, 107, 0.45); }

.editions time {
  min-width: 3.4rem;
  font-size: 0.82rem;
  font-variant-caps: all-small-caps;
  font-variant-numeric: lining-nums tabular-nums;
  letter-spacing: 0.07em;
  color: var(--text-muted);
}

.ed-venue {
  font-size: 0.96rem;
  color: var(--text-primary);
}

.ed-kind {
  font-size: 0.78rem;
  font-variant-caps: all-small-caps;
  letter-spacing: 0.08em;
  font-weight: 600;
  color: color-mix(in srgb, rgb(var(--wash)) 62%, var(--text-primary));
}

.actions {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.3rem 1.05rem;
  margin-top: auto;
  padding-top: 0.78rem;
}

.action {
  font-size: 0.88rem;
  font-variant-caps: all-small-caps;
  letter-spacing: 0.09em;
  color: var(--creek);
  text-decoration: none;
  border-bottom: 1px solid rgba(71, 107, 107, 0.28);
  transition: color 0.16s ease, border-color 0.16s ease;
}

.action.primary { font-weight: 600; }

.action:hover {
  color: var(--creek-wet);
  border-bottom-color: var(--creek-wet);
}

.host {
  font-size: 0.82rem;
  font-variant-caps: all-small-caps;
  letter-spacing: 0.07em;
  color: var(--text-muted);
}

sub {
  font-size: 0.72em;
  line-height: 0;
  vertical-align: -0.22em;
  font-variant-numeric: lining-nums;
}

.hidden { display: none !important; }

footer {
  margin-top: 3.2rem;
  padding-top: 1rem;
  border-top: 1px solid var(--border-light);
  display: flex;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 0.5rem;
  color: var(--text-muted);
  font-size: 0.85rem;
  font-variant-caps: all-small-caps;
  letter-spacing: 0.1em;
}

footer a {
  color: var(--text-muted);
  text-decoration: none;
  border-bottom: 1px solid transparent;
}

footer a:hover { color: var(--creek-wet); border-bottom-color: var(--creek); }

@media (max-width: 820px) {
  html { font-size: 17px; }
  :root { --sheet-top: 0px; }
  .container { padding: 1.2rem 1.45rem 1.8rem; margin-bottom: 0; }
  .grid, .card.spread, .grid.archive .card.spread { grid-template-columns: 1fr; }
  .card.spread .plate { margin-bottom: 0.85rem; }
  .grid.archive .card.spread .plate { max-height: 240px; }
}

@media (max-width: 600px) {
  html { font-size: 16px; }
  :root { --sheet-top: 9rem; }
  .landscape {
    background-size: auto 25rem;
    background-position: 50% -8.5rem;
  }
  .container {
    padding: 1rem 1.1rem 1.5rem;
    border-radius: 0;
    min-height: calc(100vh - var(--sheet-top));
  }
  nav { justify-content: space-between; gap: 0.25rem; }
  nav a { font-size: 1.02rem; letter-spacing: 0.07em; }
  h1 { font-size: 2rem; }
}
</style>
</head>
<body>
<div class="landscape" aria-hidden="true"></div>
<div class="container">
  <header>
    <nav aria-label="Primary">
      <a href="https://cailmdaley.github.io/">Home</a>
      <a href="https://cailmdaley.github.io/research">Research</a>
      <a href="https://cailmdaley.github.io/almanac">Almanacs</a>
      <a href="./index.html" class="active" aria-current="page">Talks</a>
      <a href="https://cailmdaley.github.io/about">About</a>
    </nav>
  </header>

  <main>
    <div class="page-head">
      <div>
        <h1>Talks</h1>
        <p class="subtitle">Observational cosmology &amp; agentic science</p>
      </div>
      ${filters}
    </div>
${sections}
  </main>

  <footer>
    <span>Cail Daley</span>
    <a href="https://cailmdaley.github.io/">cailmdaley.github.io</a>
  </footer>
</div>
<script>
(() => {
  const buttons = [...document.querySelectorAll('.filters .tag')];
  const sections = [...document.querySelectorAll('.year-section')];
  if (!buttons.length) return;
  const apply = topic => {
    for (const b of buttons) b.classList.toggle('active', b.dataset.filter === topic);
    for (const s of sections) {
      const cards = [...s.querySelectorAll('.card')];
      let visible = 0;
      for (const c of cards) {
        const show = topic === 'all' || c.dataset.topic === topic;
        c.classList.toggle('hidden', !show);
        if (show) visible++;
      }
      s.classList.toggle('hidden', visible === 0);
      const grid = s.querySelector('.grid');
      if (grid && !grid.classList.contains('archive')) {
        const shown = cards.filter(c => !c.classList.contains('hidden'));
        for (const c of cards) c.classList.remove('spread');
        if (shown.length % 2 === 1) shown[0].classList.add('spread');
      }
    }
  };
  for (const b of buttons) b.addEventListener('click', () => apply(b.dataset.filter));
})();
</script>
</body>
</html>
`;
}

export async function buildIndex(outRoot, repoRoot = REPO) {
  const items = collectTalks(repoRoot);
  fs.mkdirSync(outRoot, { recursive: true });
  copyPaint(outRoot);
  const thumbDir = path.join(outRoot, 'thumbs');
  for (const t of items)
    t.thumb = await emitThumb(t.imagePath, thumbDir);
  const file = path.join(outRoot, 'index.html');
  fs.writeFileSync(file, indexHTML(items));
  return { file, count: items.length };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const oi = args.indexOf('--out');
  const out = oi >= 0 ? path.resolve(args[oi + 1]) : path.join(REPO, '_site');
  const r = await buildIndex(out);
  console.log(`index: ${r.count} talks → ${path.relative(process.cwd(), r.file)}`);
}
