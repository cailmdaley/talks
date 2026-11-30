"""UNIONS v2 3x2pt forecast with DESI DR1 lenses in place of SPHEREx LSx, in the (Omega_m, S8) plane.

Reads the nested-sampling posteriors (slim npz: derived parameters and weights per chain) of noiseless chains run on fir
(~/scratch/ufc there, code in the felt fiber unions-3x2pt-forecast). Every chain has the ICE slide's settings: the four
source bins carry the whole v2 shear weight (densities times 1/0.54), and the prior on each source bin's mean redshift
is the release's n(z) uncertainty. Drawn relative to the input cosmology:
  v092f100_first_LL_dzrel_s1     v2 cosmic shear alone
  v092f100_first_3x2_dzrel_s1    3x2pt with the five SPHEREx LSx lens bins (4,068 deg2)
  desi100_first_3x2_dzrel_s1     3x2pt with the six DESI DR1 BGS and LRG bins where DR1 covers UNIONS today
  desiU100_first_3x2_dzrel_s1    the same lens bins over the whole UNIONS footprint, standing in for the full DESI survey
Writes images/desi_unions_forecast_<k>.png (build frames: shear and LSx; + DESI DR1; + DESI over the whole footprint)
and unions_desi_forecast.json (mean and sigma of S8, Omega_m and sigma8, the figure of merit 1/sqrt(det C) of
(Omega_m, S8), and the wall time, for every chain in the file).

Run: uv run --with "getdist @ git+https://github.com/benabed/getdist.git@113cd22a9a0d013b6f72fe734be81f260f3d3be5" \
       --with fonttools --with brotli --with scipy python \
       2612_DESI_UNIONS/make_unions_desi_forecast.py --src ~/scratch/ufc/slim_desi.npz
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / '2611_ICE_Barcelona'))
import make_dr1_forecast as dr1  # noqa: E402
from contour_style import D, posteriors, save  # noqa: E402

TRUTH = dict(Omega_m=0.3190, S8=0.8387)
LAYERS = [('v092f100_first_LL_dzrel_s1', 'v2 shear', '#3D5BA0', True),
          ('v092f100_first_3x2_dzrel_s1', '3×2pt, LSx', '#A8403A', True),
          ('desi100_first_3x2_dzrel_s1', '3×2pt, DESI DR1', '#2E8B57', False),
          ('desiU100_first_3x2_dzrel_s1', '3×2pt, DESI full', '#6E3A8A', False)]
FRAMES = [2, 3, 4]


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--src', required=True)
    z = np.load(p.parse_args().src)
    chains = [dr1.chain(z, name, label, color, fill) for name, label, color, fill in LAYERS]
    for k, n in enumerate(FRAMES):
        fig = posteriors(chains[:n], D, center=TRUTH, value=False, rows=len(LAYERS),
                         lims={'Omega_m': (-.16, .22), 'S8': (-.09, .09)},
                         ticks={'Omega_m': [-.1, 0, .1, .2], 'S8': [-.05, 0, .05]})
        save(fig, f'desi_unions_forecast_{k}.png')
    names = sorted({k.split('|')[0] for k in z.files})
    (HERE / 'unions_desi_forecast.json').write_text(
        json.dumps({n: {**dr1.stats(z, n), 'wall_s': round(float(z[n + '|wall']))} for n in names}, indent=1) + '\n')


if __name__ == '__main__':
    main()
