// Plays one mode as a named player (the letting-go of play.mjs, always in the middle of the green) and prints the
// score and how many shots went in. To compare a new player with Orson: much worse usually means its release
// points are wrong. Needs only the site (scores are not sent).
//   node tools/dev/play_as.mjs "http://localhost:5175/games/shootaround/?debug" "baked kid" timed 70
import { launchChrome, openTab, wait } from "./cdp.mjs";
const [url, who, mode, secs] = [process.argv[2], process.argv[3], process.argv[4] ?? "timed", +(process.argv[5] ?? 70)];
const chrome = await launchChrome();
const tab = await openTab(chrome.port, url);
await wait(5000);
console.log(await tab.run(`
  const w = (ms) => new Promise(r => setTimeout(r, ms));
  window.game.setSeed?.(7);
  document.getElementById("stage").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true }));
  window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true }));
  await w(600);
  document.querySelector('[data-mode="${mode}"]').click(); await w(500);
  [...document.querySelectorAll("#char-pick .card")].find(c => /${who}/i.test(c.textContent))?.click(); await w(600);
  document.querySelector(".team-dialog .team-choice")?.click(); await w(2500);
  const key = (type) => window.dispatchEvent(new KeyboardEvent(type, { key: " ", code: "Space", bubbles: true }));
  let down = 0; window.__n = 0;
  window.__auto = setInterval(() => {
    const g = window.game, s = g.state, p = g.player;
    if (s.phase !== "playing") { if (s.pressed) key("keyup"); return; }
    if (!s.pressed) {
      if (!p.moving && !p.activeBall && s.balls.every((b) => b.decided) && ["idle", "dribble", "ready"].includes(p.anim)) { key("keydown"); down = performance.now(); }
    } else {
      const green = g.zoneCenter ? g.zoneCenter() : 0.29;
      if ((p.anim === "jump" && p.t >= green) || performance.now() - down > 3000) { if (p.anim === "jump") window.__n++; key("keyup"); }
    }
  }, 8);
  return window.game.player.anim + " " + Object.keys(window.game.state).join(",");
`));
await wait(secs * 1000);
console.log(who, mode, await tab.run(`const s = window.game.state; const log = s.shots ?? s.shotLog ?? s.log ?? []; return JSON.stringify({ phase: s.phase, score: s.score, released: window.__n, logged: log.length, made: log.filter?.((x) => (Array.isArray(x) ? x[2] : x.made)).length })`));
console.log("problems:", JSON.stringify((tab.problems ?? []).filter((p) => !/8787/.test(p.text ?? "")).slice(0, 5)));
chrome.kill?.(); process.exit(0);
