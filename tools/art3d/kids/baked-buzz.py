"""Buzz, baked: Spiky's body and face (kids/baked.py) with his own hair, a close crop.

A kid who differs from the first only above the eyebrows starts from the first kid's numbers and changes
what's his: here the colours and HAIR. What HAIR leaves out he doesn't have (no part, locks or spikes).
"""
import os
import runpy

globals().update({k: v for k, v in runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "baked.py")).items() if k.isupper()})

COLOURS = {**COLOURS, "skin": "#c98f6f", "hair": "#7a5b50", "hairdark": "#4f3a35", "hairlight": "#8d6c5f", "hairshade": "#644a42"}  # noqa: F821

# His hair: cropped close all over, so it's his skull's shape a little bigger, with a high square hairline
# and nothing standing off it.
HAIR = dict(
    middle=(0, 0.9, 72.0),
    half=(9.75, 12.2, 11.6),  # (deep and tall enough to stay outside the back of his head down to the nape)
    crown=(0.2, 0.5, 0.84),
    swell=0,  # (smooth: no clumps)
    wave=0,  # (a straight hairline)
    line=dict(base=66.5, forehead=9.5, ears=6.0, nape=5.5),
    lag=0,  # (too short to move)
)
