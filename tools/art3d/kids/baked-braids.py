"""Braids, baked: the shared body and face (kids/baked.py) with his own hair, braided in rows from his
forehead to the back of his neck.
"""
import os
import runpy

globals().update({k: v for k, v in runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "baked.py")).items() if k.isupper()})

COLOURS = {**COLOURS, "skin": "#b97f67", "hair": "#56403c", "hairdark": "#352825", "hairlight": "#674d48", "hairshade": "#473431"}  # noqa: F821

# His hair: close rows of braids running straight back from his forehead (the lines of shade between them),
# gathered in a tie at the back of his neck, their short ends hanging below it.
HAIR = dict(
    middle=(0, 0.9, 72.2),
    half=(9.9, 12.4, 11.7),
    crown=(0, -0.8, 0.6),  # (the rows start at his forehead)
    swirl=0,
    swell=0,
    wave=0,
    clumps=9,
    halo=(0.6, 2.2),
    line=dict(base=66.0, forehead=9.8, ears=6.0, nape=4.5),
    lag=0,
    pieces=[dict(ball=((0, 12.3, 63.6), (3.6, 1.5, 1.3)), tone="team")]
    + [dict(tube=((x, 12.0, 63.0), (x * 1.5, 13.2, 56.8), 1.5, 1.0), tone=("hair", "hairshade", "hair", "hairshade")[i]) for i, x in enumerate((-3.0, -1.0, 1.0, 3.0))],
)
