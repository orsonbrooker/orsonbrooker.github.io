"""Curly, baked: Spiky's body and face (kids/baked.py) with his own hair, a full round mop of curls.
"""
import os
import runpy

globals().update({k: v for k, v in runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "baked.py")).items() if k.isupper()})

COLOURS = {**COLOURS, "skin": "#c2876d", "hair": "#7a4f41", "hairdark": "#4c3128", "hairlight": "#925f4e", "hairshade": "#644135"}  # noqa: F821

# His own build and face: slight, a narrower chin, freckles.
TORSO, LIMBS = BUILD(TORSO, LIMBS, shoulders=0.92, waist=0.92, hips=0.94, depth=0.95, arms=0.88, legs=0.9, neck=0.92)  # noqa: F821
FACE_ROWS = FACE_ROWS_OF({**JAW, "chin_round": 0.2})  # noqa: F821
LOOK = dict(freckles=True)
HAIR = dict(
    middle=(0, 1.3, 73.6),
    half=(11.8, 13.0, 12.0),
    half_under_cap=(10.0, 12.4, 12.4),  # (a cap presses his hair close)
    crown=(0.2, 0.5, 0.84),  # the direction of the crown from the middle of his hair
    swirl=0.55,  # how far the hair turns as it runs out from the crown
    swell=0,
    clumps=10,
    halo=(0.35, 1.3),
    # The hairline: how high it is at the sides and back, how much higher over his forehead, how much higher
    # over his ears, how far down his nape.
    line=dict(base=65.0, forehead=10.6, ears=8.0, nape=3.0),
    lag=1,  # how far his hair is left behind his head as he moves (0: none; 1: about a pixel)
)
# The curls: round bumps all over, so the outline is soft and lumpy from every side. (A hat hides them.)
HAIR["pieces"] = BUMPS(HAIR["middle"], HAIR["half"], [(0.0, 1, 4.0, 0.9), (0.6, 6, 4.0, 0.95), (1.1, 9, 3.9, 0.97), (1.55, 11, 3.6, 0.95), (1.95, 10, 3.1, 0.9)], clear=76.0, hat=False)  # noqa: F821
