// The robot check (Turnstile) for the iOS app, which shows this page in a frame (leaderboard.js appCheck):
// the check only passes on a page of this site, and the app's pages come from inside the app. What happens
// here is told to the app, and only to the app: every message is addressed to its origin, so a page of any
// other site that frames this one hears nothing.
import { API, APP_ORIGIN } from "../api.js";

const tell = (what, token) => parent.postMessage({ robotCheck: what, token }, APP_ORIGIN);
const q = new URLSearchParams(location.search);
// (only the looks the game uses)
const theme = q.get("theme") === "dark" ? "dark" : "auto";
const appearance = q.get("appearance") === "interaction-only" ? "interaction-only" : "always";

const script = new Promise((resolve, reject) => {
  const s = Object.assign(document.createElement("script"), { src: "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit", async: true });
  s.onload = () => resolve(window.turnstile);
  s.onerror = reject;
  document.head.append(s);
});
const config = fetch(`${API}/config`).then((r) => (r.ok ? r.json() : Promise.reject(new Error("offline"))));

Promise.all([config, script])
  .then(([cfg, turnstile]) => {
    const id = turnstile.render(document.getElementById("check"), {
      sitekey: cfg.turnstileSiteKey,
      theme,
      appearance,
      callback: (token) => tell("passed", token),
      "expired-callback": () => tell("expired"),
      "error-callback": () => tell("error"),
      "timeout-callback": () => tell("timeout"),
      "before-interactive-callback": () => tell("interactive"),
    });
    // The app asks for a fresh check (a token only works once).
    addEventListener("message", (e) => {
      if (e.origin === APP_ORIGIN && e.source === parent && e.data?.robotCheck === "reset") turnstile.reset(id);
    });
  })
  .catch(() => tell("error"));
