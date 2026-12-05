// Snow falling on the street round the gym (Christmas: the `christmas` feature flag, play/christmas.js). Chunky
// pixels on the court's own grid: a small canvas, one pixel for each art pixel of the screen, stretched over it
// with sharp edges and put behind the court, so snow only ever shows outside the walls and never over the floor,
// a ball, the rim or the timing bar. It isn't one of fx.js's effects: those are drawn inside the court's square.
//
// Cheap on purpose: a couple of hundred small flakes at most moved about 15 times a second. With reduced motion the flakes
// are drawn once and stay still.

const CALM = matchMedia("(prefers-reduced-motion: reduce)");
const STEP = 1 / 15; // seconds between moves
const PER = 1 / 260; // flakes for each snow pixel of screen
const MOST = 220;
const COLOURS = ["#f9f5f0", "#f9f5f0", "#cfe8f5", "#afd1e0"]; // the court's whites and pale blues (docs/art/isometric.md)

/**
 * @param {HTMLCanvasElement} canvas the snow's own canvas (fixed to the screen, behind the court)
 * @param {() => { left: number, top: number, cell: number } | null} grid where the court's art pixels are on screen
 *   now: one's size in CSS pixels and the court's corner. null: nothing to snow on (no street showing).
 */
export function startSnow(canvas, grid) {
  const g = canvas.getContext("2d");
  let flakes = [];
  let cols = 0, rows = 0, shown = false, last = 0, due = 0, ticks = 0, still = false;

  function layout() {
    const at = grid();
    if (!at || !(at.cell > 0.3)) {
      if (shown) g.clearRect(0, 0, cols, rows);
      shown = false;
      return;
    }
    // (a phone's art pixels are under one CSS pixel: there each snow pixel is two art pixels, still on the grid)
    const cell = at.cell < 1.3 ? at.cell * 2 : at.cell;
    // on the court's grid: a whole number of art pixels left of and above its corner
    const left = at.left - Math.ceil(at.left / cell) * cell, top = at.top - Math.ceil(at.top / cell) * cell;
    const c = Math.ceil((innerWidth - left) / cell), r = Math.ceil((innerHeight - top) / cell);
    if (c !== cols || r !== rows) {
      cols = canvas.width = c;
      rows = canvas.height = r;
      const n = Math.min(MOST, Math.round(c * r * PER));
      flakes = Array.from({ length: n }, () => flake(Math.random() * rows));
      still = false;
    }
    Object.assign(canvas.style, { left: `${left}px`, top: `${top}px`, width: `${c * cell}px`, height: `${r * cell}px` });
    shown = true;
  }

  const flake = (y) => ({
    x: Math.random() * cols,
    y,
    fall: 7 + Math.random() * 9, // art pixels a second
    sway: 1 + Math.random() * 2.5,
    beat: Math.random() * 6.3,
    big: Math.random() < 0.45,
    colour: COLOURS[(Math.random() * COLOURS.length) | 0],
  });

  function draw(t) {
    g.clearRect(0, 0, cols, rows);
    for (const f of flakes) {
      g.fillStyle = f.colour;
      const x = Math.round(f.x + Math.sin(t * 0.9 + f.beat) * f.sway), y = Math.round(f.y);
      g.fillRect(x, y, 1, 1);
      if (f.big) g.fillRect(x + 1, y, 1, 1), g.fillRect(x, y + 1, 1, 1), g.fillRect(x + 1, y + 1, 1, 1);
    }
  }

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    due += dt;
    if (due < STEP) return;
    if (ticks++ % 8 === 0) layout(); // (the court moves and grows: a turned phone, the zoom as its box opens)
    if (!shown) return void (due = 0);
    if (CALM.matches) {
      if (!still) draw(0); // once, where they are
      still = true;
      due = 0;
      return;
    }
    still = false;
    for (const f of flakes) {
      f.y += f.fall * due;
      if (f.y > rows + 2) Object.assign(f, flake(-2));
    }
    due = 0;
    draw(now / 1000);
  }
  requestAnimationFrame(frame);
}
