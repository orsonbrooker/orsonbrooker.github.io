// Christmas on the court (the `christmas` feature flag; play/scene.js only calls this while it's on): the court's
// decorations, one picture over its art and under the game's canvas (content/courts.js `christmas`, drawn by
// tools/pixelart/christmas_gym.py), snow, twinkling lights, wreaths and a snowman on the outside of its shut box (laid on by
// play/fold.js), and snow on the street behind it (effects/snow.js). All of it sits under the players and the
// ball, so none of it can hide a shot. Switch the flag off and none of this runs.
//
// It imports nothing of the game's own: play/scene.js hands it what it needs, so the game's and the builder's
// bundles stay as they were.

import { startSnow } from "../effects/snow.js";

const ART_PX = 5; // court pixels to an art pixel

/**
 * @param {object} game
 * @param {HTMLImageElement} game.courtImg the court's picture
 * @param {HTMLCanvasElement} game.streetCanvas the street's canvas
 * @param {HTMLCanvasElement} game.canvas the game's
 * @param {() => any} game.court the court being played (content/courts.js)
 * @param {number} game.courtPx its art's size
 * @param {() => boolean} game.boxShowing whether its box (and so the street) shows
 * @param {(sets: object[] | null) => void} game.dressBox lays pictures on the box's outside walls
 * @param {(src: string) => Promise<HTMLImageElement>} game.loadImage
 * @returns {() => void} call each frame: shows the decorations of the court being played (none if it has none)
 */
export function dressCourt({ courtImg, streetCanvas, canvas, court, courtPx, boxShowing, dressBox, loadImage }) {
  const over = Object.assign(document.createElement("img"), { className: "court", alt: "" });
  over.hidden = true;
  courtImg.after(over);
  const snow = Object.assign(document.createElement("canvas"), { className: "box-layer snow-layer" });
  snow.setAttribute("aria-hidden", "true");
  streetCanvas.after(snow);
  startSnow(snow, () => {
    if (!boxShowing()) return null; // no street to snow on
    const rect = canvas.getBoundingClientRect();
    return { left: rect.left, top: rect.top, cell: (rect.width / courtPx) * ART_PX };
  });
  // what the shut gym's outside walls and roof wear (the title and the menus): two sets, swapped so the lights twinkle
  const base = court().christmas;
  if (base) Promise.all(["left", "right", "roof", "left-2", "right-2", "roof-2"].map((part) => loadImage(`${base}-out-${part}.webp`))).then((p) => dressBox([0, 3].map((i) => ({ outLeft: p[i], outRight: p[i + 1], lid: p[i + 2] })))).catch(() => {});
  // (called every frame: the picture's name is only worked out when the court changes)
  let shown = null;
  return () => {
    const now = court().christmas ?? "";
    if (now === shown) return;
    shown = now;
    if (now) over.src = `${now}.webp`;
    over.hidden = !now;
  };
}
