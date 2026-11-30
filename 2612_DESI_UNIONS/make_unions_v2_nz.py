"""The four tomographic n(z) of the UNIONS v2.0.0 release, with the spread of its 2,000 realisations.

Reads nz/realisations.npz of the release (fiducial n(z) and 2,000 realisations per bin)
when --release is given and writes unions_v2_nz.json (fiducial, 16th and 84th percentiles per bin, mean redshift and its
standard deviation over the realisations); without --release it draws from that json. Each curve is normalised to the
bin's share of the tomographic shear weight, so the four areas are the bins' weight fractions. Writes
images/desi_unions_v2_nz.png.

Run: uv run --with numpy --with matplotlib --with fonttools --with brotli --with scipy python \
       2612_DESI_UNIONS/make_unions_v2_nz.py [--release /project/rrg-kyi/cdaley/unions/data/v2.x/v2.0.0]
"""
from __future__ import annotations

import argparse
import importlib.util
import json
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location('chains_style', HERE.parent / '2610_KP23_Napoli/make_chains.py')
style = importlib.util.module_from_spec(spec)
spec.loader.exec_module(style)
plt = style.plt
COLORS = ['#2E6F95', '#1D6C78', '#9C7414', '#A8403A']


def summarize(release):
    r = np.load(Path(release) / 'nz/realisations.npz')
    z, R, f = r['z'], r['realisations'], r['fiducial']
    mean = lambda n: np.trapezoid(n * z, z, axis=-1) / np.trapezoid(n, z, axis=-1)
    norm = np.trapezoid(f, z, axis=1)
    out = dict(z=z.round(4).tolist(), bins=[])
    for i in range(4):
        Ri = R[:, i] / np.trapezoid(R[:, i], z, axis=1)[:, None] * norm[i] / norm.sum()
        out['bins'].append(dict(fiducial=(f[i] / norm.sum()).tolist(), lo=np.percentile(Ri, 16, 0).tolist(),
                                hi=np.percentile(Ri, 84, 0).tolist(), zmean=round(float(mean(f[i])), 4),
                                zmean_sd=round(float(mean(R[:, i]).std()), 4)))
    (HERE / 'unions_v2_nz.json').write_text(json.dumps(out) + '\n')
    return out


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--release')
    a = p.parse_args()
    d = summarize(a.release) if a.release else json.loads((HERE / 'unions_v2_nz.json').read_text())
    style.setup_font()
    plt.rcParams.update({'font.size': 28, 'axes.labelsize': 32, 'xtick.labelsize': 28, 'ytick.labelsize': 28,
                         'axes.linewidth': 2.4, 'axes.edgecolor': style.MUTED, 'axes.labelcolor': style.INK,
                         'xtick.color': style.MUTED, 'ytick.color': style.MUTED, 'xtick.major.size': 12,
                         'ytick.major.size': 12, 'xtick.major.width': 2.4, 'ytick.major.width': 2.4})
    fig, ax = plt.subplots(figsize=(1640 / 200, 1540 / 200), dpi=200)
    z = np.array(d['z'])
    for i, (b, c) in enumerate(zip(d['bins'], COLORS)):
        ax.fill_between(z, b['lo'], b['hi'], color=c, alpha=.25, lw=0)
        ax.plot(z, b['fiducial'], color=c, lw=3.4)
        k = int(np.argmax(b['fiducial']))
        ax.text(z[k], np.max(b['hi']) + .06, str(i + 1), color=c, ha='center', va='bottom', fontsize=32)
    ax.set_xlim(0, 1.6)
    ax.set_xticks([0, .5, 1., 1.5])
    ax.set_ylim(0, None)
    ax.set_xlabel('$z$')
    ax.set_ylabel('$n(z)$')
    ax.set_yticks([])
    for s in ('top', 'right'):
        ax.spines[s].set_visible(False)
    fig.subplots_adjust(left=.07, right=.96, bottom=.17, top=.92)
    out = HERE.parent / 'images/desi_unions_v2_nz.png'
    fig.savefig(out, dpi=200, transparent=True)
    print('wrote', out, [(b['zmean'], b['zmean_sd']) for b in d['bins']])


if __name__ == '__main__':
    main()
