// Player builder recolouring, shared by the game and the builder page.
//
// Each base body (assets/characters/bases/) has a regions.png whose red channel marks every
// pixel as skin (1), hair (2), jersey (3), team colour (4), shoes (5) or "leave as drawn" (0).
// (Where the sheet's sprites.json says `shortsMap`, green is 1 on the shorts.)
// The team colour is the jersey's trim and the shorts: a player can give the shorts a colour of their
// own (`shorts`), and team-colour pixels away from the jersey's edges take it (see shortsMask).
// Recolouring swaps a region's colour while keeping each pixel's light and shade relative to the
// region's average, so a red jersey keeps its folds and eyes and freckles drawn on the skin stay as
// they are. Hair instead gets a ramp of shades made from the chosen colour (shades.js), each pixel
// taking the shade its lightness ranks at within its frame, so black hair keeps its curls, blonde
// stays blonde, and hair that's lighter in some frames than others (video) doesn't flicker.
// The player's number (and their team name on the front, KINGS unless they pick another) is
// printed onto jersey pixels only, tilted to follow the shoulders, so it looks printed on and arms
// and the ball pass in front of it.

import { Progress, loadImage } from "../engine/download.js";
import { shadeRanks, shadeRanksSteps, shadeSamples, shadeTable, lightness } from "./shades.js";
import { runNow, runSliced } from "./slices.js";
import { teamCounts } from "../shared/teams.js";

const REGIONS = { 1: "skin", 2: "hair", 3: "jersey", 4: "team", 5: "shoes" };
const HAIR = 2;
const JERSEY = 3;
const TEAM = 4;
const TRIM_REACH = 4; // team-colour pixels this close to the jersey are its trim; the rest are shorts
export const DEFAULT_TEAM = "KINGS";

export const PALETTES = {
  skin: ["#f6d7c3", "#eec1a0", "#e0a983", "#c98c5f", "#ad7148", "#8d5a37", "#6b4227", "#4a2e1c"],
  hair: ["#e8c872", "#c99a45", "#9a6b3e", "#6e4a2b", "#4a3020", "#26222a", "#b5532a", "#8a3b22", "#3d6bd6", "#e06aa8"],
  jersey: ["#f2f2ef", "#2b2b2f", "#d63a3a", "#f08a3c", "#f2cf3d", "#3fa65c", "#59b7e8", "#8b5ad6", "#e86fb0", "#2c3e7a"],
  team: ["#2c3e7a", "#2b2b2f", "#d63a3a", "#f08a3c", "#f2cf3d", "#3fa65c", "#59b7e8", "#8b5ad6", "#e86fb0", "#f2f2ef"],
  shoes: ["#26222a", "#f2f2ef", "#d63a3a", "#f08a3c", "#f2cf3d", "#3fa65c", "#59b7e8", "#8b5ad6", "#e86fb0", "#2c3e7a"],
};
export const PARTS = ["skin", "hair", "jersey", "team", "shoes"];

let basesList;

/** The kids baked from 3D, in a list of their own (the live lists stay as they are until the flag is on). */
export const BAKED_LIST = "assets/characters/baked.json";
let bakedKid = false;
/** Spiky (Orson's body) is the kid baked from 3D (tools/art3d/): the baked flag, shared/flags.js. Call before loadBases. */
export function useBakedKid(on = true) {
  bakedKid = on;
  basesList = null;
}

export function loadBases(root = "/") {
  const lists = [`${root}assets/characters/bases/index.json`, ...(bakedKid ? [`${root}${BAKED_LIST}`] : [])];
  basesList ??= Promise.all(lists.map((u) => fetch(u).then((r) => r.json())))
    // (a baked kid is a body's new art, `as` in his entry: he takes that body's place)
    .then(([list, baked = []]) => list.map((b) => {
      const art = baked.find((a) => a.as === b.id);
      return art ? { ...art, id: b.id, name: art.bodyName ?? b.name, as: undefined } : b; // (`bodyName`: the body's name once it's this kid, where the drawn one's no longer fits: Headband is Wavy, his band is gear)
    }));
  return basesList;
}

// Sizes of a kid's sheet (tools/pixelart/sheet_sizes.py; the entry's `sizes`, e.g. small: 2/3 of full). A
// size is used only where it loses nothing: where the full sheet would be drawn at `k` screen pixels per
// pixel or fewer, the smallest size whose own pixels aren't drawn enlarged (scale >= k), else full. On
// iOS a canvas can't hold more than 16.7 megapixels, so a sheet too big for that once gear and the
// biggest build are on (its `maxPixels`, from tools/pixelart/sheet_sizes.py) gets the largest size that
// fits. ?small / ?medium / ?full try a size (one that fits, on iOS). `current`: the size in use, kept until clearly too
// small, so a size doesn't flip at the edge. `ios`: for tools/dev/check.mjs.
const IOS = typeof navigator !== "undefined" && (/iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1));
const IOS_LIMIT = 16_777_216;
const GROWTH = 1.2; // a sheet's growth with gear and build, where sheet_sizes.py hasn't worked out maxPixels
const forcedSize = (() => {
  const q = typeof location !== "undefined" ? new URLSearchParams(location.search) : new URLSearchParams();
  return ["small", "medium", "full"].find((s) => q.has(s)) ?? null;
})();
export function pickSize(entry, k, current = undefined, ios = IOS) {
  const sizes = Object.entries(entry?.sizes ?? {})
    .map(([name, s]) => ({ name, ...s }))
    .sort((a, b) => a.scale - b.scale);
  if (!sizes.length) return null;
  let pick = forcedSize
    ? sizes.some((s) => s.name === forcedSize) ? forcedSize : null
    : sizes.find((s) => k <= s.scale * (s.name === current ? 1.06 : 1))?.name ?? null;
  const fits = (s) => !ios || (s.maxPixels ?? (s.pixels ? s.pixels * GROWTH : 0)) <= IOS_LIMIT;
  if (!fits(pick ? sizes.find((s) => s.name === pick) : entry)) pick = [...sizes].reverse().find(fits)?.name ?? sizes[0].name;
  return pick;
}

/** An index entry with a size's files in place of the full ones (`size`: its name, or null for full). */
export const sized = (entry, size) => (size && entry.sizes?.[size] ? { ...entry, ...entry.sizes[size], sizes: undefined, size } : { ...entry, size: null });

/** Screen pixels per full-sheet pixel in the game: its court (2048 court pixels) is drawn into a canvas the
 * stage's width in device pixels, at most 2 to a CSS pixel and 2048 across (play/scene.js), and a full sheet
 * pixel is 1/0.6 court pixels. COURT_ZOOM: a court drawn bigger than that. */
export const COURT_ZOOM = 1;
export function gameScale(stageWidth) {
  const courtPx = Math.min(2048, Math.round(stageWidth * Math.min(2, (typeof devicePixelRatio !== "undefined" && devicePixelRatio) || 1)));
  return (courtPx / 2048 / 0.6) * COURT_ZOOM;
}

const loaded = new Map();
const loadingProgress = new Map(); // the same keys: how far along each download is
// Loads a base's sprite sheet, colour map and frame info at a size (pickSize; null for full), once.
// `progress` (an engine/download.js Progress, optional) hears how far along its files are.
export function loadBase(full, root = "/", size = null, progress = null) {
  const base = sized(full, size);
  const key = `${base.id}@${base.size ?? "full"}`;
  if (!loaded.has(key)) {
    const mine = new Progress();
    loadingProgress.set(key, mine);
    // The pixel font is needed before numbers can be printed.
    const font = document.fonts?.load('16px "Press Start 2P"').catch(() => {});
    const loading = Promise.all([loadImage(root + base.atlas, mine), loadImage(root + base.regions, mine), fetch(root + base.meta).then((r) => r.json()), font]).then(
      async ([atlas, regions, meta]) => ({ ...base, atlasImg: atlas, regionsData: await runSliced(pixelsSteps(regions)), meta }),
    );
    loaded.set(key, loading);
    loading.catch(() => loaded.delete(key)).finally(() => mine.finish());
  }
  if (progress) progress.include(loadingProgress.get(key));
  return loaded.get(key);
}

/** The move a body's card shows: its own card pose if its sheet has one (a kid baked from 3D), else the idle. */
export const cardAnim = (b) => (b.meta.frames.card ? "card" : "idle");

// A still picture's worth of a body: its first frame of `anim` as a loaded base of its own, so drawing
// it (recolor) reads only that frame's pixels, never the whole sheet's. A card on the builder's wall.
// `src`: a loaded base, or one whose colour map is still an image (`regionsImg`).
export function stillOf(src, anim = cardAnim(src)) {
  const f = src.meta.frames[anim][0];
  const [x, y, w, h] = f;
  const atlas = document.createElement("canvas");
  atlas.width = w;
  atlas.height = h;
  atlas.getContext("2d").drawImage(src.atlasImg, x, y, w, h, 0, 0, w, h);
  let regionsData;
  if (src.regionsData) {
    const whole = src.regionsData;
    regionsData = new ImageData(w, h);
    for (let r = 0; r < h; r++) regionsData.data.set(whole.data.subarray(((y + r) * whole.width + x) * 4, ((y + r) * whole.width + x + w) * 4), r * w * 4);
  } else regionsData = pixels(src.regionsImg, [x, y, w, h]);
  const held = src.meta.balls?.[`${x},${y}`];
  const meta = { ...src.meta, frames: { [anim]: [[0, 0, w, h, ...f.slice(4)]] }, balls: held ? { "0,0": held } : undefined };
  return { ...src, regionsImg: undefined, atlasImg: atlas, regionsData, meta, still: true };
}

const stills = new Map();
// Loads what a still picture of a base needs (stillOf), once per size: its sheet and colour map are
// downloaded and decoded, but only one frame's pixels are read. `progress` as for loadBase.
export function loadStill(full, root = "/", size = null, progress = null) {
  const base = sized(full, size);
  const key = `${base.id}@${base.size ?? "full"}`;
  if (loaded.has(key)) return loaded.get(key).then((b) => stillOf(b)); // the whole thing is in already
  if (!stills.has(key)) {
    const mine = new Progress();
    loadingProgress.set(`still ${key}`, mine);
    const loading = Promise.all([loadImage(root + base.atlas, mine), loadImage(root + base.regions, mine), fetch(root + base.meta).then((r) => r.json())]).then(
      ([atlasImg, regionsImg, meta]) => stillOf({ ...base, atlasImg, regionsImg, meta }),
    );
    stills.set(key, loading);
    loading.catch(() => stills.delete(key)).finally(() => mine.finish());
  }
  if (progress) progress.include(loadingProgress.get(`still ${key}`));
  return stills.get(key);
}

// A rectangle of a sheet's pixels (`px`, `width` across) as ImageData.
function cropped(px, width, [x, y, w, h]) {
  const out = new ImageData(w, h);
  for (let r = 0; r < h; r++) out.data.set(px.subarray(((y + r) * width + x) * 4, ((y + r) * width + x + w) * 4), r * w * 4);
  return out;
}

const BAND = 1 << 17; // pixels read back at a time: a whole sheet at once is a long freeze on a phone

const pixels = (img, rect) => runNow(pixelsSteps(img, rect));
/** An image's pixels as ImageData, read a band at a time without freezing the page. */
export const pixelsSliced = (img, rect) => runSliced(pixelsSteps(img, rect));
// An image's pixels (or a rectangle's), read a band of rows at a time.
function* pixelsSteps(img, rect = [0, 0, img.width, img.height]) {
  const [x, y, w, h] = rect;
  const out = new ImageData(w, h);
  const band = Math.max(1, Math.min(h, Math.floor(BAND / Math.max(1, w))));
  const c = document.createElement("canvas");
  c.width = w;
  c.height = band;
  const g = c.getContext("2d", { willReadFrequently: true });
  for (let r = 0; r < h; r += band) {
    const n = Math.min(band, h - r);
    g.clearRect(0, 0, w, band);
    g.drawImage(img, x, y + r, w, n, 0, 0, w, n);
    out.data.set(g.getImageData(0, 0, w, n).data, r * w * 4);
    if (r + band < h) yield;
  }
  c.width = c.height = 0; // let it go now: iPhones cap a page's canvas memory, and a canvas past the cap stays blank
  return out;
}

const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const luma = (r, g, b) => 0.299 * r + 0.587 * g + 0.114 * b;

// The hair's lightness ranks, worked out once per sheet (by its address, since the game loads a video
// kid's sheet afresh for each place it shows them): over the whole sheet, and within each frame, so
// every frame spreads its own hair over the whole ramp. A frame showing little hair leans on the
// whole sheet's ranks, so a few pixels don't get stretched.
const rankCache = new Map();
function* hairRanksSteps(loadedBase) {
  const { atlasImg, regionsData, meta } = loadedBase;
  const key = atlasImg.sourceUrl || atlasImg.src || atlasImg;
  if (!rankCache.has(key)) {
    const W = regionsData.width;
    const reg = regionsData.data;
    const px = keptPixels(loadedBase) ?? (yield* pixelsSteps(atlasImg, [0, 0, W, regionsData.height])).data;
    const isHair = (i) => (reg[i * 4] === HAIR ? HAIR : 0);
    const sheet = (yield* shadeRanksSteps([{ px, region: isHair }]))[HAIR];
    const rects = new Map();
    for (const list of Object.values(meta.frames ?? {})) for (const f of list) rects.set(`${f[0]},${f[1]},${f[2]},${f[3]}`, f.slice(0, 4));
    const frames = [];
    for (const [fx, fy, fw, fh] of rects.values()) {
      if (fx + fw > W || fy + fh > regionsData.height) continue;
      const part = new Uint8ClampedArray(fw * fh * 4);
      for (let y = 0; y < fh; y++) part.set(px.subarray(((fy + y) * W + fx) * 4, ((fy + y) * W + fx + fw) * 4), y * fw * 4);
      const rank = shadeRanks([{ px: part, region: (i) => isHair((fy + Math.floor(i / fw)) * W + fx + (i % fw)) }])[HAIR];
      if (rank) frames.push({ rect: [fx, fy, fw, fh], rank });
      yield;
    }
    const counts = frames.map((f) => f.rank.count).sort((a, b) => a - b);
    const lean = 0.25 * (counts[counts.length >> 1] ?? 0);
    for (const f of frames) {
      const n = f.rank.count;
      for (let l = 0; l < 256; l++) f.rank[l] = (n * f.rank[l] + lean * sheet[l]) / (n + lean);
    }
    rankCache.set(key, sheet && { sheet, frames });
  }
  return rankCache.get(key);
}

// Which team-colour pixels are the shorts (1) rather than the jersey's trim (0): those more than
// TRIM_REACH pixels from any jersey pixel, unless the sheet marks them itself (`shortsMap`). Worked out once per sheet, like the hair's ranks.
const shortsCache = new Map();
function* shortsMaskSteps(loadedBase) {
  const { atlasImg, regionsData, meta } = loadedBase;
  // (a smaller copy of a sheet reaches as far on the body: fewer pixels)
  const reach = meta?.fullRes && meta.res ? Math.max(1, Math.round((TRIM_REACH * meta.res) / meta.fullRes)) : TRIM_REACH;
  const key = atlasImg.sourceUrl || atlasImg.src || atlasImg;
  if (!shortsCache.has(key)) {
    const { data: reg, width: w, height: h } = regionsData;
    const mask = new Uint8Array(w * h);
    // (a sheet that marks its own shorts, in the map's green channel: a kid baked from 3D, tools/art3d/)
    if (meta?.shortsMap) for (let p = 0; p < w * h; p++) mask[p] = reg[p * 4] === TEAM && reg[p * 4 + 1] === 1 ? 1 : 0;
    for (let y = 0; y < h && !meta?.shortsMap; y++) {
      yield;
      for (let x = 0; x < w; x++) {
        if (reg[(y * w + x) * 4] !== TEAM) continue;
        let near = false;
        for (let dy = -reach; dy <= reach && !near; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -reach; dx <= reach; dx++) {
            const xx = x + dx;
            if (xx >= 0 && xx < w && reg[(yy * w + xx) * 4] === JERSEY) {
              near = true;
              break;
            }
          }
        }
        if (!near) mask[y * w + x] = 1;
      }
    }
    shortsCache.set(key, mask);
  }
  return shortsCache.get(key);
}

// One pixel (at byte i of d) in its region's plan: a lookup table for hair, else the colour scaled by the
// pixel's lightness against the region's reference.
function paintPixel(d, i, plan) {
  if (plan.table) {
    const l = lightness(d[i], d[i + 1], d[i + 2]) * 3;
    d[i] = plan.table[l];
    d[i + 1] = plan.table[l + 1];
    d[i + 2] = plan.table[l + 2];
    return;
  }
  let k = luma(d[i], d[i + 1], d[i + 2]) / plan.refL;
  if (plan.dark) k = 0.35 + 0.65 * k;
  for (let ch = 0; ch < 3; ch++) {
    const t = plan.t[ch];
    // Darker than average: scale the colour down. Lighter: blend toward white for highlights.
    d[i + ch] = k <= 1 ? t * k : Math.min(255, t + (255 - t) * (k - 1) * 0.6);
  }
}

// The builder's last whole sheet (recolor's `keep`), so the next colour change redoes only the regions it
// changes: the sheet's own pixels, each region's pixels, what each region was last painted for, and the result.
let kept = null;
// The kept sheet's own pixels, if it's this base's (so reading them again from the image, which is slow on a
// phone, isn't needed), else null.
const keptPixels = (loadedBase) => (kept?.base === loadedBase ? kept.src : null);
function* keptForSteps(loadedBase, W, H) {
  if (kept?.base === loadedBase) return kept;
  kept = null; // (let the last body's go first)
  const src = (yield* pixelsSteps(loadedBase.atlasImg, [0, 0, W, H])).data;
  const reg = loadedBase.regionsData.data;
  const counts = new Uint32Array(256);
  for (let p = 0, n = W * H; p < n; p++) {
    if (!(p & 0xffff)) yield;
    if (src[p * 4 + 3] && reg[p * 4]) counts[reg[p * 4]]++;
  }
  const lists = {};
  for (const id of Object.keys(REGIONS)) lists[id] = new Uint32Array(counts[id]);
  const fill = new Uint32Array(256);
  for (let p = 0, n = W * H; p < n; p++) {
    if (!(p & 0xffff)) yield;
    const id = reg[p * 4];
    if (src[p * 4 + 3] && lists[id]) lists[id][fill[id]++] = p;
  }
  kept = { base: loadedBase, src, lists, painted: null, out: null };
  return kept;
}

// Returns a canvas of the base's sprite sheet (or one rectangle of it) in the given colours. `keep`: the
// builder's preview, recoloured again and again (see keptFor); only for the whole sheet. recolorSliced is
// the same a slice at a time (players/slices.js), for a whole sheet without freezing the page.
export const recolor = (loadedBase, colours, rect, opts) => runNow(recolorSteps(loadedBase, colours, rect, opts));

// A plain ball `d` pixels across, as pixel art: for a still picture of a kid whose sheet leaves the ball in his
// hands to the game (a kid baked from 3D, `balls` in his sprites.json). The game and the builder draw their own.
const plainBalls = new Map();
function plainBall(d) {
  if (plainBalls.has(d)) return plainBalls.get(d);
  const c = document.createElement("canvas");
  c.width = c.height = d;
  const g = c.getContext("2d");
  const r = d / 2;
  for (let y = 0; y < d; y++)
    for (let x = 0; x < d; x++) {
      const dx = x + 0.5 - r, dy = y + 0.5 - r, far = Math.hypot(dx, dy);
      if (far > r) continue;
      const seam = Math.abs(dx - dy * 0.25) < 0.6 || Math.abs(dy + dx * 0.25) < 0.6 || Math.abs(Math.hypot(dx + r * 1.15, dy) - r * 0.95) < 0.55 || Math.abs(Math.hypot(dx - r * 1.15, dy) - r * 0.95) < 0.55;
      g.fillStyle = far > r - 1 ? "#3a1a10" : seam ? "#5b2a12" : dx + dy > r * 0.55 ? "#b5501d" : dx + dy < -r * 0.7 ? "#f39a55" : "#de6d2b";
      g.fillRect(x, y, 1, 1);
    }
  plainBalls.set(d, c);
  return c;
}

/** One frame of a body (`rect`: [x, y, w, h] in its sheet) in a player's colours, as a picture that stands on its
 * own: with a plain ball in his hands where his sheet leaves the ball out. */
export function standing(loadedBase, colours, rect) {
  return withBall(loadedBase.meta, recolor(loadedBase, colours, rect), rect);
}
/** A frame's picture with the ball it holds drawn in (a kid baked from 3D's sheet has no ball: the game draws its own). */
export function withBall(meta, art, rect) {
  const held = meta.balls?.[`${rect[0]},${rect[1]}`];
  if (!held) return art;
  const [cx, cy, r] = held;
  const c = document.createElement("canvas");
  c.width = art.width;
  c.height = art.height;
  const g = c.getContext("2d");
  g.drawImage(plainBall(Math.round(2 * r)), Math.round(cx - r), Math.round(cy - r)); // behind him, as the game draws it
  g.drawImage(art, 0, 0);
  return c;
}
export const recolorSliced = (loadedBase, colours, rect, opts = {}) => runSliced(recolorSteps(loadedBase, colours, rect, opts), opts.wanted);
function* recolorSteps(loadedBase, colours, rect, { keep = false } = {}) {
  const full = [0, 0, loadedBase.atlasImg.width, loadedBase.atlasImg.height];
  const [x, y, w, h] = rect ?? full;
  const regionPx = loadedBase.regionsData.data;
  const atlasW = loadedBase.regionsData.width;
  const whole = keep && !rect && w === atlasW && h === loadedBase.regionsData.height;
  const k = whole ? yield* keptForSteps(loadedBase, w, h) : null;
  const own = !k && keptPixels(loadedBase); // the builder's sheet, already read: a rectangle of it is copied
  const src = k ? new ImageData(w, h) : own ? cropped(own, full[2], [x, y, w, h]) : yield* pixelsSteps(loadedBase.atlasImg, [x, y, w, h]);
  const plans = {};
  for (const [id, name] of Object.entries(REGIONS)) {
    const target = colours[name];
    const ref = loadedBase.meta.regions[name];
    // Very dark regions (black shoes) have little shade to scale, so their range is stretched.
    // (a kid from video stores some parts in another colour than their own, e.g. keyed hair: `meta.art`)
    const own = loadedBase.meta.art?.[name] ?? loadedBase.colours[name];
    if (!target || !ref || target.toLowerCase() === own) continue;
    const hair = +id === HAIR && (yield* hairRanksSteps(loadedBase));
    if (hair) {
      const samples = shadeSamples(target);
      plans[id] = { table: shadeTable(hair.sheet, samples) };
      // each frame in the rectangle in its own shades, before the rest
      for (const { rect, rank } of hair.frames) {
        const x0 = Math.max(x, rect[0]), y0 = Math.max(y, rect[1]);
        const x1 = Math.min(x + w, rect[0] + rect[2]), y1 = Math.min(y + h, rect[1] + rect[3]);
        if (x0 < x1 && y0 < y1) (plans[id].frames ??= []).push({ box: [x0 - x, y0 - y, x1 - x, y1 - y], table: shadeTable(rank, samples) });
      }
    } else plans[id] = { t: hex(target), refL: Math.max(1, luma(...ref)), dark: luma(...ref) < 70 };
  }
  // Shorts in a colour of their own: the team colour's plan, aimed at the shorts colour.
  const teamRef = loadedBase.meta.regions.team;
  const shortsTarget = colours.shorts && colours.shorts.toLowerCase() !== (colours.team ?? "").toLowerCase() ? colours.shorts : null;
  const shortsPlan = shortsTarget && teamRef && { t: hex(shortsTarget), refL: Math.max(1, luma(...teamRef)), dark: luma(...teamRef) < 70 };
  const shorts = shortsPlan && (yield* shortsMaskSteps(loadedBase));
  const hasNumber = colours.number !== undefined && colours.number !== "";
  const printing = hasNumber || colours.teamName !== "";
  if (k) {
    // what each region is painted for (the jersey's number and name are printed on it, in the team colour)
    const want = {};
    for (const [id, name] of Object.entries(REGIONS)) want[id] = plans[id] ? colours[name].toLowerCase() : "";
    want[TEAM] += `|${shortsPlan ? shortsTarget.toLowerCase() : ""}`;
    want[JERSEY] += `|${JSON.stringify(printing ? [colours.number, colours.teamName, colours.jersey, colours.team] : null)}`;
    const d = src.data;
    // the last result (only the regions painted for something else are redone), copied a band at a time
    const last = k.out ? k.out.data : k.src;
    for (let at = 0; at < last.length; at += BAND * 4) {
      d.set(last.subarray(at, at + BAND * 4), at);
      yield;
    }
    const s32 = new Uint32Array(k.src.buffer), d32 = new Uint32Array(d.buffer);
    for (const id of Object.keys(REGIONS)) {
      if (k.out && k.painted[id] === want[id]) continue;
      const list = k.lists[id];
      for (let n = 0; n < list.length; n++) d32[list[n]] = s32[list[n]]; // back to the sheet's own
      yield;
      const plan = plans[id];
      let done = null;
      if (+id === HAIR && plan?.frames) {
        done = new Uint8Array(w * h);
        for (const { box, table } of plan.frames) {
          for (let py = box[1]; py < box[3]; py++)
            for (let px = box[0]; px < box[2]; px++) {
              const p = py * w + px;
              if (!d[p * 4 + 3] || regionPx[p * 4] !== HAIR) continue;
              paintPixel(d, p * 4, { table });
              done[p] = 1;
            }
          yield;
        }
      }
      for (let n = 0; n < list.length; n++) {
        if (!(n & 0xffff)) yield;
        const p = list[n];
        const pl = shorts && +id === TEAM && shorts[p] ? shortsPlan : plan;
        if (pl && !done?.[p]) paintPixel(d, p * 4, pl);
      }
      if (+id === JERSEY && printing) {
        const jerseyRef = Math.max(1, luma(...(loadedBase.meta.regions.jersey ?? [200, 200, 200])));
        const S = k.src;
        yield* printNumberSteps(loadedBase, colours, [x, y, w, h], d, (p) => (S[p * 4 + 3] ? luma(S[p * 4], S[p * 4 + 1], S[p * 4 + 2]) / jerseyRef : 0), regionPx, atlasW);
      }
    }
    k.painted = want;
    k.out = src;
    const canvas = yield* canvasOfSteps(src);
    canvas.pixels = src; // (shared with k.out: only ever read)
    return canvas;
  }
  const d = src.data;
  const done = plans[HAIR]?.frames && new Uint8Array(w * h); // hair already in its frame's shades
  for (const { box, table } of plans[HAIR]?.frames ?? []) {
    yield;
    for (let py = box[1]; py < box[3]; py++) {
      for (let px = box[0]; px < box[2]; px++) {
        const i = (py * w + px) * 4;
        if (!d[i + 3] || regionPx[((py + y) * atlasW + px + x) * 4] !== HAIR) continue;
        const l = lightness(d[i], d[i + 1], d[i + 2]) * 3;
        d[i] = table[l];
        d[i + 1] = table[l + 1];
        d[i + 2] = table[l + 2];
        done[py * w + px] = 1;
      }
    }
  }
  const shade = new Float32Array(w * h); // each jersey pixel's light/shade, for printing the number
  const jerseyRef = Math.max(1, luma(...(loadedBase.meta.regions.jersey ?? [200, 200, 200])));
  for (let py = 0; py < h; py++) {
    if (!(py & 15)) yield;
    for (let px = 0; px < w; px++) {
      const i = (py * w + px) * 4;
      if (!d[i + 3]) continue;
      const region = regionPx[((py + y) * atlasW + px + x) * 4];
      if (region === JERSEY) shade[py * w + px] = luma(d[i], d[i + 1], d[i + 2]) / jerseyRef;
      const plan = shorts && region === TEAM && shorts[(py + y) * atlasW + px + x] ? shortsPlan : plans[region];
      if (!plan || (plan.table && done?.[py * w + px])) continue;
      paintPixel(d, i, plan);
    }
  }
  if (printing) yield* printNumberSteps(loadedBase, colours, [x, y, w, h], d, (p) => shade[p], regionPx, atlasW);
  const canvas = yield* canvasOfSteps(src);
  // its pixels, for gear (players/gear.js) to work on without reading them back from the GPU
  canvas.pixels = src;
  return canvas;
}

// A canvas of `data`, put in a band of rows at a time.
function* canvasOfSteps(data) {
  const { width: w, height: h } = data;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  const band = Math.max(1, Math.min(h, Math.floor(BAND / Math.max(1, w))));
  for (let r = 0; r < h; r += band) {
    g.putImageData(data, 0, 0, 0, r, w, Math.min(band, h - r));
    if (r + band < h) yield;
  }
  return canvas;
}

// Prints the number on the back (and the team name plus number on the front) in the team colour,
// or black/white if that wouldn't show up on the jersey. Only jersey pixels get ink.
function* printNumberSteps(loadedBase, colours, [x, y, w, h], d, shadeAt, regionPx, atlasW) {
  const jersey = hex(colours.jersey ?? loadedBase.colours.jersey);
  let ink = hex(colours.team ?? loadedBase.colours.team);
  if (Math.abs(luma(...ink) - luma(...jersey)) < 60) ink = luma(...jersey) > 128 ? [32, 30, 36] : [242, 242, 239];

  const spots = Object.entries(loadedBase.meta.numbers ?? {}).filter(([, s]) => s.x >= x && s.x < x + w && s.y >= y && s.y < y + h);
  if (!spots.length) return;
  const stamp = document.createElement("canvas");
  stamp.width = w;
  stamp.height = h;
  const g = stamp.getContext("2d");
  g.fillStyle = "#000";
  g.textAlign = "center";
  g.textBaseline = "middle";
  const front = new Set(loadedBase.meta.frames.idle.map((f) => `${f[0]},${f[1]}`));
  const number = colours.number === undefined || colours.number === null ? "" : String(colours.number);
  const team = (colours.teamName ?? DEFAULT_TEAM).toUpperCase();
  for (const [key, s] of spots) {
    const isFront = front.has(key);
    const size = number.length > 1 ? s.size : s.size * 1.2;
    g.save();
    // Two digits on the back sit a little right of centre, where the turned back reads as the middle.
    const nudge = !isFront && number.length > 1 ? (s.width ?? 0) * 0.08 : 0;
    g.translate(s.x - x + nudge, s.y - y);
    // The front of the jersey faces us; on the back, follow the slope of the shoulders.
    g.rotate(((isFront ? 0 : s.angle ?? 0) * Math.PI) / 180);
    if (number) {
      g.font = `${Math.round(size)}px "Press Start 2P", monospace`;
      g.fillText(number, 0, 0);
    }
    if (isFront && team) {
      // The pixel font's letters are as wide as they are tall: fit the name across the chest.
      const fit = Math.min(s.size * 1.05, ((s.width ?? s.size * 6) * 0.8) / team.length);
      g.font = `${Math.max(5, Math.round(fit))}px "Press Start 2P", monospace`;
      g.fillText(team, 0, number ? -s.size * 1.35 : 0);
    }
    g.restore();
  }
  // read back a band of rows at a time (a whole sheet at once is a long freeze on a phone)
  const band = Math.max(1, Math.min(h, Math.floor(BAND / Math.max(1, w))));
  for (let r = 0; r < h; r += band) {
    const n = Math.min(band, h - r);
    const mask = g.getImageData(0, r, w, n).data;
    for (let q = 0; q < w * n; q++) {
      if (mask[q * 4 + 3] < 128) continue;
      const p = r * w + q;
      const px = p % w;
      const py = (p - px) / w;
      if (regionPx[((py + y) * atlasW + px + x) * 4] !== JERSEY) continue;
      const k = Math.min(1.15, shadeAt(p));
      const i = p * 4;
      for (let ch = 0; ch < 3; ch++) d[i + ch] = Math.min(255, ink[ch] * k);
    }
    yield;
  }
  stamp.width = stamp.height = 0;
}

// ---------- Players saved on this device ----------
// Anyone can play as their own player straight away; it's kept in this browser, and comes along to
// their other devices with their saved progress (progress.js, shared/save.js), never shown to anyone
// else. Sending it to Orson is separate, and puts it in the game for everyone once approved.

const MY_PLAYERS = "orson-hoops-my-players";
const GONE_PLAYERS = "orson-hoops-gone-players"; // ids removed, so another device's copy doesn't bring them back
const MAX_MY_PLAYERS = 6;

/** Replaces the list (with saved progress merged in). */
export function setMyPlayers(list) {
  try {
    localStorage.setItem(MY_PLAYERS, JSON.stringify(list.slice(0, MAX_MY_PLAYERS)));
  } catch {
    // Storage blocked.
  }
}

export function gonePlayers() {
  try {
    const list = JSON.parse(localStorage.getItem(GONE_PLAYERS) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function setGonePlayers(list) {
  try {
    localStorage.setItem(GONE_PLAYERS, JSON.stringify(list.slice(0, 50)));
  } catch {
    // Storage blocked.
  }
}

/**
 * Whether a kid picked a team that counts on Top teams for a player made on a device: a community team,
 * or one of the game's teams, picked in the builder since teams came out (teamPicked) or any but KINGS
 * (where every player used to start, so KINGS alone doesn't say they chose it). A team kept only on the
 * device counts for nothing, so it isn't picked: the builder makes it a real team (makeDrafts). The game
 * asks for one before a scored game until they have.
 */
export const teamPicked = (p) => teamCounts(p?.colours, !!p?.teamPicked);

export function myPlayers() {
  try {
    const list = JSON.parse(localStorage.getItem(MY_PLAYERS) ?? "[]");
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

// Saves (or updates, by nickname) a player and returns its id.
export function saveMyPlayer(player) {
  const same = (p) => p.name.toLowerCase() === player.name.toLowerCase();
  // Remaking a player with the same name keeps its id, so its leaderboard scores stay linked; so does
  // editing one (player.id), even under a new name.
  const id = (player.id && myPlayers().some((p) => p.id === player.id) ? player.id : null) ?? myPlayers().find(same)?.id ?? `me${Date.now()}`;
  const list = myPlayers().filter((p) => p.id !== id && !same(p));
  list.unshift({ ...player, id });
  try {
    localStorage.setItem(MY_PLAYERS, JSON.stringify(list.slice(0, MAX_MY_PLAYERS)));
  } catch {
    // Storage blocked (private browsing): they can still play this visit.
  }
  return id;
}

export function removeMyPlayer(id) {
  try {
    localStorage.setItem(MY_PLAYERS, JSON.stringify(myPlayers().filter((p) => p.id !== id)));
  } catch {
    // Nothing to remove from.
  }
  setGonePlayers([id, ...gonePlayers().filter((g) => g !== id)]);
}

// Head-and-shoulders picture of a player, for pickers.
export function thumbnail(loadedBase, colours, size = 96) {
  if (loadedBase.card) {
    // a kid from video: their card's frame [x, y, w, h], placed at (dx, dy) in a square `side` across
    const [x, y, w, h, dx, dy, side] = loadedBase.card;
    const c = document.createElement("canvas");
    c.width = c.height = size;
    const g = c.getContext("2d");
    g.imageSmoothingQuality = "high";
    const k = size / side;
    g.drawImage(recolor(loadedBase, colours, [x, y, w, h]), dx * k, dy * k, w * k, h * k);
    return c;
  }
  const [x, y, w, h] = loadedBase.meta.frames[cardAnim(loadedBase)][0];
  if (loadedBase.meta.face) {
    // a kid baked from 3D says which square of his card's frame is his face ([x, y, side] from its corner);
    // pixel art, so a whole number of pixels to each of its own, never smoothed
    const [fx, fy, side] = loadedBase.meta.face;
    const x0 = Math.max(0, fx), y0 = Math.max(0, fy), x1 = Math.min(w, fx + side), y1 = Math.min(h, fy + side);
    const k = Math.max(1, Math.round(size / side));
    const c = document.createElement("canvas");
    c.width = c.height = side * k;
    const g = c.getContext("2d");
    g.imageSmoothingEnabled = false;
    g.drawImage(recolor(loadedBase, colours, [x + x0, y + y0, x1 - x0, y1 - y0]), (x0 - fx) * k, (y0 - fy) * k, (x1 - x0) * k, (y1 - y0) * k);
    return c;
  }
  const head = recolor(loadedBase, colours, [x, y, w, Math.round(h * 0.45)]);
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const side = Math.max(head.width, head.height);
  const scale = size / side;
  const g = c.getContext("2d");
  g.drawImage(head, ((side - head.width) / 2) * scale, (side - head.height) * scale, head.width * scale, head.height * scale);
  return c;
}
