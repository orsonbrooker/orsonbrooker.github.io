// The player builder, in four tabs under a preview that's always on screen:
//   Character: skin and hair colour first, with every character below in those colours (and size),
//              so kids can compare them before picking one.
//   Body:      height and build (kids made from video).
//   Team:      a team from the list or one of your own, its home or away kit, and your number.
//   Gear:      what a kid from video wears (one item per slot), shoe colour and the ball.
// Done opens a sheet with the nickname and "Play now"; under it, a step to send them to Orson.
// Players wait for approval in /admin before they show up in the game's player picker.
//
// Open with ?base=curly&skin=c98c5f&hair=26222a&jersey=d63a3a&team=2b2b2f&shoes=f2f2ef&number=7&teamName=KINGS&name=Ace
// to preload a look (&shorts=… too; &height=1&bulk=-0.5 starts a kid from video at a size).
// &gear=beanie,stripes tries gear on a kid from video (content/gear.json), saved with the player for the game.

import { usingKeys } from "../ui/keys.js";
import { API } from "../api.js";
import { flagOn } from "../flags.js";
import { markField, say } from "../ui/form.js";
import { fillIcons, icon } from "../ui/icons.js";
import { ballFrame, ballPicture, makeBallSprites } from "../engine/draw.js";
import { buyBall, hasProgress, onProgress, owns, progress, refreshProgress, useBall } from "../progress.js";
import { BALL_STYLES, DEFAULT_BALL, ballStyle } from "../shared/shop.js";
import { paletteSwapSliced, regionFaceLayersSteps } from "../players/pixelkit.js";
import { kitOf, loadTwin, prepareBuilt } from "../players/built.js";
import { Stale, runSliced } from "../players/slices.js";
import { GEAR, SLOTS, gearParam, itemArt, loadGear, madeFor, patchGearSteps, readyGear, wearGearSliced } from "../players/gear.js";
import { stretchedReleases, stretchFrame } from "../players/stretch.js";
import { NORMAL } from "../shared/rules.js";
import { cardAnim, DEFAULT_TEAM, loadBase, loadBases, loadStill, myPlayers, PALETTES, PARTS, pickSize, recolor, recolorSliced, saveMyPlayer, teamPicked, useDrawnKids, hideBodies } from "../players/recolor.js";
import { FLAGS } from "../shared/flags.js";
import { KIT_PARTS, kitColours, myTeams, newTeam, saveMyTeams, TEAMS } from "../players/teams.js";
import { isOfficialTeam } from "../shared/teams.js";
import { changeTeam, joinTeam, keptTeam, keptTeams, leaveTeam, listedTeams, myTeam, refreshTeams, setMyTeam } from "../players/community.js";
import { makeDraft } from "../players/drafts.js";
import { confirmDialog } from "../ui/confirm.js";
import { loadingBar } from "../ui/loading-bar.js";
import { Progress } from "../engine/download.js";

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...children) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...children);
  return e;
};
const button = (props, ...children) => el("button", { type: "button", ...props }, ...children);
const reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");

// Kids from video aren't out until their flag is on (shared/flags.js). Until then Curly and Buns are
// their drawn bodies, and there's no Body tab (only kids from video change size).
// (bodies behind a flag that's off aren't in the list)
hideBodies(FLAGS.filter((f) => f.bodies && !flagOn(f.key)).flatMap((f) => f.bodies));
if (!flagOn("videokids")) {
  useDrawnKids();
  $("tab-body").remove();
}

const builder = $("builder");
const canvas = $("preview");
const ctx = canvas.getContext("2d");
const form = $("form");
const nameInput = $("name");
const numberInput = $("number");
const teamInput = $("team-name");
const message = $("message");
const send = $("send");
const play = $("play");
const previewName = $("preview-name");
const heightInput = $("height");
const bulkInput = $("bulk");

const params = new URLSearchParams(location.search);
const gearTest = params.has("gear"); // a ?gear= test link: every item made, ready or not
// ?edit=<id>: change a player made on this device (from the game's player picker). Their look is
// read in as if it were a link's, and saving keeps their id, so their scores stay theirs.
const ownPlayer = myPlayers().find((p) => p.id === params.get("edit")) ?? null;
// &back=modes: they came from the game's Choose a game (its Team button), so saving takes them back there.
const GAME = params.get("back") === "modes" ? "/games/shootaround/#modes" : "/games/shootaround/";
for (const link of document.querySelectorAll("[data-back-link]")) link.href = GAME;
if (ownPlayer) {
  const c = ownPlayer.colours ?? {};
  params.set("base", ownPlayer.base);
  for (const part of [...PARTS, "shorts"]) if (/^#[0-9a-f]{6}$/i.test(c[part] ?? "")) params.set(part, c[part].slice(1));
  if (c.number !== undefined && c.number !== "") params.set("number", String(c.number));
  params.set("teamName", c.teamName ?? DEFAULT_TEAM);
  params.set("name", ownPlayer.name);
  if (ownPlayer.gear) params.set("gear", Object.values(readyGear(ownPlayer.base, ownPlayer.gear)).join(","));
  if (ownPlayer.build) {
    params.set("height", String(ownPlayer.build.height ?? 0));
    params.set("bulk", String(ownPlayer.build.bulk ?? 0));
  }
}
let bases = [];
let current; // the loaded base
// what the preview draws: { meta, img, prints }, the body's sheet in their colours (and size)
let sheet;
// The ball a kid from video holds: the one they're trying on in the Gear tab, else their ball from the
// shop (the same one the game uses).
let tryingBall = null;
const ballId = () => tryingBall ?? ballStyle(progress.ball)?.id ?? DEFAULT_BALL;
const ballSprites = new Map();
// `held` [x, y, r]: as in the game, it rolls a little as the dribble moves it up and down.
const ballSet = () => {
  const id = ballId();
  if (!ballSprites.has(id)) ballSprites.set(id, makeBallSprites(ballStyle(id).look));
  return ballSprites.get(id)[NORMAL];
};
const ball = (held) => ballFrame(ballSet(), held ? (held[1] / held[2]) * 0.6 : 0);
const colours = {}; // skin, hair, jersey, shorts, team (the trim), shoes, number, teamName
const build = { height: 0, bulk: 0 };
const gear = gearParam(params.get("gear")); // { slot: item } (a test link, until the builder can pick gear)
let worn = []; // the gear's layers for the current body
let patched = null; // a baked kid's sheet with that gear on, before colours: { base, worn, key, body }
const LOOK = ["skin", "hair"];
let lookPart = "skin";

// ---------- Tabs ----------

const tabs = [...document.querySelectorAll(".builder-tabs [role=tab]")];
function showTab(name) {
  builder.dataset.tab = name;
  for (const t of tabs) {
    const on = t.dataset.tab === name;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
  }
  for (const p of document.querySelectorAll("[data-pane]")) p.hidden = p.dataset.pane !== name;
  $("panel").scrollTop = 0;
}
for (const t of tabs) {
  t.addEventListener("click", () => {
    if (t.dataset.tab !== "gear") cancelBall();
    showTab(t.dataset.tab);
  });
}

// ---------- Swatches ----------

function swatches(row, part, palette, onPick) {
  // how many across: all in one row with room, else two rows (builder.css), so each is big enough to tap
  row.style.setProperty("--n", String(palette.length));
  row.style.setProperty("--half", String(Math.ceil(palette.length / 2)));
  row.replaceChildren(
    ...palette.map((colour) => {
      const b = button({ className: "swatch", ariaLabel: `${part} colour` });
      b.dataset.colour = colour;
      b.style.background = colour;
      b.addEventListener("click", () => onPick(colour));
      return b;
    }),
  );
}
const mark = (row, colour) => {
  for (const b of row.querySelectorAll(".swatch")) b.setAttribute("aria-pressed", String(b.dataset.colour === colour));
};

// Character tab: skin or hair, then its colours.
const lookParts = $("look-parts");
const lookRow = $("look-swatches");
function paintLook() {
  for (const b of lookParts.children) {
    b.setAttribute("aria-checked", String(b.dataset.part === lookPart));
    b.querySelector(".dot").style.background = colours[b.dataset.part];
  }
  swatches(lookRow, lookPart, PALETTES[lookPart], (c) => setColours({ [lookPart]: c }));
  mark(lookRow, colours[lookPart]);
}
for (const part of LOOK) {
  const b = button({ className: "part-chip", role: "radio" }, el("span", { className: "dot" }), part === "skin" ? "Skin" : "Hair");
  b.dataset.part = part;
  b.addEventListener("click", () => {
    lookPart = part;
    paintLook();
  });
  lookParts.append(b);
}

// Gear tab: shoes.
const shoesRow = document.querySelector('[data-part="shoes"]');
swatches(shoesRow, "shoes", PALETTES.shoes, (c) => setColours({ shoes: c }));

function setColours(change) {
  Object.assign(colours, change);
  paintLook();
  mark(shoesRow, colours.shoes);
  repaint();
  paintWear(); // the items show in the new colours
}

// ---------- Characters: every body, in your colours and size ----------

const wall = $("bases");
const cards = new Map(); // base id -> { base, button, canvas, loaded, frames: Map(frame -> canvas) }
const CARD_W = 120;
const CARD_H = 170;
const PIXEL_CARD = 3; // a pixel-art body's card is this many times finer
const CARD_SCALE = 0.6; // card pixels per full-sheet pixel, about (cardFrame)

// The look a card shows: colours and size, without the number and team name (too small to read).
const cardKey = () => JSON.stringify([LOOK.map((p) => colours[p]), kitColours(currentKit()), colours.shoes, build.height, build.bulk, ballId()]);
let cardsKey = "";

const HEIGHT_ROOM = 0.08; // how much taller the tallest setting makes a kid, roughly

// How tall a body stands: the drawn rows of its first idle frame, feet to the top of the hair.
function standingHeight(b) {
  const [x, y, w, h] = b.meta.frames[cardAnim(b)][0];
  const c = el("canvas", { width: w, height: h });
  const g = c.getContext("2d", { willReadFrequently: true });
  g.drawImage(b.atlasImg, x, y, w, h, 0, 0, w, h);
  const a = g.getImageData(0, 0, w, h).data;
  const row = (r) => {
    for (let i = r * w * 4 + 3; i < (r + 1) * w * 4; i += 4) if (a[i] > 32) return true;
    return false;
  };
  let top = 0;
  while (top < h - 1 && !row(top)) top++;
  let bottom = h - 1;
  while (bottom > top && !row(bottom)) bottom--;
  return Math.max(1, bottom - top + 1);
}

// Frame `i` of body `b` (a still from loadStill, or the chosen body's whole sheet) on a card, kept in
// `cache` until the colours change.
function cardFrame(b, i, cache) {
  if (cache.has(i)) return cache.get(i);
  const f = b.meta.frames[cardAnim(b)][i];
  const [x, y, w, h, ox, oy] = f;
  const art = recolor(b, { ...colours, number: "", teamName: "" }, [x, y, w, h]);
  const held = b.meta.balls?.[`${x},${y}`];
  const sized = b.video ? stretchFrame(art, [0, 0], b.regionsData, f, build, { ball: held }) : { canvas: art, w, h, dx: 0, dy: 0, ball: held };
  // (pixel art, a kid baked from 3D: a whole number of pixels to each of its own, never smoothed, on a card
  // PIXEL_CARD times finer so that whole number still fills it)
  const pixel = !!b.meta.pixel;
  const K = pixel ? PIXEL_CARD : 1;
  const c = el("canvas", { width: CARD_W * K, height: CARD_H * K });
  const g = c.getContext("2d");
  g.imageSmoothingEnabled = !pixel;
  g.imageSmoothingQuality = "high";
  // Room for the tallest player standing, feet on the card's floor.
  // Every character the same standing height on its card (kids from video are drawn at a different
  // scale from the hand-drawn bodies), with room above for the tallest size.
  b.standing ??= standingHeight(b); // (in that sheet's own pixels: sizes differ)
  const fit = (K * (CARD_H - 12)) / (1 + HEIGHT_ROOM) / b.standing;
  const s = pixel ? Math.max(1, Math.floor(fit)) : fit;
  const at = [(K * CARD_W) / 2 + (ox - sized.dx) * s, K * (CARD_H - 5) + (oy - sized.dy) * s].map((v) => (pixel ? Math.round(v) : v));
  if (sized.ball) {
    const d = 2 * sized.ball[2] * s * 1.04;
    g.drawImage(ball(sized.ball), at[0] + sized.ball[0] * s - d / 2, at[1] + sized.ball[1] * s - d / 2, d, d);
  }
  g.drawImage(sized.canvas, 0, 0, sized.w, sized.h, at[0], at[1], sized.w * s, sized.h * s);
  cache.set(i, c);
  return c;
}

// The preview's repaint (repaint, below): the one running now, whether another's due after it, and the body
// it last finished painting.
let painting = null;
let paintAgain = false;
let paintedBody = null; // the body the preview's whole sheet has been painted for (its shades worked out)
// Waits until the repaints running now (and any they lead to) have finished.
async function painted() {
  while (painting) await painting;
}

// The chosen card plays its idle loop from the preview's sheet (the others are stills).
let chosenFrames = { of: null, frames: new Map() };

function paintCard(card, i = 0) {
  // (the chosen card plays from the preview's sheet once that's painted: until then, its still, so drawing
  // a frame never works out a whole new sheet on the spot)
  const chosen = current?.id === card.base.id && paintedBody === current;
  if (chosen && chosenFrames.of !== current) {
    for (const c of chosenFrames.frames.values()) letGo(c);
    chosenFrames = { of: current, frames: new Map() };
  }
  const b = chosen ? current : card.loaded;
  if (!b) return;
  const g = card.canvas.getContext("2d");
  g.clearRect(0, 0, card.canvas.width, card.canvas.height);
  g.drawImage(chosen ? cardFrame(b, i % b.meta.frames[cardAnim(b)].length, chosenFrames.frames) : cardFrame(b, 0, card.frames), 0, 0);
  if (chosen) card.bar.hidden = true;
}

function paintCards() {
  const key = cardKey();
  if (key !== cardsKey) {
    cardsKey = key;
    for (const card of cards.values()) {
      for (const c of card.frames.values()) letGo(c);
      card.frames.clear();
    }
    for (const c of chosenFrames.frames.values()) letGo(c);
    chosenFrames.frames.clear();
  }
  for (const card of cards.values()) card.button.setAttribute("aria-pressed", String(card.base.id === current?.id));
  // their pictures a few at a time (players/slices.js), so a colour change doesn't freeze a phone; a newer
  // paint takes over from an older one
  const run = ++cardsRun;
  const steps = (function* () {
    for (const card of cards.values()) {
      paintCard(card, card.base.id === current?.id ? cardTick : 0);
      yield;
    }
  })();
  runSliced(steps, () => run === cardsRun).catch(() => {});
}
let cardsRun = 0;

// The cards are still pictures in your colours; the one you chose plays a slow idle loop while the
// Character tab is open.
let cardTick = 0;
setInterval(() => {
  if (reducedMotion.matches || document.hidden || builder.dataset.tab !== "character") return;
  const card = current && cards.get(current.id);
  if (!card) return;
  cardTick++;
  paintCard(card, cardTick);
}, 250);

function setupWall() {
  for (const base of bases) {
    const c = el("canvas", { width: CARD_W * (base.baked ? PIXEL_CARD : 1), height: CARD_H * (base.baked ? PIXEL_CARD : 1), className: base.baked ? "card-art pixel-art" : "card-art" });
    const bar = loadingBar(`Loading ${base.name}`);
    bar.classList.add("card-loading");
    bar.set(null); // (sliding while it waits its turn, then filling as it loads)
    const b = button({ className: "character-card", ariaLabel: base.name }, c, bar, el("span", { className: "card-name" }, base.name));
    if (base.video) b.append(el("span", { className: "card-new" }, "NEW"));
    b.addEventListener("click", () => chooseBase(base));
    wall.append(b);
    cards.set(base.id, { base, button: b, canvas: c, bar, loaded: null, frames: new Map() });
  }
}

// Waits until the page has a moment to spare (so loading the cards never holds up a tap).
const idle = () => new Promise((resolve) => (window.requestIdleCallback ? requestIdleCallback(() => resolve(), { timeout: 1000 }) : setTimeout(resolve, 50)));

// Every card's still loads in the background, down the wall, one at a time and when the page is idle,
// so it stays quick (the chosen card draws from the preview's sheet, so its own still comes last). Each
// card shows a loading bar until its picture is in.
async function loadCards() {
  const order = [...bases.map((b) => b.id).filter((id) => id !== current.id), current.id];
  for (const id of order) {
    const card = cards.get(id);
    await idle();
    // a card draws its body at about 0.6 card pixels per full-sheet pixel: the smallest size shows all of it
    const bytes = new Progress();
    card.bar.follow(bytes);
    if (current?.id !== id) card.bar.hidden = false;
    card.loaded = await loadStill(card.base, "/", pickSize(card.base, CARD_SCALE), bytes).catch(() => null);
    card.bar.hidden = true;
    paintCard(card, cardTick);
  }
}

// Screen pixels per full-sheet pixel in the preview, as draw() sizes them (null while it isn't laid out: a
// phone's Character tab hides it).
function previewScale() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const h = canvas.clientHeight * dpr;
  if (h < 60 || canvas.clientWidth < 30) return null;
  return Math.min((h - 26 * dpr) / (520 * 0.6), 1.3 * dpr);
}

// The size of their sheet the preview needs (players/recolor.js pickSize): the smallest that isn't drawn
// enlarged, else full; while the preview is hidden, the size already in use (or the smallest, to start).
function previewSize(base) {
  const k = previewScale();
  const using = current?.id === base.id ? current.size : undefined;
  if (k === null) return using !== undefined ? using : pickSize(base, 0);
  return pickSize(base, k, using);
}

// The preview was resized (or shown): their sheet again at another size, if it needs one.
let rechecking = 0;
function recheckPreview() {
  clearTimeout(rechecking);
  rechecking = setTimeout(() => {
    const base = current && bases.find((b) => b.id === current.id);
    if (base && previewScale() !== null && previewSize(base) !== current.size) chooseBase(base);
  }, 300);
}
new ResizeObserver(recheckPreview).observe(canvas);

// The preview's loading bar, while a body they chose is still coming in.
const previewBar = loadingBar("Loading your player");
previewBar.classList.add("preview-loading");
previewBar.hidden = true;
canvas.after(previewBar);

let choosing = 0;
async function chooseBase(base) {
  const ticket = ++choosing;
  const bytes = new Progress();
  const loading = loadBase(base, "/", previewSize(base), bytes);
  // (a body that's already in shows straight away, without a flash of the bar)
  // On the preview, and on their card (a phone's Character tab shows only the cards).
  const card = cards.get(base.id);
  const shown = setTimeout(() => {
    if (ticket !== choosing) return;
    for (const bar of [previewBar, card?.bar]) bar?.follow(bytes);
    previewBar.hidden = false;
    if (card) card.bar.hidden = false;
  }, 120);
  let next;
  try {
    next = await loading;
  } finally {
    clearTimeout(shown);
    if (ticket === choosing) previewBar.hidden = true;
  }
  if (card?.loaded) card.bar.hidden = true; // (and one still waiting for its turn shows the chosen body: paintCard)
  if (ticket !== choosing) return; // they chose another one while this was loading
  current = next;
  // a video kid's pixel-art twin, whose jersey faces print the number and team name (as in the game)
  if (base.video && current.meta.printsFrom) current.twin ??= await loadTwin(current.meta.printsFrom).then(([pm, pimg]) => ({ pm, pimg })).catch(() => null);
  heightInput.disabled = bulkInput.disabled = !current.video;
  showTurning();
  $("size-hint").hidden = !!current.video;
  // Only a kid from video holds a ball of its own (a drawn body's ball is part of its art), so only
  // they can try one on here. Kids from video only show with the videokids flag on.
  $("ball-pick").hidden = !current.video;
  if (!current.video) cancelBall();
  worn = current.video || current.baked ? await loadGear(base.id, gear, "/", current.size).catch(() => []) : [];
  repaint();
  paintWear();
}

// ---------- What they wear (a kid from video): one item per slot, shown in their own colours ----------

let wearSlot = null;
let wearToken = 0;
async function paintWear() {
  const box = $("wear");
  const token = ++wearToken;
  await painted(); // its pictures are drawn from the painted sheet (not worked out from scratch, all at once)
  if (token !== wearToken) return;
  const kid = (current?.video || current?.baked) && flagOn("gear") ? current.id : null; // (a kid baked from 3D wears gear too)
  const made = kid ? await madeFor(kid, "/", gearTest).catch(() => ({})) : {}; // a ?gear= link shows every item made
  if (token !== wearToken) return; // a newer paint started
  const slots = SLOTS.filter(([id]) => made[id]?.length);
  box.hidden = !slots.length;
  if (!slots.length) return;
  if (!slots.some(([id]) => id === wearSlot)) wearSlot = slots[0][0];
  $("wear-slots").replaceChildren(
    ...slots.map(([id, name]) => {
      const b = button({ className: "slot-chip", role: "tab", ariaSelected: String(id === wearSlot) }, name);
      if (gear[id]) b.insertAdjacentHTML("beforeend", `<span class="worn">${icon("check")}</span>`);
      b.addEventListener("click", () => {
        wearSlot = id;
        paintWear();
      });
      return b;
    }),
  );
  const layers = await Promise.all(made[wearSlot].map((id) => loadGear(kid, [id], "/", current.size).then((l) => l[0]).catch(() => null)));
  if (token !== wearToken) return;
  const none = button({ className: "ball-card", ariaPressed: String(!gear[wearSlot]), ariaLabel: "Nothing" }, el("span", { className: "slot-empty" }), el("span", { className: "ball-name" }, "None"));
  none.addEventListener("click", () => wear(wearSlot, null));
  $("wear-items").replaceChildren(
    none,
    ...layers.filter(Boolean).map((layer) => {
      const b = button({ className: "ball-card", ariaPressed: String(gear[wearSlot] === layer.id), ariaLabel: GEAR[layer.id].name }, itemArt(layer, colours, 96, (rect) => recolor(current, colours, rect), current.meta), el("span", { className: "ball-name" }, GEAR[layer.id].name));
      b.addEventListener("click", () => wear(wearSlot, layer.id));
      return b;
    }),
  );
}

async function wear(slot, id) {
  if (id) gear[slot] = id;
  else delete gear[slot];
  worn = await loadGear(current.id, gear, "/", current.size).catch(() => []);
  repaint();
  paintWear();
}

// ---------- Balls: the shop's ball styles, tried on here and bought with coins ----------

const coinText = (n) => `${n} ${n === 1 ? "coin" : "coins"}`;
const ballPictures = new Map(); // style id -> its still picture, made once
const ballPictureOf = (style) => ballPictures.get(style.id) ?? ballPictures.set(style.id, ballPicture(style.look)).get(style.id);
const ballArt = (style, size) => {
  const c = el("canvas", { width: size, height: size });
  c.getContext("2d").drawImage(ballPictureOf(style), 0, 0, size, size);
  return c;
};
let ballBusy = false;

function paintBalls() {
  const coins = $("coins");
  coins.innerHTML = icon("coins");
  coins.append(String(progress.coins));
  coins.setAttribute("aria-label", `You have ${coinText(progress.coins)}`);
  $("balls").replaceChildren(
    ...BALL_STYLES.map((style) => {
      const using = ballStyle(progress.ball)?.id === style.id || (!ballStyle(progress.ball) && style.id === DEFAULT_BALL);
      const tag = el("span", { className: owns(style.id) ? "ball-price owned" : "ball-price" });
      if (owns(style.id)) tag.innerHTML = `${icon("check")}${using ? "Using" : "Yours"}`;
      else tag.innerHTML = `${icon("coins")}${style.price}`;
      const b = button({ className: "ball-card", ariaPressed: String(using), ariaLabel: style.name }, ballArt(style, 48), el("span", { className: "ball-name" }, style.name), tag);
      b.addEventListener("click", () => pickBall(style));
      return b;
    }),
  );
}

async function pickBall(style) {
  if (ballBusy || ballId() === style.id) return;
  say($("gear-message"), "");
  if (!owns(style.id)) return tryBall(style);
  ballBusy = true;
  try {
    await useBall(style.id);
  } catch (err) {
    say($("gear-message"), err.message, { error: true });
  } finally {
    ballBusy = false;
  }
}

// Picking a ball they don't have: it goes in their hands, and the gear is covered until they buy or cancel.
function tryBall(style) {
  tryingBall = style.id;
  const can = progress.coins >= style.price;
  $("buy-art").getContext("2d").clearRect(0, 0, 96, 96);
  $("buy-art").getContext("2d").drawImage(ballPictureOf(style), 0, 0, 96, 96);
  $("buy-name").textContent = `${style.name} ball`;
  $("buy-price").innerHTML = `${icon("coins")}${style.price}`;
  $("buy-say").textContent = can
    ? `You have ${coinText(progress.coins)}. Buy it to keep it.`
    : `You have ${coinText(progress.coins)}. Win ${style.price - progress.coins} more in the game to buy it.`;
  const yes = $("buy-yes");
  yes.innerHTML = `${icon("coins")}Buy for ${style.price}`;
  yes.disabled = !can;
  $("gear-main").hidden = true;
  $("ball-buy").hidden = false;
  repaint();
}

function cancelBall() {
  if (!tryingBall) return;
  tryingBall = null;
  $("gear-main").hidden = false;
  $("ball-buy").hidden = true;
  repaint();
}

function setupBalls() {
  $("buy-cancel").addEventListener("click", cancelBall);
  $("buy-yes").addEventListener("click", async () => {
    const style = ballStyle(tryingBall);
    if (!style || ballBusy) return;
    ballBusy = true;
    $("buy-yes").disabled = true;
    try {
      await buyBall(style.id);
      tryingBall = null;
      $("gear-main").hidden = false;
      $("ball-buy").hidden = true;
      say($("gear-message"), `The ${style.name} ball is yours!`);
      repaint();
    } catch (err) {
      $("buy-say").textContent = err.message;
      $("buy-yes").disabled = false;
    } finally {
      ballBusy = false;
    }
  });
  onProgress(() => {
    paintBalls();
    repaint();
  });
  paintBalls();
  if (hasProgress()) refreshProgress(); // coins from games on another device
}

// ---------- Size ----------

function setupSize() {
  // Height and build: pixel sliders with five big steps (a notch for each), snapping as they're dragged.
  const STEPS = [-1, -0.5, 0, 0.5, 1];
  const WORDS = { height: ["Shortest", "Shorter", "Middle", "Taller", "Tallest"], bulk: ["Slimmest", "Slimmer", "Middle", "Broader", "Broadest"] };
  for (const [input, part] of [[heightInput, "height"], [bulkInput, "bulk"]]) {
    const v = Number(params.get(part));
    const start = Number.isFinite(v) && params.has(part) ? STEPS.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a)) : 0;
    const track = input.parentElement;
    for (let i = 0; i < STEPS.length; i++) {
      const notch = document.createElement("span");
      notch.style.setProperty("--i", String(i));
      track.prepend(notch);
    }
    const show = () => {
      const i = Number(input.value);
      build[part] = STEPS[i];
      input.setAttribute("aria-valuetext", WORDS[part][i]);
      track.style.setProperty("--i", String(i));
    };
    input.value = String(STEPS.indexOf(start));
    show();
    const choose = (i) => {
      if (String(i) === input.value) return;
      input.value = String(i);
      show();
      repaint();
    };
    input.addEventListener("input", () => {
      show();
      repaint();
    });
    // Dragging is done here, not left to the browser: phones (iPhone Safari especially) only drag a
    // range input from exactly on its handle, so a finger anywhere on the slider moves it to the
    // nearest step and follows sideways. Up-and-down still scrolls the page (touch-action in the CSS).
    const stepAt = (x) => {
      const r = input.getBoundingClientRect();
      const thumb = 24; // --thumb in builder.css
      const f = (x - r.left - thumb / 2) / Math.max(1, r.width - thumb);
      return Math.max(0, Math.min(STEPS.length - 1, Math.round(f * (STEPS.length - 1))));
    };
    input.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || input.disabled) return;
      e.preventDefault();
      input.focus();
      input.setPointerCapture(e.pointerId);
      choose(stepAt(e.clientX));
    });
    input.addEventListener("pointermove", (e) => {
      if (input.hasPointerCapture(e.pointerId)) choose(stepAt(e.clientX));
    });
  }
}

// ---------- Teams ----------
// The official teams (shared/teams.js) and community teams (players/community.js): made by kids, joined
// with a code (or from the list once Luke has OKed anyone joining one). Every community team is on Top
// teams. A team a kid makes is a code-to-join community team as soon as they tap Done. Teams kept only on this device ("drafts": made before
// community teams, or left before Done) count for nothing on Top teams, so each is made into a code-to-join
// community team by itself once the robot check passes (makeDrafts), and its players wear that.

let mine = myTeams(); // drafts: teams kept only on this device, waiting to be made into community teams
let community = keptTeams(); // community teams this device is on or made
let listed = []; // community teams anyone can join
let mostTeams = 3;
let team; // the team being played for (NO_TEAM until they pick one)
// No team yet: a new player, unless the device chose a team in the game, and a player saved in KINGS only
// because every player used to start there. Plain grey with no name, until the kid picks one; a player
// can't be saved without one.
const GREY = { jersey: "#8c8f99", shorts: "#8c8f99", trim: "#f2f2ef" };
const NO_TEAM = { id: "none", name: "", home: GREY, away: GREY };
const noTeam = () => team === NO_TEAM;
// Where a team goes when it's gone (left, hidden, deleted): back to no team.
const noTeamOr = () => NO_TEAM;
let kit = "home";
let editing = false;
let linkTeam = null; // a look from a link (the admin page's "open in builder"), kept only if edited
let teamBusy = false;
let codeTyped = ""; // a join code being typed (kept when the list is drawn again, e.g. after a wrong one)
// What happened with a team change, shown in the Team tab (the builder's other message line is in the Done sheet).
const teamMessage = $("team-message");
const sayTeam = (text, options) => {
  say(teamMessage, text, options);
  if (text) teamMessage.scrollIntoView({ block: "nearest" });
};

const allTeams = () => [...community, ...mine, ...(linkTeam ? [linkTeam] : []), ...TEAMS];
const currentKit = () => team[kit];
const isMine = (t) => t === linkTeam || mine.includes(t);
const isCommunity = (t) => !!t?.key;

const kitSwatch = (k) => el("span", { className: "kit" }, ...KIT_PARTS.map((p) => el("span", { style: `background:${k[p]}` })));
// Marks a community team, so it never looks like one of the game's own teams.
const badge = () => {
  const b = el("span", { className: "team-badge", title: "Made by players" });
  b.innerHTML = icon("players");
  b.append(el("span", {}, "Made by players"));
  return b;
};

function wearTeam(t, which = kit) {
  team = t;
  kit = which;
  Object.assign(colours, kitColours(team[kit]), { teamName: team.name });
  if (isCommunity(team)) colours.teamId = team.key;
  else delete colours.teamId;
  teamInput.value = team.name;
  paintTeams();
  repaint();
  paintWear(); // gear takes the kit's colours
}

function keepMine() {
  if (isCommunity(team)) return; // changed on the server when they're done (saveCommunity)
  if (team === linkTeam) {
    mine = [...mine, linkTeam];
    linkTeam = null;
  }
  saveMyTeams(mine);
}

function teamRow(t, extra) {
  const on = t === team || (isCommunity(t) && t.key === team?.key);
  const label = el("span", { className: "team-label" }, el("b", {}, t.name));
  if (isCommunity(t)) label.append(badge());
  const pick = button({ className: "team-pick", ariaPressed: String(on) }, el("span", { className: "kits" }, kitSwatch(t.home), kitSwatch(t.away)), label);
  if (on) pick.insertAdjacentHTML("beforeend", `<span class="team-on">${icon("check")}</span>`);
  pick.addEventListener("click", () => (extra?.onPick ? extra.onPick() : wearTeam(t)));
  const row = el("div", { className: "team-row" }, pick);
  if (extra?.side) row.append(extra.side);
  else if (isMine(t) || t.maker) {
    const edit = button({ className: "fb-button team-edit" }, "Edit");
    edit.addEventListener("click", () => {
      wearTeam(t);
      editing = true;
      paintTeams();
      teamInput.focus({ preventScroll: true });
    });
    row.append(edit);
  }
  return row;
}

function paintTeams() {
  $("team-now").textContent = noTeam() ? "Pick a team" : team.name;
  $("kit-picker").hidden = noTeam();
  $("team-now-badge").replaceChildren(...(isCommunity(team) ? [badge()] : []));
  // Home and away.
  const picker = $("kit-picker");
  picker.replaceChildren(
    ...["home", "away"].map((which) => {
      const b = button({ className: "kit-choice", role: "radio", ariaChecked: String(kit === which) }, kitSwatch(team[which]), which === "home" ? "Home" : "Away");
      b.addEventListener("click", () => wearTeam(team, which));
      return b;
    }),
  );
  $("team-list").hidden = editing;
  $("team-editor").hidden = !editing;
  teamCheckBox.hidden = true; // shown again below if it's needed (teamCheck)
  if (editing) return paintEditor();
  const list = $("team-list");
  const make = button({ className: "make-team" });
  make.innerHTML = `${icon("plus")}Make a team`;
  make.addEventListener("click", () => {
    const t = newTeam(mine.length);
    mine = [...mine, t];
    saveMyTeams(mine);
    editing = true;
    wearTeam(t, "home");
    teamInput.focus({ preventScroll: true });
    teamInput.select();
  });
  // The teams first (theirs, then ones made by players they can join, then the official ones), then
  // making a team and joining one with a code at the end.
  const drafts = [...mine, ...(linkTeam ? [linkTeam] : [])];
  const section = (title, ...rows) => el("section", { className: "team-list" }, el("p", { className: "pane-title" }, title), ...rows);
  const official = section("Teams", ...TEAMS.map((t) => teamRow(t)));
  const on = community.filter((t) => t.member !== false);
  const yours = [];
  for (const t of on) {
    if (t.maker) yours.push(teamRow(t));
    else {
      const leave = button({ className: "fb-button team-edit" }, "Leave");
      leave.addEventListener("click", () => leave_(t));
      yours.push(teamRow(t, { side: leave }));
    }
  }
  for (const t of drafts) yours.push(teamRow(t));
  // Drafts are made into real teams by themselves once the robot check passes (makeDrafts).
  if (mine.some(makeable)) {
    const text = madeAll() ? `Teams with no badge are only on this device, so their games don't count. ${FULL}` : "Teams with no badge are only on this device, so their games don't count yet. They become real teams once the robot check is done.";
    yours.push(el("p", { className: "fb-hint team-hint", textContent: text }));
    if (!madeAll()) teamCheck();
    makeDrafts(); // a token that came while busy or editing (it does nothing without one)
  }

  const open = listed.filter((t) => !on.some((o) => o.key === t.key));
  const openRows = open.map((t) => {
    const count = el("span", { className: "team-count", textContent: `${t.members} ${t.members === 1 ? "player" : "players"}` });
    return teamRow(t, { side: count, onPick: () => runTeam(null, async () => wearTeam(await joinTeam({ id: t.id }), "home"), "Joined!") });
  });

  // A team code is T-ABCD-EFGH (worker/src/teams.ts), so it never looks like a pairing code.
  const code = el("input", { type: "text", id: "team-code", maxLength: 11, autocomplete: "off", autocapitalize: "characters", spellcheck: false, placeholder: "T-ABCD-EFGH", ariaLabel: "Team code", value: codeTyped });
  code.addEventListener("input", () => {
    const raw = code.value.toUpperCase().replace(/[^0-9A-Z]/g, "");
    const rest = (raw.startsWith("T") ? raw.slice(1) : raw).slice(0, 8);
    const groups = rest.length > 4 ? `${rest.slice(0, 4)}-${rest.slice(4)}` : rest;
    code.value = codeTyped = raw ? `T${rest ? `-${groups}` : ""}` : "";
  });
  const go = el("button", { type: "submit", className: "fb-button fb-primary", id: "team-join" }, "Join");
  const join = () =>
    runTeam(go, async () => {
      wearTeam(await joinTeam({ code: code.value }), "home");
      codeTyped = "";
    }, "Joined!");
  // a form, so Enter in the box joins (the browser's own)
  const joinForm = el("form", { className: "field" }, el("label", { className: "mini-label", htmlFor: "team-code" }, "Got a code from a friend?"), el("div", { className: "code-row" }, code, go));
  joinForm.addEventListener("submit", (e) => {
    e.preventDefault();
    join();
  });
  list.replaceChildren(
    ...(yours.length ? [section("Your teams", ...yours)] : []),
    ...(openRows.length ? [section("Anyone can join", ...openRows)] : []),
    official,
    section("New team", make),
    section("Join a team", joinForm),
  );
}

// The editor: name and kit colours. For a new team (a draft), the robot check, and Done makes it a
// code-to-join community team; for a community team its maker made, its code and who can join too.
function paintEditor() {
  const box = $("kit-colours");
  const label = kit === "home" ? "Home" : "Away";
  box.replaceChildren(
    ...KIT_PARTS.map((part) => {
      const row = el("div", { className: "swatch-row" });
      const palette = part === "trim" ? PALETTES.team : PALETTES.jersey;
      swatches(row, part, palette, (c) => {
        team[kit] = { ...team[kit], [part]: c };
        keepMine();
        wearTeam(team);
      });
      mark(row, team[kit][part]);
      return el("div", { className: "colour-field" }, el("span", { className: "mini-label" }, `${label} ${part === "trim" ? "trim and number" : part}`), row);
    }),
  );
  const extra = $("team-extra");
  $("team-delete").hidden = isCommunity(team);
  $("team-done").innerHTML = icon("check");
  $("team-done").append(isCommunity(team) ? "Save" : "Done");
  if (!isCommunity(team)) {
    extra.replaceChildren(
      el("p", { className: "fb-hint", textContent: madeAll() ? FULL : "Friends join with its code, and its name shows on Top teams. Make up a name: not your school or club." }),
    );
    if (!madeAll()) teamCheck();
    return;
  }
  // Their own community team.
  const codeText = el("b", { className: "team-code", textContent: team.code ?? "T-••••-••••" });
  const fresh = button({ className: "fb-button" }, team.code ? "New code" : "Show code");
  fresh.addEventListener("click", () =>
    runTeam(fresh, async () => Object.assign(team, await changeTeam(team, "code")), team.code ? "New code made. The old one won't work any more." : ""),
  );
  // Who can join: two choices, the one it is now pressed. Every team is on Top teams either way; Luke
  // OKs anyone joining (it's who can walk in), so "Anyone can join" waits for him first.
  const open = team.listing === "listed" || team.listing === "asked";
  const NOTE = {
    asked: "Waiting for Luke's OK. Until then, friends join with the code.",
    refused: "Try a different name so anyone can join.",
  };
  const choice = (label, on, action) => {
    const b = button({ className: `fb-button${on ? " fb-primary" : ""}`, ariaPressed: String(on) }, label);
    b.disabled = action === "list" && team.listing === "refused";
    b.addEventListener("click", () => {
      if (on) return;
      if (action === "list" && !teamToken) return sayTeam("Please finish the robot check first.", { error: true });
      runTeam(b, async () => {
        Object.assign(team, await changeTeam(team, action, action === "list" ? { turnstileToken: useTeamToken() } : {}));
        paintTeams();
      });
    });
    return b;
  };
  const who = el("div", { className: "team-who" }, choice("Code to join", !open, "unlist"), choice("Anyone can join", open, "list"));
  extra.replaceChildren(
    el("div", { className: "code-box" }, el("span", { className: "mini-label" }, "Team code"), codeText, fresh),
    el("p", { className: "fb-hint", textContent: "Share the code in person with friends. They type it in Join a team." }),
    // Only this device can show it (the server keeps no copy), so a lost device would lose it.
    el("p", { className: "fb-hint", textContent: "Only this device can show the code, so write it down somewhere safe. Play on more than one device? Join them in the game's Shop (Playing on another device?) so they share your team." }),
    el("div", { className: "field" }, el("span", { className: "mini-label" }, "Who can join"), who, ...(NOTE[team.listing] ? [el("p", { className: "fb-hint", textContent: NOTE[team.listing] })] : [])),
  );
  teamCheck();
}

// ---------- Talking to the server about teams ----------

let teamToken = "";
let teamWidget;
const useTeamToken = () => {
  const t = teamToken;
  teamToken = "";
  if (teamWidget !== undefined) window.turnstile?.reset(teamWidget);
  return t;
};
// The robot check for making, renaming or showing a team: one widget, always in the same place under the
// Team tab's list and editor (moving it would reload it and lose its token), shown while it's needed.
const teamCheckBox = $("team-check");
function teamCheck() {
  teamCheckBox.hidden = false;
  if (teamWidget === undefined) {
    teamWidget = null;
    loadTurnstile()
      .then(({ turnstile, sitekey }) => {
        const callback = (t) => {
          teamToken = t;
          makeDrafts(); // a draft waiting to be made into a team takes it (not while one's being edited)
        };
        teamWidget = turnstile.render(teamCheckBox, { sitekey, theme: "dark", callback, "expired-callback": () => (teamToken = "") });
      })
      .catch(() => (teamWidget = undefined));
  }
  return teamCheckBox;
}

// Runs a team change, showing what happened in the message line (and the button busy meanwhile).
async function runTeam(btn, work, done = "") {
  if (teamBusy) return;
  teamBusy = true;
  if (btn) btn.disabled = true;
  try {
    await work();
    community = keptTeams();
    sayTeam(done);
  } catch (err) {
    sayTeam(err.message || "That didn't work. Please try again.", { error: true });
  } finally {
    teamBusy = false;
    if (btn) btn.disabled = false;
    paintTeams();
  }
}

// A draft named like one of the game's teams (SHARKS in other colours) already counts for that team, and the
// server won't make another team with its name, so it stays a draft. Any other draft counts for nothing.
const failedDrafts = new Set(); // drafts the server wouldn't make this visit (a name it refused, too many)
const madeAll = () => community.filter((t) => t.maker).length >= mostTeams;
const FULL = `You've made ${mostTeams} teams on this device. Pick one of them, or join a friend's team.`;
const makeable = (t) => !!t.name && !isOfficialTeam(t.name) && !failedDrafts.has(t);

/**
 * Makes a draft a private community team with this robot check token, and every player saved on this
 * device wearing it (by its name: drafts have no id) wears the new team, so their games count for it.
 */
async function makeFromDraft(draft, token, name = draft.name) {
  const made = await makeDraft(draft, token, name); // players/drafts.js, shared with the game
  mine = mine.filter((t) => t !== draft);
  if (draft === linkTeam) linkTeam = null;
  saveMyTeams(mine);
  community = keptTeams();
  if (team === draft) wearTeam(made, kit);
  return made;
}

/** Done on a new team: it's made a private community team (and stays in the editor, showing its code). */
async function makeReal() {
  const name = teamInput.value.trim();
  if (!name) return sayTeam("Give your team a name.", { error: true }), false;
  if (madeAll()) return sayTeam(FULL, { error: true }), false;
  if (!teamToken) return sayTeam("Please finish the robot check first.", { error: true }), false;
  let ok = false;
  await runTeam(
    null,
    async () => {
      await makeFromDraft(team, useTeamToken(), name);
      ok = true;
    },
    "Your team is ready! Share its code with friends.",
  );
  return ok;
}

/**
 * Teams kept only on this device become private community teams by themselves, one per robot check token
 * (the widget gives a new one after each), so their players' games count on Top teams. One the server won't
 * make (a name it refuses, or too many teams) stays a draft, with why, until they change it.
 */
async function makeDrafts() {
  const draft = mine.find(makeable);
  if (!draft || editing || teamBusy || !teamToken || madeAll()) return;
  await runTeam(
    null,
    async () => {
      try {
        await makeFromDraft(draft, useTeamToken());
      } catch (err) {
        failedDrafts.add(draft);
        throw new Error(`${draft.name} isn't a team yet: ${err.message || "that didn't work."}`);
      }
    },
    `${draft.name} is a real team now. Friends can join it with its code.`,
  );
}

// Saves a maker's changes to their team's name and kits.
async function saveCommunity() {
  const saved = keptTeam(team.key);
  const name = teamInput.value.trim() || saved?.name || team.name;
  const kitChanged = JSON.stringify([saved?.home, saved?.away]) !== JSON.stringify([team.home, team.away]);
  if (name !== saved?.name && !teamToken) {
    sayTeam("Please finish the robot check to change the name.", { error: true });
    return false;
  }
  let ok = true;
  await runTeam(null, async () => {
    try {
      if (kitChanged) Object.assign(team, await changeTeam(team, "kit", { home: team.home, away: team.away }));
      if (name !== saved?.name) Object.assign(team, await changeTeam(team, "name", { name, turnstileToken: useTeamToken() }));
    } catch (err) {
      ok = false;
      throw err;
    }
  });
  return ok;
}

async function leave_(t) {
  // The whole device leaves (team_members is per device), so its other players on this team leave too.
  const others = myPlayers().filter((p) => p.colours?.teamId === t.key && p.id !== ownPlayer?.id).map((p) => p.name);
  const detail = others.length ? `${others.join(", ")} on this device will leave it too. You can join again with the code.` : "You can join again with the code.";
  if (!(await confirmDialog(`Leave ${t.name}?`, { yes: "Leave", detail }))) return;
  runTeam(null, async () => {
    await leaveTeam(t);
    community = keptTeams();
    if (myTeam()?.key === t.key) setMyTeam(null); // Orson's team too: the game asks again
    // Its players saved on this device stop wearing it now, not only once they're saved again (else the
    // game would keep them in it, and their games would count for no team). They pick another team: here,
    // or the game asks before their next game.
    for (const p of myPlayers()) {
      if (p.colours?.teamId !== t.key) continue;
      const { teamId: _, ...colours } = p.colours;
      const { teamPicked: __, ...player } = p;
      saveMyPlayer({ ...player, colours: { ...colours, teamName: "" } });
    }
    if (team?.key === t.key) wearTeam(noTeamOr(), "home");
  });
}

async function loadCommunity() {
  const [{ teams, most }, open] = await Promise.all([refreshTeams(), listedTeams()]);
  community = teams;
  mostTeams = most;
  listed = open;
  // A player saved on a community team this device didn't know yet (another of their devices, with saved
  // progress): wear it again, unless they've picked another team since the builder opened.
  const saved = ownPlayer?.colours?.teamId;
  const back = saved && !isCommunity(team) && !editing && team.name === ownPlayer.colours.teamName ? community.find((t) => t.key === saved && t.member !== false) : null;
  // The team they wear may have gone (hidden, or they left on another device): back to an official one.
  if (back) {
    if (team === linkTeam) linkTeam = null;
    wearTeam(back, kit);
  } else if (isCommunity(team) && !community.some((t) => t.key === team.key && t.member !== false)) {
    wearTeam(noTeamOr(), "home");
    sayTeam("This team isn't around any more. Pick another team.");
  } else if (isCommunity(team)) wearTeam(community.find((t) => t.key === team.key), kit);
  else paintTeams();
}

function setupTeams() {
  teamInput.addEventListener("input", () => {
    teamInput.value = teamInput.value.toUpperCase().replace(/[^A-Z0-9 ]/g, "").slice(0, 10);
    team.name = teamInput.value.trim() || team.name;
    colours.teamName = teamInput.value.trim();
    $("team-now").textContent = teamInput.value.trim();
    keepMine();
    checkWords();
    repaint();
  });
  $("team-done").addEventListener("click", async () => {
    if (!teamInput.value.trim()) teamInput.value = team.name;
    if (isCommunity(team) && !(await saveCommunity())) return;
    // A new team is made a private community team, so its games count, and the editor stays open on its
    // code (Done again closes it). One named like the game's own teams already counts for that team (the
    // server wouldn't make it). With 3 made already it can't be one, so it's kept as a draft (the list says why).
    if (!isCommunity(team) && !isOfficialTeam(teamInput.value.trim()) && !madeAll()) return makeReal();
    editing = false;
    keepMine();
    paintTeams();
    makeDrafts(); // any other drafts waiting for the editor to close
  });
  $("team-delete").addEventListener("click", () => {
    mine = mine.filter((t) => t !== team);
    if (team === linkTeam) linkTeam = null;
    saveMyTeams(mine);
    editing = false;
    wearTeam(noTeamOr(), "home");
  });
  numberInput.addEventListener("input", () => {
    numberInput.value = numberInput.value.replace(/\D/g, "").slice(0, 2);
    colours.number = numberInput.value;
    showName();
    repaint();
  });
}

// ---------- Preview ----------

// Preview loop: [animation, frames per second, times to repeat].
// The preview's loop: standing, then a dribble and a shot facing each way the sheet has (a hand-drawn
// body has the front only; a kid from video turns all the way round), so every side can be checked.
const SIDES = ["", "-fr", "-r", "-br", "-b", "-bl", "-l", "-fl"];
// Turned by hand (the arrows, or a swipe on the preview): that side's dribble and shot, over and over.
function showSteps(frames, facing = null) {
  const steps = facing === null ? [["idle", 3, 2]] : [];
  for (const side of facing === null ? sidesOf(frames) : [facing]) {
    if (!frames[`release${side}`] && facing === null) continue;
    steps.push(
      [`dribble${side}`, 14, 2],
      [`gather${side}`, 24, 1],
      [`jump${side}`, 1 / 0.085, 1],
      [`release${side}`, 16, 1],
      [`release${side}`, 1, 0.8, "hold"],
      [`recover${side}`, 14, 1],
    );
  }
  const has = (anim) => frames[anim]?.length > 0;
  const kept = steps.filter(([anim]) => has(anim));
  // nothing for that side (or no idle): whatever move the sheet has
  const any = has("idle") ? "idle" : Object.keys(frames).find(has);
  return (kept.length ? kept : any ? [[any, 3, 1]] : [])
    .map(([anim, fps, repeats, how]) => {
      const list = how === "hold" ? [frames[anim].at(-1)] : frames[anim];
      return { anim, list, fps, length: (list.length / fps) * repeats };
    });
}

// A video kid's number and team name for each of their frames, from the twin's jersey faces (a slice at a time).
async function twinPrints(body, colours, wanted) {
  if (!body.twin) return null;
  const parts = Object.fromEntries(PARTS.filter((p) => colours[p]).map((p) => [p, colours[p]]));
  // (a smaller sheet's number is printed less finely: still at least as fine as its art)
  const scale = body.meta.fullRes ? body.meta.res / body.meta.fullRes : 1;
  const kitText = { number: colours.number ?? "", team: colours.teamName ?? DEFAULT_TEAM, fine: scale < 0.7 ? 2 : scale < 0.9 ? 3 : undefined };
  const layers = (await paletteSwapSliced(body.twin.pimg, body.twin.pm, parts, kitText, wanted)).printLayers ?? new Map();
  const prints = new Map();
  for (const [key, pixelKey] of Object.entries(body.meta.printsFrom.frames)) if (layers.has(pixelKey)) prints.set(key, layers.get(pixelKey));
  return prints;
}

// Frees a canvas that's been replaced (not one of `keep`): iPhones cap a page's canvas memory and leave a
// canvas past the cap blank, and a dropped canvas only counts as freed once it's collected.
function letGo(old, ...keep) {
  if (old instanceof HTMLCanvasElement && !keep.includes(old)) old.width = old.height = 0;
}

// The last coloured sheet with its gear on, so a change of height or build only re-stretches it.
let dressedFor = null;
// The preview (and the chosen card) in their body, colours, gear, height and build. The colouring runs a
// slice at a time (players/slices.js), so the page never freezes on a phone; one at a time, and anything
// that changes while it runs is painted straight after (a newer body stops an older one's work).
function repaint() {
  if (painting) {
    paintAgain = true;
    return;
  }
  painting = paintNow()
    .catch((err) => err instanceof Stale || console.error(err))
    .finally(() => {
      painting = null;
      if (paintAgain) {
        paintAgain = false;
        repaint();
      }
    });
}

async function paintNow() {
  await new Promise((resolve) => requestAnimationFrame(resolve)); // (changes in the same moment, painted once)
  const body = current;
  if (!body) return; // the body is still loading: chooseBase() paints when it's in
  const cols = { ...colours };
  const wanted = () => current === body && !paintAgain;
  if (body.video) {
    // their gear on, then their height and build
    const key = JSON.stringify(cols);
    const d = dressedFor;
    if (!d || d.base !== body || d.twin !== body.twin || d.worn !== worn || d.key !== key) {
      const wornNow = worn;
      const img = await recolorSliced(body, cols, undefined, { keep: true, wanted });
      const dressed = await wearGearSliced({ meta: body.meta, img, prints: await twinPrints(body, cols, wanted), regions: body.regionsData }, wornNow, cols, wanted);
      img.pixels = null; // (only needed by wearGear)
      if (d) letGo(d.dressed.img, img, dressed.img);
      dressedFor = { base: body, twin: body.twin, worn: wornNow, key, dressed };
    }
    // their height and build: each frame stretched as the preview first shows it (not the whole sheet at
    // once, which froze a phone for seconds on every step of the slider)
    const d2 = dressedFor.dressed;
    const plain = !+build.height && !+build.bulk;
    const before = sheet;
    sheet = plain ? d2 : { ...d2, meta: { ...d2.meta, ...stretchedReleases(d2.meta, build) }, stretch: { build: { ...build }, frames: new Map() } };
    for (const f of before?.stretch?.frames.values() ?? []) letGo(f.img);
    if (before && !before.stretch && before.img !== d2.img) letGo(before.img, d2.img); // a drawn body's sheet before
  } else {
    // (a kid baked from 3D wears his gear before he's coloured, as in the game: players/built.js)
    const gearKey = JSON.stringify([cols.jersey, cols.team]);
    if (body.baked && worn.length && !(patched?.base === body && patched.worn === worn && patched.key === gearKey))
      patched = { base: body, worn, key: gearKey, body: await runSliced(patchGearSteps(body, worn, { ...body.colours, ...cols }), wanted) };
    const dressed = body.baked && worn.length ? patched.body : body;
    const img = await recolorSliced(dressed, cols, undefined, { keep: true, wanted });
    // (and his number and team name go on the chest patches his sheet carries)
    const prints = body.meta.faces ? await runSliced(regionFaceLayersSteps(body.meta, img.pixels, dressed.regionsData, { ...body.colours, ...cols }, kitOf(cols, body.meta)), wanted) : null;
    img.pixels = null;
    const before = sheet;
    sheet = { meta: body.meta, img, prints };
    if (before && !before.stretch && before !== dressedFor?.dressed) letGo(before.img, sheet.img);
    for (const f of before?.stretch?.frames.values() ?? []) letGo(f.img);
  }
  paintedBody = body;
  performance.mark("builder-painted"); // (verify perf times body switches and colour changes by it)
  showName();
  paintCards();
  prepareSoon();
}

function showName() {
  const n = colours.number;
  const name = nameInput.value.trim() || bases.find((b) => b.id === current?.id)?.name || "";
  previewName.textContent = [name, n !== "" && n !== undefined ? `#${n}` : ""].filter(Boolean).join(" ");
}

let started = performance.now();
let lastHeld = null; // where the held ball was last drawn, to send it off when they let go
let shotGone = false; // the ball has left their hands in this shot
let flight = null; // a shot ball flying off: canvas position, size, velocity, spin

// The canvas matches its size on screen, in device pixels, so the stage's whole area is drawn on
// (checked as each frame is drawn).
function fitCanvas() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
  const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
  if (canvas.width !== w || canvas.height !== h) Object.assign(canvas, { width: w, height: h });
}

// ---------- Turning the player round ----------

let facing = null; // a side from SIDES once they've turned the player; null shows every side in turn
// The sides a sheet really has: a side that reuses another's frames (a kid's front-left can be their
// left until it's made) is left out, keeping the plainer name, so turning never shows the same twice.
const PLAINEST = ["-b", "-bl", "-l", "-r", "-br", "-fl", "-fr", ""];
function sidesOf(frames) {
  const seen = new Set();
  const kept = new Set();
  for (const side of PLAINEST) {
    const first = frames[`dribble${side}`]?.[0];
    if (!first || seen.has(first.join())) continue;
    seen.add(first.join());
    kept.add(side);
  }
  return SIDES.filter((side) => kept.has(side));
}
const turnLeft = $("turn-left");
const turnRight = $("turn-right");

function turn(step) {
  if (!current) return;
  const sides = sidesOf(current.meta.frames);
  if (sides.length < 2) return;
  const at = facing === null ? 0 : Math.max(0, sides.indexOf(facing));
  facing = sides[(at + step + sides.length) % sides.length];
  started = performance.now();
}

function setupTurning() {
  turnLeft.addEventListener("click", () => turn(-1));
  turnRight.addEventListener("click", () => turn(1));
  // a sideways swipe on the preview turns them too
  let x0 = null;
  canvas.addEventListener("pointerdown", (e) => (x0 = e.clientX));
  canvas.addEventListener("pointerup", (e) => {
    if (x0 !== null && Math.abs(e.clientX - x0) > 30) turn(e.clientX < x0 ? 1 : -1);
    x0 = null;
  });
  canvas.addEventListener("pointercancel", () => (x0 = null));
}

// Only bodies drawn from every side can turn (kids from video); a new body starts by showing them all.
function showTurning() {
  facing = null;
  started = performance.now();
  turnLeft.hidden = turnRight.hidden = sidesOf(current.meta.frames).length < 2;
}
let drawn = null; // what the preview shows now (draw)
function draw(now) {
  requestAnimationFrame(draw);
  if (!sheet) return;
  fitCanvas();
  if (canvas.height < 60 || canvas.width < 60) return; // not laid out yet (or squeezed): nothing to draw
  const frames = sheet.meta.frames;
  // Find where we are in the show loop (standing still when motion is reduced).
  if (sheet.steps?.frames !== frames || sheet.steps.facing !== facing) sheet.steps = Object.assign(showSteps(frames, facing), { frames, facing });
  const steps = sheet.steps;
  if (!steps.length) return;
  const total = steps.reduce((t, s) => t + s.length, 0);
  let t = reducedMotion.matches ? 0 : ((now - started) / 1000) % total;
  let step = steps[0];
  for (const s of steps) {
    if (t < s.length) {
      step = s;
      break;
    }
    t -= s.length;
  }
  let frame = step.list[Math.floor(t * step.fps) % step.list.length];
  if (!frame) return;
  // a stretched body (height and build): that frame, stretched once and kept (with its print and ball)
  let stretched = null;
  if (sheet.stretch) {
    const key = `${frame[0]},${frame[1]},${frame[2]},${frame[3]}`;
    stretched = sheet.stretch.frames.get(key);
    if (!stretched) {
      const [fx, fy] = frame;
      const m = stretchFrame(sheet.img, [fx, fy], sheet.regions, frame, sheet.stretch.build, { print: sheet.prints?.get(`${fx},${fy}`), ball: sheet.meta.balls?.[`${fx},${fy}`] });
      stretched = { img: m.canvas, frame: [0, 0, m.w, m.h, frame[4] - m.dx, frame[5] - m.dy], ball: m.ball };
      sheet.stretch.frames.set(key, stretched);
    }
    frame = stretched.frame;
  }
  const [x, y, w, h, ox, oy] = frame;
  const art = stretched ? stretched.img : sheet.img;
  const meta = sheet.meta;
  const res = meta.res;

  // The canvas fills the stage. The player is drawn no bigger than about 1.3 screen pixels to each of
  // the art's (so they stay crisp), and fits the tallest pose (ball overhead); with room to spare they
  // stand in the middle, and a shot flies on up to the stage's edge.
  const dpr = canvas.width / Math.max(1, canvas.clientWidth);
  const tallest = 520 * res;
  const fitS = Math.max(0.05, Math.min((canvas.height - 26 * dpr) / tallest, 1.3 * dpr * (0.6 / res)));
  const s = meta.pixel ? Math.max(1, Math.floor(fitS)) : fitS; // (pixel art: whole screen pixels to each of its own)
  const groundX = canvas.width / 2;
  const groundY = Math.min(canvas.height - 14 * dpr, canvas.height / 2 + (tallest * s) / 2);
  // The pose changes about a dozen times a second, the screen 60: draw only when something on the stage
  // has changed (a new frame, colours, size, the stage, a ball in the air), not the same picture again.
  const same = drawn && drawn.img === art && drawn.prints === sheet.prints && drawn.x === x && drawn.y === y && drawn.s === s &&
    drawn.w === canvas.width && drawn.h === canvas.height && !flight && !lastHeld === !drawn.held && drawn.shotGone === shotGone;
  if (same && !(lastHeld && step.anim.startsWith("release"))) return;
  drawn = { img: art, prints: sheet.prints, x, y, s, w: canvas.width, h: canvas.height, held: !!lastHeld, shotGone };
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  ctx.fillStyle = "rgba(45, 20, 35, 0.35)";
  ctx.beginPath();
  ctx.ellipse(groundX, groundY, 70 * s * res, 22 * s * res, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.imageSmoothingEnabled = !meta.pixel;
  ctx.imageSmoothingQuality = "high";
  const at = [Math.round(groundX + ox * s), Math.round(groundY + oy * s)];
  // a kid from video holds the game's own ball, drawn behind them
  const shooting = /^(gather|jump|release)/.test(step.anim);
  if (!shooting) shotGone = false;
  // once it's left their hands, a later frame of the shot that still has it doesn't bring it back
  const held = shotGone ? null : stretched ? stretched.ball : meta.balls?.[`${x},${y}`];
  if (held) {
    const d = 2 * held[2] * s * 1.04;
    ctx.drawImage(ball(held), at[0] + held[0] * s - d / 2, at[1] + held[1] * s - d / 2, d, d);
    lastHeld = { x: at[0] + held[0] * s, y: at[1] + held[1] * s, d, step, ox };
  } else if (lastHeld && step.anim.startsWith("release") && !reducedMotion.matches) {
    // The ball has left their hands: from where the game lets it go for this way they face
    // (releaseOffsets, from the feet, in court pixels: times res for the sheet's; a right side is the
    // left mirrored, so its offset is too), on a
    // shot's arc that way, with backspin. A ball only hidden behind the head in a jump isn't let go.
    const side = step.anim.split("-")[1] ?? "";
    const [offX, offY] = meta.releaseOffsets?.[side] ?? meta.releaseOffset ?? [0, -455];
    const [dx, dz] = SHOT_WAY[side] ?? SHOT_WAY[""];
    flight = { x0: groundX + offX * res * s, y0: groundY + offY * res * s, d: lastHeld.d, s, dx, dz, t: now };
    lastHeld = null;
    shotGone = true;
  } else if (!shooting) lastHeld = null;
  const flying = flight && flightAt(flight, now);
  if (flying && !flying.front) ctx.drawImage(flying.img, flying.x - flying.r, flying.y - flying.r, 2 * flying.r, 2 * flying.r);
  ctx.drawImage(art, x, y, w, h, at[0], at[1], w * s, h * s);
  // a kid from video: their number and team name, printed finer than the art (as in the game; a stretched
  // frame has it already)
  const print = stretched ? null : sheet.prints?.get(`${x},${y}`);
  if (print) ctx.drawImage(print, 0, 0, print.width, print.height, at[0], at[1], w * s, h * s);
  // a shot coming toward us flies in front of them
  if (flying?.front) ctx.drawImage(flying.img, flying.x - flying.r, flying.y - flying.r, 2 * flying.r, 2 * flying.r);
}

// A shot in the preview: where it goes for each way they face, across the screen (right +) and into it
// (away +). A kid's plain moves face up the court, away and to the left.
// A kid's left (and right) shot is their front-left video (flipped for the right), so it comes out toward us.
const SHOT_WAY = { "": [-0.55, 0.85], b: [0, 1], bl: [-0.55, 0.85], br: [0.55, 0.85], l: [-0.55, -0.85], r: [0.55, -0.85], fl: [-0.55, -0.85], fr: [0.55, -0.85], f: [0, -1] };
const SHOT_UP = 520; // art pixels a second, upward at the release: a little over the head, then down
const SHOT_ON = 620; // and along the ground, the way they face
const SHOT_FALL = 1150; // gravity
const DEPTH_RISE = 0.3; // on screen, further away is a little higher up
const DEPTH_SHRINK = 0.0011; // and smaller

// Where a shot is now (canvas position, radius, which frame), or null once it's gone from the stage.
function flightAt(f, now) {
  const t = (now - f.t) / 1000;
  const up = SHOT_UP * t - (SHOT_FALL * t * t) / 2;
  const along = SHOT_ON * t;
  const across = f.dx * along;
  const away = f.dz * along;
  const k = 1 / (1 + away * DEPTH_SHRINK);
  const x = f.x0 + across * f.s;
  const y = f.y0 - (up + away * DEPTH_RISE) * f.s;
  const r = (f.d / 2) * k;
  // a shot going away is gone (into a hoop in the distance) once it drops back to where it left the hands
  const done = f.dz > 0 ? t > 0.3 && up < 0 : t > 0.3 && up < -150;
  if (t > 2.5 || done || y < -r || y > canvas.height + r || x < -r || x > canvas.width + r) {
    flight = null;
    return null;
  }
  // backspin: turning against the way it travels on screen
  const sideways = Math.abs(f.dx) > Math.abs(f.dz);
  const turn = -9 * t * (sideways ? Math.sign(f.dx) : -Math.sign(f.dz || 1));
  return { x, y, r, front: f.dz < 0, img: ballFrame(ballSet(), turn, sideways) };
}

// ---------- Done: nickname, play or send ----------

// A <dialog>: the browser puts focus on the nickname, keeps it in, closes it on Escape and gives focus
// back to Done.
const doneSheet = $("done-sheet");
function openDone() {
  doneSheet.showModal();
  void doneSheet.offsetHeight; // lay it out below the screen first, so it slides up
  document.body.classList.add("finishing");
  prepareSoon(0); // the game's sheet for them, made while they type a nickname
}
function closeDone() {
  if (doneSheet.open) doneSheet.close();
}
doneSheet.addEventListener("close", () => document.body.classList.remove("finishing"));
// a tap on the dimmed page round it closes it (the sheet itself is all form)
doneSheet.addEventListener("click", (e) => e.target === doneSheet && closeDone());
$("done-open").addEventListener("click", () => {
  cancelBall();
  if (needTeam()) return;
  openDone();
});
$("done-close").addEventListener("click", closeDone);
// Sending them to Orson: a step of its own under Play, opened only by a kid who wants it, so the robot
// check (Turnstile) loads only then.
const sendOpen = $("send-open");
sendOpen.addEventListener("click", () => {
  sendOpen.hidden = true;
  sendOpen.setAttribute("aria-expanded", "true");
  $("send-step").hidden = false;
  if (!turnstileStarted) setupTurnstile();
  if (usingKeys()) send.focus({ preventScroll: true }); // (the link they pressed is gone; on touch, no focus ring)
  $("send-step").scrollIntoView({ block: "nearest" });
});

// ---------- Friendly words ----------
// Names are checked as they're typed (the server checks again when sending).

const RUDE = "Let's keep it friendly. Try different words.";
let checkTimer;
let rude = false;
// Each box is checked on its own, so the problem shows right under the one that has it.
async function friendly(text) {
  if (!text.trim()) return true;
  try {
    return (await fetch(`${API}/check?text=${encodeURIComponent(text)}`).then((r) => r.json())).ok;
  } catch {
    return true; // offline: let it through, the server checks again
  }
}
function checkWords() {
  clearTimeout(checkTimer);
  checkTimer = setTimeout(async () => {
    const [nameOk, teamOk] = await Promise.all([friendly(nameInput.value), friendly(colours.teamName ?? "")]);
    markField(nameInput, nameOk ? "" : RUDE);
    markField(teamInput, teamOk ? "" : RUDE);
    rude = !nameOk || !teamOk;
    play.disabled = send.disabled = rude;
    if (rude) say(message, `${RUDE} The ${!nameOk ? "nickname" : "team name"} needs changing.`, { error: true });
    else if (message.classList.contains("fb-error")) say(message, "");
  }, 350);
}
nameInput.addEventListener("input", () => {
  checkWords();
  showName();
});

// ---------- Sending ----------

let token = "";
let widgetId;
let turnstileStarted = false;
// The Turnstile script and site key, loaded once (for sending a player, and for making a team).
let turnstileLoad = null;
function loadTurnstile() {
  turnstileLoad ??= Promise.all([
    fetch(`${API}/config`).then((r) => r.json()),
    new Promise((resolve, reject) => {
      const s = Object.assign(document.createElement("script"), {
        src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
        async: true,
      });
      s.onload = () => resolve(window.turnstile);
      s.onerror = reject;
      document.head.append(s);
    }),
  ]).then(([{ turnstileSiteKey }, turnstile]) => ({ turnstile, sitekey: turnstileSiteKey }));
  turnstileLoad.catch(() => (turnstileLoad = null));
  return turnstileLoad;
}
async function setupTurnstile() {
  turnstileStarted = true;
  try {
    const { turnstile, sitekey } = await loadTurnstile();
    widgetId = turnstile.render($("check"), {
      sitekey,
      theme: "dark",
      callback: (t) => (token = t),
      "expired-callback": () => (token = ""),
    });
  } catch {
    say(message, "Players can't be sent right now. Please try later.", { error: true });
  }
}

// The sheet the game will draw for them, made ahead (players/built.js) a moment after they stop changing
// things, so pressing Play doesn't wait for it; Play waits for one that's nearly done.
let preparing = null;
let prepareTimer = 0;
function prepareSoon(wait = 1200) {
  clearTimeout(prepareTimer);
  prepareTimer = setTimeout(() => {
    if (!current) return;
    const entry = look();
    const p = (preparing ?? Promise.resolve()).then(() => prepareBuilt(entry)).catch(() => {}); // one at a time
    preparing = p;
    p.finally(() => preparing === p && (preparing = null));
  }, wait);
}

// What's saved with a player: their colours (with the team's name) and, for a kid from video, their size and gear.
const look = () => ({
  base: current.id,
  colours: { ...colours, teamName: colours.teamName ?? DEFAULT_TEAM },
  teamPicked: true, // the kid chose it (needTeam makes sure); the game won't ask
  build: current.video ? { ...build } : undefined,
  gear: (current.video || current.baked) && flagOn("gear") && Object.keys(gear).length ? { ...gear } : undefined,
});

// Before the body has loaded there's nothing to save yet (a fast tap on a slow connection).
function stillLoading() {
  if (current) return false;
  say(message, "Your player is still loading. Try again in a moment.", { error: true });
  return true;
}

// Every player plays for a team the kid picked: none is picked for them. A team only on this device
// counts for nothing, so it has to become a real team first (makeDrafts, or Done in its editor).
function needTeam() {
  const draft = !noTeam() && !isCommunity(team) && team !== linkTeam && mine.includes(team) && !isOfficialTeam(team.name);
  if (!noTeam() && !draft) return false;
  closeDone();
  showTab("team");
  // A draft the server wouldn't make (its name, or 3 teams made already) won't be made by the robot check.
  const why = !draft
    ? ""
    : madeAll()
      ? `${team.name} isn't a real team yet, and you've made ${mostTeams} teams on this device. Pick another team.`
      : failedDrafts.has(team)
        ? `${team.name} isn't a real team yet. Change its name with Edit, or pick another team.`
        : `${team.name} isn't a real team yet. Finish the robot check, or pick another team.`;
  sayTeam(draft ? why : "Pick a team for your player first.", { error: true });
  return true;
}

function needName() {
  if (nameInput.value.trim()) return false;
  say(message, "Give your player a nickname.", { error: true });
  markField(nameInput, "Give your player a nickname.");
  nameInput.focus();
  return true;
}

// Play straight away: save to this device and jump into the game as them.
const playLabel = play.lastChild.textContent;
// (back from the game, a phone shows this page as it was left: Play ready again, not still "Getting ready")
addEventListener("pageshow", (e) => {
  if (!e.persisted) return;
  play.disabled = false;
  play.lastChild.textContent = playLabel;
});
play.addEventListener("click", async () => {
  if (rude || stillLoading() || needTeam() || needName()) return;
  const id = saveMyPlayer({ ...ownPlayer, name: nameInput.value.trim(), ...look() });
  // the game's sheet for them, made now if it isn't already (a slice at a time: the page stays live)
  clearTimeout(prepareTimer);
  play.disabled = true;
  play.lastChild.textContent = "Getting ready…";
  await preparing; // (one for an earlier look finishes first: they're made one at a time)
  await prepareBuilt(look()).catch(() => {});
  try {
    localStorage.setItem("orson-hoops-character", JSON.stringify(id));
    localStorage.setItem("orson-hoops-chosen", "true"); // straight into a game, no player select
  } catch {
    // The game falls back to Orson.
  }
  location.href = GAME;
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if ($("send-step").hidden) return play.click(); // Enter in the nickname plays, unless they're sending
  if (stillLoading() || needTeam() || needName()) return;
  if (!token) {
    say(message, "Please finish the robot check first.", { error: true });
    return;
  }
  send.disabled = true;
  say(message, "Sending…");
  // Already playing as a player by this name on this device? Give it this look, here and on the
  // leaderboard (the server updates the scores this device played as it).
  const name = nameInput.value.trim();
  const same = ownPlayer ?? myPlayers().find((p) => p.name.toLowerCase() === name.toLowerCase());
  if (same) saveMyPlayer({ ...same, name, ...look() });
  let device = "";
  try {
    device = localStorage.getItem("orson-device") ?? "";
  } catch {
    // No device id, so no scores to update.
  }
  try {
    const res = await fetch(`${API}/players`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: nameInput.value,
        base: current.id,
        colours,
        number: numberInput.value,
        teamName: colours.teamName ?? DEFAULT_TEAM,
        build: look().build,
        localId: same?.id,
        device,
        turnstileToken: token,
      }),
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error);
    if (same) saveMyPlayer({ ...same, name, ...look(), sent: true });
    say(message, `Sent! Orson will check ${name} soon. Once approved, pick them in the game.`);
    send.textContent = "Make another";
    token = "";
    window.turnstile?.reset(widgetId);
  } catch (err) {
    say(message, err.message || "That didn't send. Please try again.", { error: true });
    token = "";
    window.turnstile?.reset(widgetId);
  } finally {
    send.disabled = false;
  }
});

// ---------- Start ----------

const hexParam = (part) => {
  const c = params.get(part);
  return c && /^[0-9a-f]{6}$/i.test(c) ? `#${c.toLowerCase()}` : null;
};

async function setup() {
  fillIcons();
  bases = await loadBases();
  // Start from the link's look, if any, otherwise the first body.
  const start = bases.find((b) => b.id === params.get("base")) ?? bases[0];
  for (const part of [...LOOK, "shoes"]) colours[part] = hexParam(part) ?? start.colours[part];

  // A link with a kit of its own wears it as a team of yours (saved only if you change it).
  const teamName = (params.get("teamName") ?? "").toUpperCase().replace(/[^A-Z0-9 ]/g, "").slice(0, 10);
  const [jersey, trim] = [hexParam("jersey"), hexParam("team")];
  let startKit = "home";
  // Their own player on a community team: that team, in whichever kit they wear.
  const joined = ownPlayer?.colours?.teamId ? community.find((t) => t.key === ownPlayer.colours.teamId) : null;
  if (joined) {
    team = joined;
    if (jersey && jersey !== joined.home.jersey && jersey === joined.away.jersey) startKit = "away";
  } else if (jersey && trim) {
    // the team it's from, in either of its kits; else a team of yours in that kit
    const worn = { jersey, shorts: hexParam("shorts") ?? trim, trim };
    const same = (k) => KIT_PARTS.every((p) => k[p] === worn[p]);
    const known = [...mine, ...TEAMS].find((t) => t.name === (teamName || DEFAULT_TEAM) && (same(t.home) || same(t.away)));
    linkTeam = known ? null : { id: `mine${Date.now()}`, name: teamName || DEFAULT_TEAM, home: worn, away: { jersey: "#f2f2ef", shorts: trim, trim } };
    team = known ?? linkTeam;
    if (known && !same(known.home)) startKit = "away";
  } else {
    // A new player starts in the team the device chose in the game (players/community.js myTeam), else
    // in no team, to pick.
    const chosen = !teamName ? myTeam() : null;
    const theirs = chosen && (chosen.key ? community.find((t) => t.key === chosen.key && t.member !== false) : TEAMS.find((t) => t.name === chosen.name));
    team = theirs ?? [...mine, ...TEAMS].find((t) => t.name === teamName) ?? noTeamOr();
  }
  // Their own player wearing a team kept only on this device (made before community teams): it's a draft,
  // made into a real team by itself (makeDrafts). If the kit differs from the draft's, it's still that team.
  if (ownPlayer && linkTeam && !isOfficialTeam(linkTeam.name)) {
    const same = mine.find((t) => t.name === linkTeam.name);
    if (same) team = same;
    else saveMyTeams((mine = [...mine, linkTeam]));
    linkTeam = null;
  }
  // A player saved in KINGS only because it was where every player started picks a team now.
  if (ownPlayer && !teamPicked(ownPlayer) && team !== linkTeam && !mine.includes(team)) {
    team = NO_TEAM;
    startKit = "home";
  }
  if (/^\d{1,2}$/.test(params.get("number") ?? "")) numberInput.value = colours.number = params.get("number");
  if (params.get("name")) nameInput.value = params.get("name").slice(0, 12);

  setupWall();
  setupSize();
  setupTeams();
  setupBalls();
  setupTurning();
  paintLook();
  mark(shoesRow, colours.shoes);
  showTab(params.get("tab") === "team" ? "team" : "character"); // &tab=team: from the game's Team button
  await chooseBase(start);
  wearTeam(team, startKit);
  if (ownPlayer) {
    document.querySelector(".builder-top h1").textContent = "Edit your player";
    document.title = "Edit your player | Orson Brooker";
    $("sent-note").hidden = !ownPlayer.sent;
  }
  requestAnimationFrame(draw);
  loadCards();
  loadCommunity();
}

setup().catch(() => {
  say(message, "The builder couldn't load. Try refreshing the page.", { error: true });
});
