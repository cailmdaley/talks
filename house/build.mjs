#!/usr/bin/env node
// House deck build: a deck directory (deck.json + slides/*.html + figures) becomes
// one index.html (reveal, fonts and math inlined) and a report.html that lays the same
// slides out as a scrolling document with their notes. Figures are inlined too, unless
// --web: then each is a file under <deck>/a/ that loads lazily, with a ≤1600 px copy
// for small screens, which a phone can hold in memory where the inlined deck crashes it.
//
//   node house/build.mjs <deck-dir>... [--out _site] [--web]   build named decks
//   node house/build.mjs --all [--out _site] [--web]           build every deck with a deck.json and the index
// --local keeps live pages served from this machine (localhost iframes); house/local.mjs uses it.
// --live-media leaves the drawing media as live SVG filters instead of painting them (to compare).

import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { parseHTML } from 'linkedom';
import { imageSize } from 'image-size';
import { buildIndex } from './index.mjs';

const HOUSE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.dirname(HOUSE);
const NM = path.join(REPO, 'node_modules');
const CACHE = path.join(NM, '.cache', 'house');
const SITE = 'https://cailmdaley.github.io/talks';

export const LAYOUTS = [
  'title', 'section', 'statement', 'points', 'figure', 'figure-text',
  'compare', 'grid', 'number', 'bleed', 'table', 'quote', 'closing', 'people',
];

const MIME = {
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif',
  '.svg': 'image/svg+xml', '.webp': 'image/webp', '.avif': 'image/avif',
};

export class BuildError extends Error {
  constructor(problems) {
    super(problems.map(p => `  ${p}`).join('\n'));
    this.problems = problems;
  }
}

const read = p => fs.readFileSync(p, 'utf8');
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ── Deck index ────────────────────────────────────────────────────────────

export function loadDeck(dir) {
  dir = path.resolve(dir);
  const file = path.join(dir, 'deck.json');
  if (!fs.existsSync(file)) throw new BuildError([`${dir}: no deck.json`]);
  let meta;
  try { meta = JSON.parse(read(file)); }
  catch (e) { throw new BuildError([`deck.json: ${e.message}`]); }
  const problems = [];
  for (const k of ['title', 'author', 'date', 'footer', 'sections'])
    if (meta[k] === undefined) problems.push(`deck.json: missing "${k}"`);
  if (!Array.isArray(meta.sections)) problems.push('deck.json: "sections" must be a list');
  const slides = [];
  const seen = new Set();
  for (const [i, sec] of (meta.sections ?? []).entries()) {
    if (!sec.title) problems.push(`deck.json: section ${i + 1} has no "title"`);
    if (!sec.outline) problems.push(`deck.json: section "${sec.title ?? i + 1}" has no one-sentence "outline"`);
    if (!Array.isArray(sec.slides) || !sec.slides.length) { problems.push(`deck.json: section "${sec.title ?? i + 1}" lists no slides`); continue; }
    const backup = /^backup$/i.test(sec.title ?? '');
    if (backup && i !== meta.sections.length - 1) problems.push('deck.json: the Backup section must be the last section');
    // The Backup section opens with a divider the build writes itself; it and every slide
    // after it stay out of the slide count and the progress bar.
    if (backup) slides.push({ name: 'backup', backup: true, generated: true, section: sec,
      src: `<section data-layout="section">\n  <h2>${esc(sec.title)}</h2>\n</section>\n` });
    for (const name of sec.slides) {
      if (seen.has(name)) problems.push(`deck.json: slide "${name}" listed twice`);
      if (name === 'backup') problems.push('deck.json: "backup" is the name of the divider the build writes; rename slides/backup.html');
      seen.add(name);
      const src = path.join(dir, 'slides', `${name}.html`);
      if (!fs.existsSync(src)) problems.push(`deck.json: slides/${name}.html does not exist`);
      slides.push({ name, src, section: sec, backup });
    }
  }
  const slideDir = path.join(dir, 'slides');
  if (fs.existsSync(slideDir))
    for (const f of fs.readdirSync(slideDir))
      if (f.endsWith('.html') && !seen.has(f.slice(0, -5)))
        problems.push(`slides/${f} is not listed in deck.json (list it, e.g. in a Backup section, or delete it)`);
  if (meta.variants !== undefined) {
    const axes = meta.variants;
    const id = /^[a-z0-9_-]+$/;
    if (!axes || typeof axes !== 'object' || Array.isArray(axes) || !Object.keys(axes).length)
      problems.push('deck.json: "variants" maps each axis to its options, e.g. {"cmb": {"spt": "SPT-3G", "act": "ACT DR6"}}');
    else for (const [a, opts] of Object.entries(axes)) {
      if (!id.test(a)) problems.push(`deck.json: variant axis "${a}" must be lowercase letters, digits, - or _`);
      if (!opts || typeof opts !== 'object' || !Object.keys(opts).length) { problems.push(`deck.json: variant axis "${a}" lists no options`); continue; }
      for (const [o, label] of Object.entries(opts)) {
        if (!id.test(o)) problems.push(`deck.json: variant option "${a}.${o}" must be lowercase letters, digits, - or _`);
        if (typeof label !== 'string' || !label) problems.push(`deck.json: variant option "${a}.${o}" needs a label`);
      }
    }
  }
  if (problems.length) throw new BuildError(problems);
  return { dir, name: path.basename(dir), meta, slides };
}

// ── Assets ────────────────────────────────────────────────────────────────

function pdfToPng(pdf) {
  const st = fs.statSync(pdf);
  const key = crypto.createHash('sha1').update(`${path.resolve(pdf)}:${st.size}:${st.mtimeMs}`).digest('hex').slice(0, 16);
  fs.mkdirSync(CACHE, { recursive: true });
  const base = path.join(CACHE, key);
  if (!fs.existsSync(`${base}.png`))
    execFileSync('pdftocairo', ['-png', '-singlefile', '-scale-to', '3200', '-f', '1', '-l', '1', pdf, base]);
  return `${base}.png`;
}

function loadImage(file) {
  let ext = path.extname(file).toLowerCase();
  if (ext === '.pdf') { file = pdfToPng(file); ext = '.png'; }
  const mime = MIME[ext];
  if (!mime) throw new Error(`unsupported image type ${ext}`);
  const buf = fs.readFileSync(file);
  let w, h;
  try { ({ width: w, height: h } = imageSize(buf)); } catch { /* sizes unknown */ }
  return { buf, mime, w, h, uri: () => `data:${mime};base64,${buf.toString('base64')}` };
}

// White plot backgrounds disappear into the ground by multiplying the pixels by
// the theme's ground colour at build time (white × ground = ground), so the
// result is identical on screen, in a PDF export and in any browser.
async function multiplied(im, ground) {
  const { default: sharp } = await import('sharp');
  const key = crypto.createHash('sha1').update(im.buf).update(ground.join(',')).digest('hex').slice(0, 16);
  const ext = im.mime === 'image/jpeg' ? 'jpg' : 'png';
  const out = path.join(CACHE, `${key}.x.${ext}`);
  if (!fs.existsSync(out)) {
    fs.mkdirSync(CACHE, { recursive: true });
    const rgb = await sharp(im.buf).toColourspace('srgb').png().toBuffer();
    const { channels } = await sharp(rgb).metadata();
    const k = ground.map(c => c / 255);
    let img = sharp(rgb).linear(channels === 4 ? [...k, 1] : k, channels === 4 ? [0, 0, 0, 0] : [0, 0, 0]);
    img = ext === 'jpg' ? img.jpeg({ quality: 95, chromaSubsampling: '4:4:4' }) : img.png();
    await img.toFile(out);
  }
  return out;
}

function fontFaces() {
  const g = path.join(NM, '@fontsource-variable/eb-garamond/files');
  const m = path.join(NM, '@fontsource/ibm-plex-mono/files');
  const face = (family, file, weight, style, range) => {
    const b64 = fs.readFileSync(file).toString('base64');
    return `@font-face{font-family:'${family}';font-style:${style};font-weight:${weight};font-display:block;src:url(data:font/woff2;base64,${b64}) format('woff2');unicode-range:${range};}`;
  };
  const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
  const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';
  const GREEK = 'U+0370-0377,U+037A-037F,U+0384-038A,U+038C,U+038E-03A1,U+03A3-03FF';
  const out = [];
  for (const style of ['normal', 'italic']) {
    out.push(face('EB Garamond', `${g}/eb-garamond-latin-wght-${style}.woff2`, '400 800', style, LATIN));
    out.push(face('EB Garamond', `${g}/eb-garamond-latin-ext-wght-${style}.woff2`, '400 800', style, LATIN_EXT));
    out.push(face('EB Garamond', `${g}/eb-garamond-greek-wght-${style}.woff2`, '400 800', style, GREEK));
  }
  for (const w of [400, 500])
    out.push(face('IBM Plex Mono', `${m}/ibm-plex-mono-latin-${w}-normal.woff2`, w, 'normal', LATIN));
  return out.join('\n');
}

// ── Math: TeX pre-rendered to SVG at build time ───────────────────────────

let MJ;
async function loadMathJax() {
  if (MJ) return MJ;
  const { mathjax } = await import('mathjax-full/js/mathjax.js');
  const { TeX } = await import('mathjax-full/js/input/tex.js');
  const { SVG } = await import('mathjax-full/js/output/svg.js');
  const { liteAdaptor } = await import('mathjax-full/js/adaptors/liteAdaptor.js');
  const { RegisterHTMLHandler } = await import('mathjax-full/js/handlers/html.js');
  const { AllPackages } = await import('mathjax-full/js/input/tex/AllPackages.js');
  const adaptor = liteAdaptor();
  RegisterHTMLHandler(adaptor);
  MJ = { mathjax, TeX, SVG, adaptor, AllPackages };
  return MJ;
}

// One TeX expression at a time, straight into the slide's DOM: nothing else
// in the authored HTML is reparsed or reserialized by MathJax.
export async function makeTypesetter(macros = {}) {
  const { mathjax, TeX, SVG, adaptor, AllPackages } = await loadMathJax();
  const tex = new TeX({
    packages: AllPackages.filter(p => !['bussproofs', 'autoload', 'require', 'noundefined'].includes(p)),
    macros,
    formatError: (jax, err) => { throw new Error(err.message); },
  });
  const svg = new SVG({ fontCache: 'local' });
  const doc = mathjax.document('', { InputJax: tex, OutputJax: svg });
  let used = false;
  return {
    render(src, display) { used = true; return adaptor.outerHTML(doc.convert(src, { display, em: 16, ex: 8, containerWidth: 1712 })); },
    css() { return used ? adaptor.textContent(svg.styleSheet(doc)) : ''; },
  };
}

const MATH = /\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]|\\\(([\s\S]+?)\\\)|(?<!\\)\$((?:[^$\\]|\\.)+?)\$/g;
const SKIP_TEXT = 'code, pre, script, style, svg, mjx-container, textarea';

// Text pass over a slide: typeset TeX, then make hyphens next to digits
// (SPT-3G, DR1-KP, KP2-3) non-breaking so names never split across lines.
function textPass(root, typeset, problems, where) {
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(root, 4);
  const nodes = [];
  for (let n = walker.nextNode(); n; n = walker.nextNode()) if (!n.parentElement?.closest(SKIP_TEXT)) nodes.push(n);
  for (const n of nodes) {
    const text = n.textContent;
    const nb = t => t.replace(/(?<=\w)-(?=\d)|(?<=\d)-(?=\w)/g, '‑').replace(/\\\$/g, '$');
    if (!/[$\\]/.test(text)) { if (/\w-\d|\d-\w/.test(text)) n.textContent = nb(text); continue; }
    const frag = doc.createElement('span');
    let last = 0, html = '';
    const escText = t => nb(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    for (const m of text.matchAll(MATH)) {
      html += escText(text.slice(last, m.index));
      const display = m[1] !== undefined || m[2] !== undefined;
      const src = m[1] ?? m[2] ?? m[3] ?? m[4];
      try { html += typeset.render(src, display); }
      catch (e) { problems.push(`${where}: TeX error in ${m[0].slice(0, 60)}: ${e.message}`); html += escText(m[0]); }
      last = m.index + m[0].length;
    }
    html += escText(text.slice(last));
    frag.innerHTML = html;
    n.replaceWith(...frag.childNodes);
  }
}

// ── Slides ────────────────────────────────────────────────────────────────

function parseFragment(html) {
  const { document } = parseHTML(`<!doctype html><html><head></head><body>${html}</body></html>`);
  return document;
}

export function parseSlide(src) {
  // src is a slide file's path, or the HTML itself for a slide the build writes (the Backup divider)
  const document = parseFragment(src.trimStart().startsWith('<') ? src : read(src));
  const top = [...document.body.children];
  const stray = [...document.body.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent.trim()).join(' ').trim();
  return { document, top, stray, section: top.length === 1 && top[0].localName === 'section' ? top[0] : null };
}

function wrapInFrame(fig, el, ar) {
  const doc = fig.ownerDocument;
  const box = doc.createElement('span');
  box.className = 'frame';
  if (ar) box.setAttribute('style', `--ar:${ar.toFixed(5)}`);
  const cell = doc.createElement('div');
  cell.className = 'cell';
  fig.insertBefore(cell, el);
  // caption, frame and source travel together inside the cell
  const cap = fig.querySelector(':scope > figcaption');
  if (cap) cell.appendChild(cap);
  cell.appendChild(box);
  box.appendChild(el);
  const src = fig.querySelector(':scope > .source');
  if (src) cell.appendChild(src);
  return box;
}

function moveMarks(fig, box, problems, where) {
  for (const mark of [...fig.querySelectorAll(':scope > mark')]) {
    const nums = (mark.getAttribute('data-box') || '').trim().split(/[\s,]+/).map(Number);
    if (nums.length !== 4 || nums.some(n => !Number.isFinite(n) || n < 0) || nums[2] <= 0 || nums[3] <= 0 || nums[0] + nums[2] > 100.01 || nums[1] + nums[3] > 100.01)
      problems.push(`${where}: <mark> needs data-box="x y w h" in percent of the image, inside it (got "${mark.getAttribute('data-box') || ''}")`);
    else mark.setAttribute('style', `--x:${nums[0]};--y:${nums[1]};--w:${nums[2]};--h:${nums[3]}`);
    box.appendChild(mark);
  }
  // a step card: a panel over the figure for one step, its top-left corner and width
  // in percent of the image (its height follows its content)
  for (const card of [...fig.querySelectorAll(':scope > .step-card')]) {
    const nums = (card.getAttribute('data-box') || '').trim().split(/[\s,]+/).map(Number);
    if (nums.length !== 3 || nums.some(n => !Number.isFinite(n) || n < 0) || nums[2] <= 0 || nums[0] + nums[2] > 100.01 || nums[1] >= 100)
      problems.push(`${where}: a .step-card needs data-box="x y w" in percent of the image, inside it (got "${card.getAttribute('data-box') || ''}")`);
    else card.setAttribute('style', `--x:${nums[0]};--y:${nums[1]};--w:${nums[2]}`);
    box.appendChild(card);
  }
}

// Media assets are stored once per deck and referenced by key, so a figure shown
// on several slides (or cropped several ways) is inlined a single time.
function addAsset(assets, im, blend) {
  const key = crypto.createHash('sha1').update(im.buf).update(blend ? 'x' : '').digest('hex').slice(0, 12);
  assets.set(key, { im, blend });
  return key;
}

// Each asset becomes a media URL: a data URI, or with `web` a
// file under <deck>/a/ ({f}) plus, for a raster wider than PHONE_W, a narrower copy ({m}).
const PHONE_W = 1600;
async function resolveAssets(assets, ground, web) {
  const out = new Map();
  if (web) fs.mkdirSync(web, { recursive: true });
  for (const [key, { im, blend }] of assets) {
    const file = blend && ground && im.mime !== 'image/svg+xml' ? await multiplied(im, ground) : null;
    const buf = file ? fs.readFileSync(file) : im.buf;
    const mime = file ? MIME[path.extname(file)] : im.mime;
    if (!web) { out.set(key, `data:${mime};base64,${buf.toString('base64')}`); continue; }
    const ext = { 'image/jpeg': 'jpg', 'image/svg+xml': 'svg' }[mime] || mime.split('/')[1];
    fs.writeFileSync(path.join(web, `${key}.${ext}`), buf);
    const v = { f: `a/${key}.${ext}` };
    if (mime !== 'image/svg+xml' && mime !== 'image/gif' && im.w > PHONE_W) {
      const { default: sharp } = await import('sharp');
      let small = sharp(buf).resize({ width: PHONE_W });
      small = mime === 'image/jpeg' ? small.jpeg({ quality: 90 }) : small.toFormat(ext);
      await small.toFile(path.join(web, `${key}.m.${ext}`));
      v.m = `a/${key}.m.${ext}`;
    }
    out.set(key, v);
  }
  return out;
}

// The deck page carries every asset (variants included) and exposes them to the
// runtime as House.assets; the report carries only those its pages show.
function assetScript(assets, html) {
  const used = html ? new Set([...html.matchAll(/data-asset="([0-9a-f]+)"/g)].map(m => m[1])) : null;
  const dict = JSON.stringify(Object.fromEntries([...assets].filter(([k]) => !used || used.has(k))));
  return `<script>(function(){var A=${dict},small=window.HouseSmall=!!(window.matchMedia&&matchMedia('(max-width: 1024px), (max-height: 600px)').matches);for(var k in A)if(typeof A[k]!=='string')A[k]=(small&&A[k].m)||A[k].f;window.HouseAssets=A;document.querySelectorAll('img[data-asset]').forEach(function(i){i.loading='lazy';i.src=A[i.getAttribute('data-asset')];});document.querySelectorAll('image[data-asset]').forEach(function(i){i.setAttribute('href',A[i.getAttribute('data-asset')]);});document.querySelectorAll('video[data-asset]').forEach(function(v){v.poster=A[v.getAttribute('data-poster')];v.src=A[v.getAttribute('data-asset')];});})();</script>`;
}

// Text for one variant: data-variant="<variant> …" on any element of a slide shows it
// only while one of those variants is shown; the build hides the ones the default
// does not name (data-hide), so the report and a PDF show the default.
function frameVariantText(frame, problems, where, variants) {
  const V = variantKeys(variants);
  for (const el of frame.querySelectorAll('[data-variant]')) {
    const keys = el.getAttribute('data-variant').trim().split(/\s+/);
    if (!variants) { problems.push(`${where}: data-variant needs "variants" in deck.json`); continue; }
    const bad = keys.filter(k => !V.ok(k));
    if (bad.length) problems.push(`${where}: data-variant "${bad.join(' ')}" is not one of the deck's variants (axes ${V.axes.join('|')})`);
    if (!keys.includes(V.def)) el.setAttribute('data-hide', '');
  }
}

function variantScript(variants) {
  return variants ? `<script type="application/json" id="house-variants">${JSON.stringify(variants).replace(/</g, '\\u003c')}</script>` : '';
}

// The deck's variants (deck.json "variants"): the axes, and the default variant,
// the first option of each axis joined by "|" in axis order.
function variantKeys(variants) {
  if (!variants) return { axes: [], def: null, ok: () => false };
  const axes = Object.keys(variants);
  const def = axes.map(a => Object.keys(variants[a])[0]).join('|');
  const ok = key => { const p = String(key).split('|'); return p.length === axes.length && p.every((v, i) => v in variants[axes[i]]); };
  return { axes, def, ok };
}

// data-alt='{"<variant>": "<image>", …}' on an <img> names the image to show for
// each variant other than the default (its src). An image not made yet is left
// out, so the toggle shows that variant disabled; one that exists must match
// the default's aspect ratio. The build rewrites data-alt to asset keys.
function frameAlts(img, im, blend, src, deckDir, problems, where, assets, variants) {
  if (!img.hasAttribute('data-alt')) return;
  const V = variantKeys(variants);
  let alt;
  try { alt = JSON.parse(img.getAttribute('data-alt')); } catch { alt = null; }
  if (!alt || typeof alt !== 'object' || Array.isArray(alt)) { problems.push(`${where}: ${src}: data-alt must be JSON, {"<variant>": "<image path>"}`); img.removeAttribute('data-alt'); return; }
  if (!variants) { problems.push(`${where}: ${src}: data-alt needs "variants" in deck.json`); img.removeAttribute('data-alt'); return; }
  const out = {};
  for (const [key, p] of Object.entries(alt)) {
    if (!V.ok(key)) { problems.push(`${where}: ${src}: data-alt variant "${key}" is not one of the deck's (axes ${V.axes.join('|')})`); continue; }
    if (key === V.def) { problems.push(`${where}: ${src}: data-alt lists the default variant "${key}"; that image is the src`); continue; }
    const f = path.resolve(deckDir, p);
    if (!fs.existsSync(f)) continue;
    let vi;
    try { vi = loadImage(f); } catch (e) { problems.push(`${where}: ${p}: ${e.message}`); continue; }
    if (im.w && im.h && vi.w && vi.h && Math.abs((vi.w / vi.h) / (im.w / im.h) - 1) > 0.002) {
      problems.push(`${where}: ${p}: a variant image needs the aspect ratio of its default ${src} (${(vi.w / vi.h).toFixed(4)} vs ${(im.w / im.h).toFixed(4)})`);
      continue;
    }
    out[key] = addAsset(assets, vi, blend);
  }
  img.setAttribute('data-alt', JSON.stringify(out));
}

const VIDEO_MIME = { '.mp4': 'video/mp4', '.webm': 'video/webm' };

function frameFigures(frame, deckDir, problems, where, assets, variants, local) {
  // Videos keep their colours; the required poster supplies the frame's aspect ratio.
  for (const video of [...frame.querySelectorAll('figure > video')]) {
    const src = video.getAttribute('src') || '', poster = video.getAttribute('poster') || '';
    const file = path.resolve(deckDir, src), pfile = path.resolve(deckDir, poster);
    const mime = VIDEO_MIME[path.extname(src).toLowerCase()];
    if (!src || !fs.existsSync(file)) { problems.push(`${where}: missing video ${src}`); continue; }
    if (!mime) { problems.push(`${where}: ${src}: unsupported video type (mp4 or webm)`); continue; }
    if (!poster || !fs.existsSync(pfile)) { problems.push(`${where}: <video src="${src}"> needs a poster image (house/video.py writes one)`); continue; }
    let pim;
    try { pim = loadImage(pfile); } catch (e) { problems.push(`${where}: ${poster}: ${e.message}`); continue; }
    video.removeAttribute('src'); video.removeAttribute('poster');
    video.setAttribute('data-asset', addAsset(assets, { buf: fs.readFileSync(file), mime }, false));
    video.setAttribute('data-poster', addAsset(assets, pim, false));
    video.setAttribute('data-src-path', src);
    for (const a of ['muted', 'playsinline']) video.setAttribute(a, '');
    if (!video.hasAttribute('data-once')) video.setAttribute('loop', '');
    else video.removeAttribute('loop');
    video.setAttribute('preload', 'auto');
    const fig = video.parentElement;
    moveMarks(fig, wrapInFrame(fig, video, pim.w / pim.h), problems, where);
  }
  // inline SVG schematics: sized by their viewBox, coloured by theme tokens
  for (const svg of [...frame.querySelectorAll('figure > svg')]) {
    const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
    if (vb.length !== 4 || !(vb[2] > 0 && vb[3] > 0)) { problems.push(`${where}: an inline <svg> in a figure needs a viewBox`); continue; }
    svg.removeAttribute('width'); svg.removeAttribute('height');
    const fig = svg.parentElement;
    moveMarks(fig, wrapInFrame(fig, svg, vb[2] / vb[3]), problems, where);
  }
  for (const img of [...frame.querySelectorAll('img')]) {
    const src = img.getAttribute('src') || '';
    if (/^(data:|https?:)/.test(src)) { if (src.startsWith('http')) problems.push(`${where}: remote image ${src} (copy it into images/)`); continue; }
    const file = path.resolve(deckDir, src);
    if (!fs.existsSync(file)) { problems.push(`${where}: missing image ${src}`); continue; }
    let im;
    try { im = loadImage(file); } catch (e) { problems.push(`${where}: ${src}: ${e.message}`); continue; }
    img.removeAttribute('src');
    const fig0 = img.parentElement?.localName === 'figure' ? img.parentElement : null;
    // portraits are photographs and keep their own backgrounds
    const portrait = !!img.closest('.people');
    const blend = !!fig0 && !fig0.classList.contains('plain') && !portrait && frame.getAttribute('data-layout') !== 'bleed';
    // art is a drawing laid behind a title or section slide, on a transparent ground
    if (fig0?.classList.contains('art')) {
      img.setAttribute('data-asset', addAsset(assets, im, false));
      // data-at="x y w h": the layer's box in the 1920 × 1080 frame, in px (house.css places it)
      const at = img.getAttribute('data-at')?.trim().split(/\s+/).map(Number);
      if (at && (at.length !== 4 || at.some(v => !Number.isFinite(v)))) problems.push(`${where}: data-at wants "x y w h" in frame pixels (has "${img.getAttribute('data-at')}")`);
      else if (at) img.setAttribute('style', ['x', 'y', 'w', 'h'].map((k, i) => `--${k}:${at[i]}px`).join(';'));
      if (!img.hasAttribute('alt')) img.setAttribute('alt', '');
      continue;
    }
    img.setAttribute('data-asset', addAsset(assets, im, blend));
    if (blend && im.mime === 'image/svg+xml') img.setAttribute('data-blend', '');
    img.setAttribute('data-src-path', src);
    frameAlts(img, im, blend, src, deckDir, problems, where, assets, variants);
    if (!img.hasAttribute('alt')) img.setAttribute('alt', '');
    const fig = img.parentElement;
    if (fig?.localName !== 'figure' || portrait) continue;
    // data-crop="x y w h": show only that region, in percent of the image
    let crop = null;
    if (img.hasAttribute('data-crop')) {
      crop = img.getAttribute('data-crop').trim().split(/[\s,]+/).map(Number);
      if (crop.length !== 4 || crop.some(n => !Number.isFinite(n) || n < 0 || n > 100) || crop[2] <= 0 || crop[3] <= 0 || crop[0] + crop[2] > 100.01 || crop[1] + crop[3] > 100.01) {
        problems.push(`${where}: ${src}: data-crop needs "x y w h" in percent of the image, inside it`);
        crop = null;
      }
    }
    const ar = im.w && im.h ? (im.w / im.h) * (crop ? crop[2] / crop[3] : 1) : null;
    // a stack: a later <img> in the same figure is drawn over the first, in its frame
    const under = fig.querySelector(':scope > .cell > .frame');
    if (under) {
      const ar0 = Number((under.getAttribute('style') || '').match(/--ar:([\d.]+)/)?.[1]);
      if (crop || under.classList.contains('crop')) problems.push(`${where}: ${src}: the images of a stack take no data-crop`);
      else if (!ar || Math.abs(ar / ar0 - 1) > 0.002) problems.push(`${where}: ${src}: a stacked image needs the aspect ratio of the first (${ar?.toFixed(4)} vs ${ar0.toFixed(4)})`);
      // a prism face that zooms out of the face before: data-zoom="x y w h" is where that face lands
      if (img.hasAttribute('data-zoom')) {
        const z = img.getAttribute('data-zoom').trim().split(/[\s,]+/).map(Number);
        if (z.length !== 4 || z.some(n => !Number.isFinite(n)) || z[2] <= 0 || z[3] <= 0)
          problems.push(`${where}: ${src}: data-zoom needs "x y w h" in percent of the image, w and h above 0 (got "${img.getAttribute('data-zoom')}")`);
      }
      under.insertBefore(img, under.querySelector(':scope > mark'));
      continue;
    }
    const box = wrapInFrame(fig, img, ar);
    if (crop) {
      box.classList.add('crop');
      box.setAttribute('style', `${box.getAttribute('style') || ''};--cx:${crop[0] / 100};--cy:${crop[1] / 100};--cw:${crop[2] / 100};--ch:${crop[3] / 100}`);
    }
    moveMarks(fig, box, problems, where);
  }
  // Live pages load only in the interactive deck; their posters work offline.
  // A page on this machine (localhost) is kept only in a --local build: elsewhere its poster stands alone.
  for (const iframe of [...frame.querySelectorAll('figure > iframe')]) {
    const poster = iframe.getAttribute('data-poster') || '';
    const file = path.resolve(deckDir, poster);
    if (!poster || !fs.existsSync(file)) { problems.push(`${where}: <iframe> needs a data-poster image`); continue; }
    let im;
    try { im = loadImage(file); } catch (e) { problems.push(`${where}: ${poster}: ${e.message}`); continue; }
    const localSrc = iframe.getAttribute('data-local-src') || '';
    const src = (local && localSrc) ? localSrc : (iframe.getAttribute('src') || '');
    iframe.setAttribute('data-page-src', src);
    iframe.removeAttribute('src');
    iframe.removeAttribute('data-local-src');
    iframe.removeAttribute('data-poster');
    const fig = iframe.parentElement;
    const img = frame.ownerDocument.createElement('img');
    img.setAttribute('data-asset', addAsset(assets, im, false));
    img.setAttribute('data-src-path', poster);
    img.setAttribute('alt', iframe.getAttribute('title') || 'Live page poster');
    const box = wrapInFrame(fig, iframe, im.w / im.h);
    box.insertBefore(img, iframe);
    if (!local && /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])[:\/]/.test(src)) iframe.remove();
    moveMarks(fig, box, problems, where);
  }
}

// people: the build gathers the portrait blocks into .roster (the size
// container) and chooses one row count for all of them, the one that gives the
// largest portraits in the nominal roster box: the body, less the text column
// (60 % of the width, or half the height under data-stack) and the source line.
// Each block takes the columns its people need in that many rows, side by side,
// each after the first behind a thin rule (the memoriam block last). A column is
// at least `name` wide, so a name wraps to at most two lines; a row count whose
// columns are narrower is taken only when none is wider. The CSS sizes the
// portraits from the real roster with the same arithmetic.
const PEOPLE = { W: 1712, H: 771, col: 64, gap: 32, rowGap: 16, caption: 88, sep: 64, label: 48, topic: 40, source: 56, max: 240, name: 200 };
function peopleGrid(frame, body, problems, where) {
  const blocks = [...body.querySelectorAll(':scope > .people')];
  if (!blocks.length) return;
  const roster = body.ownerDocument.createElement('div');
  roster.className = 'roster';
  body.insertBefore(roster, blocks[0]);
  blocks.sort((a, b) => a.classList.contains('memoriam') - b.classList.contains('memoriam'));
  for (const b of blocks) roster.appendChild(b);
  const counts = blocks.map(b => Math.max(b.querySelectorAll(':scope > figure').length, 1));
  const P = PEOPLE;
  const text = !!body.querySelector(':scope > .text');
  const stack = text && frame.hasAttribute('data-stack');
  const W = (text && !stack ? (P.W - P.col) * 0.6 : P.W) - (blocks.length - 1) * P.sep;
  // stacked under the text, the portraits are planned for half the body
  const H = (P.H - (body.querySelector(':scope > .source') ? P.source : 0)) * (stack ? 0.5 : 1);
  // a data-topic line under a block's label: every block gets the line (empty
  // where it has none), so the first rows of portraits stay level
  const topic = blocks.some(b => b.hasAttribute('data-topic'));
  if (topic && blocks.some(b => !b.hasAttribute('data-label'))) problems.push(`${where}: data-topic is a line under a block's label, so every block needs a data-label once one has a topic`);
  if (topic) for (const b of blocks) {
    const t = body.ownerDocument.createElement('span');
    t.className = 'topic';
    t.textContent = b.getAttribute('data-topic') || '';
    b.insertBefore(t, b.firstChild);
  }
  const lab = topic ? P.label + P.topic : blocks.some(b => b.hasAttribute('data-label')) ? P.label : 0;
  let best = null;
  for (let rows = 1; rows <= Math.max(...counts); rows++) {
    const cols = counts.map(c => Math.ceil(c / Math.min(rows, c)));
    const total = cols.reduce((x, y) => x + y, 0);
    const d = Math.min(W / total - P.gap, (H - lab - (rows - 1) * P.rowGap) / rows - P.caption);
    // past the size cap, the fewest rows win
    const score = Math.min(d, P.max) + (W / total >= P.name ? 1e4 : 0);
    if (!best || score > best.score + 0.5) best = { score, rows, cols, total };
  }
  const { rows, cols, total } = best;
  blocks.forEach((b, i) => b.setAttribute('style', `--bcols:${cols[i]}`));
  frame.setAttribute('style', `${frame.getAttribute('style') ? frame.getAttribute('style') + ';' : ''}--rows:${rows};--tcols:${total};--nsep:${blocks.length - 1}`);
}

// apps: <figure data-app="script.js" data-app-data="data.json"> is drawn live by
// a script over the figure it holds, which stays as the fallback (the report, no
// JS). The deck inlines each script once and each data file once; the figure
// keeps the script's name and the data's key, and runtime.js mounts it.
function frameApps(frame, deckDir, problems, where, apps) {
  for (const fig of frame.querySelectorAll('figure[data-app]')) {
    const js = path.resolve(deckDir, fig.getAttribute('data-app'));
    if (!fs.existsSync(js)) { problems.push(`${where}: missing app script ${fig.getAttribute('data-app')}`); continue; }
    const name = path.basename(js).replace(/\.[^.]+$/, '');
    apps.code.set(name, read(js));
    fig.setAttribute('data-app', name);
    if (!fig.hasAttribute('data-app-data')) continue;
    const src = fig.getAttribute('data-app-data');
    const file = path.resolve(deckDir, src);
    if (!fs.existsSync(file)) { problems.push(`${where}: missing app data ${src}`); continue; }
    const text = read(file);
    try { JSON.parse(text); } catch (e) { problems.push(`${where}: app data ${src} is not JSON (${e.message})`); continue; }
    const key = crypto.createHash('sha1').update(text).digest('hex').slice(0, 12);
    apps.data.set(key, text);
    fig.setAttribute('data-app-data', key);
  }
}

// With --web, app data is a file the runtime fetches when it mounts the app (on a
// small screen, when the app's slide is first shown).
function appScripts(apps) {
  const data = [...apps.data].map(([k, t]) => apps.web
    ? `<script type="application/json" id="house-data-${k}" data-src="a/${k}.json"></script>`
    : `<script type="application/json" id="house-data-${k}">${t.replace(/</g, '\\u003c')}</script>`);
  const code = [...apps.code].map(([n, c]) => `<script>/* app: ${n} */\n${c.replace(/<\/script/gi, '<\\/script')}\n</script>`);
  return [...data, ...code].join('\n');
}

// Build one .slide frame from an authored element (a <section> or an <aside class="detail">).
function makeFrame(el, { deckDir, problems, where, footer, number, part, isDetail, assets, apps, typeset, variants, local }) {
  const doc = el.ownerDocument;
  const layout = el.getAttribute('data-layout');
  const frame = doc.createElement('div');
  frame.className = isDetail ? 'slide detail' : 'slide';
  if (layout) frame.setAttribute('data-layout', layout);
  if (part) frame.setAttribute('data-part', String(part.index));
  for (const a of ['data-split', 'data-flip', 'data-cols', 'data-stack', 'data-variant-axes']) if (el.hasAttribute(a)) frame.setAttribute(a, el.getAttribute(a));
  if (el.hasAttribute('data-variant-axes')) {
    const named = el.getAttribute('data-variant-axes').trim().split(/\s+/).filter(Boolean);
    const known = variants ? Object.keys(variants) : [];
    const bad = named.filter(a => !known.includes(a));
    if (!variants) problems.push(`${where}: data-variant-axes needs "variants" in deck.json`);
    else if (!named.length || bad.length) problems.push(`${where}: data-variant-axes "${bad.join(' ') || ''}" names no axis of the deck's variants (axes ${known.join(' ')})`);
  }
  for (const c of el.classList) if (c !== 'detail') frame.classList.add(c);
  const style = el.getAttribute('style');
  if (style && !isDetail) frame.setAttribute('style', style);

  const kids = [...el.childNodes].filter(n => !(n.nodeType === 1 && n.localName === 'aside' && (n.classList.contains('notes') || n.classList.contains('detail'))));
  const head = kids.find(n => n.nodeType === 1);
  const body = doc.createElement('div');
  body.className = 'body';
  if (head && /^h[12]$/.test(head.localName) && layout !== 'title') frame.appendChild(head);
  for (const n of kids) if (n !== head || layout === 'title' || !/^h[12]$/.test(head.localName)) body.appendChild(n);
  frame.appendChild(body);
  if (layout === 'grid') frame.setAttribute('data-count', String(body.querySelectorAll(':scope > figure').length));
  if (layout === 'people') peopleGrid(frame, body, problems, where);

  frameFigures(frame, deckDir, problems, where, assets, variants, local);
  frameVariantText(frame, problems, where, variants);
  if (!isDetail) frameApps(frame, deckDir, problems, where, apps);
  textPass(frame, typeset, problems, where);
  // a detail is shown whole: it has no fragment sequence of its own
  if (isDetail) for (const f of frame.querySelectorAll('.fragment')) f.classList.remove('fragment');

  if (layout !== 'title') {
    const foot = doc.createElement('div');
    foot.className = 'foot';
    foot.innerHTML = isDetail
      ? `<span>${esc(el.getAttribute('data-label') || 'Detail')}</span><button class="close" type="button">back to slide ${number}</button>`
      : `<span>${footer}</span>${part ? partsRule(part) : ''}<span class="num">${number}</span>`;
    // a source marked data-foot (a team credit, say) sits in the footer beside the notes button
    const credit = isDetail ? null : frame.querySelector(':scope > .body > p.source[data-foot]');
    if (credit) foot.insertBefore(credit, foot.querySelector('.num'));
    frame.appendChild(foot);
  }
  return frame;
}

// The footer's rule of parts: one segment per main section, as long as its share of the
// slides, each filled up to the slide shown. A theme draws it (house.css hides it).
function partsRule(part) {
  return `<span class="parts" aria-hidden="true">${part.fills.map(([n, done]) => `<i style="--n:${n};--done:${done.toFixed(3)}"></i>`).join('')}</span>`;
}

// linkedom escapes only quotes in attribute values; escape ampersands too, so
// an authored "&amp;lt;" stays literal text rather than becoming "<".
function serialize(el, inner = false) {
  const touched = [];
  for (const e of [el, ...el.querySelectorAll('*')])
    for (const a of [...e.attributes])
      if (a.value.includes('&')) { touched.push([e, a.name, a.value]); e.setAttribute(a.name, a.value.replace(/&/g, '\uE000')); }
  const html = (inner ? el.innerHTML : el.outerHTML).replace(/\uE000/g, '&amp;');
  for (const [e, n, v] of touched) e.setAttribute(n, v);
  return html;
}

function buildSlides(deck, typeset) {
  const problems = [];
  const out = [];
  const assets = new Map();
  out.assets = assets;
  const apps = { code: new Map(), data: new Map() };
  out.apps = apps;
  let counted = 0, extra = 0;
  // the parts of the talk: its main sections, in order, with their slide counts
  const mains = deck.meta.sections.filter(sec => !/^backup$/i.test(sec.title ?? ''));
  const seenIn = new Map();
  deck.slides.forEach((s, i) => {
    const where = s.generated ? 'the Backup divider' : `slides/${s.name}.html`;
    const { section, stray } = parseSlide(s.src);
    if (!section) { problems.push(`${where}: must hold exactly one top-level <section>`); return; }
    if (stray) problems.push(`${where}: text outside the <section> ("${stray.slice(0, 40)}") would be lost`);
    // main slides count 1, 2, …; backup slides are B1, B2, … and the divider carries no number
    const divider = Boolean(s.generated);
    const number = !s.backup ? ++counted : divider ? '' : `B${++extra}`;
    const footer = esc(deck.meta.footer);
    // a slide's part is its section's place among the main ones; backup slides show every part done
    const at = mains.indexOf(s.section);
    if (at >= 0) seenIn.set(at, (seenIn.get(at) || 0) + 1);
    const part = { index: at >= 0 ? at + 1 : 'backup',
      fills: mains.map((sec, k) => [sec.slides.length, at < 0 || k < at ? 1 : k > at ? 0 : seenIn.get(at) / sec.slides.length]) };
    const frame = makeFrame(section, { deckDir: deck.dir, problems, where, footer, number, part, assets, apps, typeset, variants: deck.meta.variants, local: deck.local });
    // the notes are public: a "Sources & notes" overlay built like a detail (so
    // figures, maths and the checker work in it), opened from the footer, and the
    // slide's prose in the report
    const notesSrc = [...section.querySelectorAll(':scope > aside.notes')];
    let notes = null;
    if (notesSrc.some(n => n.textContent.trim() || n.querySelector('img, figure'))) {
      const doc = section.ownerDocument;
      const a = doc.createElement('aside');
      a.setAttribute('data-layout', 'notes');
      a.setAttribute('data-label', 'Sources & notes');
      const scroll = doc.createElement('div');
      scroll.className = 'scroll';
      for (const n of notesSrc) for (const c of [...n.childNodes]) scroll.appendChild(c);
      a.appendChild(scroll);
      notes = makeFrame(a, { deckDir: deck.dir, problems, where: `${where} notes`, footer, number, isDetail: true, assets, typeset, variants: deck.meta.variants, local: deck.local });
      notes.classList.add('notes');
      notes.setAttribute('data-detail', 'notes');
      notes.querySelector(':scope > .foot')?.remove();
      const head = doc.createElement('div');
      head.className = 'notes-head';
      head.innerHTML = `<span class="kicker">Sources &amp; notes · slide ${number}</span><button class="close" type="button" aria-label="Close">×</button>`;
      const nb = notes.querySelector(':scope > .body');
      nb.insertBefore(head, nb.firstChild);
      const foot = frame.querySelector(':scope > .foot');
      if (foot) {
        const b = doc.createElement('button');
        b.className = 'notes-open';
        b.type = 'button';
        b.setAttribute('data-open', 'notes');
        b.textContent = 'Sources & notes';
        foot.insertBefore(b, foot.firstChild);
      }
    }
    const details = [...section.querySelectorAll(':scope > aside.detail')].map((d, k) => {
      const f = makeFrame(d, { deckDir: deck.dir, problems, where: `${where} detail ${k + 1}`, footer, number, isDetail: true, assets, typeset, variants: deck.meta.variants, local: deck.local });
      f.setAttribute('data-detail', String(k));
      return { frame: f, label: d.getAttribute('data-label') || `Detail ${k + 1}` };
    });
    // data-opens="<label>" on any element of the slide (a box in a diagram) opens that detail:
    // a hover shows it as a popout beside the element, a click opens it whole
    for (const d of details) if (d.frame.querySelector('[data-opens]')) problems.push(`${where}: data-opens inside the detail "${d.label}"; only the main slide can open a detail`);
    const opened = new Set();
    for (const el of frame.querySelectorAll('[data-opens]')) {
      const label = el.getAttribute('data-opens');
      if (details.filter(d => d.label === label).length > 1) problems.push(`${where}: two details are labelled "${label}", so data-opens cannot tell them apart`);
      const k = details.findIndex(d => d.label === label);
      if (k < 0) { problems.push(`${where}: data-opens="${label}" names no detail of this slide (labels: ${details.map(d => d.label).join(', ') || 'none'})`); continue; }
      el.setAttribute('data-open', String(k));
      el.removeAttribute('data-opens');
      opened.add(k);
      markOpener(el);
    }
    // a detail nothing on the slide opens gets a chip above the footer
    const unopened = details.map((d, k) => [d, k]).filter(([, k]) => !opened.has(k));
    if (unopened.length) {
      const chips = section.ownerDocument.createElement('div');
      chips.className = 'chips';
      chips.innerHTML = unopened.map(([d, k]) => `<button class="chip" type="button" data-open="${k}">${esc(d.label)}</button>`).join('');
      frame.appendChild(chips);
    }
    const attrs = [...section.attributes]
      .filter(a => !['data-layout', 'data-split', 'data-flip', 'data-stack', 'data-variant-axes', 'class', 'style', 'id'].includes(a.name))
      .map(a => ` ${a.name}="${esc(a.value)}"`).join('') + (s.backup ? ' data-visibility="uncounted"' : '');
    out.push({
      ...s, number,
      sectionAttrs: `id="${esc(s.name)}" data-house-slide="${esc(s.name)}"${attrs}`,
      frame: serialize(frame),
      notes: notes ? serialize(notes.querySelector('.scroll'), true) : '',
      notesFrame: notes ? serialize(notes) : '',
      details: details.map(d => ({ label: d.label, frame: serialize(d.frame) })),
    });
  });
  if (problems.length) throw new BuildError(problems);
  return out;
}

// An SVG group that opens a detail carries a small marker in the top-right corner of its
// first rect, so the box shows it has more behind it before the pointer finds it.
function markOpener(el) {
  if (el.tagName.toLowerCase() !== 'g') return;
  const rect = el.querySelector('rect');
  if (!rect) return;
  const x = Number(rect.getAttribute('x')) || 0, y = Number(rect.getAttribute('y')) || 0;
  const w = Number(rect.getAttribute('width')) || 0;
  const cx = x + w - 26, cy = y + 26;
  const g = el.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'g');
  g.setAttribute('class', 'open-mark');
  g.innerHTML = `<circle cx="${cx}" cy="${cy}" r="15"></circle><path d="M${cx - 7} ${cy} H${cx + 7} M${cx} ${cy - 7} V${cy + 7}"></path>`;
  el.appendChild(g);
}

// ── Output ────────────────────────────────────────────────────────────────

// The drawing media of inline schematics: SVG filters that house.css applies by class
// (.wash, .wash-fine, .glaze, .pen, .pencil), carried once in every deck and report.
// The pencil's region is the whole drawing (user space), so a lone straight line keeps it.
const MEDIA = `<svg class="house-media" width="0" height="0" aria-hidden="true" focusable="false"><defs>
${[['house-wash', 0.006, 110, 3, 4, 4], ['house-wash-fine', 0.012, 36, 1.6, 2, 2.5]].map(([id, freq, scale, blur, erode, rim]) => `<filter id="${id}" x="-30%" y="-30%" width="160%" height="160%" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency="${freq}" numOctaves="4" seed="11" result="n"></feTurbulence>
<feDisplacementMap in="SourceGraphic" in2="n" scale="${scale}" xChannelSelector="R" yChannelSelector="G" result="d"></feDisplacementMap>
<feGaussianBlur in="d" stdDeviation="${blur}" result="soft"></feGaussianBlur>
<feMorphology in="soft" operator="erode" radius="${erode}" result="er"></feMorphology>
<feGaussianBlur in="er" stdDeviation="${rim}" result="erb"></feGaussianBlur>
<feComposite in="soft" in2="erb" operator="out" result="edge"></feComposite>
<feTurbulence type="fractalNoise" baseFrequency="${freq * 2}" numOctaves="3" seed="5" result="pool"></feTurbulence>
<feColorMatrix in="pool" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  2.4 0 0 0 -0.75" result="poolA"></feColorMatrix>
<feComposite in="soft" in2="poolA" operator="in" result="pooled"></feComposite>
<feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed="3" result="g"></feTurbulence>
<feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -0.9 1.25" result="ga"></feColorMatrix>
<feComposite in="soft" in2="ga" operator="in" result="grain"></feComposite>
<feMerge><feMergeNode in="grain"></feMergeNode><feMergeNode in="pooled"></feMergeNode><feMergeNode in="edge"></feMergeNode></feMerge>
</filter>`).join('\n')}
<filter id="house-glaze" x="-8%" y="-8%" width="116%" height="116%" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="3" seed="11" result="n"></feTurbulence>
<feDisplacementMap in="SourceGraphic" in2="n" scale="6" xChannelSelector="R" yChannelSelector="G" result="d"></feDisplacementMap>
<feGaussianBlur in="d" stdDeviation="0.7" result="soft"></feGaussianBlur>
<feMorphology in="soft" operator="erode" radius="1.4" result="er"></feMorphology>
<feGaussianBlur in="er" stdDeviation="1.3" result="erb"></feGaussianBlur>
<feComposite in="soft" in2="erb" operator="out" result="edge"></feComposite>
<feTurbulence type="fractalNoise" baseFrequency="0.7" numOctaves="2" seed="3" result="g"></feTurbulence>
<feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -0.45 1.12" result="ga"></feColorMatrix>
<feComposite in="soft" in2="ga" operator="in" result="grain"></feComposite>
<feMerge><feMergeNode in="grain"></feMergeNode><feMergeNode in="edge"></feMergeNode></feMerge>
</filter>
<filter id="house-pen" x="-5%" y="-5%" width="110%" height="110%">
<feTurbulence type="fractalNoise" baseFrequency="0.02" numOctaves="2" seed="2" result="n"></feTurbulence>
<feDisplacementMap in="SourceGraphic" in2="n" scale="5" xChannelSelector="R" yChannelSelector="G"></feDisplacementMap>
</filter>
<filter id="house-pencil" filterUnits="userSpaceOnUse" x="-5%" y="-5%" width="110%" height="110%" color-interpolation-filters="sRGB">
<feTurbulence type="fractalNoise" baseFrequency="0.03" numOctaves="2" seed="9" result="w"></feTurbulence>
<feDisplacementMap in="SourceGraphic" in2="w" scale="2.2" xChannelSelector="R" yChannelSelector="G" result="d"></feDisplacementMap>
<feTurbulence type="fractalNoise" baseFrequency="0.011" numOctaves="3" seed="17" result="p"></feTurbulence>
<feColorMatrix in="p" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1.3 0.2" result="pa"></feColorMatrix>
<feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="1" seed="3" result="g"></feTurbulence>
<feColorMatrix in="g" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2 1.95" result="ga"></feColorMatrix>
<feComposite in="d" in2="pa" operator="in" result="dp"></feComposite>
<feComposite in="dp" in2="ga" operator="in"></feComposite>
</filter>
</defs></svg>`;

// A theme is a token set (plus any furniture, such as a logo) in themes/<name>.css;
// url(...) references in it are inlined relative to the themes directory.
export function themeNames() {
  return fs.readdirSync(path.join(HOUSE, 'themes')).filter(f => f.endsWith('.css')).map(f => f.slice(0, -4));
}

function themeCss(deck) {
  const name = deck.meta.theme || 'house';
  const file = path.join(HOUSE, 'themes', `${name}.css`);
  if (!fs.existsSync(file)) throw new BuildError([`deck.json: unknown theme "${name}" (one of ${themeNames().join(', ')})`]);
  return read(file).replace(/url\(\s*["']?([^"')]+?)["']?\s*\)/g, (m, ref) => {
    ref = ref.trim();
    if (/^(data:|https?:|#)/.test(ref)) return m;
    const im = loadImage(path.resolve(path.dirname(file), ref));
    return `url("${im.uri()}")`;
  });
}

// The ground figures multiply into, or null when the theme does not blend figures.
function themeGround(css) {
  if (!/--figure-blend:\s*multiply/.test(css)) return null;
  const m = css.match(/--ground:\s*#([0-9a-fA-F]{6})/);
  return m ? [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16)) : null;
}

function deckCss(deck) {
  const extra = deck.meta.css ? path.join(deck.dir, deck.meta.css) : null;
  return extra && fs.existsSync(extra) ? read(extra) : '';
}

// The link preview: chat apps and social sites read these tags when a deck's URL is
// shared, and need the image as an absolute URL. The image is deck.json's "preview"
// (a path in the deck), else the theme's house/themes/<theme>.preview.png, copied
// beside index.html as preview.png.
function previewSource(deck) {
  if (deck.meta.preview) return path.join(deck.dir, deck.meta.preview);
  const p = path.join(HOUSE, 'themes', `${deck.meta.theme || 'house'}.preview.png`);
  return fs.existsSync(p) ? p : null;
}

function openGraph(deck) {
  const url = `${SITE}/${deck.name}/`;
  const tags = [
    ['og:type', 'website'], ['og:url', url],
    ['og:title', deck.meta.title], ['og:description', deck.meta.description || ''],
  ];
  if (previewSource(deck)) tags.push(['og:image', `${url}preview.png`], ['twitter:card', 'summary_large_image']);
  return tags.map(([k, v]) => `<meta ${k.startsWith('og:') ? 'property' : 'name'}="${k}" content="${esc(v)}">`).join('\n');
}

// ── Baked media ───────────────────────────────────────────────────────────

// A browser recomputes a live SVG filter whenever it paints the slide, and WebKit computes
// feTurbulence on the CPU: a schematic with a dozen pencil lines holds Safari for seconds on
// every core. So the build paints each element drawn in a medium once, in headless Chrome at
// twice the slide's resolution, and puts an <image> of it in the element's place; the deck that
// is shown carries no live filter. The image carries its element's opacity, id, data- attributes
// and other classes, and nothing more, so an element that needs more stays live: one that is a
// step or holds one, opens a detail, has an inline style, holds a variant, a link or an id, or is
// filled from a gradient of another slide. A slide is painted again only when its markup, the
// styles or the painter change.
const MEDIA_CLASSES = ['wash', 'wash-fine', 'glaze', 'pen', 'pencil'];
// the elements to paint, in document order (run here on the parsed frame and in the page)
function mediaTargets(root, classes) {
  const medium = e => classes.some(c => e.classList.contains(c));
  const inside = e => { for (let a = e.parentElement; a && a !== root; a = a.parentElement) if (medium(a)) return true; return false; };
  const refs = e => [e, ...e.querySelectorAll('*')].flatMap(n => [...n.attributes]).flatMap(a => [...a.value.matchAll(/url\(\s*["']?#([^"')\s]+)/g)].map(m => m[1]));
  const live = e => e.matches('.fragment, [data-opens], [data-open], [style]') || e.querySelector('.fragment, [data-variant], [data-opens], [data-open], a, [id]')
    || refs(e).some(id => !root.querySelector(`[id="${id}"]`));
  return [...root.querySelectorAll('svg *')].filter(e => medium(e) && !inside(e) && !live(e));
}
const BAKE_CSS = `html.house-bake, html.house-bake body { background: none !important; }
html.house-bake * { visibility: hidden !important; animation: none !important; transition: none !important; }
html.house-bake .fragment, html.house-bake svg g:has(.house-baking), html.house-bake .house-baking { opacity: 1 !important; }
html.house-bake .house-baking, html.house-bake .house-baking *, html.house-bake svg :is(defs, marker, pattern, mask, clipPath, symbol) * { visibility: visible !important; }`;

async function paintMedia(index, todo) {
  const { default: puppeteer } = await import('puppeteer');
  const { default: sharp } = await import('sharp');
  const browser = await puppeteer.launch({ headless: 'shell', args: ['--no-sandbox', '--allow-file-access-from-files', '--font-render-hinting=none'] });
  try {
  const page = await browser.newPage();
  const W = 1920, H = 1080, D = 2;
  await page.setViewport({ width: W, height: H, deviceScaleFactor: D });
  await page.evaluateOnNewDocument(() => { window.HousePosterOnly = true; });
  await page.goto(`file://${path.resolve(index)}`, { waitUntil: 'load', timeout: 120000 });
  await page.evaluate(async () => { await document.fonts.ready; await new Promise(r => Reveal.isReady() ? r() : Reveal.on('ready', r)); });
  await page.addStyleTag({ content: BAKE_CSS });
  const painted = new Map();
  for (const s of todo) {
    const n = await page.evaluate((id, classes, targets) => {
      const sec = document.getElementById(id);
      if (!sec) return 0;   // a hidden slide is not in the page: it stays live
      const at = Reveal.getIndices(sec);
      Reveal.slide(at.h, at.v);
      document.documentElement.classList.add('house-bake');
      const found = new Function(`return ${targets}`)()(sec.querySelector(':scope > .slide'), classes);
      found.forEach((e, i) => e.setAttribute('data-bake', i));
      return found.length;
    }, s.name, MEDIA_CLASSES, mediaTargets.toString());
    const items = [];
    for (let i = 0; i < n; i++) {
      const at = await page.evaluate((i) => {
        const e = document.querySelector(`[data-bake="${i}"]`);
        const opacity = getComputedStyle(e).opacity, m = e.parentNode.getScreenCTM().inverse();
        e.classList.add('house-baking');
        return { opacity, m: [m.a, m.b, m.c, m.d, m.e, m.f] };
      }, i);
      const { data } = await sharp(await page.screenshot({ omitBackground: true })).raw().toBuffer({ resolveWithObject: true });
      await page.evaluate(() => document.querySelector('.house-baking').classList.remove('house-baking'));
      let x0 = W * D, y0 = H * D, x1 = -1, y1 = -1;
      for (let y = 0, k = 3; y < H * D; y++) for (let x = 0; x < W * D; x++, k += 4) if (data[k]) {
        if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      }
      if (x1 < 0) continue;   // paints nothing: left as it is
      const w = x1 - x0 + 1, h = y1 - y0 + 1;
      const buf = await sharp(data, { raw: { width: W * D, height: H * D, channels: 4 } }).extract({ left: x0, top: y0, width: w, height: h })
        .webp({ quality: 92, alphaQuality: 100, smartSubsample: true }).toBuffer();
      items.push({ i, ...at, x: x0 / D, y: y0 / D, w: w / D, h: h / D, pw: w, ph: h, webp: buf.toString('base64') });
    }
    await page.evaluate(() => {
      document.documentElement.classList.remove('house-bake');
      for (const e of document.querySelectorAll('[data-bake]')) e.removeAttribute('data-bake');
    });
    painted.set(s, items);
  }
  return painted;
  } finally { await browser.close(); }
}

// Replace every painted element of `slides` by its image. `write` writes the deck page, live
// filters and all, for the browser to paint from; it is called only when a slide is not cached.
async function bakeMedia(slides, styles, write, ground, web) {
  const dir = path.join(CACHE, 'bake');
  const withMedia = slides.filter(s => s.frame.includes('<svg') && MEDIA_CLASSES.some(c => new RegExp(`class="[^"]*\\b${c}\\b`).test(s.frame)));
  const file = s => path.join(dir, crypto.createHash('sha1').update([paintMedia, mediaTargets, s.frame, MEDIA, BAKE_CSS, ...styles].join('\0')).digest('hex') + '.json');
  const cached = s => { try { return JSON.parse(read(file(s))); } catch { return null; } };   // a painting that is missing or cut short is made again
  const todo = withMedia.filter(s => !cached(s));
  if (todo.length) {
    fs.mkdirSync(dir, { recursive: true });
    for (const [s, items] of await paintMedia(write(), todo)) { const tmp = `${file(s)}.${process.pid}.tmp`; fs.writeFileSync(tmp, JSON.stringify(items)); fs.renameSync(tmp, file(s)); }
  }
  for (const s of withMedia) {
    const doc = parseFragment(s.frame), root = doc.body.firstElementChild;
    const targets = mediaTargets(root, MEDIA_CLASSES), added = new Map();
    for (const it of cached(s)) {
      const e = targets[it.i], img = doc.createElementNS('http://www.w3.org/2000/svg', 'image');
      const cls = [...e.classList].filter(c => !MEDIA_CLASSES.includes(c)).join(' ');
      if (cls) img.setAttribute('class', cls);
      for (const a of [...e.attributes]) if (a.name === 'id' || a.name.startsWith('data-')) img.setAttribute(a.name, a.value);
      if (+it.opacity !== 1) img.setAttribute('opacity', it.opacity);
      const im = { buf: Buffer.from(it.webp, 'base64'), mime: 'image/webp', w: it.pw, h: it.ph };
      const key = addAsset(added, im, false);
      for (const [k, v] of Object.entries({ 'data-asset': key, x: it.x, y: it.y, width: it.w, height: it.h, preserveAspectRatio: 'none', transform: `matrix(${it.m.map(v => +v.toFixed(6)).join(' ')})` })) img.setAttribute(k, v);
      e.replaceWith(img);
    }
    for (const [k, v] of await resolveAssets(added, ground, web)) slides.assets.set(k, v);
    s.frame = serialize(root);
  }
}

function deckHTML(deck, slides, mathCss, theme) {
  const sections = slides.map(s => `<section ${s.sectionAttrs}>
${s.frame}
${s.details.map(d => d.frame).join('\n')}
${s.notesFrame}
</section>`).join('\n');
  return `<!doctype html>
<html lang="en" class="theme-${esc(deck.meta.theme || 'house')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(deck.meta.title)}</title>
${deck.meta.noindex ? '<meta name="robots" content="noindex">\n' : ''}<meta name="description" content="${esc(deck.meta.description || '')}">
${openGraph(deck)}
<style>${fontFaces()}</style>
<style>${read(path.join(NM, 'reveal.js/dist/reveal.css'))}</style>
<style>${read(path.join(HOUSE, 'house.css'))}</style>
<style>${theme}</style>
<style>${mathCss}</style>
${deckCss(deck) ? `<style>${deckCss(deck)}</style>` : ''}
</head>
<body>
${MEDIA}
<div class="reveal"><div class="slides">
${sections}
</div></div>
${assetScript(slides.assets)}
${variantScript(deck.meta.variants)}
<script>${read(path.join(NM, 'reveal.js/dist/reveal.js'))}</script>
<script>${read(path.join(HOUSE, 'runtime.js'))}</script>
${appScripts(slides.apps)}
</body>
</html>
`;
}

function reportHTML(deck, slides, mathCss, theme) {
  const m = deck.meta;
  const toc = m.sections.map((sec, i) => `<li><a href="#part-${i + 1}">${esc(sec.title)}</a> <span class="outline">— ${esc(sec.outline)}</span></li>`).join('');
  let body = '';
  let current = null;
  m.sections.forEach((sec, i) => { sec._id = `part-${i + 1}`; });
  for (const s of slides) {
    if (s.section !== current) {
      current = s.section;
      body += `<h2 class="part" id="${current._id}">${esc(current.title)}</h2><p class="part-outline">${esc(current.outline)}</p>`;
    }
    body += `<article id="${esc(s.name)}">
<div class="viewport">${s.frame}</div>
${s.notes.trim() ? `<div class="prose">${s.notes.replace(/<details(?![^>]*\bopen\b)/g, '<details open')}</div>` : ''}
${s.details.map(d => `<div class="detail-copy"><p class="label">${esc(d.label)}</p><div class="viewport">${d.frame.replace('class="slide detail"', 'class="slide detail open"')}</div></div>`).join('\n')}
</article>`;
  }
  // The written talk shows posters, without loading the clips.
  if (body.includes('<video') || body.includes('<iframe')) {
    const doc = parseFragment(body);
    for (const video of doc.querySelectorAll('video')) {
      const img = doc.createElement('img');
      img.setAttribute('data-asset', video.getAttribute('data-poster'));
      img.setAttribute('alt', 'Video poster');
      video.replaceWith(img);
    }
    for (const iframe of doc.querySelectorAll('iframe')) iframe.remove();
    body = doc.body.innerHTML;
  }
  return `<!doctype html>
<html lang="en" class="theme-${esc(m.theme || 'house')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(m.title)} — report</title>
${m.noindex ? '<meta name="robots" content="noindex">\n' : ''}<style>${fontFaces()}</style>
<style>${read(path.join(HOUSE, 'house.css'))}</style>
<style>${theme}</style>
<style>${mathCss}</style>
${deckCss(deck) ? `<style>${deckCss(deck)}</style>` : ''}
</head>
<body class="report">
<main>
<header class="deck">
<h1>${esc(m.title)}</h1>
<p>${esc(m.author)}${m.venue ? ` · ${esc(m.venue)}` : ''} · ${esc(m.date)}</p>
<nav class="toc"><ol>${toc}</ol></nav>
</header>
${body}
</main>
${assetScript(slides.assets, body)}
<script>
(function () {
  function fit() {
    document.querySelectorAll('.viewport').forEach(function (v) {
      var s = v.clientWidth / 1920;
      v.firstElementChild.style.transform = 'scale(' + s + ')';
    });
  }
  window.addEventListener('resize', fit);
  fit();
  var COPY_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg>';
  var CHECK_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 6L9 17l-5-5"></path></svg>';
  document.querySelectorAll('.prompt-box').forEach(function (box) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'prompt-copy';
    btn.title = 'Copy prompt';
    btn.setAttribute('aria-label', 'Copy prompt');
    btn.innerHTML = COPY_ICON;
    btn.addEventListener('click', function () {
      var text = box.getAttribute('data-copy') || Array.prototype.slice.call(box.children)
        .filter(function (c) { return c !== btn; })
        .map(function (c) { return c.innerText.trim(); })
        .filter(Boolean).join('\\n\\n');
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(function () {});
      btn.classList.add('copied');
      btn.innerHTML = CHECK_ICON;
      clearTimeout(btn._t);
      btn._t = setTimeout(function () { btn.classList.remove('copied'); btn.innerHTML = COPY_ICON; }, 1500);
    });
    box.appendChild(btn);
  });
})();
</script>
</body>
</html>
`;
}

export async function buildDeck(dir, outRoot, { theme: themeOverride, web = false, liveMedia = false, local = false } = {}) {
  const deck = loadDeck(dir);
  deck.local = local;
  if (themeOverride) deck.meta.theme = themeOverride;
  const typeset = await makeTypesetter(deck.meta.macros || {});
  const slides = buildSlides(deck, typeset);
  const theme = themeCss(deck);
  const out = path.join(outRoot, deck.name);
  if (web) fs.rmSync(path.join(out, 'a'), { recursive: true, force: true });
  slides.assets = await resolveAssets(slides.assets, themeGround(theme), web && path.join(out, 'a'));
  if (web) {
    for (const [k, t] of slides.apps.data) fs.writeFileSync(path.join(out, 'a', `${k}.json`), t);
    slides.apps.web = true;
  }
  const mathCss = typeset.css();
  fs.mkdirSync(out, { recursive: true });
  const index = path.join(out, 'index.html');
  const report = path.join(out, 'report.html');
  const write = () => (fs.writeFileSync(index, deckHTML(deck, slides, mathCss, theme)), index);
  if (!liveMedia) await bakeMedia(slides, [read(path.join(HOUSE, 'house.css')), theme, mathCss, deckCss(deck)], write, themeGround(theme), web && path.join(out, 'a'));
  write();
  const preview = previewSource(deck);
  if (preview) fs.copyFileSync(preview, path.join(out, 'preview.png'));
  fs.writeFileSync(report, reportHTML(deck, slides, mathCss, theme));
  for (const f of fs.readdirSync(deck.dir)) {
    if (f.endsWith('.html') && f !== 'index.html' && f !== 'report.html')
      fs.copyFileSync(path.join(deck.dir, f), path.join(out, f));
  }
  return { deck, slides, index, report };
}

export function houseDecks() {
  return fs.readdirSync(REPO)
    .filter(d => fs.existsSync(path.join(REPO, d, 'deck.json')))
    .map(d => path.join(REPO, d));
}

async function main(argv) {
  const args = [...argv];
  let out = path.join(REPO, '_site');
  const oi = args.indexOf('--out');
  if (oi >= 0) { out = path.resolve(args[oi + 1]); args.splice(oi, 2); }
  const all = args.includes('--all');
  const web = args.includes('--web');
  const dirs = all ? houseDecks() : args.filter(a => !a.startsWith('--'));
  if (!all && !dirs.length) { console.error('usage: node house/build.mjs <deck-dir>... | --all [--out DIR] [--web]'); return 2; }
  let failed = 0;
  for (const d of dirs) {
    try {
      const r = await buildDeck(d, out, { web, local: args.includes('--local'), liveMedia: args.includes('--live-media') });
      const kb = f => `${Math.round(fs.statSync(f).size / 1024)} kB`;
      console.log(`${r.deck.name}: ${r.slides.length} slides → ${path.relative(process.cwd(), r.index)} (${kb(r.index)}), report.html (${kb(r.report)})`);
    } catch (e) {
      failed++;
      console.error(`${path.basename(path.resolve(d))}: build failed\n${e instanceof BuildError ? e.message : e.stack}`);
    }
  }
  if (all && !failed) {
    const idx = await buildIndex(out);
    console.log(`index: ${idx.count} talks → ${path.relative(process.cwd(), idx.file)}`);
  }
  return failed ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
  main(process.argv.slice(2)).then(code => process.exit(code));
