// A builder player made ready for the game: their body's sheet in their colours, with (for a kid baked
// from 3D) their number and team name and their gear. The game draws it (play/players.js), and the
// builder makes it ahead (prepareBuilt) while they're still choosing, so pressing Play doesn't wait for it.
// Every step runs a slice at a time (players/slices.js), so it never freezes the page, and the finished
// sheet is kept on this device (play/kept.js) under a name made from everything that went into it.

import { flagOn } from "../flags.js";
import { regionFeet } from "../engine/draw.js";
import { Progress, loadImage } from "../engine/download.js";
import { isKept, keepPlayer, keptPlayer } from "../play/kept.js";
import { cameWith, gearParam, gearStamps, loadGear, patchGearSteps, readyGear } from "./gear.js";
import { paletteSwapSliced, regionFaceLayersSteps } from "./pixelkit.js";
import { DEFAULT_TEAM, gameScale, loadBase, loadBases, pickSize, recolorSliced, sized } from "./recolor.js";
import { runSliced } from "./slices.js";

// The parts of a player's colours that recolour the body, and their number and team name.
const PARTS = ["skin", "hair", "jersey", "team", "shoes"];
export const partsOf = (colours = {}) => Object.fromEntries(Object.entries(colours).filter(([k]) => PARTS.includes(k)));
// (a smaller sheet's number is printed less finely: still at least as fine as its art)
const fineFor = (meta = {}) => {
  const scale = meta.fullRes ? meta.res / meta.fullRes : 1;
  return scale < 0.7 ? 2 : scale < 0.9 ? 3 : undefined;
};
export const kitOf = (colours = {}, meta = {}) => ({ number: colours.number ?? 28, team: colours.teamName ?? DEFAULT_TEAM, fine: fineFor(meta) });

// A full-detail sheet's pixel-art twin (`printsFrom`), loaded once: its jersey faces print the number
// and team name.
const twins = new Map();
export function loadTwin(printsFrom) {
  const { meta } = printsFrom;
  if (!twins.has(meta)) {
    // (with a Progress: decoded as an ImageBitmap, off the main thread, engine/download.js)
    const p = Promise.all([fetch("/" + meta).then((r) => r.json()), loadImage("/" + printsFrom.atlas, new Progress())]);
    p.catch(() => twins.delete(meta));
    twins.set(meta, p);
  }
  return twins.get(meta);
}

/** The number and team name for each frame of a full-detail sheet, from its twin's jersey faces. */
export async function twinPrints(meta, colours, twin = loadTwin(meta.printsFrom)) {
  const [pm, pimg] = await twin;
  const layers = (await paletteSwapSliced(pimg, pm, partsOf(colours), kitOf(colours, meta))).printLayers ?? new Map();
  const prints = new Map();
  for (const [key, pixelKey] of Object.entries(meta.printsFrom.frames)) if (layers.has(pixelKey)) prints.set(key, layers.get(pixelKey));
  return prints;
}

// Where the shoes are in every frame ({ "x,y": feet }), from a colour map at the sheet's places.
function* feetFromSteps(regions, frames) {
  const feet = {};
  for (const list of Object.values(frames))
    for (const f of list) {
      const key = `${f[0]},${f[1]}`;
      if (key in feet) continue;
      feet[key] = regionFeet(regions, f);
      yield;
    }
  return feet;
}

// Their gear: saved with them, only items ready for this kid, and only with the gear flag on. In test mode
// (?debug, where scores can't be sent) ?gear=cap tries some on; anywhere else it would be gear for free.
function gearOf(base, entry) {
  const q = new URLSearchParams(location.search);
  const test = q.has("debug") && q.get("gear");
  return test ? gearParam(test) : flagOn("gear") ? readyGear(base.id, cameWith(base.id, entry.gear)) : {};
}

// The name it's kept under: the sheets of the size used, the size, the colours, and the version
// of each gear layer.
async function keyOf(base, entry, size, gear) {
  const files = sized(base, size);
  return { size: files.size, sheets: [files.atlas, files.meta, files.regions], base: base.colours, colours: entry.colours, gear: base.baked ? await gearStamps(base.id, gear, "/", files.size) : {} };
}

/** A builder player ({ base, colours, gear }) at a sheet size, ready to draw: kept from before, or built now. */
export async function loadBuilt(entry, size, progress, { keepNow = false } = {}) {
  const base = (await loadBases()).find((b) => b.id === entry.base);
  const gear = base.baked ? gearOf(base, entry) : {};
  const key = await keyOf(base, entry, size, gear);
  const kept = await keptPlayer(key);
  performance.mark(kept ? "player-kept" : "player-built"); // (verify perf reports which)
  if (kept) return kept;
  const built = await build(base, entry, gear, size, progress);
  // (a pixel sheet's number is a layer finer than its art: drawn into a kept sheet it would blur, so it's built each time)
  if (built.meta.pixel && built.img.prints?.size) return built;
  const keeping = keepPlayer(key, built, { now: keepNow });
  if (keepNow) await keeping;
  return built;
}

// Building one: the body recoloured; a kid baked from 3D also wears their gear and gets their number.
async function build(base, entry, gear, size, progress) {
  const loaded = await loadBase(base, "/", size, progress);
  // (with where the shoes are, from the region map: a kept copy has no region map, and guessing from the
  // pixels puts the shoe fire in the wrong place)
  // (a kid baked from 3D wears his gear before he's coloured: patchGearSteps)
  const all = { ...base.colours, ...entry.colours };
  const dressed = base.baked ? await runSliced(patchGearSteps(loaded, await loadGear(base.id, gear, "/", loaded.size).catch(() => []), all)) : loaded;
  const img = await recolorSliced(dressed, entry.colours);
  // (and says where his chest is in each frame: his number and name go on a layer over it)
  if (loaded.meta.faces) img.prints = await runSliced(regionFaceLayersSteps(loaded.meta, img.pixels, dressed.regionsData, all, kitOf(entry.colours, loaded.meta)));
  return { meta: { ...loaded.meta, feet: await runSliced(feetFromSteps(dressed.regionsData, loaded.meta.frames)) }, img };
}

const wearing = new Map(); // body, size, gear and colours -> the body loaded with that gear on
/**
 * A body as loaded (players/recolor.js loadBase) wearing what `entry` wears, for a face or a leaderboard
 * card, which recolour one frame of it: a kid baked from 3D with gear on; any other, the body as it is.
 */
export const wearsGear = (base, entry) => !!base.baked && Object.keys(gearOf(base, entry)).length > 0;
export async function loadDressed(base, entry, size) {
  const loaded = await loadBase(base, "/", size);
  if (!wearsGear(base, entry)) return loaded;
  const gear = gearOf(base, entry);
  const all = { ...base.colours, ...entry.colours };
  const key = JSON.stringify([base.id, loaded.size, gear, partsOf(all)]);
  if (!wearing.has(key)) {
    const p = loadGear(base.id, gear, "/", loaded.size).then((worn) => runSliced(patchGearSteps(loaded, worn, all)));
    p.catch(() => wearing.delete(key));
    wearing.set(key, p);
  }
  return wearing.get(key).catch(() => loaded);
}

// The court's width on this screen, as the game page lays it out (styles.css, .game-page --court): the
// size of sheet the game will want, worked out on another page.
function courtWidth() {
  const w = innerWidth, h = innerHeight;
  const bar = 48 + 2 * 12, rail = 3 * 48 + 2 * 8 + 2 * 12;
  return w < h ? Math.max(Math.min(w, h - 2 * bar), 0.85 * w) : Math.max(Math.min(h, w - 2 * rail), 0.85 * h);
}

/** Makes (and keeps) the sheet the game will draw for this player, ahead of time, without freezing the page. */
export async function prepareBuilt(entry) {
  const base = (await loadBases()).find((b) => b.id === entry.base);
  if (!base) return;
  const size = pickSize(base, gameScale(courtWidth()));
  if (await isKept(await keyOf(base, entry, size, base.baked ? gearOf(base, entry) : {}))) return; // ready already
  await loadBuilt(entry, size, null, { keepNow: true });
}
