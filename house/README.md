# House deck system

Talks are hand-authored HTML on reveal.js, written against one design system and verified by a checker that renders every slide. There is no Markdown layer: one file per slide, a small index, and a build that inlines everything into a single offline HTML file.

```
node house/build.mjs <deck-dir>        # → _site/<deck>/index.html and report.html
node house/local.mjs <deck-dir>        # work on a deck: serve it on http://localhost:8090/<deck>/, rebuild and reload on every change
node house/check.mjs <deck-dir>        # lint + render; screenshots in <deck-dir>/_check/
node house/check.mjs <deck-dir> --steps          # also one screenshot per fragment step
node house/check.mjs <deck-dir> --only a,b       # just these slides
node house/check.mjs <deck-dir> --theme euclid   # try the deck in another theme
node house/check.mjs --all             # every top-level directory holding a deck.json
node house/pdf.mjs <deck-dir> [--steps] [--only a,b] [--out f.pdf]   # backup PDF of the built deck: a page per slide (or per build step)
node house/film.mjs <deck-dir> <slide> [--seconds 36] [--fps 15] [--out f.mp4]   # an MP4 of one slide, for a drawing that moves (needs ffmpeg)
npm test                               # the checker's own tests (demo passes, fixtures fail)
```

First time on a machine: `npm install` at the repo root (reveal, MathJax, fonts, sharp, puppeteer). PDF figures need `pdftocairo` (poppler).

## A deck

```
2610_Napoli_CMBX/
├── deck.json
├── slides/
│   ├── title.html
│   ├── footprint.html
│   └── …
└── images -> ../images        # the shared figure pool; add new figures there
```

`deck.json` is the index: metadata, theme, and the sections in order, each with a one-sentence outline and its slides (file names without `.html`). Every file in `slides/` must be listed; spare slides go in a `Backup` section, which must come last. The build opens it with a divider of its own, the section's title alone (its outline appears in the report's contents) and keeps the divider and every backup slide out of the count: main slides are numbered 1, 2, …, backup slides B1, B2, …, and reveal's progress bar ends at the last main slide (`data-visibility="uncounted"`).

```json
{
  "title": "Euclid × CMB lensing",
  "author": "Cail Daley",
  "venue": "OU-SHE × WLSWG, Napoli",
  "date": "2026-10-13",
  "description": "One line for the talks index.",
  "footer": "Cail Daley · Euclid CMBX · Napoli · October 2026",
  "theme": "euclid",
  "draft": false,
  "macros": { "Ckk": "C_\\ell^{\\kappa\\kappa}" },
  "sections": [
    { "title": "Data", "outline": "RR2 overlaps ACT and SPT lensing over 385 deg².",
      "slides": ["title", "footprint", "nz"] }
  ]
}
```

`theme` is one of the files in `house/themes/` (default `house`). The link preview a chat app or social site shows when the deck's URL is shared takes its title and `description` from `deck.json` and its image from `preview` (a path in the deck, ideally 1200 × 630), else from the theme's `house/themes/<theme>.preview.png`; the build copies the image beside `index.html` as `preview.png`. `macros` are TeX macros for every slide. `css` names an optional deck stylesheet for rare one-offs; classes it defines join the vocabulary the linter accepts. `draft: true` keeps the deck off the talks index but still publishes it at its URL. `noindex: true` adds `<meta name="robots" content="noindex">` to the deck and its report, so search engines that crawl the page leave it out of their index (don't also block it in robots.txt, or crawlers never see the tag). `variants` declares the versions of the data a deck can show, as axes of named options, e.g. `{"shear": {"lensmc": "LensMC", "metacal": "MetaCal"}, "cmb": {"spt": "SPT-3G", "act": "ACT DR6"}}`; see *Variants* below.

A slide file holds exactly one `<section>` with a `data-layout`, a headline, its content, and its notes:

```html
<section data-layout="figure">
  <h2>Mock bandpowers follow the model to $\ell \approx 2000$</h2>
  <figure>
    <img src="images/house_demo_spectrum.pdf" alt="Mock bandpowers against a model spectrum">
    <mark class="box fragment" data-box="63 38 33 46" data-label="small scales"></mark>
    <span class="source">Synthetic spectrum made by house/demo/make_demo_figure.py.</span>
  </figure>
  <aside class="notes">
    <p>The paragraph a reader needs: what is plotted, what to see, why it matters.</p>
  </aside>
</section>
```

The headline is a claim, one line. **The notes are public**: there are no speaker notes. The build turns each slide's `aside.notes` into its *Sources & notes* card, which the audience or the speaker opens from the button at the left of the footer (or `N`), and the report prints them under the slide. Write them for a reader: what is plotted, sources, caveats, the detail that does not fit on the slide; prose, with `<h3>` subheads, lists, links, maths and `<figure>`s as needed. The card scrolls, so length is free. For a card that reads at a skim, open with `<ul class="skim">` (one line per thing on the slide, led by a `<strong>` naming it) and put the depth in `<details><summary>Topic</summary>…</details>` blocks, which the audience opens on click; such a card is set at the fine size, and the report prints every `<details>` open. Subscripts in the card are written as maths (`$A_V$`), since an HTML `<sub>` at the fine size falls below the floor. They are where small explanatory text goes instead of shrinking it onto the slide. Math is TeX between `$…$`, `\(…\)`, `$$…$$` or `\[…\]`, typeset to SVG at build time; a TeX error fails the build and names the slide. An expression must sit in one run of text (no tags inside it); write a literal dollar as `\$`. Put punctuation that follows inline math inside it (`$b_i,$`), or the line may break before it.

**Working on a deck.** `node house/local.mjs <deck-dir>` builds the deck into `_local/` with its localhost pages live, serves it on http://localhost:8090/<deck>/, and rebuilds and reloads the browser whenever a file of the deck or of `house/` changes. A deck whose live pages need a program running lists it in `deck.json`, and the command starts it when its address does not answer:

```json
"local": [{ "url": "http://localhost:5318/", "start": "lightcone-demo studio" }]
```

## The canvas and its budget

Every slide is a fixed 1920×1080 frame. The content box is x 104–1816, y 72–968 (1712 × 896 px); the footer sits below it. With a one-line headline the body box is **1712 × 771 px** (y 197–968). Space is arithmetic: count before you write, and when content does not fit, **split the slide — nothing shrinks**. The checker rejects inline type sizes and anything below 32 px; the footer's one line (the running foot, the notes button, the folio, the choice of variant) may be set smaller by a theme, down to 24 px.

The type scale has five sizes, shared by every theme. Emphasis is weight (`<strong>`) or colour (`.accent`, `.muted`), never another size. Every theme sets prose in EB Garamond; average characters per line (estimated from the type size):

| token | px | used for | line pitch | full 1712 | points 1560 | text column 659 | half 824 | third 544 |
|---|---|---|---|---|---|---|---|---|
| `--t-display` | 104 | title, section divider, big numbers | 108 | 41 | — | 16 | 20 | 13 |
| `--t-head` | 64 | headlines, statements, quotes | 72 | 68 | 61 | 25 | 32 | 21 |
| `--t-body` | 52 | body text, bullets | 70 | 85 | 78 | 33 | 41 | 27 |
| `--t-small` | 40 | captions, table cells, stat labels, nested bullets, the notes card | 54 | 111 | 101 | 42 | 54 | 35 |
| `--t-fine` | 32 | sources, kickers, footer — the floor | 43 | 139 | 127 | 53 | 67 | 44 |

Characters per line are averages for prose in EB Garamond; plan on about 85 % of them, since words wrap whole. Rules of thumb for the 771 px body:

- a one-line bullet costs 93 px (line plus gap), a two-line bullet 163 px: at most **eight one-line bullets**, about four two-line ones;
- a headline that wraps to two lines costs 72 px of body; three lines is an error. In euclid the headline stops 240 px short of the right edge to clear the logo, so it holds about 47 characters;
- a figure caption (`figcaption`) costs 66 px and a `.source` line 56 px off the figure's height; both are one line and must fit the figure's width (a long source belongs in the notes);
- a figure fills its cell at its own aspect ratio: in the `figure` layout a 16:9 plot is 1371 × 771, a 4:3 plot 1028 × 771; each half of `compare` is 824 wide and a `grid` cell 544 (three columns) or 836 (two), so landscape plots there are width-limited. Wide figures want a 2 × 2 grid (`data-cols="2"`).

Above 60 words of on-screen text the checker warns: the audience reads instead of listening.

## Layouts

`data-layout` on the `<section>`; the checker enforces what each may hold at its top level, after the headline.

| layout | holds | for |
|---|---|---|
| `title` | `<h1>`, `p.subtitle`, `p.byline`, `p.affil`, `p.venue`, `p.date`, `div.logos`, `figure.art` | the opening slide; no footer |
| `section` | `<h2>`, one `<p>`, `figure.art` | a divider: section title and its outline |
| `statement` | `<h2>`, up to two `<p>`, `figure.art` | one claim, vertically centred |
| `points` | `<h2>`, lists, `<p>`, `div.eq`, `div.cols`, `<pre>`, `.source`, `figure.art` | a text slide |
| `figure` | `<h2>`, one `<figure>` | one figure filling the body |
| `figure-text` | `<h2>`, one `<figure>`, one `div.text`, optional `p.lede`, optional `p.source` | figure beside labels or key numbers; a top-level `p.lede` is one line across the full width above both columns; `data-split="50|60|70"` is the figure's share (default 60), `data-flip` puts the text left, `data-stack` puts the text across the top and the figure under it at full width (for a wide figure or a row of panels); a top-level `p.source` runs full width under both columns (a team credit, say: `p.source` of `.who` people wraps into rows); with `data-foot` the build moves it into the footer beside the Sources & notes button instead, wrapping around it: the last `span.line` sits beside the button, earlier lines run full width above |
| `compare` | `<h2>`, two `<figure>` | side by side, each with a `figcaption` label |
| `grid` | `<h2>`, three to six `<figure>` | three columns; four make a 2 × 2; `data-cols="2\|3"` sets the columns |
| `number` | `<h2>`, one to three `div.stat` | key numbers: `<div class="stat"><span class="value">385</span><span class="label">deg² …</span></div>` |
| `bleed` | optional `<h2>`, one `<figure>` | a photograph filling the canvas; headline on a band |
| `table` | `<h2>`, one `<table>`, `.source` | `th`/`td`; `td.r` right-aligns, `tr.hl` highlights a row; `table.large` sets a short table at body size with its first column unwrapped; `data-center` on the section centres the table in the body |
| `quote` | one `<blockquote>`, `.source` | a quotation |
| `closing` | `<h2>`, an `<ol>` of takeaways, `p.contact`, `figure.art` | stays on screen for questions |
| `people` | `<h2>`, one to six `div.people`, optional `div.people.memoriam`, optional `div.text`, `.source` | portraits with names, for a team, a project's leads, or several groups side by side; see below |

A `people` slide holds up to 32 portraits, each `<figure><img src="images/collaborators/…" alt="Name"><figcaption>Name</figcaption></figure>`, or `<span class="initials">AB</span>` in place of the image for someone without a photo:

```html
<section data-layout="people">
  <h2>The Euclid CMBX working group</h2>
  <div class="text"> <span class="kicker">…</span> <p>…</p> <ul>…</ul> </div>        <!-- optional -->
  <div class="people" data-label="SWG leads"> <figure>…</figure> … </div>
  <div class="people memoriam" data-label="In memoriam"> <figure>…</figure> </div>   <!-- optional -->
  <p class="source">…</p>                                                            <!-- optional -->
  <aside class="notes">…</aside>
</section>
```

Several groups (a key project each, say) are several `div.people` blocks, up to six, each with its `data-label`; a block may end in one `<p>` of names for people without portraits (one per line with `<br>`). The blocks sit side by side, each after the first behind a thin rule (the memoriam block last, its heading muted), all the same height so their headings line up. The build picks one number of rows for all of them, the one that gives the largest portraits in the space they have: the whole body, or 60 % of its width beside a `div.text` (text left; `data-flip` puts it right), or the full width under it with `data-stack` on the section (text at the top, portraits anchored to the bottom of the body; rows are planned for half the body's height), less a `.source` line under both. Each block takes the columns its people need in that many rows. A column is never planned narrower than 176 px, so that names wrap to at most two lines; when the rows rather than the width limit the portraits, columns widen up to 208 px to give names room. Portraits are capped at 240 px, and once they reach the cap the fewest rows win. Every portrait is the same round crop (`object-fit: cover`, centred a little above the middle, where faces sit), with its name at the fine size, which may wrap to two lines; initials sit in a disc of the same size at the headline size. `data-label` on a block puts a small-caps heading above its portraits, and `data-topic` a muted line under the heading (every block then needs a `data-label`; one line, so keep it as short as the block is wide; a key project's subject, say). Portraits keep their own backgrounds: images in a `people` block are never multiplied into the ground. Example of a grouped slide: `2610_Napoli_CMBX/slides/people.html`.

## Figures

A `<figure>` holds an optional `<figcaption>` (a one-line label above), one visual (an image, video, live page or inline SVG), optional `<mark>` highlights, and an optional `.source` line under it. Caption, image and source stay together, centred in the space the layout gives the figure (top-aligned in `compare` and `grid`, so captions line up).

- **Pre-rendered figures are the normal case.** PNG, JPEG, SVG and PDF work as `<img src="images/…">`; a PDF's first page is rasterised to 3200 px on its long side at build time (cached in `node_modules/.cache/house`). The image takes the largest box of its aspect ratio that fits its cell. The build multiplies figure pixels by the theme's ground colour, so a plot's white background becomes the ground and the plot sits on the paper without a white rectangle, identically on screen, in a PDF and in any browser; a figure whose background is content (a photograph, a map with a cream ground) takes `class="plain"`. SVG images blend in CSS instead.
- **Videos** use `<figure><video src="images/clip.mp4" poster="images/clip.jpg"></video></figure>` (MP4 or WebM).
  The poster is required: its aspect ratio sizes the frame, and the checker and report show it instead of playing the clip.
  Videos restart when their slide becomes current, pause when it is left, and loop unless the video has `data-once`.
  The build includes both assets without multiplying or blending their colours into the ground.
  Run `uv run house/video.py SRC OUT.mp4` to encode a silent H.264 clip and its `OUT.jpg` poster; aim for a few MB per clip.
  Options include `--width`, `--crf`, `--fps`, `--start`, `--duration`, `--speed`, `--poster-at` and `--vf` (extra ffmpeg filters).
- **Live pages** use `<figure><iframe src="https://…" data-poster="images/page.png" title="App name"></iframe></figure>`. On a `bleed` slide the page covers the whole window, whatever its shape, and after a click inside the page the keyboard stays with the deck (the arrow keys go on turning slides; the page keeps the pointer, so it cannot be typed into).
  The required poster sets the frame's aspect ratio and stays behind the page; the page loads when its slide first becomes current and stays loaded after that.
  The report, PDF/print view and checker show only the poster and never load the network page.
  A page served from the presenting machine (`src="http://localhost:…"`) is kept only by a local build (`--local`, which `house/local.mjs` passes); every other build, the published one included, shows its poster alone.
- **Text in figures** must be legible on screen too, and the checker cannot read pixels: make axis labels and legends at least 32 px *as displayed*. A plot shown 1371 px wide from a 12-inch matplotlib figure at 100 dpi is scaled by 1.14, so 22 pt labels are about 35 px. Look at the screenshots.
- **Stacks** build a figure up in steps: further `<img class="fragment">` after the first image in the same `<figure>` are drawn exactly over it, one per step. Every image in a stack has the first one's aspect ratio and no `data-crop`; make them as frames of one plot (same axes, same canvas) so only the new layer changes. Each frame is opaque once multiplied into the ground, so a later one hides the earlier ones. Example: `2610_Napoli_CMBX/slides/footprint.html`.
- **Prisms** turn a stack instead of laying frames over each other: `<figure data-prism>` makes each step rotate the stack about its horizontal axis, like a prism with one frame on each side, so the next frame rolls up from below as the last one turns away and darkens. A later frame with `data-zoom="x y w h"` arrives differently: the view pulls back, the previous frame shrinking into that box of the new one (percent of the image, from its top left; it may reach past the edges) while the new frame settles to rest around it. Use it for a detail that becomes part of a larger whole. For an undistorted move, give the box the image's aspect ratio (`w` = `h`). Only the step between two states moves. At rest a prism is the plain stack, so the report, a PDF export and the checker see the stack, and with `prefers-reduced-motion` the frames crossfade. To change how the last frame arrives, add or drop its `data-zoom`; to change what it shows, swap its image. The motion lives in `runtime.js`. Example: `house/demo/slides/prism.html`.
- **Variants** show one figure in several versions of the data, switched by the audience or the speaker. With `variants` in `deck.json`, a variant is one option per axis joined by `|` in axis order (`lensmc|act`), and the default is the first option of each axis. An `<img>` names its other versions in `data-alt='{"lensmc|act": "images/x__lensmc_act.png", …}'`; its `src` is the default. A listed image that does not exist yet is left out, so that variant shows disabled; one that exists must have the default's aspect ratio. Any element with `data-variant="lensmc|act metacal|act"` is shown only while one of those variants is (captions, a bullet with a number). A slide with either gets one control in its bottom-right corner, a segmented group per axis. The choice is the deck's: picking ACT on one slide shows ACT on every slide that has it, and the default on the rest, whose controls say so. An app takes part through `ctx.variants(keys, apply)`: it lists the variants it has and draws the one `apply(key)` is called with. A slide whose content depends on only some axes names them, `<section data-variant-axes="cmb">` (a galaxy-clustering figure doesn't depend on the shear method); the other axes' segments stay visible but faded and inert, still showing the deck's choice, which they leave alone. An app whose views differ calls `ctx.axes(['cmb'])` for the view on screen, `ctx.axes([])` for one that depends on none, and `ctx.axes(null)` to return to the slide's own. The report and a PDF show the default variant and no control. Draw every variant on the same axes, so a switch moves only the data. Example: `2610_Napoli_CMBX/slides/galaxy-bias.html`, drawn by `make_crosses.py`.
- **Apps** draw a figure live, for a figure that moves or answers the pointer: `<figure data-app="private/x.js" data-app-data="private/x.json">` around an ordinary image or stack. The build inlines the script and the JSON into the deck, each file once. The report gets neither and shows the images, so the images are the fallback: frames of the app's rest states, one per step. The script calls `House.app('x', factory)`, named after its file. `runtime.js` calls `factory(figure, data, ctx)` once the deck is ready, hides the figure's images, and calls the returned `step(k, animate)` whenever the figure's fragments change. `k` is the number of the figure's fragments shown, so the stack's fragments drive the steps. `animate` is true for a single step and false on a jump or in a PDF. `ctx.still()` reports a preference for reduced motion, and the app should then crossfade instead of moving. `ctx.keyboard(false)` hands the keyboard to an overlay the app opens and `ctx.keyboard(true)` returns it to reveal. The optional `leave()` is called when the slide is left. In reveal's print view, which clones each fragment state into its own page, every copy is mounted afresh. The app draws into the figure's frame (`.app-view`, absolutely placed over the images) and must load nothing from the network. Its SVG text is measured by the checker like any other text, at each step. Example: `2610_Napoli_CMBX/slides/dv-vector.html`, whose fallback frames `private/snapshot_dv_vector.cjs` captures from the live figure.
- **Crops**: `<img src="…" data-crop="x y w h">` shows only that region (percent of the image, from its top left), so one tall composite can feed several slides without cropped copies in the pool. Each image file is inlined once per deck however many times it is shown or cropped. There is no scrolling: a figure too tall for a slide is cropped into panels.
- **Highlights** are the one emphasis device for data figures: `<mark class="box fragment" data-box="x y w h">` outlines a region given in percent of the image (from its top left); `data-label="…"` adds a tag above it (`class="below"` puts it under). `<mark class="spot fragment" data-box="…">` dims everything outside the region instead. Add `fade-in-then-out` to a box that should disappear at the next step.
- **Schematics are inline SVG**, for diagrams with no plot behind them. Put the `<svg viewBox="…">` directly in the `<figure>`; it scales like an image. Colour it with theme classes so it recolours with the theme — `fill-ink`, `fill-muted`, `fill-accent`, `fill-teal`, `fill-cobalt`, `fill-ochre`, `fill-rule`, `fill-panel`, `fill-ground`, `fill-none`, and `stroke-…` for each colour — and leave text unstyled (it takes the deck's face and ink). Give `font-size` in viewBox units; the checker measures it on screen against the 32 px floor. `<g class="fragment">` reveals parts in order. Ids must be unique across the whole deck (prefix them with the slide name). A schematic can be drawn in pen and watercolour: five pastel fills for washes (`fill-rose`, `fill-sage`, `fill-sky`, `fill-butter`, `fill-lilac`; light, so never text or a thin line), and four media that every deck carries as SVG filters: `wash` paints a shape as a loose wash with soft, wandering edges (`wash-fine` for shapes under about 150 units across), `glaze` lays it precisely to its outline with pigment gathering at the edge, `pen` gives a line a hand's wobble, and `pencil` draws it as a fine graphite line whose pressure rises and falls along it, broken by the grain of the paper. Pencil takes the stroke's colour (`stroke-ink` for graphite, a theme colour for a coloured pencil) and works on any line, a lone straight one included; it is the underdrawing, for what a drawing is laid out in: axes, frames that group boxes, ties between parts. At 2 to 2.4 units a pencil line reads on a projector and stays lighter than the pen.
- **Art** is a drawing behind a slide's text: `<figure class="art"><img src="images/….png" alt="…"></figure>`, a 1920 × 1080 frame on a transparent ground, laid under the text of a `title`, `section`, `statement`, `points` or `closing` slide. On a title or section slide the text keeps the left 1040 px, so the drawing keeps to the right; elsewhere the text is set as it would be without the drawing, which keeps to the space the text leaves. The checker does not measure art against the text, so look at the slide. A drawing can be several layers, one `<img>` each, stacked in order from the back; a layer that covers only part of the frame is saved as that part and says where it lies with `data-at="x y w h"` (frame pixels), which keeps a stack of layers light to decode and to composite; a layer with `class="wash"` is transparent pigment, multiplied onto the layers under it. Layers may move, slowly and a little: `breathe` is a wash laid lighter that comes to full strength and pales again over 36 s, and `t0` … `t5` beside it set its turn, so a wave passes through a stack of washes; `sweep` turns a layer `--sweep` (default 1.2°) either way about its `transform-origin` every `--sweep-time` (default 14 s), both set by a class in the deck's css. A layer with `class="late"` stays hidden until every fragment on its slide is shown and fades in with the last one; one with `class="early"` fades in with the first. Only the slide on screen moves, and nothing moves in the report, in print or with `prefers-reduced-motion`, where the layers at rest are the drawing. A `sweep` layer with `data-at` takes its `transform-origin` from its own corner: `calc(<frame x>px - var(--x))`. A drawing may carry an inscription, such as the credit of a plate: a `<figcaption>` inside the figure, placed by the deck's css. It is held to the footer's size floor (24 px) and not to the contrast floor, so it can be as small and as light as a signature. Example: `2611_ICE_Barcelona/slides/title.html`, drawn by `make_art.mjs`.
- `<div class="placeholder">figure to come</div>` in place of the image marks a figure not made yet; the checker warns while one remains.

## Components

- `<div class="eq"><span class="kicker">Label</span>$$…$$</div>` — a labelled display equation.
- `<span class="who"><img src="images/collaborators/…" alt="Name">Name</span>` — a person inline: a small round portrait (or `<span class="initials">AB</span>`) and the name, sized by the surrounding text. For crediting people beside the work they lead; a team gets a `people` slide.
- `<div class="cards">` of `<div class="card">` (a `.value`, a `.label`, an optional `.sub`) — two to four key numbers as a row of small panels inside a text block, beside a figure. `<div class="cards rows">` stacks them one per row, value beside label, for values too wide to share a column. `.callout` — one highlighted remark on a panel with an accent rule.
- `.kicker` — small-caps label above a block; in a `.text` column it sits with the block under it. `.source` — attribution in the fine size. `.num` — a key number inline. `.tag` — a pill.
- Hyphens next to a digit (SPT-3G, DR1-KP, KP2-3) are made non-breaking by the build, so names never split across lines.
- `.accent`, `.muted`, `.teal`, `.cobalt` — colour emphasis. `.small`, `.fine` — the two smaller sizes, for secondary lines.
- `<div class="cols">` — two or more equal columns inside a `points` body; a column that is a `<div>` stacks its blocks (a label over its list).
- `<pre><code>` — code in the mono face at the fine size.
- A fragment with `data-set-variant="axis:option"` (an empty `<span class="fragment">` in the slide's text, say) switches the deck's variant when its step is reached, so a keypress flips the slide's control; stepping back or leaving the slide puts the previous choice back.
- Fragments are reveal's: `class="fragment"` on any element, with reveal's variants (`fade-in-then-out`, `semi-fade-out`, …).

## Depth on demand

A detail is a slide outside the linear order: a null test, the per-bin version of a plot. Write it inside the slide's `<section>` as

```html
<aside class="detail" data-label="Per-bin fits" data-layout="grid">
  <h2>Each bin fits on its own</h2>
  <figure>…</figure> …
</aside>
```

with any layout. A detail is shown whole: fragments inside it appear at once. A chip labelled with `data-label` appears above the footer; clicking it (or pressing `D`) opens the detail over the slide, and Escape returns to the same slide and fragment. Any element of the slide can open a detail too: `data-opens="<its data-label>"` on a box in a diagram (an SVG `<g>`, say) gives the box a small + in the corner of its first `<rect>`; hovering it shows the detail as a popout beside it (it lingers briefly so the pointer can cross into it), and a click opens the detail whole. A detail some element opens gets no chip; a label that names no detail, or two details sharing that label, fails the build, and so does `data-opens` inside a detail (only the main slide opens details). The checker renders and measures every detail; the report prints each one after its slide. There are no vertical slides.

A figure walked step by step can carry a card for each step: `<div class="step-card fragment fade-in-then-out" data-box="x y w">` directly in the `<figure>` (beside its image or SVG), with its top-left corner and width in percent of the image and its height set by its content; inside, an `<h3>`, a list, and a `<p>` of `.who` portraits. Place each where it covers nothing its step is about (`fragment fade-out` with `data-fragment-index="0"` for a card on the first view). Cards arrive and leave with the steps; nothing is hovered, and a final step without a card shows the whole figure. Example: `2610_Napoli_CMBX/slides/pipeline.html`.

## The checker

`node house/check.mjs <deck>` measures every fragment state of every slide (a problem seen only before the last step is reported with its step), exits 1 on any error and writes `<deck>/_check/`: one screenshot per slide with all fragments shown (`NN-name.png`), one per detail, `contact.png` (every frame on one sheet, errors outlined red, warnings amber) and `check.txt`. Look at the contact sheet before calling a deck done; a passing check says nothing about whether a figure's own labels are legible.

Errors:

- structure: an unknown layout or a class outside the vocabulary (house.css, the themes, the deck's css); content a layout does not allow, or too many of it; a figure without exactly one image, video, live page, inline SVG or placeholder (a portrait: one image or one `span.initials`, and a name); an id used on two slides; elements the build cannot inline (`<script>`, SVG `<image>`, `url()` in a style); an inline type size or scale; build failures (missing image, TeX error, text outside the `<section>`, a highlight or crop outside its image);
- geometry: text ink or a box outside the content box, anything off the canvas (footer, logos and themed bands may leave the content box but not the canvas); an element clipping its content; the headline overlapping the body, or sibling blocks overlapping anywhere in the body; a caption or source wider than its figure (a portrait's name may take two lines within its column); more than 32 portraits on a `people` slide; a scaled or transformed slide frame; a three-line headline;
- legibility: text set below 32 px, SVG text as displayed included; contrast below 4.5:1 for text against its background, with opacity, and for SVG text against the filled shape under its centre (a `<figcaption>` inside `figure.art` is part of the picture and exempt);
- the page: a script error, a file that fails to load, any network request (the checker uses posters for live pages; the rest of the deck works offline).

Warnings: a two-line headline (not on `statement`); more than 60 words on screen (the notes card is exempt); a `points` slide filling less than 40 % of its body (make it a `statement`, or merge); an image drawn under 240 px tall and under 900 px wide (check its labels, or give it room; portraits and logos are exempt); no notes; a placeholder; inline styles; images without alt text.

## Themes

A theme is a token set in `house/themes/<name>.css` over the same layouts; `deck.json` names it.

- `house` — warm paper (`#F7F0E1`), ink, one cinnabar accent, EB Garamond.
- `house-dark` — the same palette on a dark ground; figures sit on white cards instead of multiplying.
- `aquarelle` — warm paper (`#F6F0E4`), a pen line and watercolour washes over a pencil underdrawing, with the rule that ink is what is measured, wash is what is inferred, and pencil is the construction both are laid in (axes, frames, ties). Each main section of the talk takes a wash in order (butter, sky, rose, lilac, sage), worn by the rule under its headlines and by the footer: in place of reveal's progress bar, a ruled hairline with a tick between sections, each section in its wash and inked as far as the talk has come. Under that rule runs one line in small capitals at 26 px: *Sources & notes* at the left, the choice of variant in the middle, and the deck's `footer` string and the folio at the right (separate the string's parts with em spaces, not dots). The build writes that rule into every footer (`.foot > .parts`) and marks each slide with its section's place (`data-part`); other themes leave it hidden.
- `euclid` — for talks given as a Euclid member, inside the Euclid Consortium frame taken from the official "Euclid Slide Theme" master: Euclid blue `#435AA1`, a blue band down the left edge carrying the footer line, the consortium logo top right (`images/euclid_logo.png`), bold EB Garamond headlines in black, a blue subtitle band on the title slide and a blue band behind section titles. The ground is a pale cool off-white (`#F3F5F8`) that sits with the blue; plots multiply into it.

A theme sets `--face` and `--face-head` (EB Garamond and IBM Plex Mono are inlined in every deck), `--ground`, `--ground-deep`, `--ink`, `--muted`, `--accent`, `--teal`, `--cobalt`, `--ochre`, `--rule`, `--panel`, `--veil`, `--figure-card` and `--figure-blend` (`multiply` makes the build multiply figures into `--ground`, which must then be a six-digit hex; `normal` leaves them as they are) and may add furniture (a logo, a band) with ordinary CSS; `url(…)` paths in a theme are resolved relative to `house/themes/` and inlined. Contrast is checked per deck, so a new theme is tested with `node house/check.mjs house/demo --theme <name>`.

## Output

`_site/<deck>/index.html` is the deck: one self-contained file (fonts, reveal, figures and typeset math inlined), works offline and from `file://`. With `--web` (what the publish workflow uses) figures and app data are instead files under `_site/<deck>/a/`, loaded lazily, with a ≤1600 px copy of each wide figure for small screens; on a small screen (≤1024 px wide or ≤600 px tall) each app mounts, and fetches its data, only when its slide is first shown. The inlined deck is tens of MB and crashes phone browsers; the web deck is about 2 MB plus what the current slides need. Each slide's notes open as its *Sources & notes* card (button bottom left, or `N`); there is no speaker view. For a PDF, `decktape reveal --size 1920x1080 file://$PWD/_site/<deck>/index.html out.pdf`.

**Media are painted at build.** A browser recomputes a live SVG filter each time it paints a slide, and Safari does it on the CPU: one schematic with a dozen pencil lines holds every core for seconds. So the build opens the deck in headless Chrome, paints each element drawn in a medium (`wash`, `wash-fine`, `glaze`, `pen`, `pencil`) once at twice the slide's resolution, and puts an `<image>` of it in the element's place, with the element's opacity, id, `data-` attributes and other classes; the built deck and report carry no live filter on a schematic. The image carries nothing else, so an element that needs more stays live, filter and all: one that is a fragment or holds one, opens a detail (`data-opens`), has an inline `style`, holds a variant, a link or an element with an `id`, or is filled from a gradient defined on another slide. So put the medium on the parts, not around a fragment, and keep `defs` outside the drawn element. Paintings are cached in `node_modules/.cache/house/bake/` by the slide's markup, the styles and the painter's code, so only a changed slide is painted again (about half a second per element); a cache file cut short is painted again. `node house/build.mjs <deck> --live-media` builds with the filters left live, and `node house/test/bake-compare.mjs <live index.html> <baked index.html> <out dir>` renders both and reports how far they differ, for when the painting itself is in doubt.

`_site/<deck>/report.html` is the same slides scaled into a scrolling document, each followed by its notes and details: the written version of the talk, from the same source.

Publishing: pushing to `main` runs `.github/workflows/publish.yml`, which runs `npm test` and `node house/check.mjs --all` (a failing deck stops the deploy), unpacks the frozen Quarto decks, builds every directory holding a `deck.json` into `_site/`, and generates `_site/index.html` via `house/index.mjs` from `talks.json` (external and frozen Quarto talks) plus every non-draft house deck. A deck cannot be both public (`draft: false`) and `noindex: true`. The public URL is `https://cailmdaley.github.io/talks/<deck-dir>/`.
