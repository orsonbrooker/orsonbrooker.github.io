"""Buns, baked: the shared body and face (kids/baked.py) with her own hair, in two big round buns.
"""
import os
import runpy

globals().update({k: v for k, v in runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "baked.py")).items() if k.isupper()})

COLOURS = {**COLOURS, "skin": "#b47a63", "hair": "#54393a", "hairdark": "#342324", "hairlight": "#654446", "hairshade": "#452f30"}  # noqa: F821

# Her own build and face: a little narrower in the shoulders and waist, a short round face; lashes, fine brows, rosy cheeks.
TORSO, LIMBS = BUILD(TORSO, LIMBS, shoulders=0.9, waist=0.88, hips=1.0, depth=0.95, arms=0.84, legs=0.95, neck=0.88)  # noqa: F821
FACE_ROWS = FACE_ROWS_OF({**JAW, "chin": 59.2, "round": 2.6})  # noqa: F821
LOOK = dict(lashes=True, brow="thin", blush=True)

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
        dict(ball=((12.0, 3.0, 82.8), (6.9, 6.9, 6.7)), hat=False),
        dict(ball=((-12.0, 3.0, 82.8), (6.9, 6.9, 6.7)), hat=False),
        dict(ball=((13.4, 0.2, 85.8), (4.3, 4.3, 4.1)), tone="hairlight", flat=True, hat=False),  # (the light on each bun)
        dict(ball=((-10.4, 0.2, 86.0), (4.3, 4.3, 4.1)), tone="hairlight", flat=True, hat=False),
        dict(ball=((7.4, 3.0, 79.6), (2.4, 2.6, 1.6)), tone="team", hat=False),  # the ties
        dict(ball=((-7.4, 3.0, 79.6), (2.4, 2.6, 1.6)), tone="team", hat=False),
        # (under a hat her buns sit low, behind her ears, so she's still her)
        dict(ball=((8.8, 9.0, 66.4), (4.0, 4.0, 4.0)), hat="only"),
        dict(ball=((-8.8, 9.0, 66.4), (4.0, 4.0, 4.0)), hat="only"),
        dict(ball=((9.8, 8.2, 67.8), (2.2, 2.3, 2.1)), tone="hairlight", hat="only"),
        dict(ball=((-7.6, 8.2, 67.8), (2.2, 2.3, 2.1)), tone="hairlight", hat="only"),
    ],
)
