// Gear on a kid baked from 3D (a cap, so far): a layer over their frames, never part of the body, so it
// comes off again. Each item is baked per kid (tools/art3d/bake.sh gear): its own pixels for each frame
// (assets/characters/gear/<item>/<kid>.webp), a part map (red: the item, tinted like hair from its light and
// shade; green: a body pixel it hides; blue: the body region of a pixel that changes under it) and its frames.
// content/gear.json lists the items: their slot, which of the player's colours they take (a second colour
// too close to the first is swapped for the item's `contrast` colour, or white or near-black), and which
// kids each is `ready` for. patchGearSteps() puts the items into the kid's sheet and region map before he's
// recoloured.

import GEAR from "../content/gear.json";
import { GEAR_CAME_WITH as CAME_WITH } from "../shared/shop.js";

export { GEAR };
// drawn bottom first: a hoodie under wristbands, a hat over goggles' strap
const ORDER = ["jersey", "legs", "shoes", "arms", "face", "head"];
const W = 4096; // the new sheet's width

/** The items worn, one per slot, in drawing order: from { slot: id } or a list of ids. */
export function wornItems(gear) {
  const bySlot = new Map();
  for (const id of Array.isArray(gear) ? gear : Object.values(gear ?? {})) if (GEAR[id]) bySlot.set(GEAR[id].slot, id);
  return [...bySlot.values()].sort((a, b) => ORDER.indexOf(GEAR[a].slot) - ORDER.indexOf(GEAR[b].slot));
}

// The slots in the order the builder shows them: shoes first (everyone has shoes), then top to bottom.
export const SLOTS = [
  ["shoes", "Shoes"],
  ["head", "Head"],
  ["face", "Face"],
  ["jersey", "Jersey"],
  ["arms", "Arms"],
  ["legs", "Legs"],
];

/**
 * The items made for a kid, by slot: { slot: [id, ...] }, in content/gear.json's order. Only items marked
 * ready for that kid (checked frame by frame: tools/pixelart/gear_check.py) unless `all` (a test link).
 */
export async function madeFor(kid, root = "/", all = false) {
  const made = await loadIndex(root);
  const out = {};
  for (const [id, info] of Object.entries(GEAR))
    if (made[id]?.[kid] && (all || info.ready?.includes(kid))) (out[info.slot] ??= []).push(id);
  return out;
}

// Where on the body each slot's picture looks: a band of the frame's height, top to bottom.
const ZONE = { head: [0, 0.34], face: [0.08, 0.32], jersey: [0.22, 0.62], arms: [0.2, 0.62], legs: [0.55, 1], shoes: [0.74, 1] };

/**
 * A picture of an item for the builder: the kid wearing it in a frame where it shows well, cropped to where
 * it's worn (the feet for shoes, the head for a hat), scaled up sharp. frameOf(rect) gives that frame of
 * the kid in their colours; meta is the body sheet's.
 */
export function itemArt(layer, colours, size, frameOf, meta) {
  const c = Object.assign(document.createElement("canvas"), { width: size, height: size });
  layer.best ??= bestPiece(layer, meta);
  const key = layer.best && Object.keys(layer.meta.frames).find((k) => layer.meta.frames[k] === layer.best);
  const rect = key && Object.values(meta.frames).flat().find((f) => `${f[0]},${f[1]}` === key);
  if (!rect) return c;
  const [, , w, h] = rect;
  const piece = layer.best;
  const left = Math.min(0, piece[4]), top = Math.min(0, piece[5]);
  const fw = Math.max(w, piece[4] + piece[2]) - left, fh = Math.max(h, piece[5] + piece[3]) - top;
  const one = Object.assign(document.createElement("canvas"), { width: fw, height: fh });
  const g1 = one.getContext("2d", { willReadFrequently: true });
  g1.drawImage(frameOf(rect.slice(0, 4)), -left, -top);
  const data = g1.getImageData(0, 0, fw, fh);
  hide(layer, piece, data.data, fw, fh, piece[4] - left, piece[5] - top);
  paint(layer, piece, tintsOf(layer, colours), data.data, fw, fh, piece[4] - left, piece[5] - top);
  g1.putImageData(data, 0, 0);
  // the band where it's worn, widened to the drawn pixels in it, as a square
  const [z0, z1] = ZONE[layer.info.slot] ?? [0, 1];
  const y0 = Math.floor(-top + h * z0), y1 = Math.ceil(-top + h * z1);
  let l = fw, r = -1;
  for (let y = Math.max(0, y0); y < Math.min(fh, y1); y++)
    for (let x = 0; x < fw; x++)
      if (data.data[(y * fw + x) * 4 + 3] > 127) {
        if (x < l) l = x;
        if (x > r) r = x;
      }
  if (r < 0) return c;
  const bw = r - l + 1, bh = y1 - y0;
  const side = Math.max(bw, bh) + 4;
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = false;
  g.drawImage(one, l - (side - bw) / 2, y0 - (side - bh) / 2, side, side, 0, 0, size, size);
  return c;
}

// A well-shown, typical piece: three quarters of the way up the pieces by size (the biggest are often
// odd ones); for an item with its own contrast colour, only pieces where that colour is a usual share.
// Facing us, in a calm move: these frames come first.
const SHOW = ["dribble-fr", "dribble-fl", "idle", "start-fr", "start-fl", "jog-fr", "jog-fl", "dribble"];
function bestPiece(layer, meta) {
  const art = layer.art.data, part = layer.part.data, aw = layer.art.width;
  const rows = [];
  const front = new Set(SHOW.flatMap((a) => (meta.frames[a] ?? []).map((f) => `${f[0]},${f[1]}`)));
  const shown = Object.entries(layer.meta.frames).filter(([k]) => front.has(k));
  for (const [, p] of shown.length ? shown : Object.entries(layer.meta.frames)) {
    const [ax, ay, w, h] = p;
    let n = 0, second = 0;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const i = ((ay + y) * aw + ax + x) * 4;
        if (art[i + 3] > 127) {
          n++;
          if (part[i] === 2) second++;
        }
      }
    if (n) rows.push({ p, n, share: second / n });
  }
  let pool = rows;
  if (layer.info.contrast) {
    const ok = rows.filter((r) => r.share > 0.1 && r.share < 0.4);
    if (ok.length) pool = ok;
  }
  pool.sort((a, b) => a.n - b.n);
  return pool[Math.floor(pool.length * 0.75)]?.p ?? null;
}

/** A player's saved gear without the items not yet ready for that kid (they come back once they are). */
export const readyGear = (kid, gear) =>
  Object.fromEntries(Object.entries(gear ?? {}).filter(([, id]) => GEAR[id]?.ready?.includes(kid)));

// The Headband body was drawn wearing its band; now he's Wavy and the band is gear. A player made on that
// body before gear came out (nothing saved for what they wear) keeps the band, and it's theirs without buying.
// (GEAR_CAME_WITH in shared/shop.js, which the Worker reads too)
/** What a saved player wears: their gear, or (none saved) what their body used to be drawn with. */
export const cameWith = (kid, gear) => gear ?? CAME_WITH[kid];

/** { slot: id } from a test link's "beanie,stripes". */
export function gearParam(text) {
  const out = {};
  for (const id of (text ?? "").split(",")) if (GEAR[id.trim()]) out[GEAR[id.trim()].slot] = id.trim();
  return out;
}

const indexes = new Map(); // "" (full size) or a size's name -> { item: { kid: stamp } }
const loadIndex = (root, size = null) => {
  const file = `${root}assets/characters/gear/index${size ? `@${size}` : ""}.json`;
  if (!indexes.has(file)) indexes.set(file, fetch(file).then((r) => (r.ok ? r.json() : {})).catch(() => ({})));
  return indexes.get(file);
};

/** Which version of each gear layer a kid wears ({ id: stamp }), so a dressed sheet kept from an earlier
 * visit (play/kept.js) is only used while its gear is the same. `size`: as for loadGear. */
export async function gearStamps(kid, gear, root = "/", size = null) {
  const made = await loadIndex(root, size);
  return Object.fromEntries(wornItems(gear).filter((id) => made[id]?.[kid]).map((id) => [id, made[id][kid]]));
}

function image(src) {
  return new Promise((resolve, reject) => {
    const i = new Image();
    i.crossOrigin = "anonymous";
    i.onload = () => resolve(i);
    i.onerror = reject;
    i.src = src;
  });
}

function pixels(img) {
  const c = Object.assign(document.createElement("canvas"), { width: img.width, height: img.height });
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(img, 0, 0);
  return g.getImageData(0, 0, img.width, img.height);
}

const layers = new Map();
/** The layers for what a kid wears (only items made for that kid), loaded once each. */
// `size`: a smaller size's layers (tools/pixelart/sheet_sizes.py; null for full), for a kid drawn from that size of sheet.
export async function loadGear(kid, gear, root = "/", size = null) {
  const made = await loadIndex(root, size);
  const items = wornItems(gear).filter((id) => made[id]?.[kid]);
  return Promise.all(
    items.map((id) => {
      const key = `${id}/${kid}${size ? `@${size}` : ""}`;
      if (!layers.has(key)) {
        const at = `${root}assets/characters/gear/${id}/${kid}${size ? `@${size}` : ""}`;
        const v = `?v=${made[id][kid]}`;
        const p = Promise.all([image(`${at}.webp${v}`), image(`${at}.png${v}`), fetch(`${at}.json${v}`).then((r) => r.json())]).then(
          ([art, part, meta]) => ({ id, info: GEAR[id], art: pixels(art), part: pixels(part), meta }),
        );
        p.catch(() => layers.delete(key));
        layers.set(key, p);
      }
      return layers.get(key);
    }),
  );
}

const hex = (s) => [1, 3, 5].map((i) => parseInt(s.slice(i, i + 2), 16));
const luma = ([r, g, b]) => 0.299 * r + 0.587 * g + 0.114 * b;

// An item's two colours from the player's: { 1: { rgb, ref }, 2: ... }. A second colour that wouldn't show
// against the first takes the item's contrast colour instead.
function tintsOf(layer, colours) {
  // (an item with colours of its own, `fixed`: a Santa hat is red and white on everyone)
  if (layer.info.fixed) return Object.fromEntries(layer.info.fixed.map((c, i) => [i + 1, { rgb: hex(c), ref: layer.meta.refs[`gear${i + 1}`] ?? 150 }]));
  const [a, b] = layer.info.colours.map((name) => (colours[name] ? hex(colours[name]) : null));
  const t = {};
  // (on a face, a pale colour is lost against skin: glasses in a white or grey kit get dark rims)
  const pale = a && !b && layer.info.slot === "face" && luma(a) > 140;
  if (a) t[1] = { rgb: pale ? [43, 43, 47] : a, ref: layer.meta.refs.gear1 ?? 150 };
  if (b) {
    const close = a && Math.abs(luma(a) - luma(b)) < 60 && Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) < 140;
    const swap = layer.info.contrast ? hex(layer.info.contrast) : luma(a) > 128 ? [43, 43, 47] : [242, 242, 239];
    t[2] = { rgb: close ? swap : b, ref: layer.meta.refs.gear2 ?? 150 };
  }
  return t;
}

// One item's piece onto a frame's pixels (d, w wide), its corner at (px, py): first the body pixels it
// hides, then its own, the key parts in the player's colours.
function hide(layer, piece, d, w, h, px, py) {
  const [ax, ay, pw, ph] = piece;
  const part = layer.part.data, pw0 = layer.part.width;
  for (let y = 0; y < ph; y++)
    for (let x = 0; x < pw; x++) {
      if (part[((ay + y) * pw0 + ax + x) * 4 + 1] < 128) continue;
      const tx = px + x, ty = py + y;
      if (tx >= 0 && ty >= 0 && tx < w && ty < h) d[(ty * w + tx) * 4 + 3] = 0;
    }
}

function paint(layer, piece, tints, d, w, h, px, py) {
  const [ax, ay, pw, ph] = piece;
  const art = layer.art.data, part = layer.part.data, aw = layer.art.width;
  for (let y = 0; y < ph; y++)
    for (let x = 0; x < pw; x++) {
      const i = ((ay + y) * aw + ax + x) * 4;
      if (art[i + 3] < 128) continue;
      const tx = px + x, ty = py + y;
      if (tx < 0 || ty < 0 || tx >= w || ty >= h) continue;
      const o = (ty * w + tx) * 4;
      const tint = tints[part[i]];
      if (tint) {
        // lighter or darker than the stored mid-tone: the colour scaled down, or blended toward white
        const k = art[i] / tint.ref;
        for (let c = 0; c < 3; c++) d[o + c] = k <= 1 ? tint.rgb[c] * k : Math.min(255, tint.rgb[c] + (255 - tint.rgb[c]) * (k - 1) * 0.6);
      } else for (let c = 0; c < 3; c++) d[o + c] = art[i + c];
      d[o + 3] = 255;
    }
}

/**
 * Gear on a kid baked from 3D (tools/art3d/, bake.sh gear), put on before the colours: a loaded base
 * (players/recolor.js) with each item's pieces in its sheet and region map, so recolouring then does his
 * hair under a cap like the rest of him. A baked layer's part map also says, in blue, which body region a
 * pixel of him belongs to; his frames already have room for the item, so nothing is repacked.
 */
export function* patchGearSteps(loaded, worn, colours) {
  if (!worn.length) return loaded;
  const { width: W, height: H } = loaded.regionsData;
  const c = Object.assign(document.createElement("canvas"), { width: W, height: H });
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(loaded.atlasImg, 0, 0);
  const data = g.getImageData(0, 0, W, H);
  const regions = new ImageData(new Uint8ClampedArray(loaded.regionsData.data), W, H);
  const rects = new Map();
  for (const list of Object.values(loaded.meta.frames)) for (const f of list) rects.set(`${f[0]},${f[1]}`, f);
  for (const layer of worn) {
    const tints = tintsOf(layer, colours);
    const part = layer.part.data, pw0 = layer.part.width, art = layer.art.data;
    for (const [key, [fx, fy]] of rects) {
      const piece = layer.meta.frames[key];
      if (!piece) continue;
      const [ax, ay, pw, ph, dx, dy] = piece;
      hide(layer, piece, data.data, W, H, fx + dx, fy + dy);
      paint(layer, piece, tints, data.data, W, H, fx + dx, fy + dy);
      for (let y = 0; y < ph; y++)
        for (let x = 0; x < pw; x++) {
          const i = ((ay + y) * pw0 + ax + x) * 4;
          const tx = fx + dx + x, ty = fy + dy + y;
          if (part[i + 1] < 128 || tx < 0 || ty < 0 || tx >= W || ty >= H) continue;
          const o = (ty * W + tx) * 4;
          const on = art[i + 3] >= 128;
          regions.data[o] = on ? part[i + 2] : 0;
          regions.data[o + 1] = 0;
          regions.data[o + 3] = on ? 255 : 0;
        }
      yield;
    }
  }
  g.putImageData(data, 0, 0);
  return { ...loaded, atlasImg: c, regionsData: regions };
}
