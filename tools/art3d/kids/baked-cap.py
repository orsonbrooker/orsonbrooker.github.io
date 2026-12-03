"""Cap, baked: the shared body and face (kids/baked.py) with short hair under the cap he always wears,
backwards.
"""
import os
import runpy

globals().update({k: v for k, v in runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "baked.py")).items() if k.isupper()})

COLOURS = {**COLOURS, "skin": "#e0a183", "hair": "#8c6652", "hairdark": "#573f33", "hairlight": "#a87a62", "hairshade": "#735443"}  # noqa: F821

WEARS = {"backcap": ("sock", "sock")}  # part of him: white, as he was first drawn

# His hair: short, most of it under his cap; a bit of fringe shows in the cap's opening and the rest below its rim.
HAIR = dict(
    middle=(0, 1.0, 73.2),
    half=(10.4, 12.6, 11.3),
    half_under_cap=(9.9, 12.2, 12.2),
    crown=(0.2, 0.5, 0.84),
    swirl=0.55,
    clumps=10,
    halo=(0.35, 1.3),
    line=dict(base=65.0, forehead=10.4, ears=6.5, nape=3.5),
    lag=0,
)
