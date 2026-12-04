// Christmas on the court (the `christmas` feature flag; loaded by play/scene.js only while it's on): the court's
// decorations, one picture over its art and under the game's canvas (content/courts.js `christmas`, drawn by
// tools/pixelart/christmas_gym.py), lights on the outside of its shut box (`christmasBox`, laid on by
// play/fold.js), and snow on the street behind it (effects/snow.js). Both sit under the
// players and the ball, so neither can hide a shot. Switch the flag off and none of this loads.

import { COURT_PX, court } from "../engine/court.js";
import { startSnow } from "../effects/snow.js";
import { loadImage } from "../engine/download.js";
import { boxShowing, dressBox } from "../play/fold.js";

const ART_PX = 5; // court pixels to an art pixel

/**
 * @param {HTMLImageElement} courtImg the court's picture @param {HTMLCanvasElement} streetCanvas the street's canvas
 * @param {HTMLCanvasElement} canvas the game's
 * @returns {() => void} call each frame: shows the decorations of the court being played (none if it has none)
 */
export function dressCourt(courtImg, streetCanvas, canvas) {
  const over = Object.assign(document.createElement("img"), { className: "court", alt: "" });
  over.hidden = true;
  courtImg.after(over);
  const snow = Object.assign(document.createElement("canvas"), { className: "box-layer snow-layer" });
  snow.setAttribute("aria-hidden", "true");
  streetCanvas.after(snow);
  startSnow(snow, () => {
    if (!boxShowing()) return null; // no street to snow on
    const rect = canvas.getBoundingClientRect();
    return { left: rect.left, top: rect.top, cell: (rect.width / COURT_PX) * ART_PX };
  });
  // lights along the top of the shut gym's outside walls (the title and the menus)
  const walls = court.christmasBox;
  if (walls) Promise.all([loadImage(walls.outLeft), loadImage(walls.outRight)]).then(([outLeft, outRight]) => dressBox({ outLeft, outRight })).catch(() => {});
  return () => {
    const src = court.christmas ?? "";
    if (over.getAttribute("src") !== src && src) over.src = src;
    over.hidden = !src;
  };
}
