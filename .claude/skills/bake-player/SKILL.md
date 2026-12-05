---
name: bake-player
description: Make a Shootaround player, a builder body, a new move or a piece of gear by baking our own 3D kid in Blender into pixel-art sprite sheets. Use when Luke asks for a 3D-made player, body, move or gear item, or to change the baked kid's look or moves. Draft until Luke has signed off the first proof.
---

# Baking players from 3D

**Status: draft, first proof built (Nov to Dec 2026).** One kid, modelled on Orson's first drawing
(`assets/sprites.webp`, the one on the home page), plays in the game from a worktree: dribble, jog, jump
shot, the two moves between them, 8 directions, and a cap. Luke has signed off his head, hair, dribble and
jog. Nothing is committed or live. Until Luke says the route is kept, `player-art` (drawn sheets),
`flow-images` and `video_body.py` (kids from video) are how players are made.

Why this way: one model, posed by hand, rendered from any direction, so a new move is keyed once for all 8
directions and a piece of gear is modelled once for every kid. The overnight 3D boy (25 Nov) looked deformed
because of a bought model with clothes as separate shells, poses from tracking and fitting to every painted
frame. The rules below each exist to avoid one of those, or something that cost us a round in the proof.

## The tools

| What | Where |
|---|---|
| The kid: model, rig, moves, camera, passes | `tools/art3d/bake_kid.py` (run by Blender) |
| Shading, outlines, his face, check sheets, GIFs, the game's sheet | `tools/art3d/bake_toon.py` |
| Run it | `sh tools/art3d/bake.sh head <work-dir> [reference.png] [cap]` (his head from 8 sides, 2 seconds)<br>`sh tools/art3d/bake.sh all <work-dir> [id] [cap]` (everything, about a minute, packed into `assets/characters/<id>`) |
| Items of gear as layers | `sh tools/art3d/bake.sh gear <work-dir> [id] [items]` (after `all`; default `cap`; it packs every item baked on him so far) |
| One new item, the kids' sheets left as they are | Bake him wearing it into a folder of your own (`Blender -b --factory-startup -P tools/art3d/bake_kid.py -- <dir>/moves-<item> moves 1 wear=<item> kid=<id>`), then `uv run --offline --with pillow --with numpy python3 tools/art3d/bake_toon.py layer <his moves dir> <dir>/moves-<item> <id> <item>`. It writes only the item's layer, and stops if his own frames aren't his packed sheet's pixels or the item reaches outside a frame's room (the Santa hat was made this way, kept inside the beanie's room). |
| A quick look | `sh tools/art3d/bake.sh head <work-dir> <item>` (his head in an item), `sh tools/art3d/bake.sh look <work-dir> [item]` (all of him standing, 8 sides) |
| A new or changed move on kids already baked | `sh tools/art3d/bake.sh move <work-dir> <id> <move,move>` (only those moves, on him and in every item baked on him, then packed: 10 seconds an item to bake, about 7 minutes a kid to pack). It needs the kid's work dir with the rest of his frames; `pack` holds a lock on the shared lists, so several kids can pack at once. `bake_toon.py sheet <moves-dir> <out.png> <moves> <dirs> <scale>` lays the moves out to look at, with a GIF a side. |
| Several kids at once | `sh tools/art3d/bake.sh bake <work-dir> <id> [items]` (Blender only; run a few side by side), then `sh tools/art3d/bake.sh pack <work-dir> <id>` one kid at a time (it writes the shared lists) |
| Does he shoot as well as Orson? | `node tools/dev/play_as.mjs "<game url>?debug" "<name>" timed 70` |

Work files go outside the repo (`/Users/lukebrooker/Documents/Work/Shootaround/bake-proof/`). Blender is
at `/Applications/Blender.app`; pillow and numpy come from uv's cache (`--offline`). Install nothing without
asking Luke. The character needs an entry in `assets/characters/baked.json` first (id, name, pronoun, `as`: the
baked kids' own list, which the game and the builder read only with the `baked` flag on, so the live lists
never change);
`pack` fills in its files and `?v=` stamps, without which the game shows a stale sheet sliding about.

## How to work (what the proof taught us)

1. **Measure the reference before modelling, in art pixels.** Cut the reference head out, put it beside the
   model at the same size (`bake.sh head <work-dir> <reference.png>`), and write down ratios: head height to
   width, depth to height, how much of the head is face, where the eyes sit between fringe and chin, how
   wide the chin is. Orson's first drawing: 1.1 tall to wide, 0.9 deep to tall, face 58% of the height, eyes
   45% of the way down the face, chin half the face's width, hair wider than the face on both sides, neck
   under the middle of the head. Guessing by eye cost six rounds; measuring fixed it in one.
2. **Work on the head with the 2-second head bake**, and only run everything once it reads. Look at the
   result yourself, large, before showing Luke.
3. **Change one thing a round and show it beside the reference.** Luke judges the look. Say what is still
   off; don't call a round done.
4. **If Luke says something was fine, put it back exactly.** (His head turn was fine; the pupils were the
   problem. Changing both lost a round.)
5. **Count, don't look, for flicker.** Stills can't show an eye blinking out for four frames. Count the
   pixels of a feature in every frame of a move and check the number doesn't change.

## Rules

**The model**
- **Ours, made from numbers in the script.** No bought, downloaded or generated meshes: the repo is public.
- **Built for its size.** He stands as tall as Orson's sprite (about 81 art pixels in the dribble, 99 at the
  release). `SIZE` scales the whole kid; check heights against `assets/characters/orson-pixel/sprites.json`.
  A kid built a little big and chunky looks wrong on the court at once.
- **Clothes are painted areas on the body, never shells.** Materials are the game's colour regions
  (1 skin, 2 hair, 3 jersey, 4 team, 5 shoes; 0 keep), so the region map needs no guessing.
- **The face is a stack of shaped outlines (a loft), not round blobs.** Blobs give puffed cheeks. The rows
  come from one smooth curve (`JAW` in the kid's file): full width down past the cheeks, rounding in to a
  broad chin, the back of the jaw rising to the neck. Hand-set rows gave corners that landed differently
  from each side, and a narrow jaw set forward of the skull read as a muzzle three-quarters on (hair hid it
  on Spiky; Buzz's crop showed it). The skull is deeper than it is wide, most of it behind the ears. Ears
  are small and tucked in at eye level.
- **The neck is thin and set back** under the middle of the head, and the head sits clear of the shoulders,
  or the chin sinks into the shirt and the face reads short.
- **Hair: flow first, then clumps, then the outline.** A smooth shell painted in clumps that run out from a
  crown (`clumps`: a line of shade between each and the next, a streak of light down the middle of each
  inside the `halo` band), pointed locks only round the edges (the fringe, the sides, the back) for the
  outline, a part, and thin spikes standing on top. **Tones go by place, never by lock:** a tone picked per
  lock, and locks all over the top, read as patchwork (Luke: "too inconsistent"). Radial points read as
  messy; a bare shell reads as a helmet. Each of the four hair tones has its own
  colour, sampled from the reference: shades of one colour go pale and grey. The dark tone is painted low at
  the back, where light doesn't reach.
- **Spiky hair is a short top over a fade, not a mop.** What Luke signed off for Orson: a top no wider than
  his head (`half`), a high hairline all round it so his forehead shows (`line`, and `clear_below` keeps tuft
  tips off his face), thin tufts in rings pointing mostly up (`tufts`, `tuft`), each in its own tone
  (`tuft_tones`) with a dark line where one stands in front of another, and under it `fade`: a second close
  shell in the shade tone with its own `line`, whose `point` brings the nape down in a V and whose `low` keeps
  it outside the back of his head down to his neck. A wide round mass of thick tufts read as Curly's hair
  (`kids/baked-curly.py`); three long spikes on a smooth top read as random prongs; hair run down in front
  of his ear (`temples`) read as a patch on his face.
- **Hair is placed in the same numbers as the face, so move them together.** Moving the face forward
  without the hair put the hairline inside his forehead.
- **The singlet's front neckline is round** (half an oval, `NECK_W` and `NECK_D`): a straight-bottomed scoop read
  as a square neck. Shorts are their own material (`shorts`, team colour): `pack` marks them in the region map's
  green channel (`shortsMap`), so a player's own shorts colour fills all of them and the collar and armhole
  trim stay the team colour.
- **His number and team name go on patches the bake lays on his chest and back** (`CHEST`, riding on
  `spine_02`), written per frame as `faces` in `sprites.json`; the game prints onto them
  (`regionFaceLayersSteps` in `players/pixelkit.js`). Move the patches if the torso changes.
- **Hands are flat** (palm, fingers together, a thumb) and the wrist bends. A round mitt on a stiff wrist
  looks like punching the ball.
- **The held ball is 16 art pixels across with its outline** (measure it in a baked frame). The game draws
  everything on one pixel grid (`play/scene.js`: the canvas is a whole number of screen pixels per art pixel,
  and with a pixel sheet the ball in the air is 16 art pixels too), so a 16-pixel held ball matches the ball
  in the air and a kid 82 to 90 art pixels tall is the right size on the court. If either looks off, measure
  the game's drawing before resizing the kid or his ball.

**His face** (too small to model: about 17 art pixels wide)
- **Each feature is a point on his head, drawn where that point lands**, never a flat drawing per view.
  A drawing per view goes wrong at every angle between views.
- **How much a feature faces the camera is taken over the whole move in a direction**, so an eye never
  changes width or blinks out part way. An eye that would land off his face slides toward his nose.
- **His eyes look where he faces.** With his head turned, the dark of each eye is on the side his nose
  points and the white behind it; face on, the white is a glint at the left. A white always on the left
  made him look back at the camera.
- **Three-quarters on, his head turns half-way back to the camera** so both eyes show, as drawn characters
  do.
- Face skin is flat: one tone and one shade. The ear is drawn whole when he's side on (a rim all round and
  the fold). Hair has an edge against his face, and a lock against the hair under it.

**The rig** (a standard game humanoid; names as below so gear can find its bone)
- `root, pelvis, spine_01, spine_02, spine_03, neck, head`; `clavicle, upper_arm, upper_arm_twist, lower_arm,
  hand` and `upper_leg, upper_leg_twist, lower_leg, foot, toe` with `.L` / `.R`.
- IK for arms and legs with pole targets: knees aim forward, elbows back and down.
- `palmR` / `palmL` keys lay the hand (the way the fingers point, the way the palm faces).
- **Test the rig before any animation:** T-pose, arms straight up, deep crouch, the release, at game size
  and 4x.

**The moves** (keyed by hand in `bake_kid.py`, never from tracking)
- **His whole body does the move.** In the dribble the ball comes up to his hip; he sinks, leans and turns
  his shoulders into the push and rises as it comes back; his head stays ahead a beat late; his free arm
  swings the other way. An arm moving on a still body looks dead.
- **The hand rides the ball:** flat on top, fingers last to leave it, loose while it's away, cocked back to
  meet it.
- **Feet stay where they are between the dribble and the shot** (`STANCE`), so nothing slides when the game
  switches moves.
- **Each move starts exactly where the one before ends** (release, recover, start, dribble).
- **The idle is one view, facing you** (both hands on the ball at his waist, breathing): the game shows it
  for every direction. **The turn** starts on that stand and ends on the dribble's first frame, with the root
  turning through the move to the direction it's for (`turning` in the move). Its face is worked out frame by
  frame, since his head really does come round.
- The run uses the walk-cycle keys: contact, down, passing, up. The game plays a footstep at the start and
  half way through the stride, and the bounce at the start.
- The game plays `run` whenever he moves between spots (4.5 m a second), slower as he sets off and arrives
  (`runPace` in `play/round.js`); there is no separate jog. It's 8 poses drawn as 16 frames at 32 a second
  (fewer frames looked jerky), feet on a smooth curve, both feet off the floor after each push, a deep lean.
  His free arm swings evenly with a bent elbow, the hand in line with the forearm (`palmL=None`): a hand
  held pointing one way makes the wrist bend back and forth.
  `spin` is him standing from five sides (front round to back); nothing plays it yet (the art lab that did was retired).
  Blender's PNGs differ in bytes from one bake to the next even when no pixel does: compare pixels, or the packed sheet.
- **The slam dunk** (Free play) is three moves, drawn only from the five sides he can come at the hoop from (`DUNK_DIRS`):
  `dunk` (sink, leap, the ball up and back in his right hand, thrown down, his hand onto the rim), `hang` (a loop,
  swinging by that hand) and `land`. The leap is in the frames (`lift`). His wrist stays on one point of the frame
  from the slam to letting go (`GRIP`, `on_rim()`): `pack` writes where (`dunk.grip`) and the game stands him so
  it's on the rim. Keep the ball and his arm outside a cap (`capcheck`): the hand goes up at x -15 to -20, not over his head.
- **The shot goes up in front of his face and to his right**, beyond the tip of a cap's brim, never past
  his ear.
- **Keep a hand's target inside his reach** (his arm is about 24 art pixels). His guide hand can't reach a
  ball high over the other shoulder: it steadies the ball to chest height, then comes off and stays in front
  of his chin. Aimed at the ball anyway, the arm goes straight and through whatever is in the way.
- **After any change to his size or the shot, run `play_as.mjs` against Orson.** Much worse means the
  release points are wrong.

**The render**
- The camera never moves or turns; the root turns 45° a direction. Orthographic, 12° down.
- The root is snapped to whole art pixels. Rendered at final size with no anti-aliasing.
- Two passes a frame: materials, parts and depth; and plain light from one hard sun at the upper left.
- Toon shading and outlines are done in Python on `players/shades.js` ramps, so recolouring works.

**Gear**
- Rigid items sit on a bone as their own small model with their own part number, so they get an outline
  against his face and hair. A cap casts no shadow: at this size his face must stay readable.
- **A cap is a snapback:** a boxy crown with nearly upright sides and a flat top (stacked ovals, like the
  face), pulled down deep so its rim is just over his brows and the tops of his ears; a flat brim that sticks
  out a little wider than the front of the crown; six panels with their seams painted a darker shade; an
  opening at the back over the strap. One colour and a darker shade of it. The brim is tipped up as far as
  the camera looks down (12°) so it's seen edge on from the front and his eyes show under it. A shallow dome
  with a small contrasting peak read as a toy hat, and a brim narrower than the crown looked stuck on.
- **Nothing passes through gear: measure it.** `sh tools/art3d/bake.sh capcheck <work-dir>` gives the clear
  space between his hands, forearms, the ball and the cap in every frame. Run it after changing the cap or
  the shot. Stills looked fine while the ball and both hands were going through the brim.
- **Under a cap little hair shows:** a close shell, only below the rim (the back and behind his ears), and no
  loose locks. His full hair pushing out under it was too much.
- **An item is a layer, not a second kid.** `sh tools/art3d/bake.sh gear <work-dir> [id]` bakes him again wearing
  it and keeps only what changes in each frame (`gear_layer` in `bake_toon.py`): the item's pixels (greys, tinted
  with the player's colour), the body pixels it hides, and the bits of him that look different under it (flat
  hair under a cap), marked with their body region so they recolour. It goes in
  `assets/characters/gear/<item>/<id>.*`; his own frames are packed with room for it. It prints how many pixels
  changed below his head: more than a handful means the item changed his body.
- Body-hugging items (socks, sleeves, trim, stripes) are painted on.
- Made-up brands only, never real logos.

## Making a new kid

Each kid is one file of plain numbers, `tools/art3d/kids/<id>.py`; `bake_kid.py` builds whoever `kid=<id>` names
(`bake.sh all` and `gear` take the character id; for `head` and `capcheck` put `KID=<id>` in front). Copy
`kids/baked.py`, change its numbers, give the kid his own work dir, and leave the script alone:

- **Long wavy hair** (`kids/baked-headband.py`, `_waves`): strands hung round the head, each a run of short tubes
  that swings one way then the other on its way down, a beat off its neighbour, ending at different heights.
  Nearly all one tone with a strand of shade every third: straight tubes in alternating tones read as blocks,
  and a tall dome of bumps over the band read as a mushroom.
- **Colours:** `COLOURS` (skin, the four hair tones, jersey, team, shorts, shoes, eyes), sampled from the reference.
- **Size and build:** `SIZE`, `TORSO` (the loft rows), `NECKLINE`, `LIMBS` (radii).
- **Head:** `SKULL`, `FACE_ROWS`, `EAR`, `NOSE`, `FACE`, `FEATURES` and the round they lie on.
- **Hair:** `HAIR`: where and how big, the crown and swirl, the part, the hairline's heights, the locks and spikes.

**A builder body's new art** (the ten drawn bodies share one face and build, and differ in their hair and
what's on their head): the file is `kids/baked-<body>.py`, which starts from `kids/baked.py`'s numbers and
sets its own `COLOURS` and `HAIR` (see `kids/baked-buzz.py`). Add `{"id": "baked-<body>", "name", "pronoun",
"baked": true, "as": "<body>"}` to `assets/characters/baked.json`, then `bake.sh head` (with
`KID=baked-<body>`) until the head reads, `bake.sh all <work-dir> baked-<body>`, `bake.sh gear ...`, and add
the body to each item's `ready` in `content/gear.json`. What `HAIR` leaves out the kid doesn't have: `part`,
`locks`, `spikes`; `swell: 0` is a smooth shell, `wave: 0` a straight hairline, `half_under_cap` defaults to
`half`. The hair shell must stay outside the back of his head (the face loft is as deep as the skull down to
the ears): if the hair stops high at the back whatever `nape` says, make the shell deeper and taller.

Shared by every kid, in the scripts: the joints, rig and moves (so kids are the same height and reach until
that changes), hands and shoes, the gear, the ball, and how a face is drawn (`stamp_face` and `FACE_INK` in
`bake_toon.py`).

- **Hair that isn't a shell with locks** (a ponytail, buns, braids' ends, a mullet's long back, the tie that
  holds them) is `pieces` in `HAIR`: each a `tube` (from, to, radius at each end) or a `ball` (middle,
  half-sizes) in a `tone` (a hair tone, or a colour region such as `team` for a tie). `hat=False` hides a
  piece under a hat (buns); `hat="only"` is there only under one (her buns worn low, so she's still her in a
  cap). `flat=True` keeps a piece its own tone (without it, hair low at the back goes dark, which makes a
  long tail or bob one dark block). Curls are `BUMPS(middle, half, rings, clear=, hat=False)` from
  `kids/baked.py`: rings of balls all over. `row` in `HAIR` widens the line of shade beside each clump
  (cornrows). See `kids/baked-ponytail.py`, `baked-buns.py`, `baked-mullet.py`, `baked-curly.py`.
- **A kid drawn before is the reference:** match the old body's outline first (how wide and tall the hair is
  against the head, what hangs below the jaw), then what he wears in white (`WEARS` in `sock`). Put the old
  thumbs (`assets/characters/bases/<id>/thumb.webp`) beside `look` renders.
- **Telling kids apart** (they share a skeleton, so a cap makes them look alike unless they differ): each has
  a build (`TORSO, LIMBS = BUILD(TORSO, LIMBS, shoulders=, waist=, hips=, depth=, arms=, legs=, neck=)`), a
  jaw (`FACE_ROWS = FACE_ROWS_OF({**JAW, ...})`) and a face (`LOOK = dict(lashes=, ears="covered", brow="thin"|"flat",
  eye="small", mouth="small"|"wide", freckles=, blush=)`, drawn by `stamp_face` in `bake_toon.py`). Under
  about 8% a build doesn't show at this size. Don't change `SIZE` (how tall): where the ball leaves his hands
  comes from his sheet. `bake.sh look <dir>` with `KID=` shows a build in a few seconds.
- **The ball in his hands isn't in his sheet.** `pack` cuts the baked ball out of every frame and lists where
  it goes (`balls` in `sprites.json`: frame "x,y" -> middle and radius); the game (`drawPlayer` in
  `play/scene.js`) and the builder draw their own ball there, behind him, so it's the ball they chose in the
  shop or a bonus ball, and his fingers stay in front. Still pictures use `standing()` in `players/recolor.js`,
  which puts a plain ball in. Check sheets and GIFs still show the baked ball. A held ball's spot is
  measured from the frame's corner after the frame is widened for gear (a worn frame still has its ball in);
  measured before, the ball sat off to one side and jumped about.
- **A new item needs a price** in `GEAR_PRICES` (`shared/shop.js`) once it's `ready` for a kid; a test checks.
- **Plain glasses are drawn, not modelled** (`STAMPED` in `bake_toon.py`): big rims a pixel wide (a pixel clear of
  the eye above and toward his nose, two below and on the outer side), a bridge and an arm back to the ear
  on every side of his head that shows. `pack` makes their gear layer from the kid's own frames.
  **Face paint** is drawn the same way: two stripes on each cheek under the eye, the lower a pixel further
  out, only on the skin of his face. A kid who always wears glasses gets no other drawn item.
- **Jersey prints (stripes, bolt) are a thin shell just over his jersey** (`over_torso` in `bake_kid.py`), cut
  much finer than his body and kept only where the print is, so his body is the same mesh with or without
  it. **His number has his chest and back** (the game prints it only on jersey pixels, so a print there
  would cut it): the stripes run down each side of the number, front and back (`stripes_at`), and the bolt
  is on each side of him under his arm (`BOLT`, in degrees round his body and height), which shows when he
  dribbles or shoots and hardly at all standing with his arms down.
- **The hoodie** is a shell over his torso from neck to just past his waistband, a hood behind his neck (its
  own part, `hood`, so it gets an outline against his back) and sleeves a little fatter than his arms, with
  the hem and cuffs in the second colour. It covers his number. **Flame shoes** are the whole shoe with
  flames of the second colour painted from the toe back (`flame`), on a finer shoe so the tongues have
  clean edges.
- **A body that gear now covers** (Glasses, Cap) is `"retired": true` in `baked.json`: off the builder's wall,
  still drawn for a player who has it.
- **Something a body always wears** (Glasses' glasses, Cap's backwards cap) is `WEARS` in
  the kid's file: `{item: (material, material)}`, the same models as gear but in the body's own colours, so
  it's part of his sheet. Leave that body out of `ready` for gear in the same place (no hat on Cap). The body
  drawn as Headband isn't one of these any more: baked he's Wavy, a boy with long hair, and a headband is gear
  he can put on (Luke, 4 Dec 2026). His body id is still `headband`.
- **Gear** is modelled once in `bake_kid.py` and fits every kid: on the head (`cap`, `backcap`, `beanie`,
  `headband`, `glasses`/`shades`/`goggles`, built round his head and hair) or part of his skin's mesh so it
  bends with him (`wrist`, `sleeve`, `socks`, `hightops`, `flames`, `stripes`, `bolt`, `hoodie`). `wear=<item>` on the bake's command line puts one
  on. An item in `TWO_COLOURS` (`bake_toon.py`) takes the player's second colour on its `gear2` parts;
  otherwise `gear2` is a darker shade of the first.
- **A move drawn finer:** `finer(move, 2)` in `MOVES` bakes two frames for each of the move's own, and the
  sheet's `steps` tells the game to show two in the time of one (`play/players.js`), so the timing a player
  shoots by never changes. The jump, release, landing, pick-up and idle are drawn that way.

After changing the script, re-bake every kid (`bake`, then `pack`): about an hour and a half for ten kids
and their gear, three at a time.

## Checking it

1. `bake.sh head` beside the reference, until the head reads.
2. `bake.sh all`: the rig test sheet, a check sheet per move with Orson's frames above (`check/`), GIFs
   (`gifs/`), and the game's sheet.
3. Eye and feature pixel counts steady across each move (see "How to work").
4. `play_as.mjs` as the new kid and as Orson.
5. `npm run build`, serve `dist`, and give Luke the sheets and a `?debug` link. He judges the look; nothing
   goes live without him (`go-live`).

## Not built yet

- Smaller copies for phones (`tools/pixelart/sheet_sizes.py`).
- With the `baked` flag on (`?flags=baked`, or `?debug`, which also turns `gear` on) the builder's Spiky is him:
  his entry in `assets/characters/baked.json` has `as: "spiky"`, and his gear is filed under `spiky`
  (the cap is in Spiky's Gear tab). The cap's picture there shows his hair as baked, not in the player's
  colour, and the page stretches his card a little unevenly. A pixel sheet with a number isn't kept on the
  device (`players/built.js`), so it's built each time.
- With the `baked` flag on, Orson is drawn as him (`loadRoster()` in `play/players.js`); off, Orson is as he was
  and `assets/characters/baked.json` isn't read. His picker face is `face` in
  `sprites.json` (`FACE_SIDE` in `bake_toon.py`): his head fills about as much of it as a drawn body's.
- A player's gear is kept on their device only: the server doesn't store it, so approved players show without it.
- Twist bones are in the skeleton and nothing drives them, on purpose: his limbs are round and one colour, so a
  turn along their length changes no pixel. Drive them when something patterned goes on a limb.
- Hair lag: his hair is on its own `hair` bone and can follow his head like a weight on a soft spring
  (`hair_lag` in `bake_kid.py`), so it's a pixel or so late when he drops, rises or sways. `lag` in the kid's
  `HAIR` sets how much (0 or missing: none; 1: tried, up to a 9 degree tip); `lag=<n>` on the bake's command
  line tries a value without changing his file. A cap holds his hair still. His head's own lag is keyed by
  hand in each move (the nod a beat behind his body in the run).
- A kid per file (above).

If Blender meshes fight us, a back-up is a kid of capsules and round shapes rendered in plain JavaScript
(signed distance fields, like the isometric knight in uilianks/pxl, MIT).

Ideas borrowed, in our own words: Dead Cells' 3D-to-2D pipeline (Thomas Vasseur), Boomerang Fu's hats and
lag, Cody's still camera with pixel snapping (YouTube), kiln's fixed game camera and part-named rigs and pxl's
shading ramps and selective outline (uilianks, MIT), and rig, walk-cycle, face-landmark and hair notes (flow,
clumps, outline) from arjun988/blender-skills (MIT).
