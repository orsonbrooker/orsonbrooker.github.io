"""Bakes our own toon kid to pixel-art source passes (the bake-player proof; .claude/skills/bake-player).

Usage: /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup -P tools/art3d/bake_kid.py -- <out-dir> [what] [ss] [cap] [nohead] [kid=<id>]
  what: rigtest (the four test poses), moves (every move, 8 directions), heads (his head from 8 sides,
        standing: two seconds, for working on his face and hair), all. Default all.
  ss:   render size multiplier (1 = game size; 4 for a close look at the model).
  cap:  wear the cap. nohead: the body alone.
  kid:  whose numbers to build from: tools/art3d/kids/<id>.py (default baked). The rig, the moves, the cap and the
        ball here are shared by every kid.
tools/art3d/bake.sh runs the whole thing; .claude/skills/bake-player has how to make a new kid with it.
Also writes <out-dir>/kid.blend (the model, rig and keyed moves, to open and look at).

Everything is made here from numbers: no bought, downloaded or generated meshes. Sizes are in art
pixels (one art pixel = 0.01 Blender units); the kid faces -Y and his feet are on z = 0.
- The body is one mesh of round parts (capsule limbs, round joints, a lofted torso). Clothes are
  materials painted on that skin, never shells over it. A material is a colour region of the game.
- The rig is a game humanoid with IK arms and legs, pole targets and twist bones.
- The camera never moves: for each direction the root bone turns. The root is snapped to whole art
  pixels. Rendered at final size with no anti-aliasing (Cycles, one sample, a 0.01 px box filter).
- Two passes a frame: <name>_data.png (red: material, green: body part, blue: depth) and
  <name>_light.png (plain white lit by one hard sun from the upper left, with cast shadows).
  frames.json has where the feet, hands and ball are in each frame.
tools/art3d/bake_toon.py turns the passes into shaded, outlined pixel art and the game's sheet.
"""
import json, math, os, runpy, sys
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Matrix, Vector

ARGS = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
OUT = ARGS[0] if ARGS else "/tmp/bake"
WHAT = ARGS[1] if len(ARGS) > 1 else "all"
SS = int(ARGS[2]) if len(ARGS) > 2 else 1
HEAD3D = "nohead" not in ARGS  # (nohead: the body alone)
# What he's baked wearing: wear=<item> (bake.sh gear), and whatever his file says he always wears (WEARS: a body
# drawn with a headband, glasses or a cap). A hat presses his hair flat and hides it above its rim.
WEAR = next((a[5:] for a in ARGS if a.startswith("wear=")), "cap" if "cap" in ARGS else None)
KID_ID = next((a[4:] for a in ARGS if a.startswith("kid=")), "baked")
ONLY = next((a[5:].split(",") for a in ARGS if a.startswith("only=")), None)  # just these moves, added to a work dir that has the rest (bake.sh move)
LAG = next((float(a[4:]) for a in ARGS if a.startswith("lag=")), None)  # (to try a hair lag without changing his file)
KID = runpy.run_path(os.path.join(os.path.dirname(os.path.abspath(__file__)), "kids", KID_ID + ".py"))  # what makes this kid this kid
os.makedirs(OUT, exist_ok=True)
WEARS = KID.get("WEARS") or {}  # {item: (its two materials)}: what's part of this body, in the body's own colours
WORN = {**WEARS, **({WEAR: ("gear1", "gear2")} if WEAR else {})}
HATS = {"cap": 74.2, "backcap": 74.2, "beanie": 72.6, "santa": 72.6}  # each hat's rim: the height it comes down to
CAP = next((i for i in WORN if i in HATS), None)  # the hat he has on, if any (with flat hat hair under it)
BACKCAP = CAP == "backcap"

U = 0.01  # one art pixel, in Blender units
FW, FH, FOOT = 128, 152, (64, 132)  # the frame in art pixels, and where the root (between his feet) sits in it
SIZE = KID["SIZE"]
ELEVATION = 12  # degrees the camera looks down, as Orson's sheets (tools/art3d/render_body.py)
CAM_DIST = 10
DEPTH = (CAM_DIST - 0.6, CAM_DIST + 0.6)  # the depth pass maps this range to 0..1
# The root's turn for each of the game's 8 directions (f faces the camera; the camera itself never turns).
DIRS = {"f": 0, "fl": -45, "l": -90, "bl": -135, "b": 180, "br": 135, "r": 90, "fr": 45}
TEST_DIRS = ("fl", "br", "f")
SUN = Vector((0.55, 0.5, -0.67))  # the way the light travels: from the upper left, in front

# Materials: name -> (the game's colour region, a colour to look at in Blender). Region 0 is kept as drawn.
MATS = {
    "skin": (1, None), "hair": (2, None), "hairdark": (2, None), "hairlight": (2, None), "hairshade": (2, None), "jersey": (3, None), "team": (4, None),
    "shorts": (4, None),  # the team colour too, but marked as shorts in the region map: a player can give them a colour of their own
    "shoes": (5, None), "sock": (0, None), "eye": (0, None), "sole": (0, None),
    "ball": (0, "#d9692b"), "line": (0, "#3a2420"), "gear1": (0, "#3157b5"), "gear2": (0, "#22408f"), "white": (0, "#f4f1ea"), "mouth": (0, None),
}
MATS = {n: (region, colour or KID["COLOURS"][n]) for n, (region, colour) in MATS.items()}  # (the kid's own colours come from his file)
MAT_ID = {n: i + 1 for i, n in enumerate(MATS)}
PARTS = {"torso": 1, "head": 2, "armR": 3, "armL": 4, "legR": 5, "legL": 6, "ball": 7, "cap": 9, "hair": 8, "brim": 10, "hood": 11}

scene = bpy.context.scene
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o)

# ---------------------------------------------------------------- shapes (plain lists of points and faces)


def rings_mesh(pole_a, pole_b, rings):
    """A closed tube through `rings` (each a list of points), with a fan to a pole at each end."""
    n = len(rings[0])
    verts = [pole_a] + [p for r in rings for p in r] + [pole_b]
    faces = [(0, 1 + (i + 1) % n, 1 + i) for i in range(n)]
    for k in range(len(rings) - 1):
        a, b = 1 + k * n, 1 + (k + 1) * n
        faces += [(a + i, a + (i + 1) % n, b + (i + 1) % n, b + i) for i in range(n)]
    last = 1 + (len(rings) - 1) * n
    faces += [(last + i, last + (i + 1) % n, len(verts) - 1) for i in range(n)]
    return verts, faces


def capsule(a, b, ra, rb, seg=14, hemi=4, flat_a=False, flat_b=False):
    """A tapered capsule from a to b. Also gives each point's place along it, 0 at a to 1 at b."""
    a, b = Vector(a), Vector(b)
    z = b - a
    length = z.length
    z.normalize()
    x = z.orthogonal().normalized()
    y = z.cross(x)
    prof = []  # (distance along from a, radius)
    if flat_a:
        prof.append((0, ra))
    else:
        prof += [(-ra * math.sin(math.pi / 2 * (1 - i / hemi)), ra * math.cos(math.pi / 2 * (1 - i / hemi))) for i in range(1, hemi + 1)]
    prof += [(length * t, ra + (rb - ra) * t) for t in (0.25, 0.5, 0.75)]
    if flat_b:
        prof.append((length, rb))
    else:
        prof += [(length + rb * math.sin(math.pi / 2 * i / hemi), rb * math.cos(math.pi / 2 * i / hemi)) for i in range(hemi)]
    ring = lambda h, r: [a + z * h + (x * math.cos(2 * math.pi * i / seg) + y * math.sin(2 * math.pi * i / seg)) * r for i in range(seg)]
    verts, faces = rings_mesh(a - z * (0 if flat_a else ra), b + z * (0 if flat_b else rb), [ring(h, r) for h, r in prof])
    along = [min(1, max(0, (v - a).dot(z) / length)) for v in verts]
    return verts, faces, along


def ellipsoid(c, half, seg=18, rings=9, rot=None, keep=None):
    """An ellipsoid at c with these half-sizes. keep(point): only faces whose middle passes stay."""
    c = Vector(c)
    m = (rot or Matrix.Identity(3)) @ Matrix.Diagonal(half)
    lat = [math.pi * (k + 1) / (rings + 1) - math.pi / 2 for k in range(rings)]
    ring = lambda t: [c + m @ Vector((math.cos(t) * math.cos(2 * math.pi * i / seg), math.cos(t) * math.sin(2 * math.pi * i / seg), math.sin(t))) for i in range(seg)]
    verts, faces = rings_mesh(c + m @ Vector((0, 0, -1)), c + m @ Vector((0, 0, 1)), [ring(t) for t in lat])
    if keep:
        mid = lambda f: sum((verts[i] for i in f), Vector()) / len(f)
        faces = [f for f in faces if keep(mid(f))]
    return verts, faces


def loft(rows, seg=40, per=1):
    """A body of stacked ovals: rows of (z, half-width, half-depth, y), with a ring every art pixel
    between them (`per` rings a pixel) so clothes can be painted on with clean edges."""
    fine = []
    for a, b in zip(rows, rows[1:]):
        n = max(1, round((b[0] - a[0]) * per))
        fine += [tuple(x + (y - x) * i / n for x, y in zip(a, b)) for i in range(n)]
    rows = fine + [rows[-1]]
    ring = lambda z, rx, ry, y: [Vector((rx * math.cos(2 * math.pi * i / seg), y + ry * math.sin(2 * math.pi * i / seg), z)) for i in range(seg)]
    z0, _, _, y0 = rows[0]
    z1, _, _, y1 = rows[-1]
    return rings_mesh(Vector((0, y0, z0 - 0.8)), Vector((0, y1, z1 + 0.8)), [ring(*r) for r in rows])


class Build:
    """Collects shapes into one mesh: each face has a material and a body part, each point its bone weights."""

    def __init__(self):
        self.verts, self.faces, self.fmat, self.fpart, self.weights = [], [], [], [], []

    def add(self, shape, mat, part, weight):
        """mat: a name, or (face middle) -> name. weight: a bone name, or (point, index) -> {bone: weight}."""
        verts, faces = shape[0], shape[1]
        base = len(self.verts)
        self.verts += verts
        for i, v in enumerate(verts):
            self.weights.append({weight: 1.0} if isinstance(weight, str) else weight(v, i))
        for f in faces:
            self.faces.append(tuple(base + i for i in f))
            mid = sum((verts[i] for i in f), Vector()) / len(f)
            self.fmat.append(mat if isinstance(mat, str) else mat(mid))
            self.fpart.append(PARTS[part])

    def make(self, name):
        me = bpy.data.meshes.new(name)
        me.from_pydata([v * U for v in self.verts], [], self.faces)
        names = list(MATS)
        for n in names:
            me.materials.append(materials[n])
        bake = me.color_attributes.new("bake", "FLOAT_COLOR", "CORNER")
        for p in me.polygons:
            p.use_smooth = True
            p.material_index = names.index(self.fmat[p.index])
            for li in p.loop_indices:
                bake.data[li].color = (MAT_ID[self.fmat[p.index]] / 16, self.fpart[p.index] / 16, 0, 1)
        me.update()
        o = bpy.data.objects.new(name, me)
        scene.collection.objects.link(o)
        groups = {}
        for i, w in enumerate(self.weights):
            for bone, x in w.items():
                if x > 0.001:
                    if bone not in groups:
                        groups[bone] = o.vertex_groups.new(name=bone)
                    groups[bone].add([i], x, "REPLACE")
        return o


def hexrgb(h):
    c = [int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1]


materials = {}
for n, (_region, colour) in MATS.items():
    m = bpy.data.materials.new(n)
    m.diffuse_color = hexrgb(colour)
    materials[n] = m

# ---------------------------------------------------------------- the kid, standing in a T
# Joints (his left is +X; the right side is mirrored).
HIP, KNEE, ANKLE = Vector((6, 0, 30)), Vector((6.5, -0.8, 17.5)), Vector((7, 0, 5))
BALL_OF_FOOT, TOE_TIP = Vector((7, -6.5, 1.5)), Vector((7, -10.5, 1.5))
SHOULDER, ELBOW, WRIST, HAND_TIP = Vector((12, 0, 52)), Vector((25, 0.8, 52)), Vector((36.5, 0, 52)), Vector((41.5, 0, 52))
SPINE = [33, 40, 47, 54]  # where spine_01, spine_02, spine_03 and the neck start
HEAD_Z = 59
mx = lambda v, s: Vector((v.x * s, v.y, v.z))


def smooth(t):
    t = min(1, max(0, t))
    return t * t * (3 - 2 * t)


def torso_weights(v, _i):
    """Blends pelvis, spine_01, spine_02, spine_03 by height, so the body bends as one piece."""
    t = [smooth((v.z - z) / 5 + 0.5) for z in SPINE[:3]]
    return {"pelvis": 1 - t[0], "spine_01": t[0] * (1 - t[1]), "spine_02": t[0] * t[1] * (1 - t[2]), "spine_03": t[0] * t[1] * t[2]}


NECK_W, NECK_D = KID["NECKLINE"]
LIMBS = KID["LIMBS"]


def scoop(p, grow=0.0):
    """Bare skin above the singlet: his neck, a shallow scoop at the back and a deeper, round one at the front
    (half an oval: a straight-bottomed one read as a square neck)."""
    if p.z > 55.3 - grow:
        return True
    if p.y >= 0:
        return p.z > 53.4 - grow and abs(p.x) < 3.8 + grow
    return (p.x / (NECK_W + grow)) ** 2 + ((55.3 - p.z) / (NECK_D + grow)) ** 2 < 1


def torso_paint(p):
    if p.z < 33.6:
        return "jersey" if abs(p.y) < 2.2 and abs(p.x) > 6 else "shorts"  # a pale stripe down each side
    if scoop(p):
        return "skin"
    if scoop(p, 1.3) or (p.z > 50.5 and abs(p.x) > 9.8):
        return "team"  # trim round the collar and the armholes
    return "jersey"


kid = Build()
kid.add(loft(KID["TORSO"]), torso_paint, "torso", torso_weights)


def over_torso(out, low=33.6, high=56.0, top=None, seg=40, per=1):
    """A shell `out` art pixels off his torso between two heights (a print on his jersey, a hoodie over it)."""
    rows = sorted(KID["TORSO"])
    at = lambda z: next(tuple(x + (y - x) * (z - a[0]) / (b[0] - a[0]) for x, y in zip(a, b)) for a, b in zip(rows, rows[1:]) if a[0] <= z <= b[0])
    cut = [at(low)] + [r for r in rows if low < r[0] < high] + [at(high)]
    return loft([(z, w + out, d + out, m) for z, w, d, m in cut] + ([top] if top else []), seg=seg, per=per)


def flank(p):
    """Where a point of his jersey lies round his body, in degrees: 0 at his side, 90 the middle of his chest, -90 of his back."""
    return math.degrees(math.atan2(-p.y / 6.3, abs(p.x) / 10.0))


def stripes_at(p):
    """Two stripes: one down each side of his chest and of his back, hem to shoulder, clear of his number."""
    return 25 < abs(flank(p)) < 45 and not scoop(p, 1.3)


# A lightning bolt down each side of his jersey, under his arm (his number has his chest and back): two slanted
# strokes, the lower one starting back from where the upper ends and running to a point. (flank degrees, height)
BOLT = [((34, 50.4), (-14, 42.4), 11.5, 11.5), ((22, 45.0), (-24, 34.2), 12.5, 1.5)]


def bolt_at(p):
    u, z = flank(p), p.z
    for (u0, z0), (u1, z1), w0, w1 in BOLT:
        t = (z0 - z) / (z0 - z1)
        if 0 <= t <= 1 and abs(u - (u0 + (u1 - u0) * t)) < (w0 + (w1 - w0) * t):
            return True
    return False


# Jersey prints: a thin, finely cut shell just over his jersey, only where the print is, so his body is the same mesh
# with or without it.
for item, (m1, m2) in WORN.items():
    if item in ("stripes", "bolt"):
        v, f = over_torso(0.3, 33.7, 54.0, seg=160, per=3)
        on = stripes_at if item == "stripes" else bolt_at
        mid = lambda face: sum((v[i] for i in face), Vector()) / len(face)
        kid.add((v, [face for face in f if len(face) == 4 and on(mid(face))]), m1, "torso", torso_weights)
    if item == "hoodie":
        # A hoodie over his singlet: its body from his neck down past his waistband (a band of the second colour at
        # the hem, two drawstrings), and the hood lying behind his neck. The sleeves are with his arms, below.
        kid.add(over_torso(0.9, 31.6, 54.3, top=(56.4, 4.7, 4.5, 0.9)),
                lambda p, m1=m1, m2=m2: m2 if p.z < 33.3 or (p.y < 0 and abs(abs(p.x) - 1.7) < 0.75 and 48.0 < p.z < 53.6) else m1, "torso", torso_weights)
        kid.add(ellipsoid((0, 6.4, 54.6), (7.0, 3.5, 4.4)), lambda p, m1=m1, m2=m2: m2 if p.z > 57.3 and p.y < 7.2 else m1, "hood", "spine_03")
kid.add(capsule((0, 1.4, 54), (0, 3.2, 63), LIMBS["neck"], LIMBS["neck"]), "skin", "torso", "neck")  # set back under his head, so his chin and jaw stand clear of it
# The head, from the kid's file: a skull, a face of stacked ovals, ears and a nose. The face itself (eyes, brows,
# mouth) is too small to model: bake_toon.py stamps a drawn one at FACE, a point between his eyes.
if HEAD3D:
    kid.add(ellipsoid(*KID["SKULL"], seg=24, rings=13), "skin", "head", "head")
if HEAD3D:
    kid.add(loft(KID["FACE_ROWS"], seg=32), "skin", "head", "head")
for s in ((-1, 1) if HEAD3D else ()):
    kid.add(ellipsoid(mx(Vector(KID["EAR"][0]), s), KID["EAR"][1]), "skin", "head", "head")
if HEAD3D:
    kid.add(ellipsoid(*KID["NOSE"], seg=10, rings=5), "skin", "head", "head")
FACE = Vector(KID["FACE"])
# Where his features sit on his head (so they turn with it; bake_toon.py draws each one where it lands).
SKULL_C, SKULL_R = (Vector(v) for v in KID["FEATURE_SKULL"])
FEATURES = KID["FEATURES"]


# Hair that grows out from a crown (where, how big and how it swirls are in the kid's file). It reads as clumps, not strands (flow first, then clumps, then the outline): a smooth
# shell painted in strands along the flow, and on it rings of locks that lie along the same flow, thick at
# the root and pointed, their tips lifting off his head so the outline is soft spikes all pointing the way
# the hair grows. Low at the back and under the locks it's the dark tone. (Under a cap: the same hair, only what shows below its rim.)
HAIR = KID["HAIR"]
HAIR_C = Vector(HAIR["middle"])
HAIR_R = Vector(HAIR.get("half_under_cap", HAIR["half"]) if CAP else HAIR["half"])
CAP_RIM = HATS.get(CAP, 74.2)
# below the hat's rim: the little of his hair a deep hat leaves showing, at the back and behind his ears (and, in a
# cap worn backwards, the bit of fringe in the opening over his forehead)
under_cap = lambda p: p.z < CAP_RIM + 0.6 or (BACKCAP and p.y < -7 and abs(p.x) < 4.4 and p.z < 79.2)
CROWN = Vector(HAIR["crown"]).normalized()
CROWN_U = CROWN.orthogonal().normalized()
CROWN_V = CROWN.cross(CROWN_U)
# (what a kid's hair doesn't have, his file leaves out: no part, no locks, no spikes, a smooth shell, a straight hairline)
SWIRL, STRANDS, PART_X, REACH = HAIR.get("swirl", 0), HAIR.get("strands", "0"), HAIR.get("part"), HAIR.get("reach", 0.66)
SWELL, WAVE = HAIR.get("swell", 1), HAIR.get("wave", 0.9)
LINE = HAIR["line"]


def strand(d):
    """Where a direction from the middle of his hair lies in the flow: (which strand, 0..2pi; how far from the crown)."""
    far = CROWN.angle(d)
    return (math.atan2(d.dot(CROWN_V), d.dot(CROWN_U)) + SWIRL * far) % (2 * math.pi), far


def hair_dir(p):
    d = p - HAIR_C
    return Vector((d.x / HAIR_R.x, d.y / HAIR_R.y, d.z / HAIR_R.z)).normalized()


def hair_at(d, out=0.0):
    """The point of the hair's shell in direction d (a unit vector), `out` art pixels off it."""
    s, far = strand(d)
    swell = 0 if CAP else SWELL * smooth(far / 0.9) * (0.05 * math.sin(5 * s) + 0.03 * math.sin(11 * s + 1.3))
    return HAIR_C + Vector((d.x * HAIR_R.x, d.y * HAIR_R.y, d.z * HAIR_R.z)) * (1 + swell) + d * out


def flow(s, far):
    """The direction, from the middle of his hair, of the point `far` radians from the crown along strand s."""
    a = s - SWIRL * far
    return math.cos(far) * CROWN + math.sin(far) * (math.cos(a) * CROWN_U + math.sin(a) * CROWN_V)


def hairline(p, LINE=LINE):
    """Over the forehead (lower on his left: the fringe sweeps across), up and over the ears, down to the nape."""
    front = smooth((-p.y + 2) / 7.5) * (1 - LINE.get("temples", 0) * smooth((abs(p.x) - 6.0) / 2.5))  # (`temples`: how much of the forehead's rise is left out at his temples, so the hair comes down in front of his ears)
    ear = (1 - smooth(abs(p.y - 2.6) / 5)) * (1 - front)
    if CAP and not under_cap(p):
        return False
    back = smooth((p.y - 5.5) / 5)
    return p.z > LINE["base"] + (LINE["forehead"] - LINE.get("slant", 0) * p.x + WAVE * math.sin(p.x * 1.25 + 0.8)) * front + LINE["ears"] * ear - (LINE["nape"] + LINE.get("point", 0) * (1 - smooth(abs(p.x) / 5.5))) * back  # (`point`: how much lower the middle of the nape comes, to a point)  # (and well down the back of his head)


def hair_tone(p, tone):
    """Dark low at the back and behind his ears, where the light doesn't reach."""
    return "hairdark" if p.z < 69.5 + 0.35 * (p.y - 3) and p.y > 0.5 else tone


# Tones by place, not by lock (a tone picked per lock read as patchwork): his hair is one colour, with a band of
# light round the crown where the sun catches it (`halo`: from and to, in radians from the crown), a line of
# shade between each clump and the next (`clumps`: how many round the crown), shade under each lock, and
# the dark tone low at the back. A kid's file without `clumps` keeps the older strands.
CLUMPS, HALO = HAIR.get("clumps", 0), HAIR.get("halo", (0, 0))
LOCK_R = HAIR.get("lock", 2.5)  # how thick a lock is at its root
JITTER = HAIR.get("jitter", 1)  # how uneven the locks are (1: as first made; 0: every lock the same)


def band(p):
    s, far = strand(hair_dir(p))
    across = (s / (2 * math.pi) * CLUMPS) % 1  # where across its clump
    if far > 0.3 and across < HAIR.get("row", 0.13):  # (`row`: how much of each clump is the line of shade beside it)
        return hair_tone(p, "hairshade")
    return hair_tone(p, "hairlight" if HALO[0] < far < HALO[1] and 0.4 < across < 0.8 else "hair")  # (the light is a streak down the middle of each clump)


def hair_paint(p):
    if PART_X is not None and abs(p.x - PART_X) < 1.0 and p.y < 3.5 and p.z > 71:
        return "hairdark"  # the part
    if CLUMPS:
        return band(p)
    s, far = strand(hair_dir(p))
    return hair_tone(p, ("hair", "hairshade", "hairlight")[int(STRANDS[int(s / (2 * math.pi) * len(STRANDS)) % len(STRANDS)])] if far > 0.2 else "hair")


def hair_shell(seg=64, rings=34):
    lat = [math.pi * (k + 1) / (rings + 1) - math.pi / 2 for k in range(rings)]
    ring = lambda t: [hair_at(Vector((math.cos(t) * math.cos(2 * math.pi * i / seg), math.cos(t) * math.sin(2 * math.pi * i / seg), math.sin(t)))) for i in range(seg)]
    verts, faces = rings_mesh(hair_at(Vector((0, 0, -1))), hair_at(Vector((0, 0, 1))), [ring(t) for t in lat])
    mid = lambda f: sum((verts[i] for i in f), Vector()) / len(f)
    return verts, [f for f in faces if hairline(mid(f))]


if HEAD3D:
    kid.add(hair_shell(), hair_paint, "hair", "hair")
# A fade: the sides and back cropped close under a longer top. `fade` is a second, close shell (its own
# `middle`, `half` and `line`, like a cropped kid's hair) in the shade tone; the hair proper then has a high
# hairline all round, so it sits on top and is narrower than a full head of hair.
FADE = HAIR.get("fade")
if HEAD3D and FADE:
    f_c, f_r = Vector(FADE["middle"]), Vector(FADE["half"])
    f_at = lambda d: f_c + Vector((d.x * f_r.x, d.y * f_r.y, d.z * (f_r.z if d.z > 0 else FADE.get("low", f_r.z))))  # (`low`: how far down the shell runs below its middle; deeper keeps it outside the back of his head down to his neck)
    seg, rings = 64, 34
    f_ring = lambda t: [f_at(Vector((math.cos(t) * math.cos(2 * math.pi * i / seg), math.cos(t) * math.sin(2 * math.pi * i / seg), math.sin(t)))) for i in range(seg)]
    f_verts, f_faces = rings_mesh(f_at(Vector((0, 0, -1))), f_at(Vector((0, 0, 1))), [f_ring(math.pi * (k + 1) / (rings + 1) - math.pi / 2) for k in range(rings)])
    f_mid = lambda f: sum((f_verts[i] for i in f), Vector()) / len(f)
    kid.add((f_verts, [f for f in f_faces if hairline(f_mid(f), FADE["line"]) and (not CAP or under_cap(f_mid(f)))]), lambda p: hair_tone(p, "hair" if p.z > FADE.get("light_above", 999) else FADE.get("tone", "hairshade")), "hair", "hair")  # (`light_above`: the height where the fade meets the top and is still his hair's own tone)
if HEAD3D:
    LOCKS = HAIR.get("locks", ())
    i = 0
    for r, (far, n) in enumerate(LOCKS):
        for k in range(n):
            s = 2 * math.pi * (k + 0.5 * (r % 2) + 0.13 * JITTER * math.sin(i * 2.4)) / n
            i += 1
            a, m, b = (hair_at(flow(s, far + REACH * t), lift) for t, lift in ((0, -0.6), (0.6, 0.4), (1, 1.8 + (i * 7 % 3) * 0.8 * JITTER)))
            fringe = m.y < -4 and m.z < 80
            tip = hair_at(flow(s, far + REACH * 1.1))
            over_ear = abs(tip.y - 2.6) < 5.5 and tip.z < 73 and abs(tip.x) > 6
            if not hairline(m) or over_ear or not (fringe or hairline(tip)):
                continue  # (it would lie on his face or his ears; only the fringe hangs over the hairline)
            if CAP:
                continue  # (no loose locks under a cap)
            if PART_X is not None and m.y < 2.5 and m.z > 72:
                # In front of his crown the hair is parted, a little to his left: each side is brushed away
                # from the part and down, the long side across his forehead.
                away = -1 if m.x < PART_X else 1
                reach = 0.62 if away < 0 else 0.42
                at = lambda t, lift: hair_at((hair_dir(a) + Vector((away * reach, -0.22, -0.3 if away < 0 else -0.34)) * t).normalized(), lift)
                m, b = at(0.6, 0.4), at(1, 1.6 + (i * 7 % 3) * 0.7)
                tip = at(1.1, 0)
                if a.x * away < PART_X * away + 1.3 or not hairline(at(0.45, 0)) or (abs(tip.y - 2.6) < 5.5 and tip.z < 74.5 and abs(tip.x) > 6):
                    continue
                fringe = True
            elif fringe or m.y > 5:
                b = hair_at(flow(s, far + REACH), 0.7)  # the fringe lies on his forehead and the back lies close: his head is no deeper than it is tall
            if not fringe or (m.z > 80 and b.z > a.z - 1):
                b += Vector((0, 0, 2.0 * smooth((m.z - 70) / 9)))  # up top the tips stand up: his hair sticks up, it doesn't hang
            high = far < 1.1
            tone = (("hair", "hairshade", "hairlight", "hair", "hairshade", "hair", "hairlight") if high else ("hair", "hairshade", "hair", "hairdark", "hairlight", "hairshade", "hair"))[(i * 3 + r) % 7]
            # (each lock has a streak of the next tone along it: finer strands than the locks themselves)
            streak = {"hairlight": "hair", "hair": "hairshade", "hairshade": "hair", "hairdark": "hairshade"}[tone]
            axis = (b - a).normalized()
            side_x = axis.orthogonal().normalized()
            side_y = axis.cross(side_x)
            turn0 = i * 1.7

            out_n = hair_dir(a)

            def lock_paint(p, tone=tone, streak=streak, a=a, sx=side_x, sy=side_y, t0=turn0, axis=axis, out_n=out_n):
                if CLUMPS:  # the place's tone, and shade on the lock's underside so it stands off the hair under it
                    o = (p - a) - axis * (p - a).dot(axis)
                    return hair_tone(p, "hairshade") if o.length > 0.3 and o.dot(out_n) < -0.35 * o.length else band(p)
                around = (math.atan2((p - a).dot(sy), (p - a).dot(sx)) + t0) % (2 * math.pi)
                return hair_tone(p, streak if around % (math.pi) < 1.0 else tone)
            kid.add(capsule(a, b, LOCK_R, 0.4, seg=12, hemi=3), lock_paint, "hair", "hair")
    # The spikes that stand up along the top of his head, all leaning a little back and out from the middle.
    SPIKES = HAIR.get("spikes", ())
    for i, (sx, sy, long) in enumerate(() if CAP else SPIKES):
        if PART_X is not None and abs(sx * HAIR_R.x - PART_X) < 1.8 and sy < 0.3:
            continue  # (none standing in the part)
        d = Vector((sx, sy, math.sqrt(max(0.05, 1 - sx * sx - sy * sy)))).normalized()
        root = hair_at(d, -1.0)
        way = (d * 0.55 + Vector((0, 0.22, 0.75))).normalized()
        kid.add(capsule(root, root + way * (long + 1.0), 1.9, 0.3, seg=10, hemi=3), "hair" if CLUMPS else ("hair", "hairlight", "hairshade", "hairlight")[i % 4], "hair", "hair")

# Tufts: the spiky outline. Rings of thick pointed tufts all over the top of his hair, each growing out and up
# from the shell with its base wide enough to meet its neighbours, so from any side the outline is one even
# row of points (a few thin spikes standing on a smooth top read as random prongs). `tufts`: rings down from
# the top, (how far down in radians, how many round, how long); `tuft`: (how thick at the root, how much it
# points straight out from his head, the rest being up and a little back).
if HEAD3D and not CAP:
    T_R, T_OUT = HAIR.get("tuft", (3.0, 0.6))
    n_t = 0
    for ring, (down, count, long) in enumerate(HAIR.get("tufts", ())):
        for k in range(count):
            turn = 2 * math.pi * (k + 0.5 * (ring % 2)) / count
            d = Vector((math.sin(down) * math.cos(turn), math.sin(down) * math.sin(turn), math.cos(down)))
            root = hair_at(d, -1.2)
            n_t += 1
            if not hairline(hair_at(d)):
                continue
            way = (d * T_OUT + Vector((0, 0.15, 1)) * (1 - T_OUT)).normalized()
            tip = root + way * (long * (1 if n_t % 2 else 0.8) + 1.2)  # (every second one a little shorter)
            if tip.y < -8 and tip.z < HAIR.get("clear_below", 77):
                continue  # (it would hang in front of his face: the fringe is the locks' job)
            tones = HAIR.get("tuft_tones", ("hair",))  # (one tone unless his file gives a run of them: chunks of light and shade, tuft by tuft, for messy hair)
            kid.add(capsule(root, tip, T_R, 0.3, seg=10, hemi=3), lambda p, tone=tones[n_t * 3 % len(tones)]: hair_tone(p, tone), "hair", "hair")

# Pieces: whatever else his hair has, shape by shape from his file: a ponytail, buns, braids, the long back of a
# mullet, the tie that holds them. Each is a `tube` (from, to, radius at each end) or a `ball` (middle, half-sizes)
# in a `tone` (a hair tone, or a colour region for a tie). `hat=False`: a hat hides it; `hat="only"`: it's there only under a hat.
for piece in HAIR.get("pieces", ()) if HEAD3D else ():
    if (CAP and not piece.get("hat", True)) or (piece.get("hat") == "only" and not CAP):
        continue  # (`hat="only"`: what shows instead under a hat, like buns worn low)
    tone = piece.get("tone", "hair")
    paint = (lambda p, tone=tone: hair_tone(p, tone)) if tone.startswith("hair") and not piece.get("flat") else tone
    shape = capsule(*piece["tube"], seg=12, hemi=3) if "tube" in piece else ellipsoid(*piece["ball"], seg=16, rings=8)
    kid.add(shape, paint, "hair", piece.get("bone", "hair"))

for side, s in (("L", 1), ("R", -1)):
    hip, knee, ankle = mx(HIP, s), mx(KNEE, s), mx(ANKLE, s)
    leg, arm = "leg" + side, "arm" + side
    twist = lambda bone: (lambda along: (lambda v, i: {bone: 1.0} if along[i] < 0.5 else {bone.replace(".", "_twist."): 1.0}))
    # Shorts legs: part of the same skin, painted the team colour, a little wider than the thigh.
    kid.add(capsule(hip, hip.lerp(knee, 0.86), *LIMBS["shorts_leg"], flat_b=True), lambda p: "jersey" if abs(p.y) < 2.2 and p.x * s > hip.x * s + 3 else "shorts", leg, f"upper_leg.{side}")
    c = capsule(hip, knee, *LIMBS["upper_leg"])
    kid.add(c, "skin", leg, twist(f"upper_leg.{side}")(c[2]))
    kid.add(capsule(knee, ankle, *LIMBS["lower_leg"]), "skin", leg, f"lower_leg.{side}")
    kid.add(capsule(knee.lerp(ankle, 0.6), ankle, *LIMBS["sock"], flat_a=True), "sock", leg, f"lower_leg.{side}")
    # Sneakers: an upper, a collar round the ankle and a pale sole.
    kid.add(ellipsoid((ankle.x, -3.4, 3.6), (4.3, 7.6, 3.5)), "shoes", leg, f"foot.{side}")
    kid.add(ellipsoid((ankle.x, 0.6, 5.2), (3.9, 4.0, 3.5)), "shoes", leg, f"foot.{side}")
    kid.add(ellipsoid((ankle.x, -3.4, 1.2), (4.5, 7.9, 1.2)), "sole", leg, f"foot.{side}")
    # Arms: bare (a singlet), a round shoulder, and a mitten hand with a thumb.
    sh, el, wr = mx(SHOULDER, s), mx(ELBOW, s), mx(WRIST, s)
    kid.add(ellipsoid(sh, LIMBS["shoulder"]), "skin", arm, f"upper_arm.{side}")
    c = capsule(sh, el, *LIMBS["upper_arm"])
    kid.add(c, "skin", arm, twist(f"upper_arm.{side}")(c[2]))
    kid.add(capsule(el, wr, *LIMBS["lower_arm"]), "skin", arm, f"lower_arm.{side}")
    # A flat hand (thin from back to palm; the palm faces down in the T): palm, fingers held together and
    # curling a little towards the palm, and a thumb in front.
    kid.add(ellipsoid(wr + Vector((2.7 * s, 0, 0)), (3.2, 3.0, 1.7)), "skin", arm, f"hand.{side}")
    kid.add(ellipsoid(wr + Vector((5.7 * s, 0.1, -0.5)), (2.9, 2.8, 1.4), rot=Matrix.Rotation(math.radians(14 * s), 3, "Y")), "skin", arm, f"hand.{side}")
    kid.add(ellipsoid(wr + Vector((2.9 * s, -3.1, -0.4)), (1.9, 1.3, 1.1), seg=10, rings=5), "skin", arm, f"hand.{side}")
    # Gear on his arms and legs: part of his skin's mesh so it bends with him, a little fatter than the limb.
    for item, (m1, m2) in WORN.items():
        if item == "wrist":  # a sweatband on each wrist
            kid.add(capsule(el.lerp(wr, 0.66), el.lerp(wr, 0.93), LIMBS["lower_arm"][1] + 0.75, LIMBS["lower_arm"][1] + 0.7, flat_a=True, flat_b=True), m1, arm, f"lower_arm.{side}")
        if item == "sleeve" and side == "R":  # a sleeve on his shooting arm, from above the elbow to the wrist
            kid.add(capsule(sh.lerp(el, 0.45), el, LIMBS["upper_arm"][0] + 0.2, LIMBS["upper_arm"][1] + 0.55, flat_a=True), lambda p: m2 if p.x * s < sh.lerp(el, 0.45).x * s + 1.4 else m1, arm, f"upper_arm.{side}")
            kid.add(capsule(el, el.lerp(wr, 0.9), LIMBS["lower_arm"][0] + 0.55, LIMBS["lower_arm"][1] + 0.5, flat_b=True), m1, arm, f"lower_arm.{side}")
        if item == "socks":  # long socks to just under the knee, a band of the second colour at the top
            top = knee.lerp(ankle, 0.2)
            kid.add(capsule(top, ankle, LIMBS["lower_leg"][0] + 0.45, LIMBS["sock"][1] + 0.4, flat_a=True), lambda p: m2 if top.z - 3.6 < p.z < top.z - 1.2 else m1, leg, f"lower_leg.{side}")
        if item == "hightops":  # the whole shoe in the item's colour, a tall collar over the ankle, a strap round it
            kid.add(ellipsoid((ankle.x, -3.4, 3.7), (4.45, 7.75, 3.6)), m1, leg, f"foot.{side}")
            kid.add(ellipsoid((ankle.x, 0.6, 5.3), (4.05, 4.15, 3.6)), m1, leg, f"foot.{side}")
            kid.add(capsule((ankle.x, 0.7, 4.6), (ankle.x, 0.9, 10.4), 4.3, 3.7, flat_b=True), lambda p: m2 if 8.0 < p.z < 9.6 else m1, leg, f"lower_leg.{side}")
        if item == "flames":  # the whole shoe in the item's colour, with flames of the second licking back from the toe
            def flame(p, m1=m1, m2=m2):
                d = p.y + 11.15  # how far back from the tip of the toe
                lick = 1 - ((d - 2.6) / 3.7) % 1 if d > 2.6 else 1  # each tongue: tall at its front, sloping away behind
                return m2 if p.z < 2.3 + 5.0 * lick * max(0.45, 1 - d / 15) else m1
            kid.add(ellipsoid((ankle.x, -3.4, 3.7), (4.45, 7.75, 3.6), seg=36, rings=18), flame, leg, f"foot.{side}")
            kid.add(ellipsoid((ankle.x, 0.6, 5.3), (4.05, 4.15, 3.6), seg=24, rings=12), flame, leg, f"foot.{side}")
        if item == "hoodie":  # its sleeves: shoulder to wrist, a little fatter than his arm, a cuff of the second colour
            kid.add(ellipsoid(sh, tuple(r + 0.8 for r in LIMBS["shoulder"])), m1, arm, f"upper_arm.{side}")
            c = capsule(sh, el, LIMBS["upper_arm"][0] + 0.8, LIMBS["upper_arm"][1] + 0.8)
            kid.add(c, m1, arm, twist(f"upper_arm.{side}")(c[2]))
            kid.add(capsule(el, el.lerp(wr, 0.92), LIMBS["lower_arm"][0] + 0.8, LIMBS["lower_arm"][1] + 0.9, flat_b=True),
                    lambda p, m1=m1, m2=m2, el=el, wr=wr: m2 if (p - el).dot(wr - el) / (wr - el).length_squared > 0.74 else m1, arm, f"lower_arm.{side}")
body = kid.make("kid")

# What he wears on his head: its own small model on the head bone, in two materials (gear1 and gear2 for an item of
# gear, which takes the player's colours; the body's own colours for something he always wears). No logos:
# made-up gear only.
cap_b = Build()
CAP_MID = Vector((0, 0.8, 0))
BRIM_Z = 74.2 + 1.2


def turned(shape):
    """A shape turned to face the back (a cap worn backwards)."""
    return ([Vector((-v.x, 2 * CAP_MID.y - v.y, v.z)) for v in shape[0]], *shape[1:])


def head_round(z, out):
    """His head with its hair at height z, as an oval `out` art pixels off it: (half-width, half-depth, middle)."""
    k = math.sqrt(max(0.05, 1 - ((z - HAIR_C.z) / HAIR_R.z) ** 2))
    return max(SKULL_R.x, HAIR_R.x * k) + out, max(SKULL_R.y, HAIR_R.y * k) + out, HAIR_C.y


for item, (m1, m2) in WORN.items():
    if item in ("cap", "backcap"):
        # A snapback cap: a structured crown with nearly upright sides and a flat top (boxy, not a dome), pulled
        # down deep (its rim just over his brows and the tops of his ears); a flat brim that follows the front of
        # the crown and sticks out a little wider than it; six panels, their seams a darker line up to the
        # button; and an opening at the back over the strap. Worn backwards it's the same cap turned round.
        way = turned if item == "backcap" else (lambda shape: shape)
        rim = 74.2
        crown_v, crown_f = loft([(rim, 10.4, 12.5, 0.7), (77.0, 10.7, 12.8, 0.7), (81.0, 10.7, 12.6, 0.8), (84.0, 10.2, 11.8, 0.9), (85.7, 8.6, 9.8, 1.0), (86.5, 5.4, 6.0, 1.0)], seg=36)
        crown_mid = lambda f: sum((crown_v[i] for i in f), Vector()) / len(f)
        cap_gap = lambda p: p.y > 8 and abs(p.x) < 4.6 and 75.8 < p.z < 79.4  # the opening at the back

        def crown_paint(p, m1=m1, m2=m2, rim=rim):
            if p.y > 8 and abs(p.x) < 5.4 and p.z < 75.8:
                return m2  # the strap
            column = int((math.atan2(p.y - CAP_MID.y, p.x) % (2 * math.pi)) / (2 * math.pi) * 36)
            return m2 if column % 6 == 3 and p.z > rim + 0.6 else m1  # a seam between two panels (one runs up the middle of the front)

        cap_b.add(way((crown_v, [f for f in crown_f if not cap_gap(crown_mid(f))])), crown_paint, "cap", "head")
        cap_b.add(way(ellipsoid((0, -13.6, BRIM_Z), (11.9, 8.6, 0.8), seg=32, rings=5, rot=Matrix.Rotation(math.radians(12), 3, "X"))),
                  lambda p, m1=m1, m2=m2: m2 if p.z < BRIM_Z - 0.2 + (-13.6 - p.y) * 0.21 else m1, "brim", "head")  # the brim (darker underneath), tipped up as far as the camera looks down, so it's seen edge on from the front and doesn't hide his eyes
        cap_b.add(ellipsoid((0, 1.0, 87.1), (1.5, 1.5, 0.7), seg=10, rings=5), m2, "cap", "head")  # the button on top
    if item == "beanie":
        # A beanie: a soft dome pulled down over his ears' tops, a turned-up cuff in the second colour, a bobble.
        rim = HATS["beanie"]
        cap_b.add(loft([(rim, 10.9, 12.9, 0.8), (76.4, 11.1, 13.1, 0.8), (81.0, 10.9, 12.8, 0.8), (84.6, 9.9, 11.4, 0.9), (87.2, 7.6, 8.6, 1.0), (88.7, 4.2, 4.8, 1.0)], seg=36),
                  lambda p, m1=m1, m2=m2, rim=rim: m2 if p.z < rim + 4.2 else m1, "cap", "head")
        cap_b.add(ellipsoid((0, 1.0, 90.6), (2.7, 2.7, 2.5), seg=12, rings=6), m2, "cap", "head")
    if item == "santa":
        # A Santa hat (Christmas, limited: shared/shop.js LIMITED): the beanie's dome with a deep fur cuff in the
        # second colour, its point flopped over to his left (away from his shooting hand) and a bobble on the end.
        # Red and white on everyone (content/gear.json `fixed`), whatever the player's colours.
        rim = HATS["santa"]
        cap_b.add(loft([(rim, 11.3, 13.3, 0.8), (77.2, 11.4, 13.4, 0.8), (77.3, 10.3, 12.2, 0.8), (81.5, 9.4, 11.0, 0.8), (85.0, 7.2, 8.4, 0.9), (87.6, 4.6, 5.2, 1.0)], seg=36),
                  lambda p, m1=m1, m2=m2, rim=rim: m2 if p.z < rim + 4.7 else m1, "cap", "head")
        # (kept inside the room each kid's packed frames have for the beanie, so his sheet needn't be packed again)
        cap_b.add(capsule((0.8, 1.0, 85.6), (7.6, 1.5, 87.7), 3.9, 2.3, seg=12), m1, "cap", "head")
        cap_b.add(capsule((7.6, 1.5, 87.7), (10.6, 1.8, 84.6), 2.3, 1.6, seg=10), m1, "cap", "head")
        cap_b.add(ellipsoid((10.9, 2.0, 82.0), (2.6, 2.6, 2.5), seg=12, rings=6), m2, "cap", "head")
    if item == "headband":
        # A sweatband round his head, over his hair: across his forehead above the brows, level round the back.
        # (a kid who always wears one can have his own: BAND = (bottom, top, how far off his hair) in his file)
        z0, z1, off = KID.get("BAND", (75.2, 78.4, 1.6)) if item in WEARS else (75.2, 78.4, 1.6)
        cap_b.add(loft([(z, *head_round(z, off)) for z in (z0, (z0 + z1) / 2, z1)], seg=40), m1, "cap", "head")
    if item in ("glasses", "shades", "goggles"):
        # Glasses: two round rims in front of his eyes, a bridge, and arms back to his ears. Sunglasses have dark
        # lenses filling the rims; goggles are one wide band with a strap round his head.
        ey, ez, r = -11.7, 68.9, 2.9
        for sx in (-1, 1):
            c = Vector((4.1 * sx, ey, ez))
            n = 10
            ring = [c + Vector((r * math.cos(2 * math.pi * k / n), 0, r * 0.92 * math.sin(2 * math.pi * k / n))) for k in range(n)]
            if item == "glasses":
                continue  # (plain glasses are too fine to model at this size: bake_toon.py draws them on his face, STAMPS below)
            else:
                cap_b.add(ellipsoid(c + Vector((0, 0.2, 0)), (r + 0.5, 0.7, r * 0.92 + 0.4), seg=14, rings=6), m1 if item == "shades" else m2, "cap", "head")
            cap_b.add(capsule((6.8 * sx, ey + 0.4, ez + 0.6), (10.6 * sx, 1.5, ez + 1.0), 0.5, 0.5, seg=6, hemi=2), m1, "cap", "head")  # the arm
        if item != "glasses":
            cap_b.add(capsule((-1.6, ey, ez + 0.5), (1.6, ey, ez + 0.5), 0.5, 0.5, seg=6, hemi=2), m1, "cap", "head")  # the bridge
        if item == "goggles":
            cap_b.add(loft([(z, *head_round(z, 0.7)) for z in (ez - 0.4, ez + 0.6, ez + 1.6)], seg=40), lambda p, m1=m1: m1, "cap", "head")  # the strap
cap = cap_b.make("cap")
cap.vertex_groups.clear()
cap.hide_render = cap.hide_viewport = not cap_b.faces
cap.visible_shadow = False  # the peak would put his whole face in shadow: at this size the face has to stay readable

ball_b = Build()
BALL_R = 7.45  # with SIZE and its outline it comes out 16 art pixels across (measure it in a baked frame, don't trust this number).
# The game draws the ball in the air BALL_R * PX_PER_M * 2.6 court pixels across (play/scene.js): on the gym that is about
# 84 court pixels of ball, 16.8 art pixels. But the game also rounds a pixel sheet to a whole number of screen pixels per
# art pixel and doesn't round the ball, so on most window sizes the two can't match however this is set (see the skill).
ball_b.add(ellipsoid((0, 0, 0), (BALL_R,) * 3, seg=24, rings=13), "ball", "ball", "root")
for rot in (Matrix.Rotation(math.radians(90), 3, "X"), Matrix.Rotation(math.radians(90), 3, "Y") @ Matrix.Rotation(math.radians(25), 3, "X")):
    n = 28
    ring = lambda r, h: [rot @ Vector((r * math.cos(2 * math.pi * i / n), r * math.sin(2 * math.pi * i / n), h)) for i in range(n)]
    ball_b.add(rings_mesh(rot @ Vector((0, 0, -0.6)), rot @ Vector((0, 0, 0.6)), [ring(BALL_R + 0.25, -0.6), ring(BALL_R + 0.25, 0.6)]), "line", "ball", "root")
ball = ball_b.make("ball")
ball.vertex_groups.clear()

# ---------------------------------------------------------------- the rig
arm_data = bpy.data.armatures.new("rig")
rig = bpy.data.objects.new("rig", arm_data)
scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig
bpy.ops.object.mode_set(mode="EDIT")
EB = arm_data.edit_bones
UP, FWD = Vector((0, 0, 1)), Vector((0, -1, 0))


def bone(name, head, tail, parent=None, deform=True, roll_to=None):
    b = EB.new(name)
    b.head, b.tail = Vector(head) * U, Vector(tail) * U
    b.parent = EB[parent] if parent else None
    b.use_deform = deform
    if roll_to is not None:
        b.align_roll(roll_to)
    else:
        b.roll = 0
    return b


ctrl = lambda name, at, parent="root": bone(name, at, Vector(at) + Vector((0, 4, 0)), parent, deform=False)  # its axes are the root's
ctrl("root", (0, 0, 0), None)
bone("pelvis", (0, 0, 30), (0, 4, 30), "root")
for i, name in enumerate(("spine_01", "spine_02", "spine_03")):
    bone(name, (0, 0, SPINE[i]), (0, 0, SPINE[i + 1]), "pelvis" if i == 0 else f"spine_0{i}", roll_to=FWD)
bone("neck", (0, 0, SPINE[3]), (0, 0, HEAD_Z), "spine_03", roll_to=FWD)
bone("head", (0, 0, HEAD_Z), (0, 0, 83), "neck", roll_to=FWD)
HAIR_PIVOT, HAIR_LEN = Vector((0, 1.3, 70)), 15  # his hair tips about the middle of his head; its top is this far above that
bone("hair", HAIR_PIVOT, HAIR_PIVOT + Vector((0, 0, 13)), "head", roll_to=FWD)  # his hair, to lag a beat behind his head (hair_lag)
POLE_ELBOW, POLE_KNEE = Vector((18, 45, 30)), Vector((7, -60, 18))  # elbows back and down, knees forward
REST = {}
for side, s in (("L", 1), ("R", -1)):
    m = lambda v: mx(v, s)
    bone(f"clavicle.{side}", (2.5 * s, 0, 52.5), m(SHOULDER), "spine_03", roll_to=UP)
    bone(f"upper_arm.{side}", m(SHOULDER), m(ELBOW), f"clavicle.{side}")
    bone(f"upper_arm_twist.{side}", m(SHOULDER.lerp(ELBOW, 0.5)), m(ELBOW), f"upper_arm.{side}")
    bone(f"lower_arm.{side}", m(ELBOW), m(WRIST), f"upper_arm.{side}")
    bone(f"hand.{side}", m(WRIST), m(HAND_TIP), f"lower_arm.{side}")
    bone(f"upper_leg.{side}", m(HIP), m(KNEE), "pelvis")
    bone(f"upper_leg_twist.{side}", m(HIP.lerp(KNEE, 0.5)), m(KNEE), f"upper_leg.{side}")
    bone(f"lower_leg.{side}", m(KNEE), m(ANKLE), f"upper_leg.{side}")
    bone(f"foot.{side}", m(ANKLE), m(BALL_OF_FOOT), f"lower_leg.{side}", roll_to=UP)
    bone(f"toe.{side}", m(BALL_OF_FOOT), m(TOE_TIP), f"foot.{side}", roll_to=UP)
    for name, at in ((f"ik_hand.{side}", m(WRIST)), (f"pole_elbow.{side}", m(POLE_ELBOW)), (f"ik_foot.{side}", m(ANKLE)), (f"pole_knee.{side}", m(POLE_KNEE))):
        ctrl(name, at)
        REST[name] = Vector(at)
    bone(f"ik_foot_rot.{side}", m(ANKLE), m(BALL_OF_FOOT), f"ik_foot.{side}", deform=False, roll_to=UP)
    bone(f"ik_hand_rot.{side}", m(WRIST), m(HAND_TIP), f"ik_hand.{side}", deform=False)  # the way the hand lies, when a key says (else it follows the forearm)


def pole_angle(base, ik, pole):
    """The IK constraint's pole angle that makes the joint point at the pole (the usual formula)."""
    pole_normal = (ik.tail - base.head).cross(pole - base.head)
    axis = pole_normal.cross(base.tail - base.head)
    n = base.tail - base.head
    a = base.x_axis.angle(axis)
    return -a if base.x_axis.cross(axis).angle(n) < 1 else a


POLE = {}
for side in "LR":
    POLE[f"lower_arm.{side}"] = pole_angle(EB[f"upper_arm.{side}"], EB[f"lower_arm.{side}"], EB[f"pole_elbow.{side}"].head)
    POLE[f"lower_leg.{side}"] = pole_angle(EB[f"upper_leg.{side}"], EB[f"lower_leg.{side}"], EB[f"pole_knee.{side}"].head)
bpy.ops.object.mode_set(mode="POSE")
PB = rig.pose.bones
for b in PB:
    b.rotation_mode = "XYZ"
for side in "LR":
    for lower, target, pole in ((f"lower_arm.{side}", f"ik_hand.{side}", f"pole_elbow.{side}"), (f"lower_leg.{side}", f"ik_foot.{side}", f"pole_knee.{side}")):
        c = PB[lower].constraints.new("IK")
        c.target, c.subtarget, c.pole_target, c.pole_subtarget = rig, target, rig, pole
        c.chain_count, c.pole_angle, c.use_stretch = 2, POLE[lower], False
    c = PB[f"foot.{side}"].constraints.new("COPY_ROTATION")  # feet stay flat (or as keyed) whatever the shin does
    c.target, c.subtarget = rig, f"ik_foot_rot.{side}"
    c = PB[f"hand.{side}"].constraints.new("COPY_ROTATION")  # the wrist bends to lay the hand as keyed (palmR, palmL)
    c.name, c.target, c.subtarget, c.influence = "palm", rig, f"ik_hand_rot.{side}", 0
    # (The twist bones are in the skeleton and skinned, and nothing drives them: each follows its limb. His limbs
    # are round and one colour, so a turn along their length changes no pixel; the pole targets already aim his
    # knees and elbows. Drive them when something patterned goes on a limb: a striped sleeve, a wristband with a mark.)
bpy.ops.object.mode_set(mode="OBJECT")
body.modifiers.new("rig", "ARMATURE").object = rig
body.parent = rig  # (so the whole kid can be sized as one: SIZE)
for o, bname in ((cap, "head"), (ball, "root")):  # rigid things ride on a bone
    o.parent, o.parent_type, o.parent_bone = rig, "BONE", bname
    b = arm_data.bones[bname]
    o.matrix_parent_inverse = (rig.matrix_world @ b.matrix_local @ Matrix.Translation((0, b.length, 0))).inverted()

# ---------------------------------------------------------------- poses and moves, keyed by hand
# A key sets any of these (art pixels and degrees, in the root's space: his right is -X, forward is -Y):
#   lift            how far the root is off the floor
#   pelvis (x,y,z)  the hips, from where they stand; pelvis_rot, spine, head: (lean forward, turn left, bend right)
#   shrugR, shrugL  shoulders up
#   handR, handL    where the wrists are; elbR, elbL where the elbows point
#   footR, footL    where the ankles are; pitchR, pitchL toes down; toeR, toeL toes turned out
#   kneeR, kneeL    where the knees point
#   palmR, palmL    how the hand lies: (the way the fingers point, the way the palm faces), 6 numbers; None: along the forearm
#   ball            where the ball is, or None for no ball
NEUTRAL = dict(
    lift=0, pelvis=(0, 0, 0), pelvis_rot=(0, 0, 0), spine=(0, 0, 0), head=(0, 0, 0), shrugR=0, shrugL=0,
    handR=mx(WRIST, -1), handL=WRIST, elbR=mx(POLE_ELBOW, -1), elbL=POLE_ELBOW,
    footR=mx(ANKLE, -1), footL=ANKLE, pitchR=0, pitchL=0, toeR=0, toeL=0, kneeR=mx(POLE_KNEE, -1), kneeL=POLE_KNEE, ball=None, palmR=None, palmL=None,
)


def apply(p, facing=0.0):
    """Poses the rig. Returns the pose's lift after snapping to whole art pixels on the screen."""
    p = {**NEUTRAL, **p}
    k = math.cos(math.radians(ELEVATION))
    lift = round(p["lift"] * k * SIZE) / (k * SIZE)  # one art pixel up the screen is 1 / cos(elevation) up in the world
    PB["root"].location = (0, 0, lift * U)
    PB["root"].rotation_euler = (0, 0, math.radians(facing))
    rad = lambda v, f=1.0: [math.radians(a * f) for a in v]
    PB["pelvis"].location = Vector(p["pelvis"]) * U
    lean, turn, bend = p["pelvis_rot"]
    PB["pelvis"].rotation_euler = rad((lean, -bend, turn))
    for name, share in (("spine_01", 1 / 3), ("spine_02", 1 / 3), ("spine_03", 1 / 3)):
        PB[name].rotation_euler = rad(p["spine"], share)
    # He looks where he's going, at the hoop: his head faces the way his body does, turned a little back to the
    # camera three-quarters on (so his far eye isn't lost off the edge of his face); his eyes do the looking (bake_toon.py).
    look = (p["head"][0], p["head"][1] + (-facing / 2 if abs(facing) <= 45 else 0), p["head"][2])
    PB["neck"].rotation_euler = rad(look, 0.4)
    PB["head"].rotation_euler = rad(look, 0.6)
    PB["hair"].rotation_euler = (0, 0, 0)
    for side in "LR":
        PB[f"clavicle.{side}"].rotation_euler = (math.radians(p["shrug" + side]), 0, 0)
        for key, name in (("hand", "ik_hand"), ("elb", "pole_elbow"), ("foot", "ik_foot"), ("knee", "pole_knee")):
            PB[f"{name}.{side}"].location = (Vector(p[key + side]) - REST[f"{name}.{side}"]) * U
        palm = p["palm" + side]
        PB[f"hand.{side}"].constraints["palm"].influence = 0 if palm is None else 1
        if palm is not None:
            sx = 1 if side == "L" else -1
            f = Vector(palm[:3]).normalized()
            n = Vector(palm[3:])
            n = (n - f * n.dot(f)).normalized()
            f0, n0 = Vector((sx, 0, 0)), Vector((0, 0, -1))
            to = Matrix((f, n, f.cross(n))).transposed() @ Matrix((f0, n0, f0.cross(n0)))
            PB[f"ik_hand.{side}"].rotation_euler = to.to_euler("XYZ")
        PB[f"ik_foot.{side}"].rotation_euler = (math.radians(p["pitch" + side]), 0, math.radians(p["toe" + side]) * (1 if side == "L" else -1))
    ball.hide_render = ball.hide_viewport = p["ball"] is None
    if p["ball"] is not None:
        ball.location = Vector(p["ball"]) * U
        ball.rotation_euler = (-p["ball"][2] * 0.08, 0, 0.3)  # it turns as it goes up and down
    return lift


def lerp(a, b, t):
    if a is None or b is None:
        return a if t < 1 else b
    if isinstance(a, (int, float)):
        return a + (b - a) * t
    return tuple(x + (y - x) * t for x, y in zip(a, b))


def pose_at(move, f):
    """The pose at frame f: each channel eased between the keys that set it (a key may say how it
    arrives: ("lin", value) for a straight line, as a ball hitting the floor)."""
    out = {}
    channels = {c for k in move["keys"].values() for c in k}
    for c in channels:
        ks = sorted((kf, k[c]) for kf, k in move["keys"].items() if c in k)
        prev = [k for k in ks if k[0] <= f]
        nxt = [k for k in ks if k[0] > f]
        val = lambda v: v[1] if isinstance(v, tuple) and len(v) == 2 and v[0] in ("lin", "in", "out") else v
        if not prev:
            out[c] = val(nxt[0][1])
        elif not nxt:
            out[c] = val(prev[-1][1])
        else:
            (f0, a), (f1, b) = prev[-1], nxt[0]
            t = (f - f0) / (f1 - f0)
            how = b[0] if val(b) is not b else "ease"
            t = {"lin": t, "in": t * t, "out": 1 - (1 - t) ** 2, "ease": smooth(t)}[how]
            out[c] = lerp(val(a), val(b), t)
    return out


V = lambda *a: Vector(a)
add = lambda a, b: tuple(x + y for x, y in zip(a, b))



def palm_down(pitch, turn=8, side=-1):
    """A hand lying palm down, fingers forward: pitch is how far the fingers dip (below 0: the wrist cocked back)."""
    a, t = math.radians(pitch), math.radians(turn)
    return (-side * math.sin(t) * math.cos(a), -math.cos(t) * math.cos(a), -math.sin(a), 0, math.sin(a), -math.cos(a))


def grip(off, fingers):
    """A hand flat on the ball: off is the wrist from the ball's middle, so the palm faces back along it."""
    n = -Vector(off).normalized()
    return (*fingers, *n)


mix = lambda a, b, t: tuple(x + (y - x) * t for x, y in zip(a, b))
LOOSE_L = (-0.2, -0.8, -0.55, -0.7, 0, -0.7)  # the free hand: relaxed, fingers forward and down

# The four rig-test poses (the 3D boy broke in raised arms and never crouched).
STANCE = dict(footR=(-9.5, -2, 5), footL=(9.5, 2, 5), toeR=16, toeL=16)  # his feet, the same in the dribble and the shot so they never slide between them
RELEASE_BALL = (-16.8, -12.5, 91)
TESTS = {
    "tpose": {},
    "armsup": dict(handR=(-13, -1, 79.5), handL=(13, -1, 79.5), elbR=(-40, 10, 66), elbL=(40, 10, 66), shrugR=18, shrugL=18),
    "crouch": dict(**STANCE, pelvis=(0, 6, -14), pelvis_rot=(22, 0, 0), spine=(24, 0, 0), head=(-30, 0, 0),
                   handR=(-10, -16, 18), handL=(10, -16, 18), elbR=(-26, 12, 22), elbL=(26, 12, 22)),
    "release": dict(lift=9, pelvis=(0, 0, 1), spine=(-4, 0, 0), head=(-8, 0, 0), shrugR=22, pitchR=38, pitchL=38, footR=(-8.5, 1.5, 6.5), footL=(8.5, -1.5, 6.5),
                    handR=add(RELEASE_BALL, (1, 3.5, -11.5)), elbR=(-20, -40, 60), handL=(8, -17, 68), elbL=(16, -30, 20), ball=RELEASE_BALL,
                    palmR=grip((1, 3.5, -11.5), (0, 0.6, 0.8)), palmL=(0, -0.2, 1, -1, 0, 0)),  # the wrist cocked back under the ball
}

# The dribble loop: 15 frames at 24 a second, like Orson's. A low, wide stance leaning over the ball,
# the right hand pushing it to the floor out in front of him and riding it back up.
DB = lambda z: (-14.5, -17, z)  # the ball's line: beside his right foot, a little in front
hand_on = lambda z, up=9.3: add(DB(z), (-0.3, 4.2, up))  # the wrist when the flat of the hand is on top of the ball
DRIBBLE_BASE = dict(footR=(-9.5, -2, 5), footL=(9.5, 2, 5), toeR=16, toeL=16, elbL=(15, 60, 34), elbR=(-18, 60, 34), kneeR=(-20, -60, 18), kneeL=(20, -60, 18))
# Shoulders stay nearly level and square, elbows back (not out); his weight rocks a little towards the
# ball as he pushes it down, and his head stays up (tilting back against the lean) so his face shows.
# The hand lies flat on top of the ball; the wrist bends to push it down (fingers last to leave it), hangs
# loose while the ball is away, and cocks back to meet it coming up.
# His whole body dribbles, not just his arm: the ball comes up to his hip, and as he pushes it down he sinks,
# leans and turns his shoulders into it, his ball-side shoulder dropping; as it comes back up he rises and
# squares up again. His head stays looking ahead (it turns against his shoulders, a beat late), and his free
# arm swings the other way to balance.
DRIBBLE = dict(n=15, fps=24, loop=True, keys={
    0: dict(**DRIBBLE_BASE, pelvis=(0.5, 2, -4), pelvis_rot=(5, 2, 0), spine=(8, 1, -1), head=(-10, -1, 1), handR=hand_on(30), ball=DB(30),
            handL=(14, -7, 26.5), shrugR=6, shrugL=0, palmR=palm_down(4), palmL=LOOSE_L),
    2: dict(handR=hand_on(28), ball=DB(28), pelvis=(0, 2, -5), spine=(10, -3, 1), palmR=palm_down(10), shrugR=3),
    3: dict(head=(-11, 0, 0)),
    4: dict(handR=hand_on(21), ball=("in", DB(21)), spine=(15, -9, 4), pelvis=(-1.5, 2, -7.5), pelvis_rot=(8, -3, 0), palmR=palm_down(24), shrugR=-4, handL=(16.5, -1, 23)),
    5: dict(handR=hand_on(18, 11.5), palmR=palm_down(40), head=(-15, 6, -3)),
    7: dict(ball=("lin", DB(BALL_R + 0.2)), handR=hand_on(17, 12.5), pelvis=(-1.5, 2, -8), spine=(16, -10, 4), palmR=palm_down(55), handL=(17, 0, 22.5), shrugL=3),
    8: dict(head=(-16, 7, -3)),
    9: dict(palmR=palm_down(10), handR=hand_on(19, 11)),
    10: dict(ball=("out", DB(21.5)), handR=hand_on(21.5), spine=(13, -6, 2), pelvis=(-0.5, 2, -6.5), pelvis_rot=(7, -1, 0), palmR=palm_down(-16), shrugR=0, handL=(16, -3, 24)),
    11: dict(head=(-14, 4, -2)),
    13: dict(handR=hand_on(28.5), ball=DB(28.5), spine=(8, 0, -1), pelvis=(0.5, 2, -4), pelvis_rot=(5, 2, 0), handL=(14, -7, 26.5), palmR=palm_down(-6), shrugR=6, shrugL=0),
    14: dict(head=(-10, -1, 1)),
    15: dict(pelvis=(0.5, 2, -4), pelvis_rot=(5, 2, 0), spine=(8, 1, -1), head=(-10, -1, 1), handR=hand_on(30), ball=DB(30), palmR=palm_down(4), handL=(14, -7, 26.5), shrugR=6, shrugL=0),
})

# His guide hand can't reach a ball that high over his other shoulder (his arms are short): it steadies the ball
# to chest height, then comes off and stays up in front of his chin. Aiming it at the ball anyway only stretched
# his arm straight through his cap.
# The jump shot, in the game's three parts of 7 frames. The ball goes up out in front of his face and to his
# right, never through where a cap's brim and crown are: on the way up it passes outside the end of the brim, within his arm's reach. Two hands on the ball: the right under and
# behind it, the left on its side.
two_hands = lambda b: dict(ball=b, handR=add(b, (-10, 5.5, 4.5)), handL=add(b, (10, 5.5, 4.5)), palmR=grip((-10, 5.5, 4.5), (0, -1, 0)), palmL=grip((10, 5.5, 4.5), (0, -1, 0)))
shoot_R = lambda under: (-10 + 11 * under, 5.5 - 2 * under, 4.5 - 16 * under)
shoot_L = lambda under: (10.0, 2.5 - 4.5 * under, 4.5 - 7 * under)
shooting = lambda b, under=1.0: dict(ball=b, handR=add(b, shoot_R(under)), handL=add(b, shoot_L(under)),
                                     palmR=grip(shoot_R(under), mix((0, -1, 0), (0, 0.6, 0.8), under)), palmL=grip(shoot_L(under), mix((0, -1, 0), (0, -0.2, 1), under)))
LOW = dict(elbR=(-30, 14, 24), elbL=(30, 14, 24), kneeR=(-24, -60, 18), kneeL=(24, -60, 18))
SET = dict(elbR=(-24, -40, 40), elbL=(16, -30, 16))  # the shooting elbow under the ball, pointing at the hoop
GATHER = dict(n=7, keys={
    # (starts close to the dribble: the ball low at his right, the left hand coming across to it)
    0: dict(**STANCE, **LOW, ball=(-12.5, -17, 27), handR=(-12.8, -12.8, 36.8), handL=(0, -12, 30), palmR=palm_down(4), palmL=grip((10, 5.5, 4.5), (0, -1, 0)), pelvis=(0, 2, -5.5), pelvis_rot=(7, 0, 0), spine=(12, -3, 1), head=(-12, 1, 0)),
    2: dict(**two_hands((-3, -16, 20)), pelvis=(0, 6, -12), pelvis_rot=(18, 0, 0), spine=(28, 0, 0), head=(-24, 0, 0)),
    3: dict(**two_hands((-3, -16, 18)), pelvis=(0, 7, -14), pelvis_rot=(20, 0, 0), spine=(30, 0, 0), head=(-28, 0, 0)),
    6: dict(**two_hands((-7, -15, 29)), pelvis=(0, 6, -12), pelvis_rot=(16, 0, 0), spine=(20, -6, 0), head=(-20, 4, 0)),
})
JUMP = dict(n=7, keys={
    0: dict(**STANCE, **LOW, **two_hands((-8, -15, 32)), pelvis=(0, 6, -11), pelvis_rot=(15, 0, 0), spine=(18, -6, 0), head=(-18, 4, 0), lift=0, pitchR=0, pitchL=0),
    1: dict(**shooting((-12, -16, 50), 0.3), **SET, pelvis=(0, 5, -9), spine=(12, -8, 0)),
    2: dict(**{**shooting((-20.5, -21, 66), 0.7), "handL": (-2, -17, 56.5), "palmL": (-0.15, -1, 0.25, -1, 0, 0)}, pelvis=(0, 3, -6), pelvis_rot=(8, 0, 0), spine=(5, -8, 0), head=(-8, 4, 0), shrugR=8),
    3: dict(**{**shooting((-21, -20.5, 79), 1.0), "handL": (1, -18, 66), "palmL": (-0.15, -1, 0.25, -1, 0, 0)}, pelvis=(0, 1, -2), pelvis_rot=(2, 0, 0), spine=(0, -6, 0), shrugR=14, shrugL=8),
    4: dict(**{**shooting((-20.5, -17.5, 84), 1.0), "handL": (3, -17, 68), "palmL": (-0.15, -1, 0.25, -1, 0, 0)}, pelvis=(0, 0, 1), pelvis_rot=(0, 0, 0), spine=(-3, -5, 0), head=(-6, 3, 0), lift=1, pitchR=24, pitchL=24,
            footR=(-8, 0.5, 6), footL=(8, 0, 6), shrugR=18),
    5: dict(**{**shooting((-19, -15.5, 87.5), 1.0), "handL": (5, -17, 68), "palmL": (-0.15, -1, 0.25, -1, 0, 0)}, lift=4, pitchR=36, pitchL=36, footR=(-7.5, 1, 6.5), footL=(7.5, -1, 6.5), shrugR=20),
    6: dict(**{**shooting((-17.3, -13.5, 89.5), 1.0), "handL": (7, -17, 68), "palmL": (-0.15, -1, 0.25, -1, 0, 0)},
            lift=7, spine=(-4, -3, 0), shrugR=22),
})
RELEASE = dict(n=7, keys={
    0: {**STANCE, **TESTS["release"], "toeR": 10, "toeL": 10},
    1: dict(ball=None, lift=10, handR=(-16.8, -14, 81), handL=(11, -15, 56), elbL=(34, 10, 34), spine=(-2, 0, 0), shrugL=0, palmR=(0, -0.95, 0.3, 0, -0.3, -0.95)),
    2: dict(lift=10, handR=(-16.8, -15.5, 80.5), handL=(12, -11, 45), palmR=(0, -0.75, -0.65, 0, 0.65, -0.75)),
    4: dict(lift=7, handR=(-16.8, -15.5, 79), handL=(12, -6, 36), elbL=(24, 40, 22), head=(-6, 0, 0), shrugR=18, palmL=LOOSE_L),
    5: dict(lift=3, pitchR=22, pitchL=22, pelvis=(0, 0, 0.5), handR=(-16.8, -15, 75)),
    6: dict(lift=0, pitchR=0, pitchL=0, pelvis=(0, 1, -3), footR=STANCE["footR"], footL=STANCE["footL"], toeR=16, toeL=16, spine=(4, 0, 0), handR=(-13, -13, 52), elbR=(-34, 10, 40),
            handL=(12, -6, 34), shrugR=8, head=(-4, 0, 0), palmR=palm_down(35)),
})

# Between the shot and the dribble (the game plays release, recover, start, dribble). Recover: he lands,
# sinks a little and brings both hands down in front, ready for the ball. Start: the ball is in his hands
# and goes down into the dribble's first frame. Each begins exactly where the one before ends.
READY_BALL = (-9, -15, 27)
READY = dict(**DRIBBLE_BASE, pelvis=(0, 2, -5), pelvis_rot=(6, 0, 0), spine=(10, -3, 1), head=(-12, 2, 0), shrugR=0, shrugL=0, lift=0, pitchR=0, pitchL=0,
             handR=add(READY_BALL, (-6, 4, 9)), handL=add(READY_BALL, (10, 5.5, 4.5)), palmR=grip((-6, 4, 9), (0.1, -1, 0)), palmL=grip((10, 5.5, 4.5), (0, -1, 0)))
RECOVER = dict(n=7, keys={
    0: {**pose_at(RELEASE, 6), "ball": None},
    # (he lands soft: his knees take it and he sinks well past where he'll stand, comes back up a touch too
    # far, then settles. Without the sink and the rebound he landed like a statue put down.)
    1.6: dict(pelvis=(0, 2.5, -10), pelvis_rot=(11, 0, 0), spine=(16, -1, 0), head=(-13, 1, 0), kneeR=(-20, -60, 18), kneeL=(20, -60, 18), shrugR=-2, shrugL=-2),
    3: dict(handR=(-13, -12, 38), elbR=(-18, 60, 34), handL=(13, -9, 30), elbL=(15, 60, 34)),
    4.2: dict(pelvis=(0, 1.8, -3.6), pelvis_rot=(5, 0, 0), spine=(8, -2, 0), head=(-10, 1, 0), shrugR=2, shrugL=2),
    6: {**READY, "ball": None},
})
START = dict(n=6, fps=12, keys={
    0: {**READY, "ball": READY_BALL},
    6: {k: (v[1] if isinstance(v, tuple) and len(v) == 2 and isinstance(v[0], str) else v) for k, v in DRIBBLE["keys"][0].items()},  # the dribble's first frame
})
# Standing with the ball before a game, facing you: both hands on it at his waist, feet wide, breathing. A slow
# loop (8 frames at 4 a second): his chest rises, his shoulders lift a touch, the ball rides up and down with
# them, and his weight drifts from one foot to the other. Only this one view: the game shows it for every
# direction until he turns to the hoop.
IDLE_BALL = (0, -16, 31.5)
IDLE_POSE = dict(**STANCE, kneeR=(-20, -60, 18), kneeL=(20, -60, 18), elbR=(-20, 30, 30), elbL=(20, 30, 30), pelvis=(0, 1, -3), pelvis_rot=(3, 0, 0), spine=(5, 0, 0),
                 head=(-5, 0, 0), shrugR=0, shrugL=0, lift=0, pitchR=0, pitchL=0, **two_hands(IDLE_BALL))
IDLE = dict(n=8, fps=4, loop=True, dirs=("f", "fl"), keys={  # (fl: only for his card in the builder, where every body stands that way)
    0: IDLE_POSE,
    2: dict(pelvis=(0.5, 1, -3.4), head=(-5, 1, 0)),
    4: dict(pelvis=(0.4, 1, -3.8), spine=(6.5, 0, 0), shrugR=3, shrugL=3, head=(-6, 0, 0), **two_hands(add(IDLE_BALL, (0, -0.4, 1.2)))),
    6: dict(pelvis=(-0.5, 1, -3.4), head=(-5, -1, 0)),
    8: IDLE_POSE,
})
# Turning to the hoop: from that stand, his whole body comes round to the way he's going to face (the root turns
# through the move, the short way), while he drops into his dribbling crouch and takes the ball in his right
# hand. It ends exactly on the dribble's first frame. His head leads the turn; his shoulders follow.
TURN = dict(n=7, turning=True, keys={
    0: IDLE_POSE,
    2: dict(head=(-7, 10, 0), spine=(7, 4, 0)),
    3: dict(**two_hands((-7, -16.5, 32)), pelvis=(0, 1.5, -4)),
    6: {k: (v[1] if isinstance(v, tuple) and len(v) == 2 and isinstance(v[0], str) else v) for k, v in DRIBBLE["keys"][0].items()},  # the dribble's first frame
})
# The run: what the game plays whenever he moves between spots (4.5 m a second), slowed a little as he sets
# off and arrives (there's no separate jog: it was never played). Walk-cycle keys for each step: contact,
# down (hips lowest), passing, up (hips highest). 8 poses, drawn as RUN_STEP frames each (16 frames
# at 32 a second: at 16 a second each pose sat on screen for four of the display's frames, which read as
# jerky), with his feet on a smooth curve through the 8 points of their path. A longer stride that
# lands under a bent knee, both feet off the floor after each push, his heel kicked right up behind, a
# deeper lean with his head still up, his free arm driving, and the ball pushed out ahead of him.
RUN_STEP = 2  # frames drawn per pose: the keys below are written in poses
RUN_N = 8 * RUN_STEP
RUN_PATH = [  # the right foot: (frame, ankle forward-back and height, toes down)
    (0, (-13, 6), -8),  # contact, out in front, nearly flat
    (1, (-4, 5), 0),  # taking his weight
    (2, (7, 6), 26),  # driving back
    (3, (16, 12), 62),  # toe off, well behind (and in the air)
    (4, (14, 24), 82),  # heel up by his seat as the other foot lands
    (5, (4, 23), 48),  # folded, swinging through
    (6, (-8, 18), 12),  # knee driving forward and up
    (7, (-14, 12), -6),  # reaching (in the air again)
    (8, (-13, 6), -8),
]
RB = lambda z: (-14, -20, z)  # the ball: out in front of him
run_hand = lambda z, up=9.3: add(RB(z), (-0.3, 4.2, up))
RUN_KEYS = {f: {} for f in range(RUN_N + 1)}


def run_foot(pose):
    """His foot along the run's path, on a smooth closed curve through its points (Catmull-Rom), not straight lines between them."""
    i, t = int(pose % 8), pose % 1
    p0, p1, p2, p3 = (RUN_PATH[(i + k) % 8] for k in (-1, 0, 1, 2))
    cr = lambda a, b, c, d: 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)
    return (cr(p0[1][0], p1[1][0], p2[1][0], p3[1][0]), max(4.6, cr(p0[1][1], p1[1][1], p2[1][1], p3[1][1]))), cr(p0[2], p1[2], p2[2], p3[2])  # (never below the floor)


for f in range(RUN_N + 1):
    (ry, rz), rp = run_foot(f / RUN_STEP)
    (ly, lz), lp = run_foot(f / RUN_STEP + 4)
    RUN_KEYS[f].update(footR=("lin", (-5, ry, rz)), pitchR=("lin", rp), footL=("lin", (5, ly, lz)), pitchL=("lin", lp))
    # His free arm: one even swing a stride, forward and up as his right foot lands, back by his hip as his
    # left does (keyed pose by pose it stopped at each key, which read as his arm jumping about).
    sw = math.cos(2 * math.pi * f / RUN_N)
    RUN_KEYS[f].update(handL=("lin", (14 - 2 * sw, -9 - 12 * sw, 36.5 + 3.5 * sw - 2 * (1 - sw * sw))))
for f, k in {
    0: dict(pelvis=(0, -2, -4.5), pelvis_rot=(14, 14, 0), spine=(22, -20, -2), head=(-24, 9, 1), elbL=(18, 60, 30), elbR=(-18, 60, 34),
            kneeR=(-8, -60, 18), kneeL=(8, -60, 18), toeR=4, toeL=4, ball=RB(BALL_R + 0.2), handR=run_hand(16, 12.5), palmR=palm_down(52), palmL=None,  # (his free hand in line with his forearm: held one way, his wrist bent back and forth as the arm swung)
            shrugR=-4, shrugL=7),
    1: dict(pelvis=(-1.5, -2, -5.5), head=(-26, 7, 1)),
    1.2: dict(palmR=palm_down(8)),
    2: dict(pelvis=(-1, -2, -4), pelvis_rot=(13, 0, 0), spine=(20, 0, 3), shrugR=2, shrugL=1),
    2.4: dict(ball=("out", RB(27)), handR=run_hand(27), palmR=palm_down(-14), head=(-21, 0, 0)),
    3: dict(pelvis=(-0.5, -2, 0.5)),
    4: dict(pelvis=(0, -2, -4.5), pelvis_rot=(14, -14, 0), spine=(22, 18, 2), head=(-24, -7, -1), ball=RB(31), handR=run_hand(31), palmR=palm_down(0),
            shrugR=7, shrugL=-3),
    5: dict(pelvis=(1.5, -2, -5.5), head=(-26, -6, -1)),
    5.6: dict(ball=RB(28), handR=run_hand(28), palmR=palm_down(18)),
    6: dict(pelvis=(1, -2, -4), pelvis_rot=(13, 0, 0), spine=(20, 0, -3), shrugR=2, shrugL=1),
    6.4: dict(head=(-21, 0, 0)),
    6.8: dict(handR=run_hand(17, 11.5), palmR=palm_down(38), ball=("in", RB(17))),
    7: dict(pelvis=(0.5, -2, 0.5)),
    8: dict(pelvis=(0, -2, -4.5), pelvis_rot=(14, 14, 0), spine=(22, -20, -2), head=(-24, 9, 1), ball=("lin", RB(BALL_R + 0.2)), handR=run_hand(16, 12.5), palmR=palm_down(52),
            shrugR=-4, shrugL=7),
}.items():
    RUN_KEYS.setdefault(round(f * RUN_STEP, 3), {}).update(k)
RUN = dict(n=RUN_N, fps=16 * RUN_STEP, loop=True, keys=RUN_KEYS)

# The spin: him standing, seen from five sides (front round to back by his left; a turnaround mirrors them
# for the other three). Nothing plays it yet.
SPIN = dict(n=1, dirs=("f", "fl", "l", "bl", "b"), keys={0: pose_at(IDLE, 0)})



def finer(move, step):
    """A move drawn at `step` frames for each of its own, so it plays smoothly in the same time: the keys stay
    where they are in time, and the frames between are his pose between them. (The sheet says so in `steps`,
    and the game shows `step` frames in the time of one: play/players.js.)"""
    return {**move, "n": move["n"] * step, "step": step, "fps": move.get("fps") and move["fps"] * step, "lag_fps": (move.get("fps") or 12) * step,
            "keys": {round(f * step, 3): k for f, k in move["keys"].items()}}


# ---------------------------------------------------------------- the slam dunk (Free play)
# Three moves, right-handed, drawn only from the sides he can come at the hoop from (it's on the back wall, so
# never facing you). `dunk`: from the dribble he sinks, leaps with the ball in both hands, takes it up and back in
# his right, and throws it down through the rim; his hand follows it onto the rim. `hang`: a loop, swinging under
# the rim by that hand, for as long as they hold the button. `land`: he swings back, lets go, drops, lands soft
# and stands ready for the ball, where `start` picks up. The leap is in the frames (`lift`), like the jump shot's.
#
# The game never knows where the rim is in these numbers. His wrist stays on one point of the frame from the
# end of the slam to letting go (GRIP, whatever the lift), `pack` writes where that is for each side (`dunk.grip`
# in sprites.json), and the game stands him where it lands on the near edge of the rim (play/round.js).
GRIP = (-15, -11, 94)  # where his wrist holds the rim, from the floor under him
DUNK_DIRS = ("l", "bl", "b", "br", "r")
_K = math.cos(math.radians(ELEVATION)) * SIZE
snap_lift = lambda lift: round(lift * _K) / _K  # (apply() snaps the lift to whole art pixels: the hand has to allow for the same)
on_rim = lambda lift: dict(lift=("lin", snap_lift(lift)), handR=("lin", (GRIP[0], GRIP[1], GRIP[2] - snap_lift(lift))))
RIM_HAND = (0, -0.85, 0.5, 0, -0.5, -0.85)  # fingers over the rim, palm down on it
HANG_LIFT = 15
TUCK = dict(kneeR=(-9, -60, 30), kneeL=(9, -60, 30))
# Hanging: his arm straight up to the rim, his shoulder pulled up to his ear, his other arm out for balance, his
# knees a little bent and his toes down. He swings from the hand: hips forward and feet behind, then the other way.
HANG_FWD = dict(**on_rim(HANG_LIFT), **TUCK, palmR=RIM_HAND, elbR=(-30, 20, 60), shrugR=22, shrugL=-2, pelvis=(0, -9, 0.5), pelvis_rot=(-12, 0, 0), spine=(-10, 6, -3), head=(2, -4, -10),
                footR=(-6, -15, 9), footL=(6, -11, 7.5), pitchR=18, pitchL=24, toeR=6, toeL=6, handL=(22, -10, 44), elbL=(34, 30, 30), palmL=None, ball=None)
HANG_BACK = dict(**on_rim(HANG_LIFT), pelvis=(0, -1, 1), pelvis_rot=(10, 0, 0), spine=(8, 4, -2), head=(-10, -3, -10), footR=(-6, 11, 11), footL=(6, 14, 13), pitchR=58, pitchL=64,
                 handL=(21, 2, 42), elbL=(34, 40, 30))
HANG = dict(n=6, fps=10, loop=True, dirs=DUNK_DIRS, keys={0: HANG_FWD, 3: HANG_BACK, 6: HANG_FWD})
one_hand = lambda b, back=5.5, under=8.5: dict(ball=b, handR=add(b, (0.5, back, -under)), palmR=grip((0.5, back, -under), (0, -0.5, 0.85)))
DUNK = dict(n=14, fps=24, dirs=DUNK_DIRS, keys={
    # (starts close to the dribble and the run: the ball low at his right, the left hand coming across to it)
    0: dict(**STANCE, **LOW, ball=(-12.5, -17, 27), handR=(-12.8, -12.8, 36.8), handL=(0, -12, 30), palmR=palm_down(4), palmL=grip((10, 5.5, 4.5), (0, -1, 0)), pelvis=(0, 2, -5.5), pelvis_rot=(7, 0, 0),
            spine=(12, -3, 1), head=(-12, 1, 0), lift=0, pitchR=0, pitchL=0, shrugR=0, shrugL=0),
    2: dict(**two_hands((-4, -16, 19)), pelvis=(0, 7, -14), pelvis_rot=(20, 0, 0), spine=(30, 0, 0), head=(-28, 0, 0)),  # the sink
    3: dict(lift=0, footR=STANCE["footR"], footL=STANCE["footL"]),
    4: dict(**two_hands((-9, -15, 44)), pelvis=(0, 2, -1), pelvis_rot=(6, 0, 0), spine=(8, -4, 0), head=(-14, 2, 0), lift=("in", 4), pitchR=34, pitchL=34,  # off the floor, legs straight
            footR=(-8, 1, 6.5), footL=(8, 0, 6.5), kneeR=(-20, -60, 18), kneeL=(20, -60, 18)),
    # (up: the ball goes up and back in his right hand, outside his head; his knees come up, his left arm reaches forward)
    6: dict(**one_hand((-19.5, -4, 76), 6, 7), elbR=(-40, 30, 50), handL=(15, -15, 55), elbL=(30, 20, 30), palmL=LOOSE_L, lift=("out", 24), pelvis=(0, 0, 1), pelvis_rot=(-4, 0, 0),
            spine=(-6, -12, 0), head=(-4, 8, 0), shrugR=14, footR=(-8, 5, 15), footL=(8, 9, 20), pitchR=50, pitchL=56, **TUCK),
    8: dict(**one_hand((-20, 3.5, 86.5), 3, 9.5), lift=("out", 35), spine=(-12, -18, 0), pelvis_rot=(-8, 0, 0), head=(0, 12, 0), shrugR=22, handL=(16, -18, 60),  # the top: cocked right back, chest out
            footR=(-8, 8, 17), footL=(8, 13, 23)),
    # (down: he folds forward and throws it through the rim, his legs kicking out behind)
    9: dict(ball=("in", (-20, -10, 75)), handR=("in", (-19.5, -4, 79)), palmR=grip((0.5, 6, 4), (0, -0.9, -0.4)), lift=36, spine=(4, -2, 0), pelvis_rot=(4, 0, 0), head=(-8, 2, 0)),
    10: dict(ball=("lin", (-15, -20, 66.5)), handR=("lin", (-15, -14.5, 73.5)), palmR=grip((0, 5.5, 7), (0, -0.8, -0.6)), elbR=(-30, 20, 60), lift=34, spine=(16, 6, -2), pelvis=(0, 2, 2), pelvis_rot=(12, 0, 0),
             head=(-16, -4, -8), shrugR=18, footR=(-7, 12, 13), footL=(7, 16, 17), pitchR=60, pitchL=66, handL=(20, -2, 46), elbL=(34, 40, 30), palmL=None),
    # (the ball's gone: his hand comes down onto the rim as he drops under it, and his legs swing through)
    11: dict(ball=None, **on_rim(27), palmR=RIM_HAND, spine=(6, 6, -3), pelvis=(0, -2, 1.5), pelvis_rot=(2, 0, 0), head=(-8, -4, -10), footR=(-6, 3, 10), footL=(6, 7, 11), pitchR=44, pitchL=50),
    12: dict(**on_rim(19), spine=(-4, 6, -3), pelvis=(0, -6, 1), pelvis_rot=(-6, 0, 0), footR=(-6, -8, 9), footL=(6, -4, 8), pitchR=28, pitchL=34),
    13: HANG_FWD,
})
LAND = dict(n=8, fps=16, dirs=DUNK_DIRS, keys={
    0: HANG_FWD,
    1: HANG_BACK,  # the swing back
    # (he lets go: his arm stays up a beat as he drops, feet reaching for the floor)
    2: dict(lift=("lin", 11), handR=(-16, -8, 78), palmR=None, pelvis=(0, 0, 0), pelvis_rot=(2, 0, 0), spine=(2, 0, 0), head=(-8, 0, 0), footR=(-9, 0, 6), footL=(9, 3, 6.5), pitchR=36, pitchL=40,
            kneeR=(-20, -60, 18), kneeL=(20, -60, 18)),
    3: dict(lift=("in", 0), footR=("lin", STANCE["footR"]), footL=("lin", STANCE["footL"]), pitchR=10, pitchL=10, toeR=16, toeL=16, handR=(-18, -8, 60), elbR=(-34, 10, 40), handL=(18, -6, 40), shrugR=6),
    # (he lands soft: sinks well past where he'll stand, comes back up, settles, hands down in front for the ball)
    4.4: dict(pitchR=0, pitchL=0, pelvis=(0, 3, -11), pelvis_rot=(12, 0, 0), spine=(18, -1, 0), head=(-14, 1, 0), handR=(-14, -12, 36), handL=(13, -9, 30), elbR=(-18, 60, 34), elbL=(15, 60, 34),
              shrugR=-2, shrugL=-2),
    6: dict(pelvis=(0, 1.8, -3.6), pelvis_rot=(5, 0, 0), spine=(8, -2, 0), head=(-10, 1, 0)),
    7: {**READY, "ball": None},
})

# The jump, the release and the landing are what's watched most: two frames for each of theirs. So is standing still.
MOVES = {"idle": finer(IDLE, 2), "turn": TURN, "dribble": DRIBBLE, "gather": GATHER, "jump": finer(JUMP, 2), "release": finer(RELEASE, 2), "recover": finer(RECOVER, 2),
         "start": finer(START, 2), "run": RUN, "spin": SPIN, "dunk": DUNK, "hang": HANG, "land": LAND}
if ONLY:
    MOVES = {name: MOVES[name] for name in ONLY}

# ---------------------------------------------------------------- camera, light and passes
cam_data = bpy.data.cameras.new("cam")
cam_data.type = "ORTHO"
cam_data.ortho_scale = max(FW, FH) * U  # one render pixel is one art pixel
cam = bpy.data.objects.new("cam", cam_data)
scene.collection.objects.link(cam)
scene.camera = cam
el = math.radians(ELEVATION)
cam_up, cam_back = Vector((0, math.sin(el), math.cos(el))), Vector((0, -math.cos(el), math.sin(el)))
# the root (0, 0, 0) lands on FOOT, a pixel corner
cam.location = cam_up * ((FOOT[1] - FH / 2) * U) + Vector(((FW / 2 - FOOT[0]) * U, 0, 0)) + cam_back * CAM_DIST
cam.rotation_euler = (math.radians(90 - ELEVATION), 0, 0)

sun = bpy.data.objects.new("sun", bpy.data.lights.new("sun", "SUN"))
scene.collection.objects.link(sun)
sun.data.energy = 1.0
sun.data.angle = 0  # a point of light: hard shadow edges
sun.rotation_euler = SUN.to_track_quat("-Z", "Y").to_euler()
world = bpy.data.worlds.new("world")
world.use_nodes = True
for n in world.node_tree.nodes:
    if n.type == "BACKGROUND":
        n.inputs["Strength"].default_value = 0
scene.world = world


def node_material(name, build):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(build(nt), out.inputs["Surface"])
    return m


def data_nodes(nt):
    """Red and green from the mesh's "bake" colours (material and body part), blue the depth."""
    attr = nt.nodes.new("ShaderNodeAttribute")
    attr.attribute_name = "bake"
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    camd = nt.nodes.new("ShaderNodeCameraData")
    rng = nt.nodes.new("ShaderNodeMapRange")
    rng.inputs["From Min"].default_value, rng.inputs["From Max"].default_value = DEPTH
    comb = nt.nodes.new("ShaderNodeCombineColor")
    emit = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(attr.outputs["Color"], sep.inputs["Color"])
    nt.links.new(camd.outputs["View Z Depth"], rng.inputs["Value"])
    nt.links.new(sep.outputs["Red"], comb.inputs["Red"])
    nt.links.new(sep.outputs["Green"], comb.inputs["Green"])
    nt.links.new(rng.outputs["Result"], comb.inputs["Blue"])
    nt.links.new(comb.outputs["Color"], emit.inputs["Color"])
    return emit.outputs["Emission"]


def light_nodes(nt):
    d = nt.nodes.new("ShaderNodeBsdfDiffuse")
    d.inputs["Color"].default_value = (1, 1, 1, 1)
    return d.outputs["BSDF"]


PASS = {"data": node_material("pass_data", data_nodes), "light": node_material("pass_light", light_nodes)}
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 1
scene.cycles.use_adaptive_sampling = False
scene.cycles.use_denoising = False
scene.cycles.pixel_filter_type = "BOX"
scene.cycles.filter_width = 0.01  # the smallest: each pixel is one ray through its middle, so no smoothing
scene.cycles.max_bounces = 0
scene.render.resolution_x, scene.render.resolution_y, scene.render.resolution_percentage = FW * SS, FH * SS, 100
scene.render.film_transparent = True
scene.render.use_persistent_data = False
scene.view_settings.view_transform = "Raw"
scene.view_settings.look = "None"
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.render.image_settings.color_depth = "8"
scene.render.image_settings.compression = 15


def screen(p):
    """A point of the world (Blender units), in art pixels of the frame."""
    v = world_to_camera_view(scene, cam, p)
    return [round(v.x * FW, 2), round((1 - v.y) * FH, 2)]


def FACE_YAW():
    """Degrees his face is turned from straight at the camera: below 0 looking to the left of the screen."""
    m = rig.matrix_world @ PB["head"].matrix @ PB["head"].bone.matrix_local.inverted()
    f = m.to_3x3() @ Vector((0, -1, 0))
    return round(math.degrees(math.atan2(f.x, -f.y)), 1)


# Where his number and team name are printed: a flat patch on his chest and one on his back, as corners
# (top left, top right, bottom right, bottom left, as you read it) in the T-pose. They ride on spine_02.
CHEST = {2: [(-6.6, -6.4, 50.2), (6.6, -6.4, 50.2), (6.6, -6.4, 37.0), (-6.6, -6.4, 37.0)],  # front: the name and the number
         1: [(6.6, 6.4, 51.5), (-6.6, 6.4, 51.5), (-6.6, 6.4, 38.0), (6.6, 6.4, 38.0)]}  # back: the number


def chest_face():
    """[rows, x, y, ...] for whichever patch faces the camera, in art pixels of the frame, or None side on."""
    m = rig.matrix_world @ PB["spine_02"].matrix @ PB["spine_02"].bone.matrix_local.inverted()
    look = cam.matrix_world.to_3x3() @ Vector((0, 0, -1))
    for rows, corners in CHEST.items():
        out = (m.to_3x3() @ Vector((0, -1 if rows == 2 else 1, 0))).normalized()
        if -out.dot(look) > 0.3:
            return [rows, *(c for at in corners for c in screen(m @ (Vector(at) * U)))]
    return None


HAIR_LAG = 0 if CAP else (KID["HAIR"].get("lag", 0) if LAG is None else LAG)  # (a cap holds his hair still)


def in_root(bone_matrix):
    return PB["root"].matrix.inverted() @ bone_matrix


def hair_lag(move):
    """How his hair tips in each frame of a move, as (x, y) art pixels its top is left behind: it follows his
    head like a weight on a soft spring, so it's late when he drops, rises or sways. A looping move is run
    round twice so the loop joins; any other starts at rest."""
    n, fps = move["n"], move.get("lag_fps") or move.get("fps") or 12
    follow = 1 - math.exp(-(1 / fps) / 0.06)  # how much of the gap it closes each frame
    at = []
    for f in range(n):
        apply(pose_at(move, f), 0)
        bpy.context.view_layer.update()
        at.append((in_root(PB["head"].matrix) @ PB["head"].bone.matrix_local.inverted() @ (HAIR_PIVOT * U)) / U)
    late, out = at[0].copy(), []
    for f in list(range(n)) * (2 if move.get("loop") else 1):
        late = late + (at[f] - late) * follow
        d = (late - at[f]) * HAIR_LAG
        out.append((d.x, d.y + 0.5 * d.z))  # (left behind above him, it tips back: its points stay up as he drops)
    return out[-n:]


def tip_hair(tilt):
    """Tips his hair so its top is (x, y) art pixels off, in the root's space. After apply()."""
    t = Vector((tilt[0], tilt[1], 0))
    angle = min(math.radians(9), t.length / HAIR_LEN)
    if angle < 1e-4:
        return
    turn = Matrix.Rotation(angle, 3, Vector((0, 0, 1)).cross(t).normalized())
    bpy.context.view_layer.update()
    m = in_root(PB["head"].matrix).to_3x3().normalized()
    PB["hair"].rotation_euler = (m.inverted() @ turn @ m).to_euler("XYZ")


def shoot(name, pose, facing, tilt=None):
    lift = apply(pose, facing)
    if tilt:
        tip_hair(tilt)
    bpy.context.view_layer.update()
    for kind, mat in PASS.items():
        bpy.context.view_layer.material_override = mat
        scene.render.filepath = os.path.join(OUT, f"{name}_{kind}.png")
        bpy.ops.render.render(write_still=True)
    w = lambda bone, tail=False: screen(rig.matrix_world @ (PB[bone].tail if tail else PB[bone].head))
    face = rig.matrix_world @ PB["head"].matrix @ PB["head"].bone.matrix_local.inverted() @ (FACE * U)
    head_m = rig.matrix_world @ PB["head"].matrix @ PB["head"].bone.matrix_local.inverted()
    look = cam.matrix_world.to_3x3() @ Vector((0, 0, -1))
    feats = {}
    for fname, at in FEATURES.items():
        at = Vector(at)
        out = Vector(((at.x - SKULL_C.x) / SKULL_R.x ** 2, (at.y - SKULL_C.y) / SKULL_R.y ** 2, (at.z - SKULL_C.z) / SKULL_R.z ** 2)).normalized()
        feats[fname] = [*screen(head_m @ (at * U)), round(-(head_m.to_3x3() @ out).normalized().dot(look), 3)]  # (x, y, how much it faces the camera)
    crown = head_m @ (Vector((0, -0.5, 72.5)) * U)  # the middle of his head, where a drawn one goes
    fwd = head_m.to_3x3() @ Vector((0, -1, 0))
    drawn = {"head_at": screen(crown), "head_depth": round((world_to_camera_view(scene, cam, crown).z - CAM_DIST) / U, 2), "head_up": round(math.degrees(math.asin(max(-1, min(1, fwd.normalized().z)))), 1)}
    info = {**drawn, "lift": lift, "face": screen(face), "face_yaw": FACE_YAW(), "features": feats, "root": screen(rig.matrix_world @ PB["root"].head), "handR": w("hand.R", True), "handL": w("hand.L", True),
"wristR": w("hand.R"), "head": w("head", True), "chest": chest_face(), "ball": None if ball.hide_render else screen(ball.matrix_world.translation), "ball_r": BALL_R}
    return info


rig.scale = (SIZE, SIZE, SIZE)
meta = {"kid": KID_ID, "frame": [FW, FH], "foot": list(FOOT), "ss": SS, "mats": {n: [MAT_ID[n], MATS[n][0], MATS[n][1]] for n in MATS}, "parts": PARTS,
        "depth_px": [(d - CAM_DIST) / U for d in DEPTH], "dirs": DIRS, "frames": {}, "moves": {},
        # what bake_toon.py draws on his face: his own look (LOOK in his file), and anything worn that's drawn, not modelled: {item: its material}
        "look": KID.get("LOOK") or {}, "stamps": {i: m[0] for i, m in WORN.items() if i in ("glasses", "paint")}}
if WHAT in ("rigtest", "all"):
    for name, pose in TESTS.items():
        for d, facing in ((d, DIRS[d]) for d in TEST_DIRS):
            meta["frames"][f"test-{name}-{d}"] = shoot(f"test-{name}-{d}", pose, facing)
if WHAT == "capcheck":
    # How close his hands, forearms and the ball come to the cap in every frame of every move (art pixels of
    # clear space; below 0 they pass through it). Looking at frames misses this; measuring doesn't.
    cap.hide_render = cap.hide_viewport = False
    worst = {}
    for name, move in MOVES.items():
        for f in range(move["n"]):
            p = pose_at(move, f)
            apply(p, 0)
            bpy.context.view_layer.update()
            to_cap = cap.matrix_world.inverted()
            def clear(world, radius):
                ok, at, _n, _i = cap.closest_point_on_mesh(to_cap @ world)
                return ((cap.matrix_world @ at) - world).length / (U * SIZE) - radius
            gaps = {}
            for side in "LR":
                a, b, c = (rig.matrix_world @ v for v in (PB[f"lower_arm.{side}"].head, PB[f"hand.{side}"].head, PB[f"hand.{side}"].tail))
                gaps["hand" + side] = min(clear(b.lerp(c, t), 2.6) for t in (0, 0.5, 1, 1.5))
                gaps["arm" + side] = min(clear(a.lerp(b, t), 2.6) for t in (0.25, 0.5, 0.75))
            if p.get("ball") is not None:
                gaps["ball"] = clear(ball.matrix_world.translation, BALL_R)
            for side in "LR":  # (and how far short of where it's keyed each hand falls: over 0, the key is out of his reach)
                if p.get("ball") is not None:  # (only while he holds the ball: a follow-through reaches on purpose)
                    gaps["reach" + side] = 3 - (PB[f"hand.{side}"].head - PB[f"ik_hand.{side}"].head).length / U
            for k, v in gaps.items():
                if v < worst.get((name, k), (9e9,))[0]:
                    worst[(name, k)] = (round(v, 1), f)
    for (name, k), (v, f) in sorted(worst.items()):
        if k.startswith("reach"):
            if v < 2.5:
                print(f"capcheck {name} hand{k[-1]}: keyed {round(3 - v, 1)} px out of his reach at frame {f}")
        elif v < 3:
            print(f"capcheck {name} {k}: {v} px clear at frame {f}" + ("  THROUGH THE CAP" if v < 0 else ""))
    print("capcheck done: closest", min(v for (_n, k), (v, _f) in worst.items() if not k.startswith("reach")))
if WHAT == "heads":  # his head from every side, standing: seconds to bake, for working on his face and hair
    for d, facing in DIRS.items():
        meta["frames"][f"head-{d}"] = shoot(f"head-{d}", dict(**STANCE, handR=(-15, -1, 28), handL=(15, -1, 28)), facing)
if WHAT in ("moves", "all"):
    for name, move in MOVES.items():
        meta["moves"][name] = {"n": move["n"], "fps": move.get("fps"), "loop": move.get("loop", False), "step": move.get("step", 1)}
        tilts = hair_lag(move) if HAIR_LAG else [None] * move["n"]
        for d, facing in DIRS.items():
            if d not in move.get("dirs", DIRS):
                continue
            for f in range(move["n"]):
                turn = smooth(f / (move["n"] - 1)) if move.get("turning") else 1  # (a turning move starts facing you and ends facing this way)
                meta["frames"][f"{name}-{d}-{f}"] = shoot(f"{name}-{d}-{f}", pose_at(move, f), (-180 if d == "b" else facing) * turn, tilts[f])
# (only some moves: their own list beside the work dir's, named to sort after it so they pack after the rest)
json.dump(meta, open(os.path.join(OUT, f"frames-{WHAT}_{'_'.join(ONLY)}.json" if ONLY else f"frames-{WHAT}.json"), "w"), indent=1)

# ---------------------------------------------------------------- kid.blend: the moves as keyframes, to open and look at
if WHAT in ("moves", "all") and SS == 1 and not ONLY:
    bpy.context.view_layer.material_override = None
    start = 1
    for name, move in MOVES.items():
        scene.timeline_markers.new(name, frame=start)
        for f in range(move["n"]):
            apply(pose_at(move, f), DIRS["fl"])
            for b in PB:
                b.keyframe_insert("location", frame=start + f)
                b.keyframe_insert("rotation_euler", frame=start + f)
            ball.keyframe_insert("location", frame=start + f)
            ball.keyframe_insert("hide_render", frame=start + f)
            ball.keyframe_insert("hide_viewport", frame=start + f)
        start += move["n"]
    scene.frame_start, scene.frame_end = 1, start - 1
    scene.render.fps = 24
    refs = os.path.join(OUT, "..", "ref")  # Orson's frames behind the camera, to pose against by eye
    for fname in sorted(os.listdir(refs)) if os.path.isdir(refs) else []:
        if fname.startswith("orson-dribble-fl"):
            cam_data.show_background_images = True
            bg = cam_data.background_images.new()
            bg.image = bpy.data.images.load(os.path.join(refs, fname))
            bg.alpha = 0.5
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, "kid.blend"))
print("baked", len(meta["frames"]), "frames to", OUT)
