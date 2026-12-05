"""Turns the passes from bake_kid.py into shaded, outlined pixel art, check sheets and the game's sheet.

Usage: uv run --with pillow --with numpy python3 tools/art3d/bake_toon.py <command> ...
  rigsheet <rig-dir> <out.png> [<rig-dir-4x>]   the four rig-test poses at game size and 4x
  check <moves-dir> <out-dir>                    a check sheet per move: Orson's frames above the kid's
  gifs <moves-dir> <out-dir> [dirs]              each move as a looping GIF, to watch it move
  pack <moves-dir> <out-dir> [id]                sprites.webp, regions.png and sprites.json for the game
  heads <dir> <out.png> [scale] [frame ...]      his head close up in the named frames (default: head-<each direction>
                                                 from a `heads` bake), to work on his face and hair
  beside <reference.png> <heads.png> <out.png>   a reference drawing above a heads sheet, to compare the two

Toon shading is done here, not in Blender: the light pass is cut into four tones per colour region on
the ramps the game uses (players/shades.js, ported below), so recolouring still works. Outlines are a
2D step: one art pixel outside the silhouette and where one body part passes in front of another,
a dark shade of what they go round (docs/art/isometric.md, Outlines).
"""
import json, math, os, sys
import numpy as np
from PIL import Image

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

# ---------------------------------------------------------------- players/shades.js, ported
STEPS, MID, STEP_L, STEP_UP, MIN_STEP_L, MIN_L, MAX_L, MAX_GREY_L = 6, 3, 0.09, 0.06, 0.035, 0.1, 0.94, 0.985
GREY, SHADOW_CHROMA, LIGHT_CHROMA, HUE_SHIFT, COOL, WARM, GOLD = 0.04, 0.15, 0.3, 8, 265, 75, 50
to_linear = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
to_byte = lambda c: round(255 * (12.92 * c if c <= 0.0031308 else 1.055 * c ** (1 / 2.4) - 0.055))


def to_oklch(hexcol):
    r, g, b = (to_linear(int(hexcol[i:i + 2], 16) / 255) for i in (1, 3, 5))
    l = (0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b) ** (1 / 3)
    m = (0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b) ** (1 / 3)
    s = (0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b) ** (1 / 3)
    L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
    A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
    B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
    return L, math.hypot(A, B), (math.degrees(math.atan2(B, A)) + 360) % 360


def oklch_linear(L, C, h):
    A, B = C * math.cos(math.radians(h)), C * math.sin(math.radians(h))
    l, m, s = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3, (L - 0.1055613458 * A - 0.0638541728 * B) ** 3, (L - 0.0894841775 * A - 1.291485548 * B) ** 3
    return (4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
            -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s)


fits = lambda L, C, h: all(-1e-4 <= v <= 1 + 1e-4 for v in oklch_linear(L, C, h))


def from_oklch(L, C, h):
    if not fits(L, C, h):
        lo = 0
        for _ in range(16):
            c = (lo + C) / 2
            if fits(L, c, h):
                lo = c
            else:
                C = c
        C = lo
    return tuple(to_byte(min(1, max(0, v))) for v in oklch_linear(L, C, h))


def turn(h, to, by):
    d = ((to - h + 540) % 360) - 180
    return (h + math.copysign(min(abs(d), by), d) + 360) % 360


def shade_ramp(hexcol):
    """shadeRamp() of players/shades.js: the colour at shade k (0 darkest, 3 the colour itself, 5 lightest).
    Below 0 it carries on darker, for outlines."""
    L, C, h = to_oklch(hexcol)
    up = STEPS - 1 - MID
    down = min(STEP_L, max(MIN_STEP_L, (L - MIN_L) / MID))
    L = max(L, MIN_L + MID * down)
    top = MAX_GREY_L if C < GREY else MAX_L
    rise = min(STEP_UP, max(MIN_STEP_L * 0.75, (top - L) / up))
    L = min(L, top - up * rise)

    def at(k):
        u = max(-1.6, (k - MID) / MID if k < MID else (k - MID) / up)
        Lk = max(0.07, L + (k - MID) * (down if k < MID else rise))
        Ck = C * max(0.4, 1 - (SHADOW_CHROMA if u < 0 else LIGHT_CHROMA) * u * u)
        hk = turn(h, (GOLD if 70 < h < 130 else COOL) if u < 0 else WARM, HUE_SHIFT * min(1.5, abs(u)))
        while Lk > L and not fits(Lk, Ck * 0.85, hk):
            Lk -= 0.005
        return from_oklch(Lk, Ck, hk)

    return at


# ---------------------------------------------------------------- one frame: passes -> art pixels
TONES = [(0.8, 4.0), (0.2, 3.0), (0.01, 2.1), (-1, 1.3)]  # light above this -> this shade of the ramp
OUTLINE_LIT, OUTLINE_SHADE = -1.3, -1.9  # outline shades: softer on the lit side, darker in shadow
LOCK_EDGE = 1.6  # art pixels one lock of hair stands in front of the hair behind it, to get a darker edge
EDGE_PARTS, EDGE_ANY = 3.0, 7.0  # art pixels of depth between neighbours that make a line: between two body parts, within one


SHADE_SHIFT = {}
# Hair is painted, as pixel art is: each strand or lock has its own tone, and the light only nudges it (tone, how much the light moves it).
HAIR_TONES = {"hairdark": (3.0, 0.2), "hairshade": (3.0, 0.2), "hair": (3.0, 0.25), "hairlight": (3.0, 0.3)}  # (each has its own colour, taken from his drawing)  # materials painted a tone darker than their region (hair clumps)

# The face is drawn a feature at a time, each where its point on his head lands in the frame (bake_kid.py's
# FEATURES), so it turns with his head: an eye narrows as it turns away and goes when it's round the side.
# material, shade of its ramp, colour region. K eye, W the white of it, B brow, c cheek, n shade under his nose and lip, M mouth.
FACE_INK = {"K": ("eye", 1.6, 0), "I": ("eye", 3.8, 0), "W": ("white", 3.4, 0), "B": ("hairdark", 2.6, 2), "c": ("skin", 2.3, 1), "n": ("skin", 1.3, 1), "e": ("skin", 0.3, 1), "E": ("skin", -1.4, 1), "S": ("skin", 3.0, 1), "f": ("skin", 1.4, 1), "M": ("skin", 0.5, 1)}


class Kid:
    def __init__(self, src, colours=None, stamps=None):
        self.src = src
        self.stamps = stamps  # (drawn-on gear to add to what he was baked with: {item: material})
        self.meta = {}
        for f in sorted(os.listdir(src)):
            if f.startswith("frames-") and f.endswith(".json"):
                m = json.load(open(os.path.join(src, f)))
                frames = {**self.meta.get("frames", {}), **m["frames"]}
                moves = {**self.meta.get("moves", {}), **m["moves"]}
                self.meta = {**m, "frames": frames, "moves": moves}
        self.ss = self.meta["ss"]
        self.mats = {v[0]: (name, v[1], (colours or {}).get(name, v[2])) for name, v in self.meta["mats"].items()}
        self.ramps = {i: shade_ramp(c) for i, (_n, _r, c) in self.mats.items()}
        self.depth_px = self.meta["depth_px"]
        # the light of a face square on to the sun, from every frame, so tones mean the same in each
        self.white = max(np.asarray(Image.open(os.path.join(src, f)).convert("L")).max() for f in os.listdir(src) if f.endswith("_light.png")) or 1
        self._cache = {}
        self._steady = {}

    def passes(self, name):
        data = np.asarray(Image.open(os.path.join(self.src, name + "_data.png")).convert("RGBA")).astype(float)
        light = np.asarray(Image.open(os.path.join(self.src, name + "_light.png")).convert("RGBA")).astype(float)
        on = data[..., 3] > 127
        mat = np.where(on, np.rint(data[..., 0] / 255 * 16), 0).astype(int)
        part = np.where(on, np.rint(data[..., 1] / 255 * 16), 0).astype(int)
        depth = self.depth_px[0] + data[..., 2] / 255 * (self.depth_px[1] - self.depth_px[0])  # art pixels from the root's depth
        return mat, part, depth, light[..., 0] / self.white

    def frame(self, name):
        """(RGBA art, region map, material map) for a frame, all the frame's size."""
        if name in self._cache:
            return self._cache[name]
        mat, part, depth, light = self.passes(name)
        H, W = mat.shape
        mat = tidy(mat)
        tone = np.select([light > t for t, _ in TONES], [k for _, k in TONES])
        shift = np.zeros(32)
        for i, (n, _r, _c) in self.mats.items():
            shift[i] = SHADE_SHIFT.get(n, 0)
        # his face stays readable: the skin of his head goes no darker than one shade (hair and hands
        # still throw a soft shadow on it, never a black one)
        ids = {n: i for i, (n, _r, _c) in self.mats.items()}
        face = (mat == ids["skin"]) & (part == 2)
        tone = np.where(face, np.where(tone >= 3.0, 3.0, 2.4), tone)  # (and flat, as his drawing is: one skin tone, one shade)
        # and his hair has no black blotches where one point shadows another: its strands carry the shading
        hairs = np.isin(mat, [ids[n] for n in ("hair", "hairdark", "hairlight") if n in ids])
        for n, (base, by) in HAIR_TONES.items():
            if n in ids:
                tone = np.where(mat == ids[n], base + by * (np.maximum(tone, 2.3) - 2.3), tone)
        tone = tone + shift[mat]
        hair_edge = ids.get("hairdark", 0)
        shade = tone.copy()  # the ramp shade of each pixel
        owner = mat.copy()  # whose colour each pixel takes (an outline pixel takes what it goes round)
        line = np.zeros((H, W), bool)
        inside = mat > 0
        for y in range(H):
            for x in range(W):
                near = [(y + dy, x + dx) for dy, dx in ((-1, 0), (0, -1), (0, 1), (1, 0)) if 0 <= y + dy < H and 0 <= x + dx < W]
                if not inside[y, x]:
                    # the silhouette's outline: just outside the shape, coloured from the pixel it touches
                    ins = [q for q in near if inside[q]]
                    if ins:
                        q = max(ins, key=lambda q: (sum(mat[r] == mat[q] for r in ins), -depth[q]))
                        owner[y, x], line[y, x] = mat[q], True
                        shade[y, x] = OUTLINE_LIT if tone[q] >= 2.9 else OUTLINE_SHADE
                    continue
                # a line where something passes in front: on the pixel behind, coloured from what's in front
                front = None
                for q in near:
                    if not inside[q]:
                        continue
                    gap = depth[y, x] - depth[q]
                    if (part[q] != part[y, x] and gap > EDGE_PARTS) or gap > EDGE_ANY or (part[q] == 8 and part[y, x] == 2 and gap > 0.8) or (part[q] == 8 and part[y, x] == 8 and gap > LOCK_EDGE and (q[0] < y or q[1] < x)):  # (his hair always has an edge against his face, and a lock against the hair under it: only below and to the right of the lock, where its shadow would fall, since an edge all round every lock made a web)
                        if front is None or depth[q] < depth[front]:
                            front = q
                if front is not None:
                    owner[y, x], line[y, x] = mat[front], True
                    shade[y, x] = OUTLINE_LIT + 0.5 if tone[front] >= 3 else OUTLINE_SHADE + 0.4
                    if part[front] == 8 and part[y, x] == 8:
                        owner[y, x], shade[y, x] = hair_edge, 0.8  # between locks: the shade tone, not a black line
        for n, lift in (("hairdark", 2.2), ("hairshade", 1.0)):  # (the dark hair tones are dark already: their outlines mustn't go black)
            if n in ids:
                shade = np.where(line & (owner == ids[n]), shade + lift, shade)
        rgba = np.zeros((H, W, 4), np.uint8)
        region = np.zeros((H, W), np.uint8)
        cache = {}
        for y, x in zip(*np.nonzero(owner > 0)):
            key = (owner[y, x], shade[y, x])
            if key not in cache:
                cache[key] = self.ramps[key[0]](key[1])
            rgba[y, x] = (*cache[key], 255)
            region[y, x] = self.mats[owner[y, x]][1]
        self.stamp_face(name, rgba, region, mat, part, line, owner)
        self._cache[name] = (rgba, region, owner)
        return self._cache[name]

    def stamp_face(self, name, rgba, region, mat, part, line, owner):
        """Draws his face, only on the skin of his head (so a hand, the ball or his hair in front of it
        still covers it). Features keep whole-pixel places from the point between his eyes, so they don't
        shimmer against each other as he moves."""
        info = self.meta["frames"][name]
        feats = info.get("features")
        if not feats:
            return
        ids = {n: i for i, (n, _r, _c) in self.mats.items()}
        hair = tuple(ids[n] for n in HAIR_TONES if n in ids)
        H, W = mat.shape
        fx, fy = info["face"]
        ax, ay = int(math.floor(fx)), int(math.floor(fy))
        # How much each feature faces the camera is taken over the whole move in this direction, not frame by
        # frame: his head turns a little as he moves, and an eye mustn't change width or blink out part way.
        group = name.rsplit("-", 1)[0] + "-" if name.count("-") >= 2 and not name.startswith("turn-") else name  # (a move's frames are <move>-<direction>-<frame>; in the turn his head really does come round, so each frame is its own)
        if group not in self._steady:
            fr = [v["features"] for k, v in self.meta["frames"].items() if k.startswith(group) and "features" in v]
            self._steady[group] = {f: sum(x[f][2] for x in fr) / len(fr) for f in fr[0]}
            yaws = [v["face_yaw"] for k, v in self.meta["frames"].items() if k.startswith(group) and "features" in v]
            self._steady[group]["yaw"] = sum(yaws) / len(yaws)
        steady = self._steady[group]
        place = lambda f: (ax + round(feats[f][0] - fx), ay + round(feats[f][1] - fy), steady[f])
        turned = 1 if steady["yaw"] > 0 else -1  # which way his nose points across the screen

        def dot(x, y, ch):
            on = (ids["skin"], *hair) if ch in "BEeSf" else (ids["skin"],)  # brows show through his fringe, and a whole ear is drawn over the hair behind it
            if 0 <= y < H and 0 <= x < W and mat[y, x] in on and part[y, x] in (2, 8) and (ch in "BEeSfKWI" or not line[y, x]):
                m, shade, reg = FACE_INK[ch]
                rgba[y, x] = (*self.ramps[ids[m]](shade), 255)
                region[y, x] = reg

        # What's his own about his face (LOOK in his file): lashes, brow ("thin", "flat"), eye ("small"),
        # mouth ("small", "wide"), freckles, blush. Without it, as Orson's first drawing has them: eyes two wide
        # and three tall, dark with a glint at the upper left; a thick brow right over each; a speck of shade
        # for his nose; a short mouth in a darker skin tone.
        look_of = self.meta.get("look") or {}
        eyes = []  # (each eye drawn: its pixels across, its row, the way out from his nose, how far it faces us)
        for side in "LR":
            x, y, to = place("eye" + side)
            if to < 0.08:
                continue  # round the far side of his head
            out = 1 if feats["eye" + side][0] > feats["nose"][0] else -1  # the side of the screen away from his nose
            if to > 0.6:
                xs = [x - 1, x, x + 1]
            elif to > 0.2:
                if to < 0.5:
                    x += out  # side on, his eye sits in from the edge of his face
                xs = sorted((x, x + out))
            else:
                xs = [x - out]  # the far eye, a pixel in from the edge of his face (where it truly is, the outline covers it)
            # an eye: a dark lid across the top; under it the glint (always on the left, as the light is), the brown of his eye, its dark edge
            # (as his head turns in a move, the far eye's place can slip off the edge of his face: it's kept on
            # his face, a pixel or two nearer his nose, so it never blinks out)
            on_face = lambda px: all(0 <= q < W and 0 <= y + r < H and mat[y + r, q] == ids["skin"] and part[y + r, q] == 2 for q in px for r in (-1, 0, 1))
            for _ in range(3):
                if on_face(xs):
                    break
                xs = [q - out for q in xs]
            look = {3: ("KKK", "WIK", "WIK"), 2: ("KK", "WK", "WK"), 1: ("K", "K", "K")}[len(xs)]
            # His eyes look where he's facing (at the hoop), not at you: with his head turned, the dark of each
            # eye is on the side his nose points and the white behind it. Face on, the white is the glint at the left.
            if abs(steady["yaw"]) > 10 and (turned < 0) == (look[1][0] == "W"):
                look = tuple(r[::-1] for r in look)
            if look_of.get("eye") == "small":
                look = look[:2]
            for row in range(len(look)):
                for i, px in enumerate(xs):
                    dot(px, y + row - 1, look[row][i])
            eyes.append((xs, y, out, to))
            outer = xs[-1] + 1 if out > 0 else xs[0] - 1
            if look_of.get("lashes") and len(xs) > 1:
                dot(outer, y - 1, "K")  # her lid runs a pixel past the corner of her eye
            if look_of.get("freckles") and to > 0.5:
                dot(xs[0], y + 3, "n")
                dot(xs[-1], y + 4, "n")
            if look_of.get("blush") and to > 0.5:
                dot(outer - out, y + 3, "c")
                dot(outer - 2 * out, y + 3, "c")
            # his brow: a stroke over the eye and a little past its outer end, thicker in the middle so it arches
            brow = [xs[0] - 1, *xs] if len(xs) > 1 and out < 0 else [*xs, xs[-1] + 1] if len(xs) > 1 else xs
            style = look_of.get("brow")
            if style == "thin":
                brow = xs  # a fine one, no wider than the eye, a pixel higher
                for px in brow:
                    dot(px, y - 4, "B")
                continue
            for px in brow:
                dot(px, y - 3, "B")
            for px in (brow[1:-1] if len(brow) > 2 and style != "flat" else []):
                dot(px, y - 4, "B")
        for side in "LR":
            x, y, to = place("ear" + side)
            fwd = 1 if feats["nose"][0] > feats["ear" + side][0] else -1  # the way to his face
            if look_of.get("ears") == "covered" and to > 0.25:
                continue  # (his hair hangs over them)
            if to > 0.5:
                # side on, his whole ear as his drawing has it: an oval of skin with a dark rim all round and the fold inside
                ear = (".EE.", "ESSE", "EfSE", "EfSE", "ESSE", ".EE.")
                for ry, row in enumerate(ear):
                    for rx, ch in enumerate(row):
                        if ch != ".":
                            dot(x + fwd * (1 - rx), y + ry - 2, ch)
            elif to > 0.25:  # turned: its front edge and the fold
                for dx, dy in ((fwd, -1), (fwd, 0), (fwd, 1), (0, -2), (-fwd, -2), (0, 2)):
                    dot(x + dx, y + dy, "e")
                dot(x, y, "n")
            elif to > -0.3 and feats["nose"][2] > 0.2:
                # From the front: the shade inside it, a pixel in from its outer edge (found in the frame, since
                # the ear is two pixels wide and its point rounds to either), so its rim stays light.
                skin = lambda px, py: 0 <= py < H and 0 <= px < W and mat[py, px] == ids["skin"] and part[py, px] == 2 and not line[py, px]
                for dy in (-1, 0, 1):
                    edge = next((x - fwd * k for k in (3, 2, 1, 0) if skin(x - fwd * k, y + dy)), None)
                    if edge is not None and skin(edge + fwd, y + dy):
                        dot(edge + fwd, y + dy, "f")
        x, y, to = place("nose")
        if to > 0.2:
            dot(x, y, "n")
        # his mouth: a line with its left corner turned up a touch, and the shade of his lower lip under it
        x, y, to = place("mouth")
        mouth = look_of.get("mouth")
        if to > 0.4 and mouth == "small":
            dot(x, y, "M")
            dot(x + 1, y, "M")
            dot(x, y + 1, "c")
        elif to > 0.4:
            for q in ((x - 2, x - 1, x, x + 1, x + 2) if mouth == "wide" else (x - 1, x, x + 1, x + 2)):
                dot(q, y, "M")
            dot(x - 2 - (mouth == "wide"), y - 1, "M")
            if mouth == "wide":
                dot(x + 3, y - 1, "M")
            dot(x, y + 1, "c")
            dot(x + 1, y + 1, "c")
        elif to > 0.1:
            for i in range(3):
                dot(x - turned * i, y, "M")  # turned: shorter, and in from the edge of his face
            dot(x - turned * 3, y - 1, "M")
        elif to > -0.3:
            for i in (1, 2):
                dot(x - turned * i, y, "M")  # side on: the line of his lips
        # Glasses, drawn (too fine to model): a round frame about each eye, a bridge between, an arm back to his
        # ear. In the item's own material, so the gear layer finds them and the game tints them.
        frames_of = {**(self.meta.get("stamps") or {}), **(self.stamps or {})}.get("glasses")
        if frames_of and eyes:
            g = ids[frames_of]
            ink = self.ramps[g](2.2)

            def rim(px, py):
                if 0 <= py < H and 0 <= px < W and mat[py, px] in (ids["skin"], *hair) and part[py, px] in (2, 8):
                    rgba[py, px] = (*ink, 255)
                    region[py, px] = self.mats[g][1]
                    owner[py, px] = g

            for xs, ey, out, to in eyes:
                # a big lens: a pixel clear of the eye above and toward his nose, two below and on the outer
                # side (an eye seen edge on keeps a narrow one)
                x0, x1 = xs[0] - 1, xs[-1] + 1
                if len(xs) > 1:
                    x0, x1 = (x0, x1 + 1) if out > 0 else (x0 - 1, x1)
                top, bottom = ey - 2, ey + 3
                for px in range(x0 + 1, x1):
                    rim(px, top)
                    rim(px, bottom)
                for py in range(top + 1, bottom):
                    rim(x0, py)
                    rim(x1, py)
                # the arm, from the frame's outer side back to his ear (whenever that side of his head shows:
                # from the front it's the pixel or two to the edge of his face)
                side = "L" if (feats["eyeL"][0] > feats["nose"][0]) == (out > 0) else "R"
                ex, _ey, eto = place("ear" + side)
                if eto > -0.15:
                    edge = x1 if out > 0 else x0
                    for px in range(min(edge, ex) + 1, max(edge, ex) + (ex > edge)):
                        rim(px, ey - 1)
            if len(eyes) == 2:
                (a, ya, _o, _t), (b, _yb, _o2, _t2) = sorted(eyes, key=lambda e: e[0][0])
                for px in range(a[-1] + 2, b[0] - 1):
                    rim(px, ya - 1)  # the bridge
        # Face paint, drawn: two stripes on each cheek under the eye, the lower one a pixel further out, in the
        # item's own material so the game tints them (the team's colour).
        paint_of = {**(self.meta.get("stamps") or {}), **(self.stamps or {})}.get("paint")
        if paint_of and not frames_of:
            g = ids[paint_of]
            ink = self.ramps[g](3.0)
            for xs, ey, out, to in eyes:
                for row, shift in ((3, 0), (5, out)):
                    for px in xs:
                        px, py = px + shift, ey + row
                        if 0 <= py < H and 0 <= px < W and mat[py, px] == ids["skin"] and part[py, px] == 2 and not line[py, px]:
                            rgba[py, px] = (*ink, 255)
                            region[py, px] = self.mats[g][1]
                            owner[py, px] = g


def tidy(mat):
    """A lone pixel unlike all four neighbours takes their most common material (no stray specks)."""
    out = mat.copy()
    H, W = mat.shape
    for y in range(1, H - 1):
        for x in range(1, W - 1):
            n = [mat[y - 1, x], mat[y + 1, x], mat[y, x - 1], mat[y, x + 1]]
            if mat[y, x] and mat[y, x] not in n:
                vals, counts = np.unique([v for v in n if v] or [0], return_counts=True)
                out[y, x] = vals[counts.argmax()]
    return out


# ---------------------------------------------------------------- sheets to look at
BG = (70, 110, 80, 255)


def big(im, k):
    return im.resize((im.width * k, im.height * k), Image.NEAREST)


def label(im, text, at=(2, 1)):
    from PIL import ImageDraw
    ImageDraw.Draw(im).text(at, text, fill=(255, 255, 255, 255))


def crop_box(kid, names, pad=3):
    """One box (in art pixels) that holds every one of these frames."""
    boxes = [Image.fromarray(kid.frame(n)[0]).getbbox() for n in names]
    boxes = [b for b in boxes if b]
    return (min(b[0] for b in boxes) - pad, min(b[1] for b in boxes) - pad, max(b[2] for b in boxes) + pad, max(b[3] for b in boxes) + pad)


def strip(kid, names, box=None):
    box = box or crop_box(kid, names)
    w, h = box[2] - box[0], box[3] - box[1]
    im = Image.new("RGBA", (w * len(names), h), BG)
    for i, n in enumerate(names):
        im.alpha_composite(Image.fromarray(kid.frame(n)[0]).crop(box), (i * w, 0))
    return im


def stack(rows, gap=6):
    im = Image.new("RGBA", (max(r.width for r in rows), sum(r.height for r in rows) + gap * (len(rows) - 1)), (40, 44, 52, 255))
    y = 0
    for r in rows:
        im.alpha_composite(r, (0, y))
        y += r.height + gap
    return im


def rigsheet(src, out, src4=None):
    kid = Kid(src)
    poses = ["tpose", "armsup", "crouch", "release"]
    rows = []
    for d in ("fl", "br", "f"):
        names = [f"test-{p}-{d}" for p in poses]
        box = crop_box(kid, [f"test-{p}-{dd}" for p in poses for dd in ("fl", "br", "f")])
        one = strip(kid, names, box)
        four = big(one, 4)
        label(four, {"fl": "front-left, 4x", "br": "back-right, 4x", "f": "front, 4x"}[d])
        row = Image.new("RGBA", (one.width + 8 + four.width, four.height), (40, 44, 52, 255))
        row.alpha_composite(one, (0, 0))
        row.alpha_composite(four, (one.width + 8, 0))
        rows.append(row)
    if src4:  # the model itself at four times the size, plain light: what the rig does before it's pixels
        for d in ("fl", "br"):
            ims = [Image.open(os.path.join(src4, f"test-{p}-{d}_light.png")).convert("RGBA") for p in poses]
            bb = [im.getbbox() for im in ims]
            box = (min(b[0] for b in bb) - 8, min(b[1] for b in bb) - 8, max(b[2] for b in bb) + 8, max(b[3] for b in bb) + 8)
            row = Image.new("RGBA", ((box[2] - box[0]) * len(ims), box[3] - box[1]), BG)
            for i, im in enumerate(ims):
                g = np.asarray(im).astype(float)
                g[..., :3] = 60 + g[..., :3] / max(1, g[..., :3].max()) * 190
                row.alpha_composite(Image.fromarray(g.astype(np.uint8)).crop(box), (i * (box[2] - box[0]), 0))
            label(row, f"the model, {d}, rendered 4x (plain light, no toon)")
            rows.append(row)
    stack(rows).save(out)
    print(out)


def orson_strip(anim, cw, ch, foot):
    d = json.load(open(f"{REPO}/assets/characters/orson-pixel/sprites.json"))
    sheet = Image.open(f"{REPO}/assets/characters/orson-pixel/sprites.png").convert("RGBA")
    fr = d["frames"][anim]
    im = Image.new("RGBA", (cw * len(fr), ch), BG)
    for i, (x, y, w, h, ox, oy) in enumerate(fr):
        im.alpha_composite(sheet.crop((x, y, x + w, y + h)), (i * cw + foot[0] + ox, foot[1] + oy))
    return im


def check(src, out, dirs="fl,br"):
    """A sheet per move and direction: Orson's frames above the kid's, at game size and 4x."""
    os.makedirs(out, exist_ok=True)
    kid = Kid(src)
    fx, fy = kid.meta["foot"]
    for d in dirs.split(","):
        for group in (["dribble"], ["run"], ["gather", "jump", "release"]):
            cw, ch, foot = 72, 124, (36, 114)
            box = (fx - foot[0], fy - foot[1], fx - foot[0] + cw, fy - foot[1] + ch)
            ours = [f"{m}-{d}-{f}" for m in group for f in range(kid.meta["moves"][m]["n"])]
            mine = strip(kid, ours, box)
            his = [orson_strip(f"{m}-{d}", cw, ch, foot) for m in group]
            his_row = Image.new("RGBA", (sum(h.width for h in his), ch), BG)
            x = 0
            for h in his:
                his_row.alpha_composite(h, (x, 0))
                x += h.width
            small = stack([his_row, mine], 2)
            a, b = big(his_row, 4), big(mine, 4)
            label(a, f"Orson, {'+'.join(group)}, {d} (4x)")
            label(b, f"baked kid, {'+'.join(group)}, {d} (4x)")
            name = f"check-{'shot' if len(group) > 1 else group[0]}-{d}.png"
            stack([small, a, b]).save(os.path.join(out, name))
            print(os.path.join(out, name))


# ---------------------------------------------------------------- the game's sheet
def gear_layer(kid, worn, placed, out, item, cid):
    """An item of gear as its own layer over the kid's sheet (players/gear.js): what changes in each frame when
    he's baked wearing it. <item>/<id>.webp is its pixels (a tinted part's are greys: its light and shade),
    <id>.png says what each is (red: 1 for the item, which takes the player's colour; blue: the body region of
    a pixel of him that shows differently under it, like flat hair under a cap; green: the body's own pixel
    here is hidden), <id>.json where each frame's piece is. `placed`: frame name -> (sheet x, y, left, top)."""
    ids = {n: i for i, (n, _r, _c) in worn.mats.items()}
    tinted = [ids[n] for n in ("gear1", "gear2") if n in ids]
    lum = lambda rgb: 0.299 * rgb[..., 0] + 0.587 * rgb[..., 1] + 0.114 * rgb[..., 2]
    ref = float(lum(np.array(worn.ramps[ids["gear1"]](3.0), float)))
    # An item with a second colour of its own (a beanie's cuff, a sock's band): those pixels are marked 2 and
    # take the player's second colour. Otherwise gear2 is only a darker shade of the first (a cap's seams).
    second = ids["gear2"] if item in TWO_COLOURS else -1
    ref2 = float(lum(np.array(worn.ramps[ids["gear2"]](3.0), float)))
    pieces, frames, x, y, rowh, wide, stray = [], {}, 0, 0, 0, 0, 0
    for name, (sx, sy, l, t) in placed.items():
        body, _region, _owner = kid.frame(name)
        art, region, owner = worn.frame(name)
        diff = (body != art).any(axis=2)
        if not diff.any():
            continue
        ys, xs = np.nonzero(diff)
        stray += int((ys > kid.meta["frames"][name]["head"][1] + 34).sum())  # (changes below his head: there should be none)
        t0, b0, l0, r0 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        a, d = art[t0:b0, l0:r0].copy(), diff[t0:b0, l0:r0]
        is_item = np.isin(owner[t0:b0, l0:r0], tinted) & d & (a[..., 3] > 0)
        grey = np.clip(np.rint(lum(a[..., :3].astype(float)) * 150 / ref), 0, 255).astype(np.uint8)
        is_second = is_item & (owner[t0:b0, l0:r0] == second)
        grey[is_second] = np.clip(np.rint(lum(a[..., :3].astype(float)) * 150 / ref2), 0, 255).astype(np.uint8)[is_second]
        a[is_item, 0] = a[is_item, 1] = a[is_item, 2] = grey[is_item]
        a[~d] = 0
        part = np.zeros((*d.shape, 4), np.uint8)
        part[..., 0] = is_item.astype(np.uint8) + is_second
        part[..., 1] = np.where(d, 255, 0)
        part[..., 2] = np.where(d & ~is_item & (a[..., 3] > 0), region[t0:b0, l0:r0], 0)
        part[..., 3] = np.where(d, 255, 0)
        w, h = int(r0 - l0), int(b0 - t0)
        if x + w > 1024:
            x, y, rowh = 0, y + rowh + 1, 0
        frames[f"{sx},{sy}"] = [x, y, int(w), int(h), int(l0 - l), int(t0 - t)]
        pieces.append((x, y, a, part))
        x += w + 1
        rowh, wide = max(rowh, h), max(wide, x)
    sheet = np.zeros((y + rowh, wide, 4), np.uint8)
    parts = np.zeros((y + rowh, wide, 4), np.uint8)
    for px, py, a, part in pieces:
        sheet[py:py + a.shape[0], px:px + a.shape[1]] = a
        parts[py:py + a.shape[0], px:px + a.shape[1]] = part
    d = os.path.join(out, item)
    os.makedirs(d, exist_ok=True)
    Image.fromarray(sheet).save(os.path.join(d, f"{cid}.webp"), lossless=True, exact=True)
    Image.fromarray(parts).save(os.path.join(d, f"{cid}.png"), optimize=True)
    json.dump({"refs": {"gear1": 150, "gear2": 150}, "frames": frames}, open(os.path.join(d, f"{cid}.json"), "w"), separators=(",", ":"))
    import hashlib
    stamp = hashlib.sha1(b"".join(open(os.path.join(d, f"{cid}.{e}"), "rb").read() for e in ("webp", "png", "json"))).hexdigest()[:8]
    update_list(os.path.join(out, "index.json"), lambda made: made.setdefault(item, {}).__setitem__(cid, stamp))
    print(f"gear {item}: {len(frames)} frames, layer {wide} x {y + rowh}, {stray} changed pixels below his head")


def update_list(path, change):
    """Changes one of the lists every kid's pack writes to (baked.json, gear/index.json), holding a lock on it
    so kids can be packed side by side. Returns the list as written."""
    import fcntl
    with open(path, "r+") as f:
        fcntl.flock(f, fcntl.LOCK_EX)
        data = json.load(f)
        change(data)
        f.seek(0)
        f.truncate()
        f.write(json.dumps(data, indent=1) + "\n")
    return data


TWO_COLOURS = {"santa", "beanie", "socks", "hightops", "sleeve", "goggles", "flames", "hoodie"}
HELD_BALL = 16  # the ball in his hands, in art pixels across: PIXEL_BALL in play/scene.js, the size the game draws it for a pixel sheet
STAMPED = {"glasses", "paint"}  # gear drawn by stamp_face rather than baked on him: its layer needs no bake of its own
FACE_SIDE = 42  # his picture for pickers, in art pixels: his head (hair to chin) fills about 0.63 of it, as a drawn body's does


def pack(src, out, cid="baked", *gear):
    """sprites.webp, regions.png and sprites.json, laid out like a kid from video's sheet. `gear`: item=<moves-dir>
    for each item baked on him (bake.sh gear): its layer goes in assets/characters/gear, and his frames are
    packed with room for it."""
    os.makedirs(out, exist_ok=True)
    kid = Kid(src)
    # (an item that's drawn on his face, not modelled, comes from his own frames with it stamped on: STAMPED)
    worn = {i: Kid(d, stamps={i: "gear1"} if i in STAMPED else None) for i, d in (g.split("=") for g in gear) if not (i in STAMPED and kid.meta.get("stamps"))}  # (a kid who always wears glasses has nothing else drawn on his face)
    placed = {}
    fx, fy = kid.meta["foot"]
    frames, cells, faces, x, y, rowh, wide = {}, [], {}, 0, 0, 0, 0
    shorts_id = next((i for i, (n, _r, _c) in kid.mats.items() if n == "shorts"), -1)
    MAX_W = 2040  # (under 2048 with room for padding) rows no wider than this, so the sheet suits every phone
    ball_ids = [i for i, (n, _r, _c) in kid.mats.items() if n in ("ball", "line")]
    balls = {}  # where the ball he holds goes in each frame that has one: "x,y" of the frame in the sheet -> [middle x, y from the frame's corner, radius]
    for move, info in kid.meta["moves"].items():
        for d in kid.meta["dirs"]:
            if f"{move}-{d}-0" not in kid.meta["frames"]:
                continue  # (a move made for one direction only, like the idle)
            frames[f"{move}-{d}"] = []
            for f in range(info["n"]):
                rgba, region, owner = kid.frame(f"{move}-{d}-{f}")
                at = kid.meta["frames"][f"{move}-{d}-{f}"].get("ball")
                if at:
                    # The ball in his hands is left out of his sheet: the game draws its own there, behind him
                    # (the ball they chose in the shop, or a bonus ball), through the hole it leaves.
                    gone = np.isin(owner, ball_ids)
                    rgba, region = rgba.copy(), region.copy()
                    rgba[gone], region[gone] = 0, 0
                l, t, r, b = Image.fromarray(rgba).getbbox()
                for w in worn.values():  # (room for what he wears: a cap's brim reaches past his hair)
                    wl, wt, wr, wb = Image.fromarray(w.frame(f"{move}-{d}-{f}")[0]).getbbox()
                    l, t, r, b = min(l, wl), min(t, wt), max(r, wr), max(b, wb)
                if at:  # (from the frame's corner once it has room for what he wears: a worn frame still has its ball)
                    balls[f"{x if x + r - l <= MAX_W else 0},{y if x + r - l <= MAX_W else y + rowh + 1}"] = [round(at[0] - l, 2), round(at[1] - t, 2), HELD_BALL / 2]
                placed[f"{move}-{d}-{f}"] = (x if x + r - l <= MAX_W else 0, y if x + r - l <= MAX_W else y + rowh + 1, l, t)
                if x + r - l > MAX_W:
                    x, y, rowh = 0, y + rowh + 1, 0
                frames[f"{move}-{d}"].append([x, y, r - l, b - t, l - fx, t - fy])
                cells.append((x, y, rgba[t:b, l:r], region[t:b, l:r], (owner[t:b, l:r] == shorts_id)))
                chest = kid.meta["frames"][f"{move}-{d}-{f}"].get("chest")
                if chest:  # where his number goes, in the sheet's pixels (players/pixelkit.js, "faces")
                    faces[f"{x},{y}"] = [chest[0], *(round(c + (x - l if i % 2 == 0 else y - t), 2) for i, c in enumerate(chest[1:]))]
                x += r - l + 1
                rowh, wide = max(rowh, b - t), max(wide, x)
    sheet = np.zeros((y + rowh, wide, 4), np.uint8)
    regions = np.zeros((y + rowh, wide), np.uint8)
    shorts = np.zeros((y + rowh, wide), np.uint8)
    for cx, cy, rgba, region, short in cells:
        sheet[cy:cy + rgba.shape[0], cx:cx + rgba.shape[1]] = rgba
        regions[cy:cy + region.shape[0], cx:cx + region.shape[1]] = region
        shorts[cy:cy + region.shape[0], cx:cx + region.shape[1]] = short
    Image.fromarray(sheet).save(os.path.join(out, "sprites.webp"), lossless=True)
    # the colour map: red is the region (players/recolor.js), see-through where the sheet is; green is 1 on his
    # shorts (`shortsMap` in sprites.json), which the game would otherwise have to guess from the trim's width
    rmap = np.zeros((*regions.shape, 4), np.uint8)
    rmap[..., 0] = regions
    rmap[..., 1] = shorts
    rmap[..., 3] = sheet[..., 3]
    Image.fromarray(rmap).save(os.path.join(out, "regions.png"), optimize=True)
    # Every file gets a ?v= stamp of its contents: browsers and the service worker keep unstamped art,
    # and an old picture with new frame positions draws the wrong pieces of the sheet.
    import hashlib
    stamp = lambda name: hashlib.sha1(open(os.path.join(out, name), "rb").read()).hexdigest()[:8]
    for name in ("turn", "dribble", "gather", "jump", "release", "run", "recover", "start"):
        frames[name] = frames[f"{name}-fl"]
    for name in ("dunk", "hang", "land"):  # (drawn only from the sides he can come at the hoop from)
        if f"{name}-bl" in frames:
            frames[name] = frames[f"{name}-bl"]
    frames["idle"] = frames.pop("idle-f")  # he stands facing you whichever way he'll turn
    if "idle-fl" in frames:
        frames["card"] = frames.pop("idle-fl")  # the builder's card: standing a little side on, like the drawn bodies
    frames["spin"] = [frames.pop(f"spin-{d}")[0] for d in kid.meta["dirs"] if f"spin-{d}" in frames]  # five sides of him standing, front round to back
    res = 0.2  # 5 court pixels to an art pixel, like the other pixel sheets
    # Where the ball leaves his hands, from his feet, in court pixels: the ball on the hand bone in the
    # first release frame of each direction.
    offsets = {}
    for d in kid.meta["dirs"]:
        bx, by = kid.meta["frames"][f"release-{d}-0"]["ball"]
        offsets[d] = [round((bx - fx) / res), round((by - fy) / res)]
    # The slam dunk (play/round.js): where his wrist holds the rim from his feet on the floor, in court pixels, for
    # each side it's drawn from (the rim is 3 art pixels above the wrist: his fingers are over it), and which
    # frames matter: the first he's off the floor in, the first without the ball (it's gone through the rim),
    # and the frame of `land` his feet touch the floor in.
    dunk = None
    if "dunk" in kid.meta["moves"]:
        at = lambda move, d, f: kid.meta["frames"][f"{move}-{d}-{f}"]
        drawn = [d for d in kid.meta["dirs"] if f"dunk-{d}-0" in kid.meta["frames"]]
        every = lambda move: range(kid.meta["moves"][move]["n"])
        dunk = {"grip": {d: [round((at("hang", d, 0)["wristR"][0] - fx) / res), round((at("hang", d, 0)["wristR"][1] - 3 - fy) / res)] for d in drawn},
                "leave": next(f for f in every("dunk") if at("dunk", drawn[0], f)["lift"] > 0),
                "slam": next(f for f in every("dunk") if at("dunk", drawn[0], f)["ball"] is None),
                "touch": next(f for f in every("land") if f > 0 and at("land", drawn[0], f)["lift"] == 0)}
    names = {1: "skin", 2: "hair", 3: "jersey", 4: "team", 5: "shoes"}
    hexrgb = lambda h: [int(h[i:i + 2], 16) for i in (1, 3, 5)]
    colours = {name: c for _i, (name, _r, c) in kid.mats.items() if name in names.values()}
    meta = {
        "res": res, "pixel": True, "frames": frames,
        "fps": {"idle": kid.meta["moves"]["idle"]["fps"], "dribble": 24, "run": kid.meta["moves"]["run"]["fps"], **{f"dribble-{d}": 24 for d in kid.meta["dirs"]}, **{f"{m}-{d}": kid.meta["moves"][m]["fps"] for d in kid.meta["dirs"] for m in ("run", "start")}, "start": 12,
                **({"hang": kid.meta["moves"]["hang"]["fps"]} if dunk else {})},
        # moves drawn at more than one frame for each of the game's: it shows that many in the time of one (play/players.js)
        "steps": {m: i["step"] for m, i in kid.meta["moves"].items() if i.get("step", 1) > 1 and not i["loop"]},
        "releaseOffset": offsets["fl"], "releaseOffsets": offsets,
        "regions": {n: hexrgb(colours[n]) for n in names.values()}, "colours": colours, "shortsMap": True, "faces": faces, "balls": balls,
        "regionsFile": f"assets/characters/{cid}/regions.png?v={stamp('regions.png')}",
    }
    # His face for pickers (players/recolor.js thumbnail): a square of his card's frame, [x, y, side] from the
    # frame's corner, sized so his head fills about as much of it as a drawn body's does (he has a big head:
    # the top 45% of him, which the drawn bodies use, is nearly all head).
    if "idle-fl-0" in placed:
        hx, hy = kid.meta["frames"]["idle-fl-0"]["head"]
        meta["face"] = [round(hx) - FACE_SIDE // 2 - placed["idle-fl-0"][2], round(hy) - 8 - placed["idle-fl-0"][3], FACE_SIDE]
    if dunk:
        meta["dunk"] = dunk
    json.dump(meta, open(os.path.join(out, "sprites.json"), "w"), separators=(",", ":"))
    # his face for the picker: the head of the standing frame
    still = "idle-fl-0" if "idle-fl-0" in kid.meta["frames"] else "release-f-6"  # standing a little side on, as on his card
    hx, hy = kid.meta["frames"][still]["head"]  # the top of the head bone
    box = (round(hx) - FACE_SIDE // 2, round(hy) - 8, round(hx) + FACE_SIDE // 2, round(hy) - 8 + FACE_SIDE)
    Image.fromarray(kid.frame(still)[0]).crop(box).resize((FACE_SIDE * 4, FACE_SIDE * 4), Image.NEAREST).save(os.path.join(out, "thumb.webp"), lossless=True)
    for n in ("sprites.webp", "regions.png", "sprites.json", "thumb.webp"):
        print(n, os.path.getsize(os.path.join(out, n)), "bytes")
    # his entry in the baked kids' own list (assets/characters/baked.json: the game and the builder read it
    # only with the baked flag on, so the live lists don't change)
    bases_at = os.path.join(REPO, "assets", "characters", "baked.json")
    def stamps(bases):
        for b in bases:
            if b["id"] == cid:
                b.update(atlas=f"assets/characters/{cid}/sprites.webp?v={stamp('sprites.webp')}", meta=f"assets/characters/{cid}/sprites.json?v={stamp('sprites.json')}",
                         regions=meta["regionsFile"], thumb=f"assets/characters/{cid}/thumb.webp?v={stamp('thumb.webp')}", colours=colours,
                         pixels=int(sheet.shape[0] * sheet.shape[1]))
    bases = update_list(bases_at, stamps)
    # (his gear is filed under the builder body he's the new art for, `as` in his entry: the id players have)
    wearer = next((b.get("as", cid) for b in bases if b["id"] == cid), cid)
    for item, w in worn.items():
        gear_layer(kid, w, placed, os.path.join(REPO, "assets", "characters", "gear"), item, wearer)
    print("sheet", sheet.shape[1], "x", sheet.shape[0], "release", offsets)
    Image.fromarray(sheet).save(os.path.join(src, "..", "sheet-preview.png"))


def layer(src, worn_src, cid, item):
    """One item's gear layer over a kid's sheet as it's already packed (assets/characters/<cid>), without packing
    him again: for an item added later (a Santa hat) when his sheet mustn't change. `src`: his own moves,
    `worn_src`: the same moves baked wearing the item. Frames his packed sheet doesn't have are left out. Stops
    if his own frames aren't the packed sheet's pixels (he's been changed since: pack him instead), or if the
    item reaches outside a frame's cell (no room for it: pack him with it)."""
    kid, w = Kid(src), Kid(worn_src, stamps={item: "gear1"} if item in STAMPED else None)
    packed = json.load(open(os.path.join(REPO, "assets", "characters", cid, "sprites.json")))
    sheet = np.asarray(Image.open(os.path.join(REPO, "assets", "characters", cid, "sprites.webp")).convert("RGBA"))
    fx, fy = kid.meta["foot"]
    spins = [d for d in kid.meta["dirs"] if f"spin-{d}-0" in kid.meta["frames"]]
    ball_ids = [i for i, (n, _r, _c) in kid.mats.items() if n in ("ball", "line")]
    placed, differ, tight = {}, 0, 0
    for move, info in kid.meta["moves"].items():
        for d in kid.meta["dirs"]:
            for f in range(info["n"]):
                name = f"{move}-{d}-{f}"
                if name not in kid.meta["frames"] or name not in w.meta["frames"]:
                    continue
                key = {"idle-f": "idle", "idle-fl": "card"}.get(f"{move}-{d}", f"{move}-{d}")
                cell = packed["frames"]["spin"][spins.index(d)] if move == "spin" and d in spins and f == 0 else (packed["frames"].get(key) or [])[f:f + 1]
                cell = cell[0] if cell and isinstance(cell[0], list) else cell
                if not cell:
                    continue
                x, y, cw, ch, dx, dy = cell
                l, t = dx + fx, dy + fy
                rgba, _region, owner = kid.frame(name)
                rgba = rgba.copy()
                if kid.meta["frames"][name].get("ball"):
                    rgba[np.isin(owner, ball_ids)] = 0
                mine = rgba[t:t + ch, l:l + cw]
                there = sheet[y:y + ch, x:x + cw]
                seen = (mine[..., 3] > 0) | (there[..., 3] > 0)
                differ += int(((mine != there).any(axis=2) & seen).sum())
                ys, xs = np.nonzero((kid.frame(name)[0] != w.frame(name)[0]).any(axis=2))  # what the item changes
                if len(ys):
                    tight += int(xs.min() < l or ys.min() < t or xs.max() >= l + cw or ys.max() >= t + ch)
                placed[name] = (x, y, l, t)
    print(f"layer {item} on {cid}: {len(placed)} frames, {differ} pixels of him differ from his packed sheet, {tight} frames where the item reaches outside its cell")
    if differ or tight:
        raise SystemExit("not written: pack him with the item instead (bake.sh gear)")
    bases = json.load(open(os.path.join(REPO, "assets", "characters", "baked.json")))
    wearer = next((b.get("as", cid) for b in bases if b["id"] == cid), cid)
    gear_layer(kid, w, placed, os.path.join(REPO, "assets", "characters", "gear"), item, wearer)


def gifs(src, out, dirs="fl,br,bl"):
    """Each move playing, at 4x, to see how it moves (and whether pixels crawl between frames)."""
    os.makedirs(out, exist_ok=True)
    kid = Kid(src)
    for d in dirs.split(","):
        for name, group, ms in (("dribble", ["dribble"], 42), ("run", ["run"], 31), ("shot", ["gather", "jump", "release"], 70),
                                # a whole turn as the game plays it: dribble, shot, land, back to the dribble
                                ("round", ["dribble", "gather", "jump", "release", "recover", "start", "dribble"], 60)):
            names = [f"{m}-{d}-{f}" for m in group for f in range(kid.meta["moves"][m]["n"])]
            box = crop_box(kid, names, 4)
            ims = []
            for n in names:
                im = Image.new("RGBA", (box[2] - box[0], box[3] - box[1]), BG)
                im.alpha_composite(Image.fromarray(kid.frame(n)[0]).crop(box))
                ims.append(big(im, 4).convert("P", palette=Image.ADAPTIVE))
            each = [max(20, ms // kid.meta["moves"][m].get("step", 1)) for m in group for _f in range(kid.meta["moves"][m]["n"])]  # (a move drawn finer plays in the same time)
            ims[0].save(os.path.join(out, f"{name}-{d}.gif"), save_all=True, append_images=ims[1:], duration=each, loop=0)
            print(os.path.join(out, f"{name}-{d}.gif"))


def sheet(src, out, moves="dunk,hang,land", dirs="bl,b,br", scale="3"):
    """Every frame of some moves, a row for each direction, to look a move over (and a GIF of each row beside it)."""
    kid = Kid(src)
    names = {d: [f"{m}-{d}-{f}" for m in moves.split(",") for f in range(kid.meta["moves"][m]["n"])] for d in dirs.split(",")}
    box = crop_box(kid, [n for row in names.values() for n in row], 3)
    rows = []
    for d, row in names.items():
        im = big(strip(kid, row, box), int(scale))
        label(im, f"{moves} {d}")
        rows.append(im)
        ims = []
        for n in row:
            one = Image.new("RGBA", (box[2] - box[0], box[3] - box[1]), BG)
            one.alpha_composite(Image.fromarray(kid.frame(n)[0]).crop(box))
            ims.append(big(one, 4).convert("P", palette=Image.ADAPTIVE))
        each = [round(1000 / (kid.meta["moves"][m].get("fps") or 12)) for m in moves.split(",") for _f in range(kid.meta["moves"][m]["n"])]
        ims[0].save(out.replace(".png", f"-{d}.gif"), save_all=True, append_images=ims[1:], duration=each, loop=0)
    stack(rows).save(out)
    print(out)


def heads(src, out, scale="8", *names):
    """His head close up. The frames are 40 art pixels square round the top of his head bone."""
    kid = Kid(src)
    whole = "whole" in names  # (all of him, for gear on his arms and legs)
    names = [n for n in names if n != "whole"] or [f"head-{d}" for d in ("fl", "f", "fr", "l", "bl", "b", "br", "r") if f"head-{d}" in kid.meta["frames"]]
    ims = []
    for n in names:
        hx, hy = kid.meta["frames"][n]["head"]
        im = Image.new("RGBA", (64, 112) if whole else (40, 40), BG)
        im.alpha_composite(Image.fromarray(kid.frame(n)[0]).crop((round(hx) - 32, round(hy) - 14, round(hx) + 32, round(hy) + 98) if whole else (round(hx) - 20, round(hy) - 10, round(hx) + 20, round(hy) + 30)))
        ims.append(big(im, int(scale)))
    sheet = Image.new("RGBA", (sum(i.width for i in ims), ims[0].height), BG)
    x = 0
    for i in ims:
        sheet.paste(i, (x, 0))
        x += i.width
    sheet.save(out)
    print(out)


def beside(reference, sheet, out):
    a, b = Image.open(reference).convert("RGBA"), Image.open(sheet).convert("RGBA")
    im = Image.new("RGBA", (max(a.width, b.width), a.height + b.height + 8), (40, 44, 52, 255))
    im.paste(a, (0, 0))
    im.paste(b, (0, a.height + 8))
    im.save(out)
    print(out)


if __name__ == "__main__":
    cmd, args = sys.argv[1], sys.argv[2:]
    {"rigsheet": rigsheet, "check": check, "pack": pack, "layer": layer, "gifs": gifs, "heads": heads, "beside": beside, "sheet": sheet}[cmd](*args)
