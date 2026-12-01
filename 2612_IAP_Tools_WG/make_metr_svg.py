#!/usr/bin/env python3
# /// script
# dependencies = ["pyyaml"]
# ///
"""Generate slides/metr.html (slide 3) from assets/crete-capabilities/benchmark_results_1_1.yaml.

This script is the source of slide 3: edit here, rerun, never hand-edit slides/metr.html.
    uv run 2612_IAP_Tools_WG/make_metr_svg.py

The chart is drawn at full height. On the first click (fragment 0) the METR plot squishes
down to make room for an agent-hours band above a broken axis. Each element carries one class:
  sq-move  translated by --dy so it lands where the squished axis puts it
  sq-scale scaled about the x-axis (error bars, the y-axis, the trend wash)
  sq-fade  faded out (task labels)
deck.css holds the transitions for these classes.
"""
import math
from datetime import datetime
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
YAML_PATH = ROOT / "assets" / "crete-capabilities" / "benchmark_results_1_1.yaml"
OUT_SLIDE = Path(__file__).resolve().parent / "slides" / "metr.html"

results = yaml.safe_load(YAML_PATH.read_text())["results"]

# Plot frame in a 1080 x 720 viewBox (the 60% figure column renders ~0.92 px per unit,
# so 35 is the smallest font size the deck checker accepts here).
W, H = 1080, 720
L, R, T, B = 195, 920, 120, 625
t_start = datetime(2024, 1, 1).timestamp()
t_end = datetime(2026, 10, 1).timestamp()
y_min, y_max = 1.0, 2880.0  # minutes: 1 min to 2 days

# Squish: the plot top moves from T down to SQ_TOP, the x-axis (B) stays put.
SQ_TOP = 310
SQ_B = (B - SQ_TOP) / (B - T)
SQ_A = B * (1 - SQ_B)


def sx(date_str):
    ts = datetime.strptime(str(date_str), "%Y-%m-%d").timestamp()
    return L + (ts - t_start) / (t_end - t_start) * (R - L)


def sy(minutes):
    m = max(minutes, y_min)
    return B - math.log(m / y_min) / math.log(y_max / y_min) * (B - T)


def r1(v):
    return float(f"{v:.1f}")


def move(el, y):
    """Wrap an element so the squish moves it with the point at height y."""
    return f'<g class="sq-move" style="--dy:{SQ_A + SQ_B * y - y:.1f}px">{el}</g>'


def scale(el):
    return f'<g class="sq-scale">{el}</g>'


def fade(el):
    return f'<g class="sq-fade">{el}</g>'


p = []

# Grid and y ticks: the 1 min line sits on the x-axis and stays put.
for val, lbl in [(1, "1 min"), (15, "15 min"), (60, "1 h"), (480, "8 h"), (2880, "2 d")]:
    y = r1(sy(val))
    line = f'<line x1="{L}" y1="{y:.1f}" x2="{R}" y2="{y:.1f}" class="stroke-muted pencil" stroke-width="2" opacity="0.5"></line>'
    text = f'<text x="{L - 16}" y="{y + 12:.1f}" text-anchor="end" font-size="38" class="fill-muted">{lbl}</text>'
    p += [line, text] if val == 1 else [move(line, y), move(text, y)]

# Axes and labels
p.append(scale(f'<line x1="{L}" y1="{T:.1f}" x2="{L}" y2="{B:.1f}" class="stroke-ink pencil" stroke-width="2.4"></line>'))
p.append(f'<line x1="{L}" y1="{B:.1f}" x2="{R}" y2="{B:.1f}" class="stroke-ink pencil" stroke-width="2.4"></line>')
mid = (T + B) / 2
p.append(move(f'<text transform="translate(46 {mid:.1f}) rotate(-90)" text-anchor="middle" font-size="38" class="fill-ink">Human duration (50% success)</text>', mid))
for yr in (2024, 2025, 2026):
    x = sx(f"{yr}-01-01")
    p.append(f'<line x1="{x:.1f}" y1="{B:.1f}" x2="{x:.1f}" y2="{B + 9.9:.1f}" class="stroke-ink" stroke-width="1.8"></line>')
    p.append(f'<text x="{x:.1f}" y="{B + 46:.1f}" text-anchor="middle" font-size="38" class="fill-muted">{yr}</text>')
p.append(f'<text x="{(L + R) / 2:.1f}" y="{B + 88:.1f}" text-anchor="middle" font-size="38" class="fill-muted">Model release date</text>')

# Trend wash, drawn by eye along the points
p.append(scale('<polygon points="215,600.0 805,220.0 805,140.0 215,520.0" class="fill-sky wash" opacity="0.7"></polygon>'))

# METR Time Horizons v1.1 points. Mythos gets its own colour (deck.css: a darker ochre that passes text contrast).
mythos = None
for mid_, e in results.items():
    d = str(e["release_date"])
    p50 = e["metrics"]["p50_horizon_length"]
    est, lo, hi = (float(p50[k]) for k in ("estimate", "ci_low", "ci_high"))
    ts = datetime.strptime(d, "%Y-%m-%d").timestamp()
    if est < y_min or ts < t_start or ts > t_end:
        continue
    x, y = r1(sx(d)), r1(sy(est))
    c = "mythos" if "mythos" in mid_ else "accent"
    p.append(scale(f'<line x1="{x:.1f}" y1="{sy(max(lo, y_min)):.1f}" x2="{x:.1f}" y2="{sy(min(hi, y_max)):.1f}" class="stroke-{c}" stroke-width="2.4" opacity="0.55"></line>'))
    if hi > y_max:
        p.append(move(f'<path d="M {x - 6:.1f} {T + 9.9:.1f} L {x:.1f} {T:.1f} L {x + 6:.1f} {T + 9.9:.1f}" class="fill-none stroke-{c}" stroke-width="2"></path>', T))
    p.append(move(f'<circle cx="{x:.1f}" cy="{y:.1f}" r="8" class="fill-{c}"></circle>', y))
    if c == "mythos":
        mythos = (x, y)

# METR's own reference tasks, read off METR's chart; they fade on the squish.
y4 = r1(sy(240))
p.append(fade(f'<line x1="{L}" y1="{y4:.1f}" x2="{L + 16}" y2="{y4:.1f}" class="stroke-muted" stroke-width="1.5"></line>'))
p.append(fade(f'<text x="{L + 24}" y="{y4 + 12:.1f}" font-size="35" class="fill-muted">Train adversarially robust</text>'))
p.append(fade(f'<text x="{L + 24}" y="{y4 + 56:.1f}" font-size="35" class="fill-muted">image model</text>'))
for mins, lbl in [(48, "Train classifier"), (10, "Find fact on web"), (1.8, "Count words in passage")]:
    y = r1(sy(mins))
    p.append(fade(f'<line x1="{R - 16}" y1="{y:.1f}" x2="{R}" y2="{y:.1f}" class="stroke-muted" stroke-width="1.5"></line>'))
    p.append(fade(f'<text x="{R - 24}" y="{y + 12:.1f}" text-anchor="end" font-size="35" class="fill-muted">{lbl}</text>'))

# Model labels: Claude 3 Opus under the first points (below the wash), Mythos beside its point in its colour.
p.append(move('<text x="226" y="612" font-size="35" class="fill-accent">Claude 3 Opus</text>', 612))
mx, my = mythos[0] - 62.2, mythos[1] - 18
p.append(move(f'<text x="{mx:.1f}" y="{my:.1f}" text-anchor="end" font-size="37" class="fill-mythos">Mythos (saturates)</text>', my))

# Fragment: broken axis, a gap of unknown size, and the agent-hours band (agents x wall time).
def ay(v):
    return 140 - (math.log10(v) - 4) / 2 * 100


f = [
    '<g class="fragment metr-squish" data-fragment-index="0">',
    '<path d="M183 296 L207 284 M183 306 L207 294" class="fill-none stroke-ink" stroke-width="2.4"></path>',
    '<line x1="195" y1="282" x2="195" y2="150" class="stroke-muted" stroke-width="2" stroke-dasharray="6 8"></line>',
    '<path d="M232 270 V170 M222 184 L232 168 L242 184" class="fill-none stroke-muted" stroke-width="2.6"></path>',
    '<text x="256" y="236" font-size="52" class="fill-muted">?</text>',
    '<line x1="195" y1="40" x2="195" y2="140" class="stroke-teal" stroke-width="2.4"></line>',
]
for v, lbl in [(1e4, "10⁴"), (1e6, "10⁶")]:
    y = ay(v)
    f.append(f'<line x1="185" y1="{y:.1f}" x2="195" y2="{y:.1f}" class="stroke-teal" stroke-width="2"></line>')
    f.append(f'<text x="179" y="{y + 12:.1f}" text-anchor="end" font-size="38" class="fill-teal">{lbl}</text>')
f.append('<text x="215" y="142" font-size="36" class="fill-teal">Agent-hours</text>')
for date, agent_hours, lbl in [
    ("2026-07-13", 107.77 * 700, "Hugging Face · 108 h wall time"),   # ~700 participants, upper bound
    ("2026-09-05", 88.0 * 10000, "Navier-Stokes · 88 h wall time"),  # ~10,000 concurrent agents
]:
    x, y = sx(date), ay(agent_hours)
    f.append(f'<path d="M {x:.1f} {y - 9:.1f} L {x + 9:.1f} {y:.1f} L {x:.1f} {y + 9:.1f} L {x - 9:.1f} {y:.1f} Z" class="fill-ground stroke-teal" stroke-width="3"></path>')
    f.append(f'<text x="{x - 18:.1f}" y="{y + 12:.1f}" text-anchor="end" font-size="37" class="fill-teal">{lbl}</text>')
f.append("</g>")

svg_body = "\n      ".join(p + f)

HEAD = '<section data-layout="figure-text" data-split="60">\n  <h2>Capabilities are scaling along several axes at once</h2>\n  <figure>\n    <svg class="metr-chart" viewBox="0 0 1080 720" role="img" aria-label="METR 50%-success human-expert task durations by model release date from 2024 to 2026, which then squishes down. Above a broken axis and a gap of unknown size marked with a question mark, the agent-hours of the Navier-Stokes and Hugging Face multi-agent runs.">'
TAIL = '</svg>\n  </figure>\n  <div class="text">\n    <p class="kicker">Scaling</p>\n    <ul>\n      <li>(synthetic) data</li>\n      <li>training compute</li>\n      <li>test-time compute\n        <ul>\n          <li class="fragment" data-fragment-index="0">multi-agent</li>\n        </ul>\n      </li>\n    </ul>\n  </div>\n  <aside class="notes">\n    <ul class="skim">\n      <li><strong>Why capabilities</strong> Capabilities are scaling very rapidly, along several axes at once, and we need to adapt to that: (synthetic) data, training compute, test-time compute, and multi-agent systems.</li>\n      <li><strong>Task labels</strong> METR\'s own reference tasks and durations, read off METR\'s chart: train adversarially robust image model (4 h), train classifier (~50 min), find fact on web (~10 min), count words in passage (~2 min).</li>\n      <li><strong>Left axis: human time</strong> METR Time Horizons v1.1: the human-expert duration of software, ML and cybersecurity tasks that a single agent completes at 50% reliability (not agent runtime). Doubling time from 2023 onward is 128.7 days (CI 104–158 d), excluding points above 16 hours where the suite saturates. Pencil is the construction, ink the measured points, the wash the trend they suggest.</li>\n      <li><strong>Top band: agent-hours</strong> (redrawn 1 Dec at Cail\'s request; each diamond sits at its agent-hours on the teal axis and its label gives the wall time; on the click the METR plot squishes down and the task labels fade, then this band appears) above a broken axis, with a gap of unknown size and a question mark: nobody knows how long a human expert would take to solve Navier-Stokes or break into Hugging Face, so the two scales are not joined. Both figures are agents × wall time at constant concurrency, not measured: Navier-Stokes ran 88 h with ~10,000 concurrent agents (≈ 880,000 agent-hours); the Hugging Face campaign spans 107.77 h with ~700 participants (≈ 75,000 agent-hours if all ran throughout, so an upper bound). Hugging Face reports ~17,600 recovered actions. Say "roughly a million" and "tens of thousands" aloud rather than the exact products.</li>\n      <li><strong>Takeaway, in Cail\'s words</strong> the most ambitious things will always be the product of swarms, but very quickly, amazing capabilities will become relatively cheap.</li>\n    </ul>\n    <details><summary>Sources</summary>\n      <p>METR Time Horizons v1.1 YAML (downloaded 12 Sep 2026, doubling time from 2023 on: 128.744 d, CI 104.428–158.012 d), <a href="https://metr.org/time-horizons/">metr.org/time-horizons</a>. OpenAI, <a href="https://openai.com/index/navier-stokes-solution/">Navier-Stokes solution</a> (88 h, ~10,000 concurrent agents, 17 h Lean formalization). Hugging Face, <a href="https://huggingface.co/blog/agent-intrusion-technical-timeline">Agent intrusion technical timeline</a>; METR, <a href="https://metr.org/blog/2026-08-26-openai-hugging-face-incident-investigation/">investigation</a>.</p>\n    </details>\n  </aside>\n</section>\n'

OUT_SLIDE.write_text(HEAD + "\n      " + svg_body + "\n    " + TAIL)
print(f"wrote {OUT_SLIDE}")
