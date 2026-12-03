"""Headband, baked: the shared body and face (kids/baked.py) with his own hair, long and wavy to his neck,
and the sweatband he always wears.
"""
import os
import runpy

globals().update({k: v for k, v in runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "baked.py")).items() if k.isupper()})

COLOURS = {**COLOURS, "skin": "#cd8d70", "hair": "#7d524b", "hairdark": "#4e332e", "hairlight": "#96625a", "hairshade": "#66433d"}  # noqa: F821

WEARS = {"headband": ("jersey", "jersey")}  # part of him, in his jersey's colour

# His hair: a full wavy top and long loose hair down the back and sides of his neck.
HAIR = dict(
    middle=(0, 1.2, 73.2),
    half=(11.2, 13.0, 11.8),
    half_under_cap=(9.9, 12.2, 12.2),
    crown=(0.2, 0.5, 0.84),
    swirl=0.5,
    clumps=10,
    halo=(0.35, 1.3),
    line=dict(base=64.5, forehead=11.5, slant=0.05, ears=7.5, nape=4.0),
    locks=[(1.05, 9), (1.5, 10)],
    lock=3.0,
    jitter=0.4,
    lag=1,
    reach=0.62,
    tufts=[(0.3, 4, 3.2), (0.72, 8, 3.2), (1.1, 11, 3.0)],
    tuft=(3.0, 0.55),
    pieces=[dict(tube=((x, 12.2 - abs(x) * 0.42, 66.5), (x * 1.08, 12.8 - abs(x) * 0.5, 57.6 + abs(x) * 0.25), 3.3, 1.5), tone=("hair", "hairshade", "hair", "hairdark", "hair", "hairshade", "hair")[i])
            for i, x in enumerate((-10.4, -7.2, -3.6, 0, 3.6, 7.2, 10.4))],
)
