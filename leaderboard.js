// Shootaround's leaderboard: what a game's end shows, sending a score, and the top 10 for this
// week and all time.
//
// Each game asks the server for a signed start token when it begins. A score is sent with that
// token and the game's shot log, and the server checks they add up (see worker/src/index.ts,
// postScore). Odd-looking scores still show, flagged for Orson to check.

import { say } from "./ui/form.js";
import { icon } from "./ui/icons.js";
import { confirmDialog } from "./ui/confirm.js";
import { API, IN_APP, SITE } from "./api.js";
import { offline } from "./offline.js";
import { lowWins } from "./shared/rules.js";
import { keptTeams, refreshTeams, teamStanding } from "./players/community.js";

const NICKNAME = "orson-hoops-nickname";
const NICKNAME_AT = "orson-hoops-nickname-at"; // when it was typed: the latest wins across their devices
/** Where the nickname is kept: saved progress (progress.js) carries it to their other devices. */
export const NICKNAME_KEYS = { name: NICKNAME, at: NICKNAME_AT };
const MY_SCORES = "orson-hoops-my-scores";

const load = (key, fallback) => {
  try {
    const v = localStorage.getItem(key);
    return v === null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
};
const save = (key, value) => {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Private browsing: it just isn't remembered.
  }
};

// The same random id the ideas board uses, so each browser counts as one person.
export function deviceId() {
  try {
    let id = localStorage.getItem("orson-device");
    if (!id) {
      id = crypto.randomUUID().replace(/-/g, "");
      localStorage.setItem("orson-device", id);
    }
    return id;
  } catch {
    deviceId.fallback ??= crypto.randomUUID().replace(/-/g, "");
    return deviceId.fallback;
  }
}

// A start token for the game that's beginning, or null if the server can't be reached.
export async function startToken() {
  try {
    const res = await fetch(`${API}/games`, { method: "POST" });
    return res.ok ? (await res.json()).token : null;
  } catch {
    return null;
  }
}

const NEEDS_INTERNET = "Scores need the internet.";
const UNREACHABLE = "The leaderboard can't be reached right now.";
const unreachable = (err) => (offline(err) ? NEEDS_INTERNET : UNREACHABLE);

let config;
let turnstileLoading;
/** The robot check's script and site key, loaded once (and tried again after a failure): { turnstile, sitekey }. */
export function loadTurnstile() {
  if (!config) {
    config = fetch(`${API}/config`).then((r) => (r.ok ? r.json() : Promise.reject(new Error("offline"))));
    config.catch(() => (config = undefined));
  }
  if (!turnstileLoading && IN_APP) turnstileLoading = Promise.resolve(appCheck);
  if (!turnstileLoading) {
    turnstileLoading = new Promise((resolve, reject) => {
      const s = Object.assign(document.createElement("script"), { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", async: true });
      s.onload = () => resolve(window.turnstile);
      s.onerror = () => (s.remove(), reject(new Error("offline")));
      document.head.append(s);
    });
    turnstileLoading.catch(() => (turnstileLoading = undefined));
  }
  return Promise.all([config, turnstileLoading]).then(([cfg, turnstile]) => ({ turnstile, sitekey: cfg.turnstileSiteKey }));
}
// In the iOS app the check can't run on the game's own page (it comes from inside the app, which the check
// doesn't take as this site), so it runs on a page of the live site in a frame (robot-check/), which tells
// the game what happened. This stands in for the check's own script: the same render, reset and remove.
const frames = new Map(); // a frame, or the element it was put in -> { frame, heard }
const appCheck = {
  render(into, opts) {
    const q = new URLSearchParams({ theme: opts.theme ?? "auto", appearance: opts.appearance ?? "always" });
    const frame = Object.assign(document.createElement("iframe"), { src: `${SITE}/robot-check/?${q}`, title: "Robot check", width: 300, height: 65 });
    frame.style.border = "0";
    const calls = { passed: "callback", expired: "expired-callback", error: "error-callback", timeout: "timeout-callback", interactive: "before-interactive-callback" };
    const heard = (e) => {
      if (e.origin !== SITE || e.source !== frame.contentWindow) return;
      opts[calls[e.data?.robotCheck]]?.(e.data.token);
    };
    addEventListener("message", heard);
    into.append(frame);
    frames.set(frame, { frame, heard }).set(into, { frame, heard });
    return frame;
  },
  reset(at) {
    frames.get(at)?.frame.contentWindow?.postMessage({ robotCheck: "reset" }, SITE);
  },
  remove(at) {
    const found = frames.get(at);
    if (!found) return;
    removeEventListener("message", found.heard);
    for (const [key, value] of frames) if (value === found) frames.delete(key);
    found.frame.remove();
  },
};

function robotCheck(into) {
  return loadTurnstile().then(
    ({ turnstile, sitekey }) =>
      new Promise((resolve) => {
        turnstile.render(into, {
          sitekey,
          callback: resolve,
          "expired-callback": () => turnstile.reset(into),
        });
      }),
  );
}

// Every game played on this device, so they can see their own scores. Kept in this browser only.
const MY_GAMES = "orson-hoops-my-games";
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const WEEKDAY = new Intl.DateTimeFormat(undefined, { weekday: "long" });
function when(at) {
  const day = (t) => new Date(t).toDateString();
  if (day(at) === day(Date.now())) return "Today";
  if (day(at) === day(Date.now() - 864e5)) return "Yesterday";
  return WEEKDAY.format(at);
}

const el = (tag, props = {}) => Object.assign(document.createElement(tag), props);

// Around the world is timed: its score is the time in tenths of a second, and lower is better.
// (lowWins, from shared/rules.js, says Around the World ranks the fastest first.)
const scoreText = (mode, score) => (lowWins(mode) ? `${(score / 10).toFixed(1)}s` : String(score));
const scoresWord = (mode) => (lowWins(mode) ? "times" : "scores");

// What the game-over screen shows under the score, in `box`:
//   a new best this week: the board around where it would land (two above, two below), with
//   their nickname (a box to type it the first time) and a button to put it on
//   otherwise: their own top scores this week, from this device
// round: { score, look: {player, base, colours}, playerName, ownPlayer, canSend, payload(), faceFor }
// payload() is the game to send (with its start token), asked for only when they press the button.
// The nickname starts as their own player's name if they made the player, otherwise the nickname
// they typed last time, otherwise the name of who they played as (say "Orson").
export function showRoundResult(box, round) {
  const { score, look, playerName, ownPlayer, faceFor } = round;
  const mode = round.mode ?? "timed"; // each mode has its own board
  const at = Date.now();
  const game = { score, at, mode, ...look };
  const games = [game, ...load(MY_GAMES, [])].slice(0, 300);
  save(MY_GAMES, games);
  box.hidden = false;
  const typedBefore = load(NICKNAME, "");
  let nickname = (ownPlayer ? playerName : typedBefore || playerName).slice(0, 12);
  let editing = !ownPlayer && !typedBefore; // the first time, the name is a box to type in

  const preview = (name) =>
    fetch(`${API}/scores/preview`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ nickname: name, score, mode, player: look.player, device: deviceId() }),
    }).then(async (res) => {
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw Object.assign(new Error(out.error), { checked: res.status === 400 });
      return out;
    });

  // Not a best (or nothing to send): their own top five this week as this player, with this game
  // marked. Games played here, plus ones the board has from this device (some from before games
  // were kept here). A game in both is counted once.
  const showMine = (note, sent = []) => {
    const fromBoard = sent.map((s) => ({ ...look, id: s.id, score: s.score, at: Date.parse(s.created_at.replace(" ", "T") + "Z") }));
    const ids = new Set(fromBoard.map((g) => g.id));
    const week = [...games.filter((g) => !ids.has(g.id)), ...fromBoard]
      .filter((g) => g.player === look.player && (g.mode ?? "timed") === mode && g.at > at - WEEK_MS)
      .sort((a, b) => (lowWins(mode) ? a.score - b.score : b.score - a.score) || a.at - b.at);
    const place = week.findIndex((g) => g.at === at);
    const rows = place < 5 ? week.slice(0, 5) : [...week.slice(0, 4), week[place]];
    const list = el("ol", { className: "board-list lb-mine" });
    for (const g of rows) {
      const li = el("li");
      if (g.at === at) li.className = "you";
      const rank = week.indexOf(g) + 1;
      li.append(...rowParts({ ...g, nickname: g.at === at ? "This game" : when(g.at) }, rank, faceFor, mode));
      list.append(li);
    }
    box.replaceChildren(el("h3", { textContent: `Your top ${scoresWord(mode)} this week` }), ...(note ? [el("p", { className: "lb-where lb-kept", textContent: note })] : []), list);
  };

  if (!round.canSend) return showMine();
  if (!navigator.onLine) return showMine(NEEDS_INTERNET); // played offline: kept here, nothing to send
  box.replaceChildren(el("p", { className: "fb-hint", textContent: "Checking the leaderboard…" }));
  preview(nickname)
    .then((out) => (out.kept ? showMine(`Your best this week is ${scoreText(mode, out.best)}, so that stays on the leaderboard.`, out.sent) : showBoard(out)))
    .catch((err) => {
      // A saved name the server won't take any more: start them off with a fresh box.
      if (err.checked) {
        editing = true;
        nickname = "";
        return showBoard(null);
      }
      showMine(unreachable(err));
    });

  // A new best: the board around them, their name, and the button.
  function showBoard(first) {
    const where = el("p", { className: "lb-where" });
    const list = el("ol", { className: "board-list lb-window" });
    const hint = el("p", { className: "fb-hint", textContent: "Just a nickname, please. No real names or schools." });
    const check = el("div", { className: "fb-check" });
    const message = el("p", { className: "fb-message", role: "status" });
    const send = el("button", { type: "button", className: "post-score" });
    send.innerHTML = `${icon("trophy")}<span>Post score</span>`;
    box.replaceChildren(el("h3", { textContent: "Leaderboard this week" }), where, list, hint, check, message, send);

    // Their own row, kept between updates so typing isn't interrupted.
    const you = el("li", { className: "you" });
    const [rankEl, face, , points] = rowParts({ ...look, nickname, score }, "", faceFor, mode);
    const nameCell = el("span", { className: "lb-name" });
    you.append(rankEl, face, nameCell, points);
    const input = el("input", { type: "text", maxLength: 12, autocomplete: "off", placeholder: "Your nickname", value: nickname });
    input.setAttribute("aria-label", "Nickname");
    const change = el("button", { type: "button", className: "lb-change", textContent: "Change" });
    const drawName = () => {
      hint.hidden = !editing;
      if (editing) return nameCell.replaceChildren(input);
      nameCell.replaceChildren(el("span", { textContent: nickname }), change); // typed by visitors: text only
    };
    change.addEventListener("click", () => {
      editing = true;
      input.value = nickname;
      drawName();
      input.focus();
    });

    let token = "";
    robotCheck(check)
      .then((t) => (token = t))
      .catch((err) => say(message, unreachable(err), { error: true }));

    let latest = 0;
    const draw = (out) => {
      say(message, "");
      send.disabled = !nickname;
      if (!out || out.kept) return;
      // (rank 0: far down a big board, where the server doesn't work the place out: just them)
      where.textContent = out.rank === 1 ? "Top of the board this week!" : out.rank ? `You'd be #${out.rank} this week!` : "That's on the board this week!";
      rankEl.textContent = out.rank || "";
      if (!out.board.length) return list.replaceChildren(you);
      list.replaceChildren(
        ...out.board.map((row) => {
          if (row.you) return you;
          const li = boardRow(row, row.rank, faceFor, mode);
          if (row.id) li.append(reportButton(row));
          return li;
        }),
      );
    };
    let timer;
    const rename = () => {
      clearTimeout(timer);
      nickname = input.value.trim();
      send.disabled = true;
      if (!nickname) return;
      const ask = ++latest;
      timer = setTimeout(() => {
        preview(nickname)
          .then((out) => ask === latest && draw(out))
          .catch((err) => ask === latest && say(message, offline(err) ? NEEDS_INTERNET : err.message || UNREACHABLE, { error: true }));
      }, 350);
    };
    input.addEventListener("input", rename);
    drawName();
    if (first) draw(first);
    else {
      list.replaceChildren(you);
      send.disabled = true;
    }

    send.addEventListener("click", async () => {
      const game = round.payload();
      if (!navigator.onLine) return say(message, NEEDS_INTERNET, { error: true });
      if (!game?.token) return say(message, UNREACHABLE, { error: true });
      if (!token) return say(message, "Please finish the robot check first.", { error: true });
      send.disabled = true;
      say(message, "Sending…");
      try {
        const res = await fetch(`${API}/scores`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ...game, nickname, device: deviceId(), turnstileToken: token }),
        });
        const out = await res.json();
        if (!res.ok) throw new Error(out.error);
        // Remember a nickname they chose, not just the name of who they happened to play as.
        if ((ownPlayer || nickname.toLowerCase() !== playerName.toLowerCase()) && nickname !== typedBefore) {
          save(NICKNAME, nickname);
          save(NICKNAME_AT, Date.now());
        }
        save(MY_SCORES, [out.id, ...load(MY_SCORES, [])].slice(0, 50));
        game.id = out.id; // so their own list doesn't count it twice
        game.nickname = nickname; // for their own row on the leaderboard ("Your place")
        save(MY_GAMES, games);
        editing = false;
        drawName();
        change.remove();
        check.remove();
        say(message, "");
        send.lastChild.textContent = out.rank ? `On the board at #${out.rank}!` : "On the leaderboard!";
      } catch (err) {
        say(message, offline(err) ? NEEDS_INTERNET : err.message || "That didn't send. Please try again.", { error: true });
        send.disabled = false;
      }
    });
  }
}

// One leaderboard row's insides: rank, face, nickname and points (or time).
function rowParts(row, rank, faceFor, mode) {
  const rankEl = Object.assign(document.createElement("span"), { className: "lb-rank", textContent: rank });
  const img = Object.assign(document.createElement("img"), { alt: "", width: 40, height: 40 });
  faceFor(row, img);
  const nameEl = Object.assign(document.createElement("span"), { className: "lb-name", textContent: row.nickname }); // typed by visitors: text only
  const score = Object.assign(document.createElement("span"), { className: "lb-points", textContent: scoreText(mode, row.score) });
  return [rankEl, img, nameEl, score];
}

function boardRow(row, rank, faceFor, mode) {
  const li = document.createElement("li");
  li.append(...rowParts(row, rank, faceFor, mode));
  return li;
}

// A small flag on someone else's row, to tell Orson's team if their name isn't friendly. A player's row
// reports its game (worker/src/scores.ts); a community team's row on Top teams, the team (teams.ts).
function reportButton(row, team = false) {
  const button = el("button", { type: "button", className: "lb-report" });
  button.setAttribute("aria-label", team ? "Report this team name" : "Report this name");
  button.innerHTML = icon("flag");
  button.addEventListener("click", async () => {
    const yes = await confirmDialog(team ? "Report this team name?" : "Report this name?", { yes: "Report", yesIcon: "flag", detail: "Tell Orson's team if a name isn't friendly." });
    if (!yes) return;
    let sent = false;
    let problem = "";
    try {
      const res = await fetch(team ? `${API}/teams/report` : `${API}/reports`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-Device": deviceId() },
        body: JSON.stringify(team ? { key: row.key, device: deviceId() } : { scoreId: row.id }),
      });
      sent = res.ok;
      if (!sent) problem = (await res.json().catch(() => ({}))).error ?? "";
    } catch {
      // Offline: said below.
    }
    if (sent) button.disabled = true;
    await confirmDialog(sent ? "Thanks! We'll take a look." : problem || "That didn't send. Please try again.", { yes: "Okay", no: null, yesIcon: "" });
  });
  return button;
}

// Fills the leaderboard list. faceFor(row, img) puts the player's face in an <img>, and
// bodyFor(row) resolves with a canvas of their whole player, for the card a row opens.
// A board seen before shows straight away, then updates if the server has something newer, so
// switching between This week and All time doesn't blank the list.
const seen = new Map(); // range -> scores
let showing = null; // the range asked for last
export async function renderBoard(list, note, range, mode, faceFor, bodyFor) {
  const key = `${mode} ${range}`;
  showing = key;
  const draw = (scores) => {
    drawBoard(list, note, range, mode, scores, faceFor, bodyFor);
    drawNear(list, range, mode, nearSeen.get(key) ?? [], faceFor, bodyFor);
  };
  if (seen.has(key)) draw(seen.get(key));
  else if (!list.children.length) note.textContent = "Loading…";
  // Their own best on this board (from the games this device sent), and where it is when that's below the top 10:
  // asked by score, so the answer is cached for everyone asking about that score (asked alongside the board).
  const own = myBest(mode, range);
  const near = (own ? fetch(`${API}/scores/around?mode=${mode}&range=${range}&score=${own.score}`) : Promise.resolve(null))
    .then((res) => (res?.ok ? res.json() : null))
    .then((out) => (out && out.rank > BOARD_TOP ? [...out.above, { ...own, rank: out.rank, you: true }, ...out.below] : []))
    .catch(() => []);
  let scores;
  try {
    const res = await fetch(`${API}/scores?range=${range}&mode=${mode}`);
    if (!res.ok) throw new Error();
    scores = (await res.json()).scores;
  } catch (err) {
    if (showing === key && !seen.has(key)) {
      list.replaceChildren();
      note.textContent = offline(err) ? "The leaderboard needs the internet." : UNREACHABLE;
    }
    return;
  }
  const nearRows = await near;
  if (showing !== key) return; // they've switched tabs since
  const before = [seen.get(key), nearSeen.get(key)];
  seen.set(key, scores);
  nearSeen.set(key, nearRows);
  if (JSON.stringify(before) !== JSON.stringify([scores, nearRows])) draw(scores);
}

// This device's best game on one board (sent from here, this week or all time), with how it looks, or null.
const BOARD_TOP = 10; // rows the board shows (worker/src/scores.ts BOARD_SIZE)
function myBest(mode, range) {
  const sent = load(MY_GAMES, []).filter((g) => g.id && (g.mode ?? "timed") === mode && (range === "all" || g.at > Date.now() - WEEK_MS));
  if (!sent.length) return null;
  const best = sent.reduce((a, b) => ((lowWins(mode) ? b.score < a.score : b.score > a.score) ? b : a));
  return { ...best, nickname: best.nickname || load(NICKNAME, "") || "You" };
}

// Below the top 10: a gap, then their own best place with the two above and two below (theirs marked).
const nearSeen = new Map(); // mode range -> rows
function drawNear(list, range, mode, rows, faceFor, bodyFor) {
  if (!rows.length) return;
  list.append(el("li", { className: "lb-near-gap", textContent: "Your place" }));
  for (const row of rows) {
    const li = el("li", { className: row.you ? "lb-near mine" : "lb-near" });
    const button = el("button", { type: "button", className: "lb-row" });
    button.append(...rowParts(row, row.rank, faceFor, mode));
    button.addEventListener("click", () => showScoreCard(row, row.rank, range, mode, bodyFor));
    li.append(button);
    if (!row.you) li.append(reportButton(row));
    list.append(li);
  }
}

function drawBoard(list, note, range, mode, scores, faceFor, bodyFor) {
  note.textContent = scores.length ? "" : range === "week" ? "No scores this week yet. Be the first!" : "No scores yet. Be the first!";
  const mine = new Set(load(MY_SCORES, []));
  list.replaceChildren(
    ...scores.map((row, i) => {
      const li = document.createElement("li");
      if (mine.has(row.id)) li.className = "mine";
      const button = Object.assign(document.createElement("button"), { type: "button", className: "lb-row" });
      button.append(...rowParts(row, i + 1, faceFor, mode));
      button.addEventListener("click", () => showScoreCard(row, i + 1, range, mode, bodyFor));
      li.append(button);
      if (!mine.has(row.id)) li.append(reportButton(row)); // not on their own rows
      return li;
    }),
  );
}

// ---------- Top teams ----------

// The Top teams board: each team's 3 best players add up, each
// device once (worked out by the server, worker/src/teams.ts). It shows the 10 best teams, official and
// made by players; a team this device is on that's further down gets a "Your team" row with its place.
// A row: rank, the top player's face, the team's name (community teams marked "Made by players", and a
// small number on a second team with the same name), and the total. Someone else's community team has
// the report flag. Tapping a row opens its players, the 3 that count marked.
let ownTeamsFresh = null;
export async function renderTeams(list, note, range, mode, faceFor) {
  const key = `teams ${mode} ${range}`;
  showing = key;
  const draw = (teams, own) => drawTeams(list, note, range, mode, teams, own, faceFor);
  if (seen.has(key)) draw(...seen.get(key));
  else {
    list.replaceChildren();
    note.textContent = "Loading…";
  }
  // The teams this device is on, fresh once a visit (one made or joined on a paired device, or in the
  // builder in another tab), so its own teams never get the report flag and their "Your team" rows show.
  ownTeamsFresh ??= refreshTeams();
  let teams;
  try {
    const res = await fetch(`${API}/teams?range=${range}&mode=${mode}`);
    if (!res.ok) throw new Error();
    teams = (await res.json()).teams;
    await ownTeamsFresh; // offline, it falls back to the kept ones
  } catch (err) {
    if (showing === key && !seen.has(key)) {
      list.replaceChildren();
      note.textContent = offline(err) ? "The leaderboard needs the internet." : UNREACHABLE;
    }
    return;
  }
  // Their own teams further down, and where (asked only for teams not already on the board).
  const own = [];
  for (const t of keptTeams().filter((k) => k.member !== false && !teams.some((s) => s.key === k.key))) {
    try {
      const { rank, team } = await teamStanding(t.key, mode, range);
      if (team) own.push({ ...team, rank, mine: true });
    } catch {
      // Gone, or offline: no row.
    }
  }
  if (showing !== key) return; // they've switched tabs since
  const before = seen.get(key);
  seen.set(key, [teams, own]);
  if (!before || JSON.stringify(before) !== JSON.stringify([teams, own])) draw(teams, own);
}

// A second (or third…) community team with the same name gets a small number, so they don't look like one.
const sameNameTag = (team) => (team.tag ? [el("span", { className: "lb-team-tag", textContent: String(team.tag), title: `The ${ordinal(team.tag)} team called ${team.name}` })] : []);
const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

const madeByPlayers = () => {
  const b = el("span", { className: "lb-badge", title: "Made by players" });
  b.innerHTML = icon("players");
  b.append(el("span", { className: "lb-badge-text", textContent: "Made by players" }));
  return b;
};

function teamRowParts(team, faceFor, mode) {
  const img = el("img", { alt: "", width: 40, height: 40 });
  faceFor(team.top, img);
  const name = el("span", { className: "lb-name lb-team-name" });
  name.append(el("span", { className: "lb-team-text", textContent: team.name }), ...sameNameTag(team)); // may be typed by a kid: text only
  if (team.kind === "community") name.append(madeByPlayers());
  return [el("span", { className: "lb-rank", textContent: team.rank }), img, name, el("span", { className: "lb-points", textContent: scoreText(mode, team.score) })];
}

function drawTeams(list, note, range, mode, teams, own, faceFor) {
  const how = lowWins(mode) ? "A team's 3 best times add up." : "A team's 3 best players add up.";
  note.textContent = teams.length || own.length ? how : range === "week" ? `No teams this week yet. ${how}` : `No teams yet. ${how}`;
  const mine = new Set(keptTeams().map((t) => t.key));
  const row = (team, extra = "") => {
    const li = el("li", { className: `lb-team${mine.has(team.key) ? " mine" : ""}${extra}` });
    const button = el("button", { type: "button", className: "lb-row" });
    button.append(...teamRowParts(team, faceFor, mode));
    button.addEventListener("click", () => showTeamCard(team, range, mode, faceFor));
    li.append(button);
    if (team.kind === "community" && !mine.has(team.key)) li.append(reportButton(team, true));
    return li;
  };
  list.replaceChildren(...teams.map((t) => row(t)));
  for (const t of own) {
    list.append(el("li", { className: "lb-team-gap", textContent: "Your team" }));
    list.append(row(t, " lb-own"));
  }
}

// A team's players: each device once at its best, the 3 that count marked.
function showTeamCard(team, range, mode, faceFor) {
  const dialog = el("dialog", { className: "fb-dialog lb-dialog lb-card lb-team-card" });
  const form = el("form", { method: "dialog" });
  const head = el("div", { className: "lb-team-head" });
  const where = { survival: " in sudden death", around: " around the world", threes: " in the 3-point contest" }[mode] ?? "";
  const title = el("h2");
  title.append(el("span", { textContent: team.name }), ...sameNameTag(team)); // text only
  if (team.kind === "community") title.append(madeByPlayers());
  head.append(
    el("p", { className: "lb-card-rank", textContent: `#${team.rank} ${range === "week" ? "this week" : "all time"}${where}` }),
    title,
    el("p", { className: "lb-score", textContent: `${scoreText(mode, team.score)} ${lowWins(mode) ? "seconds" : "points"}` }),
  );
  const list = el("ol", { className: "board-list lb-team-players" });
  const hint = el("p", { className: "fb-hint", textContent: "Loading…" });
  const close = el("button", { type: "submit", className: "fb-button fb-primary", textContent: "Close" });
  const row = el("div", { className: "fb-row" });
  row.append(close);
  form.append(head, hint, list, row);
  dialog.append(form);
  // A team this device is on asks with the device (a code-to-join team's members see every teammate's
  // name); any other team comes from the cached GET.
  const asked = keptTeams().some((k) => k.key === team.key && k.member !== false) ? teamStanding(team.key, mode, range) : fetch(`${API}/teams/${encodeURIComponent(team.key)}/players?range=${range}&mode=${mode}`).then((r) => (r.ok ? r.json() : Promise.reject(new Error())));
  asked
    .then(({ players }) => {
      hint.textContent = lowWins(mode) ? "The 3 best times add up." : "The 3 best players add up.";
      // Names show only for players already on the players' board (or teammates on a code-to-join team):
      // the rest are a face and a score. Someone else's name has the report flag, as on the board.
      const mine = new Set(load(MY_SCORES, []));
      list.replaceChildren(
        ...players.map((p) => {
          const li = el("li", { className: `${p.counts ? "counts" : ""}${mine.has(p.id) ? " mine" : ""}` });
          const img = el("img", { alt: "", width: 40, height: 40 });
          faceFor(p, img);
          const name = mine.has(p.id) && !p.nickname ? "You" : p.nickname ?? "A player";
          li.append(
            el("span", { className: "lb-rank", textContent: p.rank }),
            img,
            el("span", { className: `lb-name${p.nickname ? "" : " lb-unnamed"}`, textContent: name }), // typed by visitors: text only
            ...(p.counts ? [el("span", { className: "lb-best-tag", textContent: "Counts" })] : []),
            el("span", { className: "lb-points", textContent: scoreText(mode, p.score) }),
          );
          if (p.nickname && p.id && !mine.has(p.id)) li.append(reportButton(p));
          return li;
        }),
      );
    })
    .catch(() => (hint.textContent = "The players can't be loaded right now."));
  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}

const DATE = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short", year: "numeric" });
const SHORT_DATE = new Intl.DateTimeFormat(undefined, { day: "numeric", month: "short" });
const played = (createdAt) => new Date(createdAt.replace(" ", "T") + "Z");

// A player's top 10 on their card, this week or all time, with their best marked.
function drawTop(dialog, top, range, mode) {
  const box = dialog.querySelector(".lb-top");
  const list = box.querySelector("ol");
  const tabs = [...box.querySelectorAll("[data-range]")];
  const show = (r) => {
    for (const tab of tabs) tab.setAttribute("aria-selected", String(tab.dataset.range === r));
    list.replaceChildren(
      ...top[r].map((g, i) => {
        const li = el("li", { className: i === 0 ? "best" : "" });
        li.append(
          el("span", { className: "lb-rank", textContent: i + 1 }),
          el("span", { className: "lb-name", textContent: SHORT_DATE.format(played(g.created_at)) }),
          ...(i === 0 ? [el("span", { className: "lb-best-tag", textContent: "Best" })] : []),
          el("span", { className: "lb-points", textContent: scoreText(mode, g.score) }),
        );
        return li;
      }),
    );
  };
  for (const tab of tabs) tab.addEventListener("click", () => show(tab.dataset.range));
  show(range);
  box.hidden = false;
}

// Around the world's spots, in order (the same as AROUND_LAYOUT in game.js).
const AROUND_SPOT_NAMES = ["Block", "Baseline", "Elbow", "Free throw", "Elbow", "Baseline", "Block"];
const FIRE_NAMES = ["Not yet", "On fire", "Purple fire", "Blue supernova"];

// The stats on a player's card: only the ones that mean something in that game mode. Newer things
// (supernova, bonus balls) come back empty for games from before them, so they don't show.
function cardStats(mode, d, score) {
  const green = ["Let go in the green", `${d.green} of ${d.shots}`]; // it can still go in from outside it
  const sent = ["Games sent", d.games];
  const balls = [
    ...(d.money?.seen ? [["Money balls made", `${d.money.made} of ${d.money.seen}`]] : []),
    ...(d.rainbow?.seen ? [["Rainbow balls made", `${d.rainbow.made} of ${d.rainbow.seen}`]] : []),
    ...(d.bonusPoints ? [["Bonus points", `${d.bonusPoints} of ${score}`]] : []),
  ];
  const moving = d.movingGreen ? [["Green zone", "Moving"]] : [];
  if (mode === "threes") {
    const racks = d.racks ?? [];
    const best = Math.max(0, ...racks);
    return [
      ["Shots made", `${d.made} of ${d.shots}`],
      ...(d.money?.seen ? [["Money balls made", `${d.money.made} of ${d.money.seen}`]] : []),
      ...(racks.length ? [["Best rack", `Rack ${racks.indexOf(best) + 1} (${best} of 5)`]] : []),
      ["Best streak", `${d.bestStreak} in a row`],
      ...moving,
      green,
      sent,
    ];
  }
  if (mode === "around") {
    const tries = d.tries ?? [];
    const most = Math.max(0, ...tries);
    const spot = tries.indexOf(most);
    return [
      ["Shots taken", d.shots],
      ["First try", `${tries.filter((t) => t === 1).length} of ${AROUND_SPOT_NAMES.length} spots`],
      ...(most > 1 ? [["Toughest spot", `${AROUND_SPOT_NAMES[spot]} (${most} tries)`]] : []),
      ...moving,
      green,
      sent,
    ];
  }
  if (mode === "survival") {
    // Every shot but the last went in, so the run is the story, and the miss that ended it.
    const t = d.missTiming;
    const miss = t === null || t === undefined ? null : Math.abs(t) <= 0.5 ? "In the green, but it didn't drop" : t < 0 ? "Let go too early" : "Let go too late";
    return [
      ["In a row", d.made],
      ["Threes made", d.threes],
      ["Hottest fire", FIRE_NAMES[d.hottestFire ?? 0]],
      ...balls,
      ...(miss ? [["The miss", miss]] : []),
      ...moving,
      green,
      sent,
    ];
  }
  const pct = d.shots ? Math.round((d.made / d.shots) * 100) : 0;
  return [
    ["Shots made", `${d.made} of ${d.shots} (${pct}%)`],
    ["Threes made", d.threes],
    ["Best streak", `${d.bestStreak} in a row`],
    ["Times on fire", d.onFire],
    ...(d.supernova ? [["Times on supernova", d.supernova]] : []),
    ...balls,
    green,
    sent,
  ];
}

// A bigger look at someone on the board: their whole player and how their best game went.
function showScoreCard(row, rank, range, mode, bodyFor) {
  const dialog = document.createElement("dialog");
  dialog.className = "fb-dialog lb-dialog lb-card";
  dialog.innerHTML = `
    <form method="dialog">
      <div class="lb-card-top">
        <div class="lb-body"></div>
        <div>
          <p class="lb-card-rank"></p>
          <h2></h2>
          <p class="lb-score"><span></span> <span class="lb-unit">points</span></p>
          <p class="lb-played"></p>
        </div>
      </div>
      <dl class="lb-stats"><p class="fb-hint">Loading…</p></dl>
      <div class="lb-top" hidden>
        <div class="lb-top-head">
          <h3>Top 10</h3>
          <div class="board-tabs" role="tablist">
            <button type="button" role="tab" data-range="week">This week</button>
            <button type="button" role="tab" data-range="all">All time</button>
          </div>
        </div>
        <ol class="board-list lb-top-list"></ol>
      </div>
      <div class="fb-row">
        <button type="submit" class="fb-button fb-primary">Close</button>
      </div>
    </form>`;
  const where = { survival: " in sudden death", around: " around the world", threes: " in the 3-point contest" }[mode] ?? "";
  dialog.querySelector(".lb-card-rank").textContent = `#${rank} ${range === "week" ? "this week" : "all time"}${where}`;
  dialog.querySelector("h2").textContent = row.nickname; // typed by visitors: text only
  dialog.querySelector(".lb-score span").textContent = lowWins(mode) ? (row.score / 10).toFixed(1) : row.score;
  dialog.querySelector(".lb-unit").textContent = lowWins(mode) ? "seconds" : "points";
  dialog.querySelector(".lb-top h3").textContent = `Top 10 ${scoresWord(mode)}`;
  const body = dialog.querySelector(".lb-body");
  bodyFor(row)
    .then((canvas) => {
      // a small sheet (a kid baked from 3D is under 90 px tall) fills the box, each of its pixels a whole number of the screen's
      const room = body.clientHeight - 16, dpr = window.devicePixelRatio || 1;
      const k = Math.floor(Math.min(room / canvas.height, (body.clientWidth - 16) / canvas.width) * dpr);
      if (k >= 1 && room > 0) canvas.style.height = `${(k * canvas.height) / dpr}px`;
      body.append(canvas);
    })
    .catch(() => {});

  const stats = dialog.querySelector(".lb-stats");
  fetch(`${API}/scores/${row.id}`)
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error())))
    .then((d) => {
      const when = new Date(d.created_at.replace(" ", "T") + "Z");
      dialog.querySelector(".lb-played").textContent = `Played ${DATE.format(when)}`;
      const rows = cardStats(mode, d, row.score);
      stats.replaceChildren(
        ...rows.map(([label, value]) => {
          const item = document.createElement("div");
          item.append(Object.assign(document.createElement("dt"), { textContent: label }), Object.assign(document.createElement("dd"), { textContent: value }));
          return item;
        }),
      );
      drawTop(dialog, d.top, range, mode);
    })
    .catch(() => (stats.innerHTML = '<p class="fb-hint">The stats can\'t be loaded right now.</p>'));

  dialog.addEventListener("close", () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
