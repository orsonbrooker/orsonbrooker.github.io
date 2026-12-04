"""Wavy (the body players have as `headband`), baked: the shared body and face (kids/baked.py) with his own hair, long and
wavy to his shoulders. He was first drawn in a sweatband; that's gear now, which he can put on like anyone.
"""
import math
import os
import runpy

globals().update({k: v for k, v in runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "baked.py")).items() if k.isupper()})

COLOURS = {**COLOURS, "skin": "#cd8d70", "hair": "#7a5040", "hairdark": "#4f3030", "hairlight": "#99694b", "hairshade": "#623c34"}  # noqa: F821

# His own build and face: broad shoulders over a narrow waist; flat brows and a small mouth.
TORSO, LIMBS = BUILD(TORSO, LIMBS, shoulders=1.08, waist=0.94, arms=1.08, legs=1.05)  # noqa: F821
LOOK = dict(brow="flat", mouth="small", ears="covered")

# His hair: brown, parted in the middle and smooth over the top (not a tall dome),
# then long loose waves down the back and sides to his shoulders, wider than his head. (sampled from his drawing)
HAIR = dict(
    middle=(0, 1.2, 73.0),
    half=(10.8, 12.9, 10.9),
    half_under_cap=(9.9, 12.2, 12.2),
    crown=(0, 0.2, 0.97),
    swirl=0.25,
    clumps=9,
    row=0.1,
    halo=(0.35, 1.15),
    part=0,
    line=dict(base=64.5, forehead=10.5, ears=7.5, nape=4.0),
    lag=1,
)


def _waves():
    """The long hair as strands hung round his head from in front of one ear, round the back, to the other: each
    a run of short tubes that swings out, in and out again on its way down (every strand a beat off its
    neighbour, so the outline is waves and not a curtain), fattest half-way and flicking out at its ends, which
    stop at different heights. One tone for nearly all of it, as he's drawn: a strand in shade here and there,
    the light is on his crown."""
    out = []
    n = 13
    for k in range(n):
        a = math.radians(-14 + 208 * k / (n - 1))  # round his head: 0 his left side, 90 the back, 180 his right
        side = abs(math.cos(a))  # 1 at his sides, 0 at the back
        long = 55.6 + 3.0 * ((k * 5) % 3) / 2 + 1.0 * side  # where this strand ends
        zs = [71.5, 67.6, 63.8, 60.0, long]
        at = []
        for j, z in enumerate(zs):
            swing = (1.0 if (j + k) % 2 else -1.0) * (0.0 if j == 0 else 1.6)  # round his head, one way then the other
            far = (1.0, 1.07, 1.11, 1.13, 1.22)[j] + (0.04 if (j + k) % 2 else -0.02)  # and out from it
            ang = a + swing / 13.0
            at.append((round(10.3 * far * math.cos(ang), 2), round(1.6 + 11.6 * far * math.sin(ang) - 0.6 * side, 2), z))
        radii = (2.7, 3.1, 3.0, 2.6, 1.7)
        tone = "hairshade" if k % 3 == 1 else "hair"
        for j in range(4):
            out.append(dict(tube=(at[j], at[j + 1], radii[j], radii[j + 1]), tone=tone, flat=True))
    return out


HAIR["pieces"] = tuple(
    _waves()
    # a lock in front of each ear
    + [dict(tube=((s * 9.7, -4.2, 72.0), (s * 10.9, -3.4, 64.8), 2.0, 1.2), tone="hair", flat=True) for s in (-1, 1)]
)
