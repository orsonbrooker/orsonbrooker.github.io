"""The first baked kid: what makes him him. tools/art3d/bake_kid.py builds, rigs, poses and bakes whoever
its kid=<id> names (this file is kids/<id>.py); a new kid is a copy of this file with its numbers changed.

Plain numbers only, in art pixels: he faces -Y, his left is +X, his feet are on z = 0. The joints, the rig,
the moves, his hands and shoes, the cap and the ball are the same for every kid and stay in bake_kid.py.
"""

SIZE = 0.94  # the whole kid, against the numbers he's built from: he stands as tall as Orson's sprite on the court

# His colours as drawn (sampled from his reference). In the game the skin, hair, jersey, team, shorts and shoes
# are recoloured; the four hair tones are one hair colour's shades.
COLOURS = {
    "skin": "#e8ad8a", "hair": "#af8958", "hairdark": "#734c35", "hairlight": "#cfa466", "hairshade": "#946a44",
    "jersey": "#d6e3e4", "team": "#48839b", "shorts": "#48839b", "shoes": "#3b3d4a",
    "sock": "#f0f0ea", "eye": "#4a2f26", "sole": "#ece6dc", "mouth": "#8a4a3c",
}

# His body, hips to neck, as stacked ovals: (height, half-width, half-depth, middle front to back).
TORSO = [(24.5, 6.6, 5.0, 0.3), (27, 9.8, 6.6, 0.3), (30, 10.3, 6.9, 0.3), (33, 9.9, 6.7, 0.2), (34.5, 10.0, 6.6, 0.1), (37, 9.2, 6.1, 0), (41, 9.3, 6.1, 0),
         (45, 10.0, 6.3, 0), (49, 10.6, 6.3, 0), (52, 10.3, 5.9, 0), (54.3, 7.6, 4.9, 0), (56, 3.8, 3.4, 0)]
NECKLINE = (5.4, 3.9)  # the singlet's front neckline: half its width at the shoulders, and how far it dips
# How thick his limbs are: the radius at each end (top, bottom).
LIMBS = {"neck": 3.0, "shoulder": (3.5, 3.4, 3.5), "upper_arm": (3.0, 2.7), "lower_arm": (2.7, 2.3),
         "shorts_leg": (5.5, 5.1), "upper_leg": (4.0, 3.3), "lower_leg": (3.3, 2.6), "sock": (3.1, 3.0)}

# His head: a kid's. A big round skull (deeper than it is wide, most of it behind his ears) over a face with
# flat sides straight down from the temples to his mouth, then a strong jaw angling in to a small square chin.
SKULL = ((0, 0.3, 72.6), (8.7, 11.2, 10.0))  # (middle, half-sizes)
FACE_ROWS = [(58.4, 4.8, 3.4, -6.6), (59.3, 6.2, 4.9, -5.3), (60.4, 7.5, 6.4, -4.0), (61.8, 8.3, 8.1, -2.5), (63.4, 8.6, 9.6, -1.1), (65.4, 8.7, 10.5, -0.3), (68.0, 8.7, 11.0, 0.3), (72.0, 8.7, 11.1, 0.3)]
EAR = ((9.5, 2.6, 66.2), (1.9, 2.6, 3.4))  # his left one; the right is mirrored
NOSE = ((0, -10.7, 65.0), (1.2, 1.6, 1.3))  # a small one, for his profile
FACE = (0, -10.3, 67.6)  # the point between his eyes
# Where his drawn features sit on his head (so they turn with it): eyes halfway up his head and a little apart,
# brows on the brow ridge, the mouth a third of the way from nose to chin. FEATURE_SKULL is the round they lie on.
FEATURE_SKULL = ((0, 0.3, 72.6), (8.9, 11.2, 10.6))
FEATURES = {"eyeL": (3.9, -9.4, 67.6), "eyeR": (-3.9, -9.4, 67.6), "browL": (3.5, -8.5, 71.0), "browR": (-3.5, -8.5, 71.0),
            "nose": (0, -11.5, 64.2), "mouth": (0, -9.8, 61.2), "earL": (10.9, 2.6, 66.4), "earR": (-10.9, 2.6, 66.4)}

# His hair: a big thatch, wider and taller than his head, growing out from a crown high at the back, parted a
# little to his left, with spikes standing up along the top.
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
    locks=[(0.15, 5), (0.5, 9), (0.88, 12), (1.26, 14), (1.64, 14), (2.0, 11)],  # rings out from the crown: (how far, how many)
    lag=1,  # how far his hair is left behind his head as he moves (0: none; 1: about a pixel)
    reach=0.66,  # how far along the flow a lock runs, in radians (about 6 art pixels)
    # The spikes along the top of his head: thin, pointed, each a different length. (across, front to back, how long)
    spikes=[(-0.78, -0.05, 3.6), (-0.55, -0.3, 5.0), (-0.3, 0.1, 4.2), (-0.05, -0.28, 5.6), (0.18, 0.12, 3.8), (0.42, -0.22, 4.8), (0.66, 0.05, 3.4),
            (-0.45, 0.5, 4.4), (0.0, 0.55, 5.0), (0.4, 0.5, 3.8), (-0.2, 0.82, 3.6), (0.25, 0.8, 3.2)],
)
