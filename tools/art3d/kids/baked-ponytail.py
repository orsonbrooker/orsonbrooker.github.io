"""Ponytail, baked: the shared body and face (kids/baked.py) with her own hair, pulled back smooth into a
high ponytail that hangs to her shoulders.
"""
import os
import runpy

globals().update({k: v for k, v in runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "baked.py")).items() if k.isupper()})

COLOURS = {**COLOURS, "skin": "#c08368", "hair": "#80574a", "hairdark": "#4f362e", "hairlight": "#9a6859", "hairshade": "#69473d"}  # noqa: F821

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
    line=dict(base=65.5, forehead=10.2, slant=0.05, ears=5.5, nape=4.5),
    lag=1,
    pieces=[
        dict(ball=((0, 12.7, 80.6), (2.6, 1.7, 2.6)), tone="team"),  # the tie
        dict(tube=((0, 13.6, 81.2), (0, 17.6, 79.0), 3.0, 3.5)),
        dict(tube=((0, 17.6, 79.0), (0, 19.6, 71.5), 3.5, 3.4), tone="hairlight"),
        dict(tube=((0, 19.6, 71.5), (0, 19.0, 63.0), 3.4, 2.7)),
        dict(tube=((0, 19.0, 63.0), (0, 17.6, 55.5), 2.7, 0.8), tone="hairshade"),
    ],
)
