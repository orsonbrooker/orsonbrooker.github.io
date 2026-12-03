"""The first baked kid: what makes him him. tools/art3d/bake_kid.py builds, rigs, poses and bakes whoever
its kid=<id> names (this file is kids/<id>.py); a new kid is a copy of this file with its numbers changed.

Plain numbers, in art pixels: he faces -Y, his left is +X, his feet are on z = 0. The joints, the rig,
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

# His head: a kid's. A big round skull (deeper than it is wide, most of it behind his ears) over a face that
# keeps its width down past the cheeks and rounds in to a broad chin (JAW, below).
SKULL = ((0, 0.3, 72.6), (9.3, 11.2, 10.0))  # (middle, half-sizes)
# The face is one smooth curve, not hand-set rows (rows gave it corners that landed differently from each side):
# full width from the temples to the cheeks, rounding in to a broad chin; the front nearly straight, the
# chin a touch back; the back of the jaw rising to the neck.
JAW = dict(top=70.0, chin=58.2, width=9.3, round=3.0, round_back=2.2, chin_round=0.0, chin_from=0.65, front=-10.8, chin_back=0.9, back=11.4, neck=-1.0, rows=18)


def _face_rows(j):
    rows = []
    for k in range(j["rows"] + 1):
        t = 0.995 * k / j["rows"]
        front = j["front"] + j["chin_back"] * t * t
        back = j["neck"] + (j["back"] - j["neck"]) * (1 - t ** j["round_back"]) ** (1 / j["round_back"])  # (round, like the sides: a straight run from ear to chin read as a slanted jaw)
        u = min(1, max(0, (t - j["chin_from"]) / (1 - j["chin_from"])))
        tuck = 1 - j["chin_round"] * u * u * (3 - 2 * u)  # from the cheeks down the jaw draws in a little more, so the cheeks don't stand out square and the chin's bottom is round
        rows.append((j["top"] - t * (j["top"] - j["chin"]), j["width"] * tuck * (1 - t ** j["round"]) ** (1 / j["round"]), (back - front) / 2, (back + front) / 2))
    return rows[::-1] + [(72.0, j["width"], 11.1, 0.3)]


FACE_ROWS = _face_rows(JAW)
FACE_ROWS_OF = _face_rows  # (for a kid with a jaw of their own: FACE_ROWS = FACE_ROWS_OF({**JAW, ...}))


def BUILD(torso, limbs, shoulders=1.0, waist=1.0, hips=1.0, depth=1.0, arms=1.0, legs=1.0, neck=1.0):
    """This body in another build: how wide the shoulders (from the chest up), waist and hips are, how deep the
    chest is, how thick the arms, legs and neck are, each against the shared kid's. The joints don't move."""
    wide = lambda z: shoulders if z >= 45 else waist if z >= 33 else hips
    t = [(z, w * (wide(z) if z < 54 else 1), d * depth, m) for z, w, d, m in torso]
    k = {"neck": neck, "shoulder": arms, "upper_arm": arms, "lower_arm": arms, "shorts_leg": hips, "upper_leg": legs, "lower_leg": legs, "sock": legs}
    scale = lambda v, by: tuple(round(x * by, 2) for x in v) if isinstance(v, tuple) else round(v * by, 2)
    return t, {n: scale(v, k[n]) for n, v in limbs.items()}


def BUMPS(middle, half, rings, clear=None, tones=("hair", "hairlight", "hair", "hairshade"), **more):
    """Round bumps all over a head of hair, for curls: rings down from the top, (how far down in radians, how
    many, how big, how far out against the hair's half-sizes). `clear`: no bump in front of the face below
    this height."""
    import math
    out = []
    for r, (down, count, size, reach) in enumerate(rings):
        for i in range(count):
            a = 2 * math.pi * (i + 0.5 * (r % 2)) / count
            d = (math.sin(down) * math.cos(a), math.sin(down) * math.sin(a), math.cos(down))
            c = tuple(round(m + h * reach * x, 2) for m, h, x in zip(middle, half, d))
            if clear and c[1] < -3 and c[2] - size < clear:
                continue
            out.append(dict(ball=(c, (size, size, size)), tone=tones[(i + r) % len(tones)], **more))
    return out


EAR = ((9.9, 2.6, 67.4), (1.2, 2.0, 2.6))  # his left one; the right is mirrored
NOSE = ((0, -10.7, 65.0), (1.2, 1.6, 1.3))  # a small one, for his profile
FACE = (0, -10.3, 67.6)  # the point between his eyes
# Where his drawn features sit on his head (so they turn with it): eyes halfway up his head and a little apart,
# brows on the brow ridge, the mouth a third of the way from nose to chin. FEATURE_SKULL is the round they lie on.
FEATURE_SKULL = ((0, 0.3, 72.6), (9.5, 11.2, 10.6))
FEATURES = {"eyeL": (3.9, -9.4, 67.6), "eyeR": (-3.9, -9.4, 67.6), "browL": (3.5, -8.5, 71.0), "browR": (-3.5, -8.5, 71.0),
            "nose": (0, -11.5, 64.2), "mouth": (0, -9.8, 61.2), "earL": (10.4, 2.6, 67.4), "earR": (-10.4, 2.6, 67.4)}

# His hair: a big thatch, wider and taller than his head, growing out from a crown high at the back, parted a
# little to his left, with spikes standing up along the top.
HAIR = dict(
    middle=(0, 1.0, 73.4),
    half=(10.5, 12.9, 11.5),  # (the top of his hair: it stands out over the fade at his temples)
    half_under_cap=(9.9, 12.2, 12.2),  # (a cap presses his hair close)
    crown=(0.2, 0.5, 0.84),  # the direction of the crown from the middle of his hair
    swirl=0.55,  # how far the hair turns as it runs out from the crown
    # The hairline of the top: high all round, a little higher over his forehead (slanting down to his left,
    # where the fringe sweeps across).
    line=dict(base=71.5, forehead=8.4, slant=0.04, ears=0, nape=1.5, point=6.5),
    clear_below=81,  # no tuft tips in front of his face below this height: his hair spikes up, it isn't a fringe
    # The fade: his sides and back cropped close, in the shade tone. (a cropped kid's shell and hairline)
    fade=dict(middle=(0, 0.9, 72.0), half=(9.75, 12.2, 11.6), line=dict(base=65.5, forehead=13.0, temples=0.2, ears=6.5, nape=1.5, point=7.0), low=14.5),
    locks=[(1.05, 9), (1.45, 10)],  # rings out from the crown: (how far, how many)
    lock=3.0,  # how thick a lock is at its root: fewer, bigger clumps read cleaner than many thin ones
    clumps=10,  # lines of shade between clumps, round the crown
    halo=(0.35, 1.3),  # the band of light round his crown: from and to, in radians from it
    jitter=0.4,  # how uneven the locks are
    lag=1,  # how far his hair is left behind his head as he moves (0: none; 1: about a pixel)
    reach=0.6,  # how far along the flow a lock runs, in radians
    # The spiky outline: rings of thick tufts down from the top of his head. (how far down, how many, how long)
    tufts=[(0.25, 5, 4.0), (0.6, 10, 4.0), (0.95, 14, 3.8), (1.28, 16, 3.4), (1.55, 16, 2.8)],
    tuft_tones=("hair", "hairlight", "hairshade", "hairlight", "hair", "hairshade", "hair"),  # chunks of light and shade, tuft by tuft
    tuft=(1.9, 0.38),  # how thick at the root, and how much each points straight out (the rest is up)
)
