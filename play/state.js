// The game in progress: the one shared `state` object, the player, the feel of the shot, which mode
// is being played, and the seeded randomness for where he shoots from and how each shot wobbles.
// Everything else in play/, modes/ and screens/ reads and changes these.

import { opening } from "../play/fold.js";
import { NEUTRAL } from "../content/attributes.js";
import { DEFAULT_SPOT } from "../engine/court.js";
import { load } from "../engine/storage.js";
import { randomSeed, seededStreams } from "../rng.js";
import { GAME_SECONDS } from "../shared/rules.js";

export const DEBUG = new URLSearchParams(location.search).has("debug");

export const LAUNCH_ANGLE = (52 * Math.PI) / 180;
// Jump timing (seconds since leaving the ground). Releasing at the apex is a perfect shot.
export const JUMP_FRAME_TIME = 0.085;
// Jogging between spots (for players drawn jogging): metres a second, and the longest a move takes,
// so a long run across the court doesn't slow the game down much more than appearing there did.
export const JOG_SPEED = 4.5;
export const JOG_MAX_TIME = 0.9;
export const JUMP_APEX = 0.29;
export const TIMING_WINDOW = 0.13;
export const ANIM_FPS = { idle: 3, turn: 20, dribble: 14, gather: 24, release: 16, recover: 12, start: 12, dunk: 24, hang: 10, land: 16 };

// ---------- Phases ----------
// Where the game is, and where it can go from each phase (docs/architecture.md, "The game's screens", draws
// it). Change it only with setPhase(). The title is always allowed (Home, Quit, Escape). Pausing isn't a
// phase: it's `state.paused`, during "playing".
//   loading   the art and sounds are loading
//   title     tap to play
//   modes     choose a game
//   select    choose a player (or HORSE's players)
//   playing   a game: the only phase a shot can be taken in (canShoot)
//   turn      HORSE, between shots: pass the device
//   ending    time's up, or the game is decided: balls already in the air still count, no new shots
//   over      the game-over screen
//   replay    its best shot again, then back to "over"
export const PHASES = {
  loading: ["title"],
  title: ["modes"],
  modes: ["select", "modes", "playing"],
  select: ["playing", "turn", "modes", "select"],
  playing: ["ending", "turn", "playing"],
  turn: ["playing", "turn", "ending"],
  ending: ["over"],
  over: ["playing", "replay", "modes", "select"],
  replay: ["over"],
};

export function setPhase(next) {
  const from = state.phase;
  // A move the table doesn't list is a bug: say so in test mode, but never stop a game over it.
  if (next !== "title" && !PHASES[from]?.includes(next)) (DEBUG ? console.error : console.warn)(`Phase ${from} -> ${next} isn't in PHASES (play/state.js)`);
  state.phase = next;
}

/** A shot can only be taken while a game is being played (not paused, not once time's up). */
export const canShoot = () => state.phase === "playing" && !state.paused && !opening(); // not while the court's box opens (play/fold.js)

export const state = {
  phase: "loading", // see PHASES; change it with setPhase() (free play never ends)
  score: 0,
  mode: "timed",
  best: 0,
  timeLeft: GAME_SECONDS,
  elapsed: 0, // seconds since the start (sudden death has no clock to count down)
  aroundAt: 0, // around the world: the spot they're on (0 to 6)
  aroundTime: 0, // around the world: the time it took, once it's done
  stats: null, // what happened in this game, for the daily challenge (newStats)
  dailyDone: false, // finished the daily challenge in this game
  overAt: 0,
  balls: [],
  popups: [],
  shake: 0,
  shoeFire: null,
  confetti: [],
  flash: 0,
  timeScale: 1,
  endAt: 0,
  buzzerBeater: false,
  banner: null,
  streak: 0, // makes in a row
  coldStreak: 0, // misses in a row
  pressed: false,
  // For the leaderboard: each shot as [seconds in, 3-pointer, made, release timing], the game's
  // start token from the server, how it was played, and whether the tab was hidden mid-game.
  shotLog: [],
  replayShots: [], // each shot's release, to fly it again in an instant replay (play/replay.js); never sent
  gameToken: null,
  rngSeed: null, // what this game's random spots and aim came from (its start token, if it had one by then)
  input: "touch",
  hiddenTab: false,
  paused: false, // the game is stopped while the Paused screen shows (screens/pause.js)
};

export const player = {
  u: DEFAULT_SPOT.u,
  v: DEFAULT_SPOT.v,
  anim: "idle",
  t: 0, // time in current animation
  fade: 1,
  activeBall: null,
  moving: false,
  path: null, // jogging to the next spot: { from, to, t, dur }
  dir: "bl", // which way he faces the hoop from his spot (b, bl, l...), for sheets drawn that way
  steered: false, // free play: moving because they're steering him
  dunk: null, // free play: dunking (play/round.js startDunk: where from, where to, and whether his sheet has the move drawn)
  lift: 0, // metres off the floor, while dunking without the move drawn (a drawn dunk's leap is in its frames)
  attrs: NEUTRAL, // what this player is good at (content/attributes.js), set when they're chosen
  pronoun: "he", // "he", "she" or "" (not set): which of the announcer's lines suit them (phrases.js)
  airT: 0, // how long he'd been in the air when he let go (for drawing a higher jump)
};

// Free play: which way they're steering him on screen (x right, y down), from the arrow keys and
// WASD (engine/input.js) and the on-screen joystick (play/controls.js). steering() is the two
// together, no longer than 1 (full jog speed).
export const steer = { keys: { x: 0, y: 0 }, stick: { x: 0, y: 0 } };
export function steering() {
  const x = steer.keys.x + steer.stick.x;
  const y = steer.keys.y + steer.stick.y;
  const len = Math.hypot(x, y);
  return len > 1 ? { x: x / len, y: y / len } : { x, y };
}

export function setAnim(name) {
  player.anim = name;
  player.t = 0;
  player.lastDribbleFrame = -1;
}

export const made = () => state.shotLog.filter((s) => s[2]).length;

// The very first shot: what to do next, in a bubble over the player. Never shown again after that.
export const hints = { learned: load("orson-hoops-learned", false) };

// ---------- Modes ----------
// The ways to play, by id (modes/index.js fills this in; see there for what each one has).
// mode() is the one being played, from state.mode.
export const modes = {};
export const mode = () => modes[state.mode] ?? modes.timed;

// ---------- Gameplay randomness ----------
// Where he shoots from, how each shot wobbles and where a moving green zone goes come from streams
// seeded by the start token, so the same token and the same inputs give the same game. The token is fetched as the game starts, so the
// streams are made at the game's first draw (the first shot's release): from the token if it's here
// by then (it nearly always is), otherwise from a random seed for the whole game. Effects, sounds and
// which announcer line plays stay on Math.random.
const RNG_STREAMS = ["spots", "aim", "zone"]; // zone: where a moving green zone goes (play/zone.js)
let rng = null; // this game's streams, made at its first draw
let debugSeed = null; // ?debug: a seed to use instead of the token (window.game.setSeed)
export function random(stream) {
  if (!rng) {
    state.rngSeed = debugSeed ?? state.gameToken ?? randomSeed();
    rng = seededStreams(state.rngSeed, RNG_STREAMS);
  }
  return rng[stream]();
}
// A new game: its streams are made at its first draw.
export function resetRandom() {
  rng = null;
}
// ?debug (window.game.setSeed): seed with this instead of the token (null for the token again),
// from the next draw on.
export function setSeed(seed) {
  debugSeed = seed == null ? null : String(seed);
  rng = null;
}
