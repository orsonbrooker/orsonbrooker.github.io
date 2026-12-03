"""Buns, baked: the shared body and face (kids/baked.py) with her own hair, in two big round buns.
"""
import os
import runpy

globals().update({k: v for k, v in runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "baked.py")).items() if k.isupper()})

COLOURS = {**COLOURS, "skin": "#b47a63", "hair": "#54393a", "hairdark": "#342324", "hairlight": "#654446", "hairshade": "#452f30"}  # noqa: F821

# Her hair: smooth and close, parted down the middle and pulled up into two big round buns, one each side of
# the top of her head. (A hat hides the buns.)
HAIR = dict(
    middle=(0, 1.0, 73.0),
    half=(10.3, 12.5, 11.3),
    half_under_cap=(9.9, 12.2, 12.2),
    crown=(0, 0.2, 0.95),
    swirl=0,
    swell=0.3,
    wave=0.4,
    clumps=12,
    halo=(0.5, 1.4),
    part=0,
    line=dict(base=65.5, forehead=10.0, ears=5.5, nape=4.5),
    lag=0,
    pieces=[
        dict(ball=((8.4, 2.4, 85.2), (5.9, 5.9, 5.7)), hat=False),
        dict(ball=((-8.4, 2.4, 85.2), (5.9, 5.9, 5.7)), hat=False),
        dict(ball=((9.6, 0.6, 87.6), (3.4, 3.6, 3.2)), tone="hairlight", hat=False),  # (the light on each bun)
        dict(ball=((-7.0, 0.6, 87.9), (3.4, 3.6, 3.2)), tone="hairlight", hat=False),
        dict(ball=((6.6, 2.4, 81.0), (2.6, 2.6, 1.3)), tone="team", hat=False),  # the ties
        dict(ball=((-6.6, 2.4, 81.0), (2.6, 2.6, 1.3)), tone="team", hat=False),
    ],
)
