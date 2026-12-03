"""Ponytail, baked: the shared body and face (kids/baked.py) with her own hair, pulled back smooth into a
high ponytail that hangs to her shoulders.
"""
import os
import runpy

globals().update({k: v for k, v in runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "baked.py")).items() if k.isupper()})

COLOURS = {**COLOURS, "skin": "#c08368", "hair": "#80574a", "hairdark": "#4f362e", "hairlight": "#9a6859", "hairshade": "#69473d"}  # noqa: F821

# Her own build and face: narrower shoulders and waist, slim arms, a finer chin; lashes, fine brows, a small mouth.
TORSO, LIMBS = BUILD(TORSO, LIMBS, shoulders=0.87, waist=0.84, hips=0.97, depth=0.93, arms=0.78, legs=0.88, neck=0.85)  # noqa: F821
FACE_ROWS = FACE_ROWS_OF({**JAW, "width": 9.0, "chin_round": 0.3, "chin": 58.6})  # noqa: F821
LOOK = dict(lashes=True, brow="thin", mouth="small")

# Her hair: smooth and close, all of it running back to a tie high on the back of her head; from the tie a
# long tail, thick at the top and thinning to a point.
HAIR = dict(
    middle=(0, 1.0, 73.0),
    half=(10.3, 12.5, 11.4),
    half_under_cap=(9.9, 12.2, 12.2),
    crown=(0, 0.78, 0.62),  # (the tie: her hair runs to it from all round)
    swirl=0,
    swell=0.3,
    wave=0.5,
    clumps=14,
    halo=(0.9, 2.0),
    line=dict(base=65.5, forehead=8.6, slant=0.3, ears=5.5, nape=4.5),  # (the fringe sweeps low across to her left)
    lag=1,
    pieces=[
        dict(ball=((0, 13.2, 79.4), (2.8, 1.7, 2.8)), tone="team"),  # the tie
        dict(tube=((0, 14.2, 79.2), (0, 18.4, 77.6), 3.2, 4.6), flat=True),
        dict(tube=((0, 18.4, 77.6), (0, 20.6, 70.5), 4.6, 4.6), tone="hairlight", flat=True),
        dict(tube=((0, 20.6, 70.5), (0, 20.2, 61.0), 4.6, 3.8), flat=True),
        dict(tube=((0, 20.2, 61.0), (0, 18.4, 52.0), 3.8, 1.0), tone="hairshade", flat=True),
    ],
)
