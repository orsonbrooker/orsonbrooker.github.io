"""Headband, baked: the shared body and face (kids/baked.py) with his own hair, long and wavy to his shoulders,
and the sweatband he always wears.
"""
import os
import runpy

globals().update({k: v for k, v in runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "baked.py")).items() if k.isupper()})

COLOURS = {**COLOURS, "skin": "#cd8d70", "hair": "#7d524b", "hairdark": "#4e332e", "hairlight": "#96625a", "hairshade": "#66433d"}  # noqa: F821

# His own build and face: broad shoulders over a narrow waist; flat brows and a small mouth.
TORSO, LIMBS = BUILD(TORSO, LIMBS, shoulders=1.08, waist=0.94, arms=1.08, legs=1.05)  # noqa: F821
LOOK = dict(brow="flat", mouth="small", ears="covered")

WEARS = {"headband": ("sock", "sock")}  # part of him: white, as he was first drawn
BAND = (73.4, 76.2, 1.0)  # (narrow and low on his forehead, pressed into his hair, which stands out above and below it)

# His hair: a big wavy top parted in the middle, standing out over the band, and long loose waves down the back
# and sides to his shoulders, wider than his head.
HAIR = dict(
    middle=(0, 1.2, 73.0),
    half=(10.6, 12.8, 11.6),
    half_under_cap=(9.9, 12.2, 12.2),
    crown=(0, 0.3, 0.95),
    swirl=0.3,
    clumps=12,
    halo=(0.3, 1.2),
    part=0,
    line=dict(base=64.5, forehead=10.5, ears=7.5, nape=4.0),
    lag=1,
)
_tones = ("hair", "hairshade", "hair", "hairlight", "hair", "hairshade", "hair")
HAIR["pieces"] = (
    # the top, standing out over the band (a hat presses it flat)
    BUMPS((0, 1.2, 74.0), (11.6, 13.2, 12.6), [(0.0, 1, 4.6, 0.72), (0.5, 6, 4.6, 0.8), (0.86, 9, 4.3, 0.9)], tones=("hair", "hairlight", "hair", "hairshade"), flat=True, hat=False)  # noqa: F821
    # down the back in waves: out, in a little, and out again at the ends
    + [dict(tube=((x, 12.4 - abs(x) * 0.42, 70.5), (x * 1.22, 14.2 - abs(x) * 0.5, 63.5), 3.6, 4.0), tone=_tones[i], flat=True) for i, x in enumerate((-10.4, -7.2, -3.6, 0, 3.6, 7.2, 10.4))]
    + [dict(tube=((x * 1.22, 14.2 - abs(x) * 0.5, 63.5), (x * 1.3, 13.6 - abs(x) * 0.5, 56.0 + abs(x) * 0.25), 4.0, 2.4), tone=_tones[(i + 1) % 7], flat=True) for i, x in enumerate((-10.4, -7.2, -3.6, 0, 3.6, 7.2, 10.4))]
    # down each side over his ears, standing out from his cheeks
    + [dict(tube=((s * 10.4, 5.0, 71.0), (s * 13.4, 6.4, 63.5), 3.2, 3.8), tone="hair", flat=True) for s in (-1, 1)]
    + [dict(tube=((s * 13.4, 6.4, 63.5), (s * 13.8, 7.0, 56.8), 3.8, 2.3), tone="hairshade", flat=True) for s in (-1, 1)]
    + [dict(tube=((s * 10.2, 0.6, 71.5), (s * 12.2, 1.6, 62.5), 2.6, 2.4), tone="hairlight", flat=True) for s in (-1, 1)]
    # and a lock in front of each ear
    + [dict(tube=((s * 9.6, -4.4, 72.5), (s * 10.6, -3.6, 64.5), 2.0, 1.3), tone="hair", flat=True) for s in (-1, 1)]
)
