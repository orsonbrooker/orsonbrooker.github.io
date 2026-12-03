"""Mullet, baked: the shared body and face (kids/baked.py) with his own hair, short and spiky on top and
long at the back.
"""
import os
import runpy

globals().update({k: v for k, v in runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "baked.py")).items() if k.isupper()})

COLOURS = {**COLOURS, "skin": "#dfa083", "hair": "#94694f", "hairdark": "#5c4131", "hairlight": "#b27e5f", "hairshade": "#795641"}  # noqa: F821

# His own build and face: lanky, a long narrow jaw, small eyes and a wide grin.
TORSO, LIMBS = BUILD(TORSO, LIMBS, shoulders=0.93, waist=0.88, hips=0.92, depth=0.92, arms=0.84, legs=0.85, neck=0.92)  # noqa: F821
FACE_ROWS = FACE_ROWS_OF({**JAW, "width": 9.0, "chin": 57.5, "chin_round": 0.22})  # noqa: F821
LOOK = dict(eye="small", mouth="wide")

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
    tufts=[(0.25, 5, 2.6), (0.6, 9, 2.6), (0.95, 12, 2.4), (1.28, 14, 2.2)],
    tuft_tones=("hair", "hairlight", "hairshade", "hairlight", "hair", "hairshade", "hair"),
    tuft=(2.6, 0.5),
    pieces=[dict(tube=((x, 12.0 - abs(x) * 0.3, 66.0), (x * 1.3, 13.6 - abs(x) * 0.35, 55.0 + abs(x) * 0.45), 3.2, 1.4), tone=("hairshade", "hair", "hairshade", "hair", "hairshade")[i], flat=True)
            for i, x in enumerate((-8.0, -4.0, 0, 4.0, 8.0))],
)
