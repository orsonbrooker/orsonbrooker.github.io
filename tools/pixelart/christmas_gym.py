"""The gym's Christmas decorations (the `christmas` feature flag): one picture the game lays over the court art,
under the players and the ball, so nothing in it can hide a ball, the rim or the timing bar.

Drawn here in art pixels on the court's own grid (docs/art/isometric.md: 2:1 lines, 1 m along the floor is
(-24, +12) or (+24, +12) art pixels, 1 m up is 29.39, light from the upper left, the bake's palette), not baked
from Blender: these are small flat things on the walls, and the court's bake isn't run again for them.

  uv run --with pillow python3 tools/pixelart/christmas_gym.py

writes art/iso/gym-christmas/overlay.png (480 x 480, the art) and preview.png (on the court), and
assets/courts/gym/christmas.webp (2400 x 2400, what the game shows; content/courts.js `christmas` is these pictures' names).
Score it: tools/pixelart/iso_eval.py art/iso/gym-christmas/overlay.png --kind prop.

What's in it: coloured lights along the top of the hoop wall, a garland with bows under the side wall's truss, a
wreath on the hoop wall, tinsel round the backboard's arms, and a tree with two presents against the hoop wall,
outside the court lines. And what the shut gym's two outside walls wear (the title and menus: snow on top, twinkling lights, a wreath) and its roof (snow, a snowman, lights along the front):
assets/courts/gym/christmas-out-left.webp, -right.webp and -roof.webp (and a `-2` of each), the size of those panels' own pictures
(play/fold.js lays them on the walls).
"""
import math
import os

from PIL import Image

REPO = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
SIZE, SCALE = 480, 5
ORIGIN = (240, 214)
UP = 29.3939  # art pixels per metre up

# the bake's colours (tools/pixelart/iso_bake.py RAMPS), dark to light
LINE = "#180826"
GREEN = ["#403751", "#3d654c", "#6a9a5b"]
RED = ["#793540", "#9c3238", "#d0553c"]
GOLD = ["#c89169", "#f8d76c"]
BLUE = ["#356098", "#afd1e0"]
WHITE = ["#e9ccbb", "#f9f5f0"]
TRUNK = ["#3a1a10", "#5b2a12", "#843a18"]
WIRE = "#403751"
METAL = {"#5f5d77", "#877e8f", "#959cb7", "#afd1e0"}
# what a court pixel becomes in something's shadow: one step down its ramp
SHADE = {}
for ramp in (["#532837", "#6e3b3c", "#8b4541", "#a0574b", "#b46d63", "#bb714f"], ["#a0574b", "#b66439", "#bb714f", "#cd7e4e", "#d48651", "#dd9257"]):
    for dark, light in zip(ramp, ramp[1:]):
        SHADE.setdefault(light, dark)


def rgb(h):
    return (int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16), 255)


def project(u, v, z=0.0):
    return ORIGIN[0] - 24 * u + 24 * v, ORIGIN[1] + 12 * u + 12 * v - UP * z


court = Image.open(os.path.join(REPO, "assets/courts/gym/court.webp")).convert("RGBA").resize((SIZE, SIZE), Image.NEAREST)
cpx = court.load()
art = Image.new("RGBA", (SIZE, SIZE), (0, 0, 0, 0))
px = art.load()


def put(x, y, colour):
    x, y = int(round(x)), int(round(y))
    if 0 <= x < SIZE and 0 <= y < SIZE:
        px[x, y] = rgb(colour)


def hexof(p):
    return "#%02x%02x%02x" % p[:3]


def shadow(x, y):
    """The court's own pixel here, one step darker (only on brick and wood, and never over a decoration)."""
    x, y = int(round(x)), int(round(y))
    if 0 <= x < SIZE and 0 <= y < SIZE and px[x, y][3] == 0 and hexof(cpx[x, y]) in SHADE:
        px[x, y] = rgb(SHADE[hexof(cpx[x, y])])


def outline(mask, colour=LINE):
    """One pixel just outside a shape (`mask`: its pixels), where nothing of ours is drawn yet."""
    for x, y in mask:
        for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
            if (x + dx, y + dy) not in mask and 0 <= x + dx < SIZE and 0 <= y + dy < SIZE and px[x + dx, y + dy][3] == 0:
                px[x + dx, y + dy] = rgb(colour)


# ---------------------------------------------------------------- lights along the hoop wall (v = 0)
def lights():
    bulbs = [RED, GOLD, GREEN, BLUE]
    pegs = [0.35 + i * (9.0 / 6) for i in range(7)]  # every 1.5 m, from the corner to the far end
    n = 0
    for a, b in zip(pegs, pegs[1:]):
        x0, x1 = round(project(b, 0)[0]), round(project(a, 0)[0])
        for x in range(x0, x1 + 1):
            u = (ORIGIN[0] - x) / 24
            t = (u - a) / (b - a)
            z = 6.42 - 0.12 * 4 * t * (1 - t)  # (above the LED sign, which the game draws from 5.0 to 6.15 m up)
            y = round(ORIGIN[1] + 12 * u - UP * z)
            put(x, y, WIRE)
            if (x - x0) % 6 == 3:  # a bulb hanging under the wire: 2 x 2, lit from the upper left
                dark, light = bulbs[n % 4][-2:]
                n += 1
                put(x, y + 1, light), put(x + 1, y + 1, light)
                put(x, y + 2, light), put(x + 1, y + 2, dark)


# ---------------------------------------------------------------- a garland under the truss (side wall, u = 0)
def garland():
    posts = [0.17 + i * 0.964 for i in range(10)]  # the truss's posts
    for i, (a, b) in enumerate(zip(posts, posts[1:])):
        x0, x1 = round(project(0, a)[0]), round(project(0, b)[0])
        body = set()
        for x in range(x0, x1 + 1):
            v = (x - ORIGIN[0]) / 24
            t = (v - a) / (b - a)
            z = 5.02 - 0.2 * 4 * t * (1 - t)
            y = round(ORIGIN[1] + 12 * v - UP * z)
            for k in range(3):
                body.add((x, y + k))
        for x, y in body:
            top = (x, y - 1) not in body
            put(x, y, GREEN[2] if top or (x + y) % 3 == 0 else GREEN[1])
        outline(body)
        # a gold bauble in the middle of every other swag
        if i % 2 == 0:
            xm = (x0 + x1) // 2
            ym = max(y for x, y in body if x == xm)
            put(xm, ym, GOLD[1]), put(xm + 1, ym, GOLD[0])
    for v in posts:  # a red bow where it's tied to each post
        x, y = project(0, v, 5.02)
        x, y = round(x), round(y)
        bow = {(x - 2, y - 1), (x - 2, y), (x - 1, y), (x, y), (x + 1, y), (x + 2, y), (x + 2, y - 1), (x - 1, y + 1), (x + 1, y + 1), (x - 1, y + 2), (x + 1, y + 2), (x - 2, y + 1), (x + 2, y + 1)}
        for bx, by in bow:
            put(bx, by, RED[2] if by <= y else RED[1])
        put(x, y, RED[0])
        outline(bow)


# ---------------------------------------------------------------- a wreath on the hoop wall
def wreath(u0=6.75, z0=4.4, r_out=0.5, r_in=0.25):
    cx, cy = project(u0, 0, z0)
    body, bow = set(), set()
    for y in range(int(cy) - 22, int(cy) + 23):
        for x in range(int(cx) - 14, int(cx) + 15):
            u = (ORIGIN[0] - (x + 0.5)) / 24
            z = (ORIGIN[1] + 12 * u - (y + 0.5)) / UP
            r = math.hypot(u - u0, z - z0)
            if r_in <= r <= r_out:
                body.add((x, y))
    for x, y in body:
        u = (ORIGIN[0] - (x + 0.5)) / 24
        z = (ORIGIN[1] + 12 * u - (y + 0.5)) / UP
        r = (math.hypot(u - u0, z - z0) - r_in) / (r_out - r_in)
        lit = (x - 1, y) not in body or (x, y - 1) not in body  # its upper-left rim catches the light
        tone = GREEN[2] if lit or (r < 0.6 and (x * 2 + y) % 5 < 2) else GREEN[1] if r < 0.85 or (x + y) % 2 else GREEN[0]
        put(x, y, tone)
    for k, a in enumerate((20, 75, 130, 160, 215, 250, 340)):  # berries
        bu, bz = u0 + 0.38 * math.cos(math.radians(a)), z0 + 0.38 * math.sin(math.radians(a))
        bx, by = project(bu, 0, bz)
        put(bx, by, RED[2] if k % 2 else GOLD[1]), put(bx + 1, by, RED[2] if k % 2 else GOLD[1])  # (two pixels: one alone reads as noise)
    # the bow at the bottom: two loops and two tails
    bx, by = project(u0, 0, z0 - 0.4)
    bx, by = round(bx), round(by)
    for dx, dy in ((-3, -2), (-2, -2), (-3, -1), (-2, -1), (-1, -1), (0, -1), (1, -1), (2, -2), (2, -3), (1, -2), (3, -3), (3, -2), (-3, 0), (-2, 0), (2, -1),
                   (0, 0), (-1, 0), (1, 0), (-2, 1), (-1, 1), (1, 1), (2, 1), (-2, 2), (2, 2), (-3, 3), (3, 2)):
        bow.add((bx + dx, by + dy))
    for x, y in bow:
        put(x, y, RED[2] if y <= by - 1 else RED[1])
    put(bx, by - 1, RED[0])
    whole = body | bow
    for x, y in sorted(whole):  # its shadow on the bricks, down and to the right (the hoop wall is side-lit)
        shadow(x + 2, y + 2)
    outline(whole)


# ---------------------------------------------------------------- tinsel round the backboard's arms
def tinsel():
    for x0, y0, x1, y1 in ((110, 154, 126, 172), (136, 142, 156, 160), (110, 181, 126, 200)):
        for y in range(y0, y1):
            for x in range(x0, x1):
                c = hexof(cpx[x, y])
                if c in METAL and (x + 2 * y) % 6 < 3:  # turns of tinsel across the tube, keeping its light and shade
                    put(x, y, GOLD[1] if c in ("#959cb7", "#afd1e0") else GOLD[0])


# ---------------------------------------------------------------- a tree in the far corner, and two presents
def box(u, v, side, high, faces, ribbon):
    """A little present standing on the floor: a box `side` m square and `high` m tall, its ribbon over it."""
    top, left, right = faces
    body = set()
    cx, cy = project(u, v)
    w = round(side * 24)
    h = round(high * UP)
    for dx in range(-w, w):
        edge = (w - abs(dx + 0.5)) / 2  # the floor diamond's half-height here
        y_front = cy + edge
        y_back = cy - edge
        for y in range(math.floor(y_back - h), math.ceil(y_front)):
            if y < y_front - h:  # the top face
                colour = top
            else:
                colour = left if dx < 0 else right
            if dx in (-w // 2 - 1, w // 2) and y >= y_front - h:
                colour = ribbon
            if y < y_front - h and abs((dx + 0.5) / 2 - (y - (cy - h))) < 0.8:
                colour = ribbon
            x = round(cx) + dx
            body.add((x, y))
            put(x, y, colour)
    outline(body)
    return body


def tree(u=7.75, v=0.42):  # (not right in the corner: a phone held upright zooms in, and the corner is off its screen)
    fx, fy = project(u, v)
    fx, fy = round(fx), round(fy)
    body = set()
    # the pot
    for y in range(fy - 6, fy + 2):
        half = 5 if y < fy - 4 else 4
        for x in range(fx - half, fx + half):
            body.add((x, y))
            put(x, y, RED[2] if y < fy - 4 else RED[1] if x < fx + 1 else RED[0])
    # the trunk
    for y in range(fy - 10, fy - 6):
        for x in range(fx - 1, fx + 2):
            body.add((x, y))
            put(x, y, TRUNK[2] if x < fx else TRUNK[1])
    # four tiers of branches, each a cone with a ragged hem, wider towards the floor
    tiers = [(fy - 10, 17, 22), (fy - 26, 14, 20), (fy - 41, 11, 17), (fy - 54, 7, 14)]  # (hem y, half-width at the hem, height)
    leaf = {}
    for hem, half, high in tiers:
        for k in range(high + 1):
            y = hem - k
            wide = half * (1 - k / (high + 1.5))
            for x in range(math.ceil(fx - wide), math.floor(fx + wide) + 1):
                if k == 0 and (x - fx) % 3 == 0 and abs(x - fx) < half:
                    continue  # the hem's notches
                t = (x - fx) / max(wide, 1)  # -1 at its left edge to 1 at its right
                tone = GREEN[2] if t < -0.15 else GREEN[1] if t < 0.55 else GREEN[0]
                if k <= 1 and tone == GREEN[2]:
                    tone = GREEN[1]  # the hem sits in the shade of the tier above's light
                leaf[(x, y)] = tone
    for (x, y), tone in leaf.items():
        body.add((x, y))
        put(x, y, tone)
    # needles: short dashes of the next tone, so it isn't three flat bands
    for (x, y), tone in leaf.items():
        if (x * 7 + y * 13) % 17 == 0 and leaf.get((x + 1, y)) == tone:
            i = GREEN.index(tone)
            dash = GREEN[min(2, i + 1)] if (x + y) % 2 else GREEN[max(0, i - 1)]
            put(x, y, dash), put(x + 1, y, dash)
    # baubles, and a string of lights looping across each tier
    for hem, half, high in tiers:
        for x in range(fx - half + 2, fx + half - 1):
            y = hem - 4 - round((x - fx + half) * 0.28)
            if (x, y) in leaf and (x + 1, y) in leaf and (x - fx) % 5 == 0:
                bauble = [GOLD[1], RED[2], BLUE[1], WHITE[1]][((x - fx) // 5 + hem) % 4]
                put(x, y, bauble), put(x + 1, y, bauble)
    # the star
    top = fy - 69
    star = {(fx, top - 3), (fx, top - 2), (fx - 1, top - 1), (fx, top - 1), (fx + 1, top - 1), (fx - 2, top), (fx - 1, top), (fx, top), (fx + 1, top), (fx + 2, top),
            (fx - 1, top + 1), (fx, top + 1), (fx + 1, top + 1), (fx - 2, top + 2), (fx + 2, top + 2), (fx - 1, top + 2), (fx + 1, top + 2)}
    for x, y in star:
        body.add((x, y))
        put(x, y, GOLD[1] if x <= fx else GOLD[0])
    # presents beside it, against the wall (nothing past the blue band round the court)
    body |= box(u + 0.78, v + 0.02, 0.2, 0.3, (BLUE[1], BLUE[0], "#3b3876"), GOLD[1])
    body |= box(u - 0.7, v + 0.0, 0.17, 0.22, (GOLD[1], RED[2], RED[1]), GOLD[1])
    # its shadow: on the floor round the pot, and up the hoop wall behind it (the light comes from the side wall's end)
    for y in range(fy - 3, fy + 5):
        for x in range(fx - 9, fx + 13):
            if ((x - fx - 2) / 11) ** 2 + ((y - fy - 1) / 4) ** 2 <= 1 and cpx[x, y][3] and y > ORIGIN[1] + 12 * ((ORIGIN[0] - x) / 24) - 1:
                shadow(x, y)
    outline(body)


lights()
garland()
tinsel()
wreath()
tree()


# where each outside wall's wreath hangs (art pixels in the wall's picture) and how its picture leans (down a pixel
# for every two across: +, or up: -)
WREATHS = {"left": (115, 204, 0.5), "right": (116, 196, -0.5)}  # (left: on its door)


def outside(name):
    """What an outside wall wears, as two pictures the game swaps so the lights twinkle (the second is `-2`): snow
    lying along its top edge, lights on a wire under that (every other bulb lit in each picture), and a wreath."""
    wall = Image.open(os.path.join(REPO, f"assets/courts/gym/panels/out-{name}.webp")).convert("RGBA")
    w, h = wall.width // SCALE, wall.height // SCALE
    wall = wall.resize((w, h), Image.NEAREST)
    wp = wall.load()
    both = None
    for frame in (0, 1):
        img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        ip = img.load()
        bulbs = [RED, GOLD, GREEN, BLUE]
        n = 0
        for x in range(w):
            top = next((y for y in range(h) if wp[x, y][3] > 127), None)
            if top is None:
                continue
            # snow lying on the top edge: two pixels, a third where it has slumped, a shaded one under the thick bits
            deep = 3 if (x * 7 + 3) % 11 < 4 else 2
            for y in range(top, min(h, top + deep)):
                if wp[x, y][3] > 127:
                    ip[x, y] = rgb(WHITE[1])
            if deep == 3 and top + 3 < h and wp[x, top + 3][3] > 127:
                ip[x, top + 3] = rgb(BLUE[1])
            if not 3 <= x < w - 3:
                continue
            sag = round(1.5 * (1 - abs(((x % 30) / 15) - 1)))  # a shallow swag every 30 pixels
            y = top + 10 + sag
            ip[x, y] = rgb(WIRE)
            if x % 6 == 3 and x + 1 < w:
                dark, light = bulbs[n % 4][-2:]
                lit = n % 2 == frame
                n += 1
                if lit:
                    ip[x, y + 1] = rgb(WHITE[1])
                    ip[x + 1, y + 1] = ip[x, y + 2] = ip[x + 1, y + 2] = rgb(light)
                else:
                    ip[x, y + 1] = ip[x + 1, y + 1] = ip[x, y + 2] = ip[x + 1, y + 2] = rgb(dark)
        # the wreath: a ring in the wall's own plane (24 pixels a metre along it, 29.4 up), a red bow under it
        cx, cy, lean = WREATHS[name]
        ring = {}
        for a in range(-9, 10):
            for b in range(-11, 12):
                d = math.hypot(a / 7.0, b / 8.6)
                if 0.42 <= d <= 1.0:
                    ring[(cx + a, cy + b + round(lean * a))] = GREEN[2] if (b < -2 and d > 0.6) else GREEN[1]
        for (x, y) in list(ring):
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                q = (x + dx, y + dy)
                if q not in ring and 0 <= q[0] < w and 0 <= q[1] < h:
                    ip[q] = rgb(LINE)
        for (x, y), colour in ring.items():
            if 0 <= x < w and 0 <= y < h:
                ip[x, y] = rgb(colour)
        for k, (a, b) in enumerate(((-5, -4), (5, -3), (-6, 3), (6, 4), (0, -7))):  # baubles, in pairs
            x, y = cx + a, cy + b + round(lean * a)
            ip[x, y] = rgb(GOLD[1])
            ip[x + 1, y] = rgb(GOLD[0])
        for a, b, colour in ((-2, 7, RED[1]), (-1, 7, RED[2]), (0, 7, RED[1]), (1, 7, RED[2]), (2, 7, RED[1]), (-2, 8, RED[2]), (2, 8, RED[2]), (-1, 9, RED[1]), (1, 9, RED[1]), (-1, 10, RED[0]), (1, 10, RED[0])):
            ip[cx + a, cy + b + round(lean * a)] = rgb(colour)
        tail = "" if frame == 0 else "-2"
        img.resize((w * SCALE, h * SCALE), Image.NEAREST).save(os.path.join(REPO, f"assets/courts/gym/christmas-out-{name}{tail}.webp"), lossless=True)
        if both is None:
            both = wall.copy()
            both.alpha_composite(img)
    return both


ROOF = {"#877e8f", "#5f5d77"}  # the roof's own surface (only it is snowed on, never its sign or its things)
DRIFTS = [(60, 128, 26), (118, 168, 30), (182, 206, 22), (250, 214, 30), (318, 176, 34), (392, 142, 30), (430, 110, 20), (300, 96, 24), (236, 60, 26), (150, 120, 18), (344, 60, 18)]
SNOWMAN = (228, 196)  # where he stands (his foot), near the front corner, clear of the sign and the start button


def roof():
    """What the shut gym's roof wears, as two pictures like the walls': drifts of snow, a snowman, and lights along
    the two front edges of its parapet (every other bulb lit in each picture)."""
    lid = Image.open(os.path.join(REPO, "assets/courts/gym/panels/lid.webp")).convert("RGBA")
    w, h = lid.width // SCALE, lid.height // SCALE
    lid = lid.resize((w, h), Image.NEAREST)
    lp = lid.load()
    both = None
    for frame in (0, 1):
        img = Image.new("RGBA", (w, h), (0, 0, 0, 0))
        ip = img.load()
        # drifts: flat patches lying on the roof (twice as wide as deep), ragged at the edge, shaded along the front
        for cx, cy, rx in DRIFTS:
            for x in range(cx - rx, cx + rx + 1):
                for y in range(cy - rx // 2 - 1, cy + rx // 2 + 2):
                    if not (0 <= x < w and 0 <= y < h) or hexof(lp[x, y]) not in ROOF or lp[x, y][3] < 128:
                        continue
                    d = math.hypot((x - cx) / rx, (y - cy) / (rx / 2))
                    ragged = 0.08 * math.sin(x * 0.35 + cy) + 0.06 * math.sin(y * 0.6 + cx)
                    if d < 0.86 + ragged:
                        ip[x, y] = rgb(WHITE[1])
                    elif d < 1.0 + ragged and y > cy:
                        ip[x, y] = rgb(BLUE[1])
        # the snowman: three balls, coal eyes, a carrot, a red scarf
        fx, fy = SNOWMAN
        body = {}
        for cy, r in ((fy - 8, 9), (fy - 21, 7), (fy - 32, 5)):
            for x in range(fx - 11, fx + 12):
                for y in range(fy - 40, fy + 3):
                    if math.hypot(x - fx, y - cy) <= r:
                        body[(x, y)] = BLUE[1] if (x - fx) > r * 0.45 or (y - cy) > r * 0.7 else WHITE[1]
        for (x, y) in list(body):
            for dx, dy in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                if (x + dx, y + dy) not in body:
                    ip[x + dx, y + dy] = rgb(LINE)
        for q, colour in body.items():
            ip[q] = rgb(colour)
        for x in range(fx - 6, fx + 7):  # scarf, its end hanging
            ip[x, fy - 27] = rgb(RED[2])
            ip[x, fy - 26] = rgb(RED[1])
        for y in range(fy - 25, fy - 20):
            ip[fx + 4, y] = rgb(RED[2])
            ip[fx + 5, y] = rgb(RED[1])
        for x in (fx - 3, fx + 1):  # eyes
            ip[x, fy - 34] = ip[x + 1, fy - 34] = ip[x, fy - 33] = ip[x + 1, fy - 33] = rgb(LINE)
        for x, y in ((fx - 1, fy - 31), (fx - 2, fy - 31), (fx - 3, fy - 30), (fx - 4, fy - 30), (fx - 1, fy - 30)):  # carrot
            ip[x, y] = rgb("#dd9257")
        for y in (fy - 20, fy - 15, fy - 9):  # buttons
            ip[fx - 1, y] = ip[fx, y] = ip[fx - 1, y + 1] = ip[fx, y + 1] = rgb(LINE)
        # lights along the parapet's two front edges, on its top
        bulbs = [RED, GOLD, GREEN, BLUE]
        n = 0
        for x in range(8, w - 8):
            y = (124 + (x - 4) * 0.5 if x <= w // 2 else 124 + (w - 4 - x) * 0.5) - 4
            y = int(round(y))
            if lp[x, y][3] < 128:
                continue
            ip[x, y] = rgb(WIRE)
            if x % 7 == 3:
                dark, light = bulbs[n % 4][-2:]
                lit = n % 2 == frame
                n += 1
                if lit:
                    ip[x, y - 2] = rgb(WHITE[1])
                    ip[x + 1, y - 2] = ip[x, y - 1] = ip[x + 1, y - 1] = rgb(light)
                else:
                    ip[x, y - 2] = ip[x + 1, y - 2] = ip[x, y - 1] = ip[x + 1, y - 1] = rgb(dark)
        tail = "" if frame == 0 else "-2"
        img.resize((w * SCALE, h * SCALE), Image.NEAREST).save(os.path.join(REPO, f"assets/courts/gym/christmas-out-roof{tail}.webp"), lossless=True)
        if both is None:
            both = lid.copy()
            both.alpha_composite(img)
    return both


out = os.path.join(REPO, "art/iso/gym-christmas")
os.makedirs(out, exist_ok=True)
art.save(os.path.join(out, "overlay.png"))
preview = court.copy()
preview.alpha_composite(art)
bg = Image.new("RGBA", preview.size, (40, 40, 60, 255))
bg.alpha_composite(preview)
bg.resize((SIZE * 3, SIZE * 3), Image.NEAREST).save(os.path.join(out, "preview.png"))
roof().resize((480 * 2, 248 * 2), Image.NEAREST).save(os.path.join(out, "preview-out-roof.png"))
for name in ("left", "right"):
    outside(name).resize((237 * 2, 309 * 2), Image.NEAREST).save(os.path.join(out, f"preview-out-{name}.png"))
art.resize((SIZE * SCALE, SIZE * SCALE), Image.NEAREST).save(os.path.join(REPO, "assets/courts/gym/christmas.webp"), lossless=True)
print("drawn:", sum(1 for p in art.getdata() if p[3]), "pixels;", os.path.getsize(os.path.join(REPO, "assets/courts/gym/christmas.webp")), "bytes")
