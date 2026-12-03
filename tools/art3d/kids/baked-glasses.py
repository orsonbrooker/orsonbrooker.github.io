"""Glasses, baked: the shared body and face (kids/baked.py) with his own hair, short and neat with a side
part, and the round glasses he always wears.
"""
import os
import runpy

globals().update({k: v for k, v in runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "baked.py")).items() if k.isupper()})

COLOURS = {**COLOURS, "skin": "#be8068", "hair": "#774d43", "hairdark": "#4a302a", "hairlight": "#8f5c50", "hairshade": "#623f37"}  # noqa: F821

WEARS = {"glasses": ("eye", "eye")}  # part of him: dark frames

# His hair: short and tidy, parted to his left, a little tuft standing up at the front.
HAIR = dict(
    middle=(0, 1.0, 73.2),
    half=(10.6, 12.7, 11.3),
    half_under_cap=(9.9, 12.2, 12.2),
    crown=(0.2, 0.5, 0.84),
    swirl=0.55,
    clumps=10,
    halo=(0.35, 1.3),
    part=3.5,
    line=dict(base=65.5, forehead=10.4, slant=0.07, ears=6.5, nape=3.0),
    locks=[(1.05, 9), (1.5, 10)],
    lock=2.8,
    jitter=0.3,
    lag=1,
    reach=0.6,
    tufts=[(0.35, 4, 2.4), (0.8, 8, 2.2)],
    tuft=(2.8, 0.5),
)
