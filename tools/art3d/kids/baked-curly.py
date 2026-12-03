"""Curly, baked: Spiky's body and face (kids/baked.py) with his own hair, a full messy mop.

His hair is a wide round mass with thick tufts all over it, so the outline is an even row of soft points
from every side.
"""
import os
import runpy

globals().update({k: v for k, v in runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "baked.py")).items() if k.isupper()})

COLOURS = {**COLOURS, "skin": "#c2876d", "hair": "#7a4f41", "hairdark": "#4c3128", "hairlight": "#925f4e", "hairshade": "#644135"}  # noqa: F821
HAIR = dict(
    middle=(0, 1.3, 73.4),
    half=(12.2, 13.2, 12.4),
    half_under_cap=(10.0, 12.4, 12.4),  # (a cap presses his hair close)
    crown=(0.2, 0.5, 0.84),  # the direction of the crown from the middle of his hair
    swirl=0.55,  # how far the hair turns as it runs out from the crown
    strands="0210120021022010020120210120012021002102",  # round the crown: 1 a darker strand, 2 a lighter one
    part=3.5,  # the part: this far to his left of the middle
    # The hairline: how high it is at the sides and back, how much higher over his forehead (and how it slants
    # down to his left, where the fringe sweeps across), how much higher over his ears, how far down his nape.
    line=dict(base=64.5, forehead=9.9, slant=0.08, ears=8.5, nape=3.5),
    locks=[(1.05, 9), (1.5, 10), (1.9, 9)],  # rings out from the crown: (how far, how many)
    lock=3.2,  # how thick a lock is at its root: fewer, bigger clumps read cleaner than many thin ones
    clumps=10,  # lines of shade between clumps, round the crown
    halo=(0.35, 1.3),  # the band of light round his crown: from and to, in radians from it
    jitter=0.4,  # how uneven the locks are
    lag=1,  # how far his hair is left behind his head as he moves (0: none; 1: about a pixel)
    reach=0.66,  # how far along the flow a lock runs, in radians (about 6 art pixels)
    # The tufty outline: rings of thick tufts down from the top of his head. (how far down, how many, how long)
    tufts=[(0.3, 4, 4.0), (0.72, 8, 4.2), (1.12, 11, 4.0), (1.5, 12, 3.4)],
    tuft=(3.0, 0.6),  # how thick at the root, and how much each points straight out (the rest is up)
)
