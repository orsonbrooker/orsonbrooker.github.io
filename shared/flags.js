// Feature flags: things that are built but not out yet, switched on by Luke on the admin page's Flags
// section. The list lives here, once: the game (flags.js) asks whether one is on, the Worker refuses
// what a hidden one would send (scores for a hidden mode, a hidden builder body), and the admin page
// lists them. The database only holds which are on (worker/src/flags.ts); anything not in it is off.
//
// To add one: an entry here, then `flagOn("key")` (flags.js) where the game shows it (and a Worker check if it sends
// anything). To retire one once it's out for good: take out the checks, then the entry.

/** @typedef {{ key: string, name: string, hides: string, modes?: string[], bodies?: string[] }} Flag */

/** @type {readonly Flag[]} */
export const FLAGS = Object.freeze([
  { key: "threepoint", name: "3-point contest", hides: "The 3-point contest: its card on Choose a game, its leaderboard tab and help.", modes: ["threes"] },
  { key: "gear", name: "Gear", hides: "Gear for kids baked from 3D (caps, a beanie, a headband, sunglasses, goggles, wristbands, a sleeve, long socks, high-tops) in the builder's Gear tab, and on them in the game. Needs the baked kids on too." },
  {
    key: "baked",
    name: "Baked kids",
    hides: "The kids baked from our own 3D model (tools/art3d/), in pixel art: Orson, and every body in the builder, who can then wear gear. Off, everyone keeps their drawn art.",
  },
  {
    key: "christmas",
    name: "Christmas",
    hides: "The gym's decorations, snow outside, and the limited-edition balls and Santa hat in the shop. Off, kids keep what they bought.",
  },
  { key: "freeplay", name: "Free play", hides: "Free play (move around and shoot from anywhere): its card on Choose a game.", modes: ["free"] },
]);

export const FLAG_KEYS = FLAGS.map((f) => f.key);

/** The flag that hides a game mode, or undefined if the mode is out for everyone. @param {string} mode */
export const flagForMode = (mode) => FLAGS.find((f) => f.modes?.includes(mode))?.key;

/** The flag that hides a builder body, or undefined if the body is out for everyone. @param {string} base */
export const flagForBody = (base) => FLAGS.find((f) => f.bodies?.includes(base))?.key;

/**
 * The flags a `?flags=` list leaves on. It changes only what it names: a key is switched on and `-key` off, over
 * what's on without it (`on`). `all` starts from every flag instead and `none` from nothing, so `none,gear` is
 * gear alone. Unknown keys are left out.
 * @param {string | null} param
 * @param {(key: string) => boolean} on
 * @returns {string[]}
 */
export function applyFlagList(param, on) {
  const asked = (param ?? "").split(",").map((s) => s.trim().toLowerCase());
  const has = (/** @type {string} */ word) => asked.includes(word);
  return FLAG_KEYS.filter((k) => !has(`-${k}`) && (has(k) || has("all") || (!has("none") && on(k))));
}
