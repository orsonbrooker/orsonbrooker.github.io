// Orson's shootaround: an isometric basketball game (time attack, sudden death, around the world, HORSE,
// free play).
// This file starts it up and wires the pieces together:
//   engine/   the court and its projection, ball physics, the frame loop, input, drawing helpers
//   play/     the game in progress: the shared state, players, shooting and the update, reactions, drawing the court
//   modes/    one file per way to play, all with the same shape (modes/index.js)
//   content/  tables: the courts, player attributes, fire and ball looks, the around-the-world spots, the announcer's bigger calls
//   screens/  the title, choosing a game and a player, help, the leaderboard, game over
// Scoring rules shared with the server are in shared/rules.js.

import { clipFiles, loadSoundClips, loadVoiceClips, sound } from "./audio.js";
import { isThreePointSpot, project, RIM } from "./engine/court.js";
import { makeBallSprites, warmRollFrames } from "./engine/draw.js";
import { listenForInput } from "./engine/input.js";
import { startLoop } from "./engine/loop.js";
import { load } from "./engine/storage.js";
import { SUDDEN_DEATH } from "./modes/index.js";
import { controlsShown, setUpTouchControls } from "./play/controls.js";
import { COURTS, court, useCourt } from "./play/court.js";
import { openBox, waiting } from "./play/fold.js";
import { characters, dressInTeam, faceHoop, loadImage, loadingProgress, loadRoster, playerFiles, reloadMyPlayers, sheet } from "./play/players.js";
import { showLoading } from "./ui/loading-bar.js";
import { celebrateBuzzerBeater, pixelFx, timingWindow, zoneCenter } from "./play/react.js";
import { bestShot, checkReplays, endReplay, startReplay } from "./play/replay.js";
import { canDunk, checkDecided, shoot, startDunk, startGame, step, stepBall } from "./play/round.js";
import { art, render, resize, updateHud } from "./play/scene.js";
import { DEBUG, PHASES, canShoot, mode, player, setAnim, setSeed, state, steer } from "./play/state.js";
import { $, page, screens, setUpSoundButtons, stage, tapToPlay } from "./screens/base.js";
import { changeMyTeam, changePlayer, changeTeamFromModes, openModes, openSelect, pickMode, refreshPicker, selectBack, selectCharacter, showTitle, startTeam } from "./screens/menus.js";
import { checkTeams, makeDraftsLater } from "./screens/team.js";
import { setGameVersion } from "./screens/over.js";
import { closeBoard, closeHelp, openBoard, toggleBoard, toggleHelp, wireBoardTabs } from "./screens/panels.js";
import { closeMenu, wireMenu } from "./screens/menu.js";
import { openPause, pauseOpen, resumeGame, wirePause } from "./screens/pause.js";
import { closeShop, wireShop } from "./screens/shop.js";
import { ballLook, onProgress, onSave, progress, refreshProgress } from "./progress.js";
import { ballStyle } from "./shared/shop.js";
import { keepForLater } from "./offline.js";
import { confirmDialog } from "./ui/confirm.js";
import { fillIcons } from "./ui/icons.js";

// The version sent with scores: this file's own ?v= stamp (vite.config.js fills it in when built).
setGameVersion(new URL(import.meta.url).searchParams.get("v"));

setUpSoundButtons();

// ---------- The button ----------

function press() {
  if (state.pressed) return;
  state.pressed = true;
  sound.unlock();

  if (!screens.help.hidden || !screens.shop.hidden || !screens.menu.hidden || pauseOpen()) return;
  // A tap during a replay skips it.
  if (state.phase === "replay") return endReplay();
  // Tapping to start: choose a game, then a player, then play.
  if (state.phase === "title") openModes();
  else if (state.phase === "over") {
    if (performance.now() - state.overAt < 900) return;
    startGame();
  }
  // the court still shut in its box: this is START (play/fold.js)
  if (state.phase === "playing" && waiting()) return openBox();
  if (!canShoot() || player.moving) return;

  if (player.anim === "idle") {
    setAnim("turn");
    sound.squeak();
  } else if (player.anim === "start" || player.anim === "dribble" || player.anim === "run") {
    // Free play, close to the hoop (or running at it): a dunk instead of a shot.
    if (canDunk()) return startDunk();
    // Free play: if he's on the move, he stops where he is and squares up to the hoop to shoot.
    player.steered = false;
    faceHoop();
    setAnim("gather");
  }
}

function release() {
  if (!state.pressed) return;
  state.pressed = false;
  if (player.dunk) return; // a dunk goes up on its own
  if (state.phase === "replay") return; // the replay moves the player itself
  if (player.anim === "gather") shoot(-2.5);
  else if (player.anim === "jump") shoot((player.t - zoneCenter()) / timingWindow());
}

// ---------- Free play ----------

// Touch screens get a joystick and a shoot button in free play.
const resetTouchControls = setUpTouchControls({
  stage,
  press,
  release,
  setInput: (how) => {
    state.input = how;
  },
});

// Free play only ends when they quit from the pause menu (the pause button, or Escape): let go of the
// joystick and put the player back on his feet.
function leaveFreePlay() {
  if (!mode().freeMove) return;
  resetTouchControls();
  state.pressed = false; // let go without shooting
  for (const b of state.balls) b.trail?.stop();
  player.steered = false;
  player.dunk = null;
  player.lift = 0;
  faceHoop();
  setAnim("idle");
}

// ---------- Buttons on the screens ----------

// Taps on the screens' panels and buttons are theirs, not a shot. (The title screen lets taps through.)
for (const el of Object.values(screens).filter((el) => el !== screens.title))
  el.addEventListener("pointerdown", (e) => e.stopPropagation());
$("mode-back").addEventListener("click", showTitle);
$("change-mode").addEventListener("click", openModes);
for (const card of screens.modes.querySelectorAll("[data-mode]")) card.addEventListener("click", () => pickMode(card.dataset.mode));
$("mode-player").addEventListener("click", changePlayer);
$("mode-team").addEventListener("click", changeTeamFromModes);
$("select-back").addEventListener("click", selectBack);
$("my-team").addEventListener("click", changeMyTeam);
$("again").addEventListener("click", () => {
  if (performance.now() - state.overAt > 900) startGame();
});
$("change-player").addEventListener("click", () => openSelect());
$("replay").addEventListener("click", startReplay);
$("team-go").addEventListener("click", startTeam);
$("turn-quit").addEventListener("click", async () => {
  if (await confirmDialog("Quit this game?", { yes: "Quit", no: "Keep playing", detail: "Nobody wins this one." })) showTitle();
});
$("got-idea").addEventListener("click", () => window.dispatchEvent(new CustomEvent("feedback:open", { detail: { app: "basketball" } })));
$("help-button").addEventListener("click", toggleHelp);
$("help-close").addEventListener("click", closeHelp);
$("help-back").addEventListener("click", closeHelp);
$("over-close").addEventListener("click", showTitle);
$("board-button").addEventListener("click", toggleBoard);
$("board-back").addEventListener("click", closeBoard);
wireBoardTabs();
wireShop();
wireMenu();
wirePause({ onQuit: leaveFreePlay });
document.addEventListener("visibilitychange", () => {
  if (document.hidden && state.phase === "playing") state.hiddenTab = true;
});
fillIcons(page);

// The whole screen takes presses, not just the court: on a phone there's room around the court
// for a thumb to hold down without covering the player.
listenForInput({
  pad: page,
  stage,
  press,
  release,
  setInput: (how) => {
    state.input = how;
  },
  // Free play on a touch screen: once the court is open, only the joystick and the shoot button play.
  padOff: (e) => e.pointerType !== "mouse" && controlsShown() && !waiting(),
  // Escape does what the button at the top left of the screen does: back, or close.
  escape() {
    if (!screens.help.hidden) closeHelp();
    else if (!screens.menu.hidden) closeMenu();
    else if (pauseOpen()) resumeGame();
    else if (state.phase === "playing") openPause();
    else if (!screens.shop.hidden) closeShop();
    else if (!screens.board.hidden) closeBoard();
    else if (state.phase === "replay") endReplay();
    else if (state.phase === "select") selectBack();
    else if (state.phase === "modes" || (state.phase === "over" && performance.now() - state.overAt > 900)) showTitle();
  },
  // Free play: the arrow keys and WASD steer him.
  steer(x, y) {
    steer.keys = { x, y };
    return state.phase === "playing" && !!mode().freeMove;
  },
});

// ---------- Boot ----------


// Their ball's look. In test mode (?debug, where scores can't be sent) &ball=snowball tries a ball style on
// (shared/shop.js), as &gear= tries gear; anywhere else it would be a ball for free.
function theirBall() {
  const test = DEBUG && new URLSearchParams(location.search).get("ball");
  if (test && ballStyle(test)) progress.ball = test;
  return ballLook();
}
async function boot() {
  loadVoiceClips();
  loadSoundClips();
  // The title shows as soon as the court is in; their player keeps loading behind it (a big sheet takes a
  // while on a slow phone), and choosing a player waits for it.
  let playerReady;
  try {
    await loadRoster();
    playerReady = selectCharacter(characters.selected);
    playerReady.then(() => performance.mark("player-ready")).catch((err) => console.error(err)); // (timed by verify perf)
    // a loading bar under the title while their player comes in
    showLoading(tapToPlay.parentElement, loadingProgress(characters.selected), playerReady, "Loading your player");
    await Promise.all([
      // the default court (its measurements, physics and art); in ?debug, &court=<id> tries another (content/courts.js)
      useCourt((DEBUG && COURTS[new URLSearchParams(location.search).get("court")]?.id) || undefined),
      document.fonts?.load('48px "Press Start 2P"').catch(() => {}),
    ]);
    art.ballSprites = makeBallSprites(theirBall()); // their ball style from the shop
    warmRollFrames(art.ballSprites); // its frames for every way it can fly, before a game needs them
  } catch (err) {
    tapToPlay.textContent = "Oops! The game could not load. Try refreshing the page.";
    tapToPlay.closest(".title-screen")?.classList.add("off-wall"); // shown as it is, not on the gym's wall
    console.error(err);
    return;
  }
  if (DEBUG) {
    const pickSpot = () => mode().pickSpot();
    window.game = { state, PHASES, player, shoot, stepBall, checkDecided, pickSpot, isThreePointSpot, project, get RIM() { return RIM; }, sound, selectCharacter, pixelFx, celebrateBuzzerBeater, SUDDEN_DEATH, setSeed, setCourt: useCourt, courts: COURTS, get court() { return court; }, bestShot, checkReplays, zoneCenter, playerReady };
  }
  resize();
  new ResizeObserver(resize).observe(stage);
  state.mode = load("orson-hoops-mode", "timed");
  // A new ball style (bought here or on another device) shows from the next shot.
  onProgress(() => warmRollFrames((art.ballSprites = makeBallSprites(theirBall()))));
  // Players made on their other devices (saved progress) join the picker.
  onSave(() => reloadMyPlayers().then(refreshPicker));
  onSave(() => dressInTeam()); // the team chosen on another device (screens/team.js)
  refreshProgress();
  showTitle();
  // A community team they were on may have gone, and teams kept only on this device become real teams
  // (in the background, after a robot check: screens/team.js).
  checkTeams()
    .then(refreshPicker)
    .then(makeDraftsLater)
    .then((made) => made && refreshPicker());
  if (location.hash === "#leaderboard") openBoard("week");
  if (location.hash === "#modes") {
    openModes(); // back from the builder's Team tab (screens/team.js editTeam)
    history.replaceState(null, "", location.pathname + location.search);
  }
  updateHud();
  startLoop((dt) => {
    if (!sheet.sprites) return; // their player is still loading (the title is up)
    if (!state.paused) step(dt);
    render();
  });
  // Once the title is up: every player's sheets and the announcer's clips, kept to play offline.
  setTimeout(() => playerFiles().then((files) => keepForLater([...files, ...clipFiles()])), 3000);
}

boot();
