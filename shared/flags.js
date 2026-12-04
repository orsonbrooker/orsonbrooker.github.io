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
    hides: "Christmas on the gym (lights, a wreath, tinsel, a tree, snow outside) and the limited-edition things in the shop (the Snowball and Candy cane balls, the Santa hat). Switch it off after Christmas: what kids bought stays theirs.",
  },
  { key: "freeplay", name: "Free play", hides: "Free play (move around and shoot from anywhere): its card on Choose a game.", modes: ["free"] },
]);

export const FLAG_KEYS = FLAGS.map((f) => f.key);

/** The flag that hides a game mode, or undefined if the mode is out for everyone. @param {string} mode */
export const flagForMode = (mode) => FLAGS.find((f) => f.modes?.includes(mode))?.key;

/** The flag that hides a builder body, or undefined if the body is out for everyone. @param {string} base */
export const flagForBody = (base) => FLAGS.find((f) => f.bodies?.includes(base))?.key;

/**
 * Which flags `?flags=` turns on: a comma list of keys, or "all". Unknown keys are left out.
 * @param {string | null} param
 * @returns {string[]}
 */
export function parseFlagList(param) {
  if (!param) return [];
  const asked = param.split(",").map((s) => s.trim().toLowerCase());
  return asked.includes("all") ? [...FLAG_KEYS] : FLAG_KEYS.filter((k) => asked.includes(k));
}
