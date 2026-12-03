"""Mullet, baked: the shared body and face (kids/baked.py) with his own hair, short and spiky on top and
long at the back.
"""
import os
import runpy

globals().update({k: v for k, v in runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "baked.py")).items() if k.isupper()})

COLOURS = {**COLOURS, "skin": "#dfa083", "hair": "#94694f", "hairdark": "#5c4131", "hairlight": "#b27e5f", "hairshade": "#795641"}  # noqa: F821

# His hair: a spiky top, short at the sides, and long hair down the back of his neck to his shoulders.
HAIR = dict(
    middle=(0, 1.0, 73.3),
    half=(10.5, 12.8, 11.4),
    half_under_cap=(9.9, 12.2, 12.2),
    crown=(0.2, 0.5, 0.84),
    swirl=0.55,
    clumps=10,
    halo=(0.35, 1.3),
    line=dict(base=66.0, forehead=11.0, slant=0.04, ears=6.5, nape=5.5),
    clear_below=80,
    locks=[(1.05, 9), (1.45, 10)],
    lock=3.0,
    jitter=0.4,
    lag=1,
    reach=0.6,
    tufts=[(0.25, 5, 3.6), (0.6, 10, 3.6), (0.95, 14, 3.2), (1.28, 16, 2.6)],
    tuft_tones=("hair", "hairlight", "hairshade", "hairlight", "hair", "hairshade", "hair"),
    tuft=(1.9, 0.38),
    pieces=[dict(tube=((x, 12.0 - abs(x) * 0.3, 66.0), (x * 1.25, 13.4 - abs(x) * 0.35, 56.0 + abs(x) * 0.5), 3.0, 1.2), tone=("hairshade", "hair", "hairdark", "hair", "hairshade")[i])
            for i, x in enumerate((-6.4, -3.2, 0, 3.2, 6.4))],
)
