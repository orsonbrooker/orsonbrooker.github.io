// Snow coming off a flying snowball (the Snowball ball style; play/replay.js ballTrail): flakes are dropped where the
// ball has been, drift and fall, and a puff is knocked off when it hits something (its heading turns sharply).
// The ball's position comes in as o.wx, o.wy (effect pixels), updated every frame, like effects/ball-fire.js.
import { hex } from "../vendor/pixelfx/src/core/index.js";

export const meta = {
  name: "Ball snow",
  size: [380, 380],
  origin: [190, 190],
  duration: 1e6,
  loop: true,
  options: { radius: 5, wx: 0, wy: 0 },
};

const WHITE = hex("#ffffff"), PALE = hex("#dbe7f6"), BLUE = hex("#a9c0df");
const MOST = 90; // flakes at once

export function create(o) {
  const R0 = o.radius, flakes = [];
  let lx = o.wx, ly = o.wy, pvx = 0, pvy = 0, acc = 0, since = 0;
  const rand = (a, b) => a + Math.random() * (b - a);
  const flake = (x, y, vx, vy) => {
    if (flakes.length < MOST) flakes.push({ x, y, vx, vy, age: 0, life: rand(0.45, 1), big: Math.random() < 0.4, ph: rand(0, 6.3) });
  };

  return {
    update(dt) {
      // (steps come finer than the ball's moves: its speed is worked out move to move)
      since += dt;
      const mx = o.wx - lx, my = o.wy - ly, moved = Math.hypot(mx, my);
      if (moved > 0.01) {
        const vx = mx / since, vy = my / since;
        // shed along the stretch just travelled
        for (acc += moved * 0.8; acc > 1; acc--) {
          const u = Math.random();
          flake(lx + mx * u + rand(-1, 1) * R0, ly + my * u + rand(-1, 1) * R0, vx * 0.12 + rand(-10, 10), vy * 0.12 + rand(-12, 4));
        }
        // a knock (the rim, the board, the floor): a puff flies off the way it was going
        const was = Math.hypot(pvx, pvy), turn = Math.hypot(vx - pvx, vy - pvy);
        if (was > 40 && turn > was * 0.8 && turn > 60) for (let i = 0; i < 14; i++) flake(o.wx + rand(-R0, R0), o.wy + rand(-R0, R0), pvx * rand(0.05, 0.3) + rand(-30, 30), pvy * rand(0.05, 0.3) + rand(-35, 10));
        pvx = vx;
        pvy = vy;
        lx = o.wx;
        ly = o.wy;
        since = 0;
      }
      for (const f of flakes) {
        f.age += dt;
        f.vy += 45 * dt; // snow falls, slowly
        f.vx *= 1 - 2.5 * dt;
        f.x += (f.vx + Math.sin(f.age * 7 + f.ph) * 6) * dt;
        f.y += f.vy * dt;
      }
      for (let i = flakes.length - 1; i >= 0; i--) if (flakes[i].age > flakes[i].life) flakes.splice(i, 1);
    },
    draw(p) {
      const ox = o.wx, oy = o.wy;
      for (const f of flakes) {
        const k = 1 - f.age / f.life, x = f.x - ox, y = f.y - oy;
        const c = k > 0.5 ? WHITE : k > 0.25 ? PALE : BLUE;
        p.px(x, y, c);
        if (f.big && k > 0.35) p.px(x + 1, y, PALE), p.px(x, y + 1, PALE), p.px(x + 1, y + 1, BLUE);
      }
    },
  };
}
