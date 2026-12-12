# Architecture

How orsonbrooker.com and Shootaround work, kept up to date as they change. Plans for where it's heading
are not here: those go in `notes/` (gitignored). When a change alters something below, update this file in
the same commit.

## The pieces

```mermaid
flowchart LR
  subgraph Browser["Player's browser"]
    Home["/ home"]
    Game["/games/shootaround/<br/>game.js + modules"]
    Builder["/games/shootaround/players/ builder"]
    Ideas["/ideas/ board"]
    LS[("localStorage<br/>bests, own players,<br/>daily challenge, device id")]
  end
  subgraph CF["Cloudflare (orsonbrooker.com)"]
    Cache["CDN cache<br/>scripts 4h"]
    Worker["Worker 'orson-ideas'<br/>/api/* and /admin*"]
    D1[("D1 database")]
    Access["Access<br/>guards /admin"]
    Turnstile["Turnstile<br/>robot check"]
  end
  Pages["GitHub Pages<br/>repo main branch"]
  Admin["Luke at /admin"]
  Ntfy["ntfy push<br/>Mondays"]

  Home & Game & Builder & Ideas --> Cache --> Pages
  Game & Builder & Ideas -- "/api" --> Worker
  Game & Builder --> LS
  Worker --> D1
  Worker --> Turnstile
  Admin --> Access --> Worker
  Worker -. cron .-> Ntfy
  Worker -. "cron: weekly digest" .-> D1
  Worker -. "cron: page views" .-> CFAnalytics["Cloudflare analytics<br/>GraphQL API"]
```

- **Static site:** plain JS modules built with Vite. On every push to `main`, the Pages workflow
  (`.github/workflows/pages.yml`) runs `npm run build` (`vite.config.js`) and the Worker tests (a push that
  breaks them doesn't publish; the rest of `npm run check` runs locally) and publishes `dist/` to GitHub
  Pages, cached by Cloudflare. Each page keeps its URL; scripts and stylesheets get hashed names in
  `dist/build/`, so new code always gets past the cache, and everything fetched by URL at runtime
  (`assets/`, `icons/`, manifests, `robots.txt`, `sitemap.xml`, `CNAME`) is copied unhashed. The pixel font is self-hosted (`@fontsource/press-start-2p`,
  bundled through `styles.css`; a fixed-name copy in `fonts/` for the admin page): no font service sees visitors. The build puts
  the commit into the game as the version it sends with scores. The iOS app (Capacitor) can wrap the same
  `dist/`.

```mermaid
flowchart LR
  Src["main: pages, JS modules,<br/>assets/"] --> Build["Pages workflow<br/>npm run build"]
  Build --> Dist["dist/<br/>pages, build/ hashed js and css,<br/>assets/ unhashed"]
  Dist --> Pages2["GitHub Pages"] --> CF2["Cloudflare cache"]
```
- **Offline (service worker):** `sw.js`, registered by `offline.js` on every page once it has loaded (not
  in the iOS app, which carries its files, nor under `npm run dev`). The build writes it into `dist/` with
  the deploy's `/build/` files, commit and build time, so each deploy is a new worker. Code (`/build/*`) and
  stamped files (`?v=` or a hash in the name) come from the cache, else are fetched once and kept; a newer
  stamp replaces the older one. Pages and unstamped JSON lists go to the network first and use the cached
  copy only when offline, so a deploy shows on the next online visit even if the worker itself is stale.
  Other unstamped files (the court, the hoop) are kept until the next deploy. `/api/*`, `/admin` and other
  sites are never touched (so feature flags, `/api/flags`, always come from the server, or the copy
  `flags.js` kept). After the title screen the game asks it to keep every player's and builder body's
  sheets, at the size this device draws them, and the announcer's and sounds' clips, so any player can be
  chosen offline. Only what's out is kept ahead: the lists already follow the flags (the baked kid only
  with `baked`), and gear is only fetched when worn. A score from an offline game says
  "Scores need the internet." instead of sending.

```mermaid
flowchart LR
  Req["request from a page"] --> K{"what is it?"}
  K -- "/api, /admin, other sites" --> Net["network only"]
  K -- "page or unstamped .json" --> NF["network first,<br/>cached copy when offline"]
  K -- "/build/*, ?v= or hashed name" --> CF["cache first,<br/>else fetch and keep"]
  K -- "other unstamped file" --> CD["cache, refreshed<br/>each deploy"]
```
- **Worker** (`worker/src/index.ts`, admin UI in `worker/src/admin.html`): the only server. It answers the API
  and the admin page on the same domain as the site, so there's no cross-site setup in production. The admin
  page has one address per section (`/admin` is the inbox, then `/admin/ideas`, `/admin/players`,
  `/admin/scores`, `/admin/words`, `/admin/stats`, `/admin/flags`), all the same page behind the same sign-in check. It draws players front and back with
  the site's own `players/recolor.js`, which the build copies to a fixed address for it, with every module it
  imports (`moduleFiles()` in `vite.config.js` follows the imports, so a new one can't break the admin pictures),
  and in their gear with `players/gear.js`, copied the same way (the copy holds `content/gear.json` itself, since a
  plain file can't import JSON). Locally it loads them from the site on port 5173, or `/admin?site=<port>`.
- **Edge cache** (`worker/src/cache.ts`): public answers that are the same for everyone (the boards, score
  cards, approved players, config, feature flags, the ideas list without a device) are kept in Cloudflare's cache for 30-60 s,
  keyed by the URL with only the parameters the handler reads. A new score or an admin change clears what it
  changed in that data centre; elsewhere it can be up to a minute old. Nothing personal or admin is cached.
- **D1:** one SQLite database, changed only through numbered files in `worker/migrations/`.

## Code map

| Area | Files | What it does |
|---|---|---|
| Game entry | `game.js` | Starts the game and wires the pieces below together: the one button (press, release), the screens' buttons, boot, `window.game` in `?debug`. |
| Engine | `engine/` | `court.js` the court being played (from `content/courts.js`) in metres and `project()` onto the isometric art, 3-point line, random spots; `physics.js` fixed-step ball physics (`PHYSICS_STEP`) with the court's gravity and wind, rim and backboard collisions, reported through callbacks; `loop.js` the frame loop; `input.js` tap/Space/hold, Escape, arrow keys and WASD steering the player in Free play (the arrow keys moving between a sheet's buttons are `ui/keys.js`, the same on every page); `draw.js` canvas helpers (ball sprites, banner, popups, wall scoreboard digits, shoe finder); `storage.js`. |
| Game in progress | `play/` | `state.js` the one shared `state` object, the player, shot timing, which mode is on (`mode()`), seeded randomness, which way Free play is being steered (`steering()`); `round.js` starting a game, shooting from the jump, makes and misses, the per-frame update (jogging between spots, and in Free play `steerPlayer()`: the screen direction turned into a court direction, kept on the floor in front of the backboard); `controls.js` Free play's touch joystick and shoot button (pixel circles, only on `pointer: coarse` screens, keeping their touches from the tap-anywhere button; while they show and the court is open, a touch anywhere else does nothing (`padOff` in `engine/input.js`), and a finger's end is also heard on the window so the joystick can't stick); `react.js` calls, popups, confetti, fire and the timing window, bonus balls, daily challenge stats; `scene.js` draws the court and the score (and, for a kid baked from 3D, the ball in his hands: his sheet leaves it out and lists where it goes, `balls` in his `sprites.json`, so the ball he bounces is the one he shoots, their shop ball or a bonus ball; still pictures get a plain one from `standing()` in `players/recolor.js`); `players.js` the player list, sprite sheets, faces, a higher jump; `court.js` switching courts (measurements, physics, art); `replay.js` instant replays (recording each release, picking the best shot, playing it again). |
| Modes | `modes/` (`timed.js`, `survival.js`, `around.js`, `horse.js`, `threes.js`, `free.js`, shared `points.js`) | Time attack, Sudden death, Around the World, 3-point contest, HORSE (pass and play, no leaderboard), Free play, one file each with the same shape (listed in `modes/index.js`): start and next spot, clock, make, miss, difficulty, scoreboard text, the result and how it ranks. The rest of the game asks `mode()` instead of checking which mode it is. A mode with a feature flag (see Feature flags) only shows once it's switched on, or with `?flags=` or `?debug`: `modeShown()` in `modes/index.js` hides its card, leaderboard tab and help, and `modeReleased()` keeps a game only tried that way from being sent. The 3-point contest waits for its rack art (brief in `art/three-point-contest.md`); Free play is new. Free play (`ranked: false`) has no clock, no score sent, no daily challenge and no game over; the player moves himself (`freeMove`) and shoots from wherever he stands (inside the key, the blue box under the hoop, which is `key` in the court's entry, the button is a dunk: `startDunk()` in `round.js`. It isn't a game phase but a move of the player's, like the jump shot, so pausing, the clock and scored modes know nothing of it. A kid baked from 3D has it drawn, `dunk`, `hang` and `land` in his sheet with the leap in the frames: the game moves him to the spot on the floor that puts his hand on the near edge of the rim (`dunk.grip` in his `sprites.json`), throws the ball down through it at the frame the sheet names, lets him hang and swing while the button is held, and lands him in front of the hoop. Other sheets do the stand-in: the jump shot lifted to the rim. The touch shoot button reads DUNK while a press would be one), and it ends only when they leave (Escape or the back button, to choosing a game). |
| Moving green zone | `play/zone.js`, `zoneCenter()` in `play/react.js` | A mechanic a mode switches on with `zoneShift()`: the green part of the timing bar moves to a new place each shot (from the seeded "zone" stream), and a release is timed from the green's middle. On in Sudden death (from 5 in a row, further as the run grows), Around the World (gently) and the 3-point contest. |
| Screens | `screens/` | `base.js` showing one screen at a time (a sheet opening puts keyboard focus on its main, orange, button; going back puts it where it was: `backToGame`), sound buttons; `menu.js` the one menu (the game, then the website's pages, left out in the iOS app); `pause.js` pausing a game (Resume, Restart, Quit); `menus.js` title, choose a game, choose a player (or several, for pass and play; once a player's been chosen, choosing a game starts it straight away, and Choose a game shows the player and team to change; its cards are glowing arcade signs over the shut gym, each with a pixel picture from `ui/mode-art.js`; on a phone held upright the whole of Choose a game fits one screen (Safari's bars included: the cards' rows share what the heading leaves), and where it can't, the heading with the player and team stays at the top while the cards scroll; Choose your player keeps its heading and team button at the top the same way while the players scroll (`.sheet-top`); every sheet opens scrolled to its top; every sheet shares that look: the city dimmed behind, and outlines with one job each: teal for anything you can tap, orange for the one main thing to do, yellow for what's selected or focused (and your own row), grey for what only shows something (headings, the score, lists); the leaderboard's top 3 on a podium, and an iPad held sideways gets bigger signs and, on game over, two columns: "The city sheets" in `styles.css`; the keyboard is the same on every screen, the game's sheets included: a screen opts in with markup, `data-keys="grid"` or `"row"` on its container and `data-keys-default` on the control it starts on, and `ui/keys.js` moves focus with the arrow keys the way the controls are laid out; buttons, sliders and `<dialog>`s are the browser's own, so Enter, Space, Escape and focus going into and back out of a dialog come free; `verify keys` checks every control is reached and pressed with the keyboard alone; the website's own pages (home, the builder, the ideas board, 404), the yes/no and team dialogs and the Got an idea? sheet use the same signs and colours, from the tokens at the top of `styles.css`, with the shut gym dimmed behind every page); `horse.js` the turn screen between HORSE shots; `panels.js` help and leaderboard; `shop.js` the shop (ball styles, gear, limited-edition things while they're on sale, pairing another device); `over.js` game over (the Replay button, the coins a game earned). |
| Game content | `content/` | Tables: the courts (`courts.js`), what each player is good at (`attributes.js`), how each fire level and ball looks, the wall scoreboard art, the Around the World spots, the 3-point contest's racks (`threes.js`, with where its art goes), the HORSE spots, Sudden death run calls and end-of-game calls. |
| Scoring rules | `shared/rules.js` | Fire levels and bonuses, bonus balls, points, modes, recounting a shot log, coins for a game (`coinsFor`). Used by the game and the Worker. |
| Shop and saved progress | `shared/shop.js`, `shared/save.js`, `progress.js` | The ball styles coins buy (colours drawn in code, prices the Worker checks); what else travels with progress and how two devices' copies merge (shared with the Worker); the game's side of saved progress: this device's key, the last known coins and ball, the progress API. |
| Scoring extras | `daily.js`, `content/looks.js` (`FIRE_LEVELS` adds each level's looks) | Daily challenge, how fire looks and widens the timing window. |
| Gameplay randomness | `rng.js`, `play/state.js` (`random()`) | Seeded streams (sfc32) for shot spots, aim wobble and where a moving green zone goes. |
| Leaderboard | `leaderboard.js` | Start tokens, the end-of-round board, sending scores, the board and player cards. |
| Sound | `audio.js`, `phrases.js`, `assets/voice/`, `assets/sfx/` | Music that builds, synthesised effects, recorded bounces, a sneaker squeak and footsteps (`tools/build_sfx.py` packs `art/sfx/`), announcer clips (device voice as fallback); lines about the player in he and she versions. |
| Effects | `fx.js`, `effects/`, `vendor/pixelfx/` | Chunky pixel effects layer over the court. |
| Players | `assets/characters/`, `players/recolor.js`, `players/builder.js`, `players/built.js`, `players/pixelkit.js`, `players/gear.js`, `players/slices.js` | Built-in sprites; builder bodies recoloured from region maps; sheets made from video (Orson): which way he faces the hoop from each spot (`faceHoop()` in `play/players.js`), his number and team name warped onto a face on his jersey (`pixelkit.js`). The work over a whole sheet (recolouring, the number, gear, height and build) is written once as steps (`slices.js`) and run either straight through or a slice of about 25 ms at a time with the page let in between, so a phone never freezes on a body, a colour or Play; the same code either way, so the same pixels. A builder player made ready for the game (`built.js`) is shared by the game and the builder, which makes it ahead while the kid is still choosing. Sprite sheets decode to ImageBitmaps, off the main thread (`loadImage` in `engine/download.js`). |
| Shared UI | `ui/` | Nav (the site bar on every page but the game), icons, styled dialogs, form helpers. |
| Ideas widget | `feedback/` | The "Got an idea?" button on each page. |
| Server address | `api.js` | Where the API is: this site's `/api`, the local Worker on localhost, or the live site from the iOS app. |
| iOS app | `ios/`, `capacitor.config.json`, `tools/app/prepare.mjs` | The same pages bundled into an app with Capacitor, opening on the game. |
| Haptics | `haptics.js` | A buzz on baskets and fire: Capacitor's Haptics in the app, the Vibration API on Android, and on iPhone Safari (no Vibration API) a hidden `<input switch>` flipped by clicking its label, which plays the system tick (iOS 18+). |
| Server | `worker/src/`: `index.ts` (entry point and router), `ideas.ts`, `players.ts`, `scores.ts`, `scoring.ts`, `progress.ts`, `admin.ts`, `access.ts`, `cache.ts`, `flags.ts`, `teams.ts`, `notify.ts`, `digest.ts`, `util.ts` | Ideas, votes and submissions; players; start tokens, scores, the boards and score cards (`scores.ts`); Top teams (`teams.ts`); coins, buying and pairing (`progress.ts`); the admin page and API; checking the Access sign-in token (`access.ts`); the edge cache for public reads (`cache.ts`); feature flags (`flags.ts`); the weekly ntfy; shared helpers (JSON, CORS, hashing, rate limits, Turnstile, rude-word filter). `scoring.ts` checks a sent game against the rules, with no database; it and the small rules pulled out of the handlers are tested on their own (`worker/test/`). |
| Art and voice tools | `tools/` | Character sheets, region maps, announcer clips, icons, share images. |

## Domain model

```mermaid
erDiagram
  apps ||--o{ ideas : "has"
  apps ||--o{ submissions : "sent about"
  ideas ||--o{ votes : "gets"
  ideas ||--o{ submissions : "approved or merged into"
  players ||..o{ scores : "played as (by id)"
  scores ||--o{ reports : "name reported"
  community_teams ||--o{ team_reports : "name reported"
  community_teams ||--o| blocked_team_names : "name blocked when hidden"
  progress ||--|{ progress_devices : "kept on"
  progress ||--o{ progress_games : "earned coins in"
  progress ||--o{ progress_items : "owns"
  progress ||--o{ pair_codes : "joined with"

  apps {
    text slug PK "basketball, shootaround-app, shootaround-both, new-game, website"
    text name "Shootaround, Shootaround app, Shootaround website and app, New games, The website"
  }
  submissions {
    int id PK
    text app FK
    text text "what the kid typed"
    text nickname
    text status "new, approved, merged, rejected"
    int idea_id FK
    text title "tidied draft"
    text description "tidied draft"
    text note "suggestion for the admin"
    int merge_into "suggested idea"
    text kept_at "kept as kind words"
  }
  ideas {
    int id PK
    text app FK
    text title
    text description
    text credit "Moni, Jude"
    text status "idea, planned, building, done, hidden"
    int votes "count of votes rows"
    text done_at "set when first marked done"
  }
  votes {
    int idea_id PK
    text voter PK "hashed device id, or submission:id"
  }
  players {
    int id PK
    text name
    text base "builder body"
    text skin_hair_jersey_team_shoes "five #rrggbb colours"
    text number "0-99 or none"
    text team_name "KINGS by default"
    text pronoun "he, she, or null (the body's)"
    real height_bulk "size: -1, -0.5, 0, 0.5 or 1, or null"
    text status "new, approved, hidden"
    text local_key "keyed hash of device + own player id"
  }
  scores {
    int id PK
    text mode "timed, survival, around, threes (3-point contest)"
    int score "points, or tenths of a second for around"
    text player "orson, a builder id, or me123 (own player)"
    text device "hashed device id"
    text nickname
    text log "shot log JSON"
    text flags "reasons it looks odd"
    int checked "admin has looked"
    text status "shown, hidden"
    text token "start token, used once"
    text version "game.js version"
    text team "the team it counts for (Top teams): an official name or c<id>, set when it's sent"
  }
  community_teams {
    int id PK
    text name "capitals, at most 10"
    text home_away "kit JSON: jersey, shorts, trim"
    text owner "the maker's board (like scores.device)"
    text code_hash "join code, keyed hash only"
    text listing "private (code to join), asked, listed (anyone can join), refused"
    text status "ok, hidden"
  }
  team_members {
    text board PK "a device's board (like scores.device)"
    int team_id PK
  }
  reports {
    int score_id PK "the board row reported"
    text ip_hash PK "hashed IP and day: one report each"
    int cleared "admin has acted on it"
  }
  team_reports {
    int team_id PK "the community team reported"
    text ip_hash PK "hashed IP and day: one report each"
    int cleared "admin has acted on it"
  }
  blocked_names {
    text squashed PK "the name as the filter compares it"
    text name "as typed"
    int score_id "the hidden game it came from"
  }
  blocked_team_names {
    text name PK "a hidden reported team's exact name"
    int team_id "the hidden team"
  }
  progress {
    int id PK
    int coins "to spend"
    int earned "all ever earned"
    text ball "ball style in use"
    text save "bests, streak, builder players, nickname (JSON)"
    text board "leaderboard id its devices share (scores.device)"
  }
  progress_devices {
    text key_hash PK "hashed random key in the browser"
    int progress_id FK
    text device_hash "this device's leaderboard id, hashed"
  }
  progress_games {
    text token PK "start token: one claim per game"
    int progress_id FK
    int coins
  }
  progress_items {
    int progress_id PK
    text item PK "shop item id"
  }
  pair_codes {
    text code_hash PK "hashed 8-letter code"
    int progress_id FK
    text expires_at "10 minutes"
  }
```

Terms used across the code:

- **Player:** who you play as. *Built-in* (Orson: `assets/characters/index.json`), *approved builder
  players* (`players` table, status `approved`, shown to everyone) and *own players* (made in the builder, kept
  in that browser only, ids like `me1793858104451`; their look travels with their scores as `base` + `colours`).
- **Size (build):** a builder player's `{ height, bulk }` from the builder's sliders, each -1, -0.5, 0, 0.5
  or 1 (0 is the body as drawn). Sent with the player (`build`), kept in the `players` table's `height` and
  `bulk` (null when none was sent) and returned as `build` (or null) by `GET /api/players`, so an approved
  player is the same size for everyone; own players keep it on the device.
- **Builder** (`players/`): three tabs under a preview that stays on screen: *Character* (skin and hair
  colour, with every body below as a card in those colours, so kids compare them before picking),
  *Team* (`players/teams.js`: the teams everyone has,
  Kings first, and community teams, below; each has a home and an away kit of jersey, shorts and trim; plus
  the player's number) and *Gear* (shoe colour, and what a kid baked from 3D can wear; the shop's ball styles are in the code but
  hidden, since no builder body holds a ball of its own to try one on). *Done* opens a sheet with
  the nickname and "Play now" (nothing is sent, so no robot check); under it, "Send to Orson" opens the step that sends them to Orson, and only then loads Turnstile. The cards load every body in the background. Own players have an edit pencil in the game's picker:
  `/games/shootaround/players/?edit=<id>` loads them (body, colours, team and kit, number, size) and saving keeps their id, even
  under a new name; one already sent (`sent` in the save) is told that sending again sends the new look. A send carries the own
  player's id and the device id (as `local_key`, a keyed hash), so sending the same player again replaces its
  request while it still waits (all checks first, then the swap in one batch); once approved, the new look waits
  as a request of its own.
- **Pronoun:** whether a player is a "he" or a "she", for the announcer's lines. Built-in players have it in
  `index.json` ("he"); builder players get their body's (`pronoun` in `assets/characters/bases/index.json`:
  ponytail and buns are "she", the rest "he"), unless the admin sets one of their own (the `players` table's
  `pronoun`, null meaning "the body's"). `phrases.js` writes lines about the player for a he,
  with a hand-written she version of each in `SHE`; `pickPhrase(category, pronoun)` uses the she version for a
  she, and skips those lines altogether for a player with neither. The pronoun is the player shooting now
  (`player.pronoun`, set by `useCharacter`), so in HORSE it follows each turn.
- **Device:** a random id kept in the browser, stored server-side only as a keyed hash. The leaderboard shows one
  row per device + player per mode, with the latest nickname (devices joined by a pairing code count as one).
- **Report:** anyone can tap the flag on someone else's leaderboard row (the board panel and the game-over
  board, never their own rows) to say the name isn't friendly: `POST /api/reports` with `{ scoreId }` and the
  X-Device header. One `reports` row per score per hashed IP (and day), so repeats are no-ops; a device
  reporting its own row is ignored; 30 a day per IP. Reported scores still on the board go to the top of the
  admin inbox ("Reported names", with the count) and the weekly ntfy count, until the admin renames the player,
  hides that game or presses "Looks fine" (`name-ok`), which mark the reports `cleared`. Rename and Looks fine
  clear every report on that device and player's games (one row, one name); Hide clears that game's only, so
  if their next best game shows with the same name it can be reported again.
- **Blocked name:** hiding a game while its name has open reports ("Hide and block name") adds the name to
  `blocked_names`, squashed like the rude-word filter (lower-case letters, look-alikes swapped back; names under
  3 letters aren't added). From then on `isUnfriendly` (`util.ts`) turns away any typed text containing it
  (nicknames, players, team names, ideas, `/api/check`), on top of the rude-word filter; each Worker instance
  keeps the list for a minute. The admin's Scores page lists them, with "Allow again".
- **Rate limits:** the `rate_limits` table counts calls to cheap routes (votes, the score preview, reports) per hashed IP
  per day, one upsert a call, so even toggling a vote uses up the day's allowance. The weekly cron clears old days.
- **Shot log:** one entry per shot, `[seconds in, three (1/0), made (1/0), release timing, ball kind]`. Release
  timing is measured in green-zone widths from the middle of the green (the top of the jump, unless the mode
  moves it); `|t| <= 0.5` is "let go in the green". Ball kind is 0 normal, 1 money, 2 rainbow. In a 3-point
  contest every shot is a three and the money balls are each rack's last ball (`contestBall`), not the token's.
- **Start token:** signed by the Worker when a game starts (`<ms>.<nonce>.<hmac>`), used once. Bonus balls are
  decided from it, so the server can check them.
- **Fire levels:** 3 in a row +1 a basket, 6 (purple) +2, 10 (blue supernova) +3: `FIRE_RULES` in
  `shared/rules.js`. `content/looks.js` adds how each looks and how much it widens the timing window.
- **Seed:** the start token also seeds the game's gameplay randomness (`rng.js`): one stream for where he shoots
  from, one for each shot's aim wobble, one for where a moving green zone goes (each stream is seeded by its
  name, so adding one doesn't change what the others give), so the same token and the same inputs give the same game. The streams
  are made at the game's first draw (the first release); if the token hasn't come back by then (or never does,
  offline) the game uses a random seed throughout. It's kept in `state.rngSeed`; `?debug` can set it with
  `window.game.setSeed()`. Effects, sounds and which announcer line plays stay on `Math.random`.
- **Instant replay:** after any game, the game-over screen's Replay button plays the game's best shot again
  in slow motion (a buzzer beater, else the most points, else a swish; the later one on a tie), then goes
  back. Nothing is recorded frame by frame: at each release `play/replay.js` keeps who shot from where, how
  far into the jump they let go, the ball's start (position and speed in court metres), its fire level and
  kind (`state.replayShots`, never sent). The physics has a fixed step and balls don't touch each other, so
  stepping the same start again gives the same flight exactly; `window.game.checkReplays()` in `?debug`
  re-flies every shot and checks each goes in or out as it did. A replay changes nothing about the score,
  the shot log or what's sent. It's drawn exactly as the game is: the gym stays open on its street after a game
  (`keepOpen` in `play/fold.js`), REPLAY flashes on the hoop wall's LED, and a sign at the bottom says who's
  shooting and how to skip (`.replay-tag`). `node tools/dev/verify.mjs play` plays each replay at phone, iPad (both
  ways up) and desktop size and checks it's drawn in the street, with its sign and REPLAY, and goes back to game
  over.
- **Saved progress and coins:** coins are earned only by playing, never bought: 1 a basket, 2 while on fire,
  5 for a money or rainbow ball that goes in (`coinsFor` in `shared/rules.js`). As a game ends (not in
  `?debug`) the game sends it to `POST /api/progress/games` with its start token and shot log; the Worker
  checks it exactly like a leaderboard score (`checkGame`, the token's age) and adds the coins once per token,
  whether or not the score ever goes on the board. A finished HORSE match has no score, so it earns a flat
  amount instead (`HORSE_MATCH` in `shared/rules.js`), checked only by the token's age (at least 30 seconds),
  for the device it was played on; a match quit from the pause earns nothing.
  The first coins make a `progress` and give the device a random key (`orson-progress-key` in the browser; the server keeps only a keyed hash). The game never
  throws the key away, whatever an answer says (a 404 can come from a wrong route as easily as from the
  server): it's the only way back to the coins and balls. No names,
  emails or passwords. Coins buy ball styles (`shared/shop.js`; the everyday ball's look, while money and
  rainbow balls keep theirs so they stand out). To carry progress to another device, one device asks for a
  pairing code (`/pair`: 8 letters and numbers, works once, for 10 minutes) and the other types it in
  (`/join`, 15 tries a day per IP); anything the joining device already had is added in, so nothing's lost.
  A lost device's coins can't be got back. All progress routes are POSTs with the key in the body (never in
  a URL) and are rate limited per IP.
- **What else travels with progress:** personal bests, the daily challenge streak, players made in the
  builder and the leaderboard nickname (`shared/save.js`). Each kept where it always was in the browser;
  `progress.js` gathers them into a save and sends it with the progress calls that read or earn (`/progress`
  at boot and when the shop opens, `/games`, `/join`). The Worker tidies it (known shapes and sizes only,
  rude names dropped), merges it into the stored copy (`progress.save`) and sends the result back, which the
  game merges in again and writes back to each place. Merging never loses anything: the better best (the
  fastest for Around the World), the streak from the device that did a challenge last, both devices' players
  (newest first, up to 6, one per name; removed ones are remembered so they stay gone), the nickname typed
  most recently. Players arriving from another device join the picker straight away. The save is only ever
  sent back to devices holding the key.
- **Leaderboard rows follow progress too:** the progress calls send the device's leaderboard id, and the
  Worker notes its hash against the key (`progress_devices.device_hash`). A progress has one shared id
  (`progress.board`, its first device's); `boardOf` in `scores.ts` sends every joined device's games there,
  and its own-row checks (the preview, not reporting yourself) use it too. Joining moves the joining device's
  earlier rows (and those of any devices it was already joined with) onto the shared id, so each player
  shows once, at their best across all their devices, with the latest nickname. A device with no progress
  keeps its own rows, as before. Each progress call also moves any rows still on the device's own id
  across (a score sent while it was joining), and a device's id is linked to one key only (its newest).
- **Two joins at once:** a join merges one progress into another in one batch whose every step only runs
  while both still exist. If another join merged either away a moment before (two devices typing each
  other's codes at once), nothing moves and the device is asked to get a new code (409), so no coins or
  devices end up in a progress that's gone.
- **Feature launch dates:** `FEATURE_FROM` in the Worker. Stats for a feature only show for games played after it.
- **Teams** (`worker/src/teams.ts`, `players/community.js`; out for everyone, no longer behind a flag). Two kinds: the six official teams (`TEAMS` in `shared/teams.js`) and **community teams** kids make in
  the builder (`community_teams`), clearly marked "Made by players". Every community team that isn't hidden is
  on Top teams. Friends join with an 8-character code shared in person (only a keyed hash is stored, so the
  maker's device keeps the code; a new code stops the old one), and there's no way to send one in the game.
  The maker can ask for anyone to be able to join without the code ("Who can join": Code to join / Anyone can
  join): Luke OKs it in the admin inbox ("Anyone can join?"), since it's who can walk in; those teams
  (`listing = 'listed'`) are in the builder's "Anyone can join" list, and their names are unique among listed
  and official teams. A new or renamed team can't take a name any team already has (official, or a
  community team that isn't hidden; any case): "There's already a team called GOATS. Try a different name."
  A device-only team with a taken name stays on the device until it's renamed. Teams that shared a name before
  that rule keep it: on Top teams a later one gets a small number (`tag`, 2, 3…, by when it was made among
  teams that aren't hidden). A device (its board, so paired devices count as one, and pairing
  moves its teams like its scores) makes at most 3, with Turnstile; a team can't take an official team's
  name. Codes look like `T-ABCD-EFGH`, never like a pairing code; only a hash is kept, so only the maker's
  device can show one (Luke can make a new one in admin). Per-IP daily limits fit a class on one school
  Wi-Fi: 20 teams made, 100 joins, and only wrong codes count towards the 15 that stop guessing. Joining
  means wearing the team's kit and name (`colours.teamId` on the player, kept on the device); a device is on
  a team in `team_members`. Luke can let anyone join, refuse a name, go back to code to join, rename, hide a
  team or make it a new code (Teams section); a hidden one is gone everywhere. The inbox's "Anyone can join?"
  card has no Hide: its other choices are "Keep code to join" (`unlist`, back to private, still on Top teams,
  and the maker can ask again) and "Not this name" (`refuse`: a new name before asking again).
- **Team names are public without Luke's OK first,** so they pass the rude-word filter when typed (and a
  blocked name never shows), and anyone can tap the flag on someone else's community team row on Top teams:
  `POST /api/teams/report` with `{ key, device }`, one `team_reports` row per team per hashed IP (and day),
  ignored from a device on that team, sharing the 30-a-day report limit with players' names. Reported teams go
  to the top of the admin inbox ("Reported team names") and the weekly ntfy count until Luke hides the team,
  renames it or presses "Looks fine" (`name-ok`), which clear its reports. Hiding a reported team blocks that
  exact name for new and renamed teams (`blocked_team_names`); unlike a player's blocked name it isn't matched
  inside other names, and another team that already had it stays until it's reported too. Show again unblocks it.
  The game asks for the device's own teams once a visit when Top teams opens, so its own rows never get the flag. The game asks `POST /api/teams/mine` once a visit when
  the device is on a community team (or a player wears one the device doesn't know yet, from saved
  progress). If one has gone, its players go into the device's team (else KINGS) and they're told; a
  renamed or re-kitted team's players take its new name and kit (`checkTeams` in `screens/team.js`).
  Leaving in the builder moves the device's saved players off the team straight away.
- **Teams only on a device ("drafts"):** before community teams, the builder kept a kid's own teams on the
  device (`orson-hoops-my-teams`, `players/teams.js`), and a team being made is one until Done. They count
  for nothing on Top teams (the server only knows official and community teams), so a player wearing one
  counts as not picked (`teamPicked`). Done on a new team makes it a code-to-join community team (and shows its
  code), unless the device has made 3 already (then Done keeps it as a draft). Any other draft becomes one
  by itself (`players/drafts.js`: `waitingDrafts`, `makeDraft`, shared by the builder and the game), one per
  robot check token, and every saved player wearing it (matched by name) wears the new team:
  - in the builder, once the robot check in the Team tab gives a token (`makeDrafts`);
  - in the game, in the background once a visit (`makeDraftsLater` in `screens/team.js`, after
    `checkTeams`): an invisible robot check (`appearance: "interaction-only"`) that stops if it wants a tap.
    The first game isn't held up. If a scored game needs the team before then, the question before it
    ("Make BULLS a team") has the robot check in it and makes the team, then the game starts.

  A draft named like an official team already counts for that team and stays. One the server refuses (an
  unfriendly name, the 3-team limit) stays, with why, and the question before a scored game opens the
  builder on it instead. Not in the iOS app (no builder there, and the robot check is untested in it).
- **Choosing a team:** no team is ever picked for a kid. The first time a device plays
  a scored game as Orson or someone else's approved player, it chooses the team those games count for
  (`screens/team.js`, kept as `orson-hoops-my-team`; the Team buttons on Choose your player and Choose a game
  change it). Orson and approved players wear it (`dressInTeam` in `play/players.js`: its home kit, shorts
  included, and its name on the jersey, KINGS as well; an approved player wears the kit they were sent in until one's chosen;
  only Orson's art from video can be recoloured, so with the older art he keeps his drawn kit). Their faces on
  Choose your player are drawn again in the new kit as soon as it changes (`onRedressed`); a face is one
  frame's head and shoulders and never shows the number or team name, while the leaderboard's faces show the
  kit each player was sent in (`boardLook`). It travels with
  saved progress (`team` in `shared/save.js`, the latest choice wins). Its own players' teams are picked only
  in the builder: a new one starts in the device's team, else in no team (plain grey, no name) and can't be
  saved until one's picked; saving marks it `teamPicked`. A player saved in KINGS before teams came out
  (where every player started) counts as not picked (`teamPicked` in `players/recolor.js`): the builder opens
  it with no team, and the game asks before its next scored game ("Pick Dude's team", `askPlayerTeam`).
  Choose a game's Team button, and that question, open the builder on that player's Team tab
  (`/games/shootaround/players/?edit=<id>&tab=team&back=modes`); saving goes back to Choose a game (`#modes`). A player whose
  community team is gone or left is left with no team, to pick again. Until then their games count for no
  team. The iOS app has no builder: its players from saved progress aren't asked and their Team button only shows.
- **Top teams:** per mode, this week and all time (`GET /api/teams`, edge-cached and cleared with the mode's
  board). The team is saved with each game when it's sent (`scores.team`) and never moves: the team the kid
  chose (their own player's, or the device's for anyone else), a community team only if the device is on
  it; games count from `FEATURE_FROM.teams`, when Top teams went live. A team's score is its 3 best devices
  added up (`TEAM_COUNTS`), each device once at its best game for that team, so a big team can't win by
  numbers and one kid can't fill all 3; in Around the World the 3 best times add up and teams with all 3 come
  first. It shows the 10 best teams, official and community (never a hidden team or a blocked name), from
  shown games played from `FEATURE_FROM.teams` (every team's, code-to-join ones too, so changing who can join
  never changes which games count); a team the device is on that's further down gets a "Your
  team" row with its place (`POST /api/teams/players`; the counting behind it is kept 30 s in the edge cache
  under `/api/teams-rank`, which no request is answered from, and cleared with the board). Rows show the top
  player's face; tapping one lists the team's players with the 3 that count marked: nicknames only for
  players already on that players' board (others are a face and a score; a code-to-join team's members see
  each other's), each with the report flag. In the game a Players / Teams
  switch on the leaderboard (`renderTeams` in `leaderboard.js`).

## Courts

A court is an entry in `content/courts.js`: its art (the court image and the hoop front drawn over the ball),
how the art maps to metres (origin, one metre along each floor direction, pixels per metre of height), the room's
size, the rim and backboard, the painted 3-point line (distance every 10 degrees, since it isn't a circle), the
default spot, and physics settings (gravity, optional wind). `engine/court.js` and `engine/physics.js` export
the active court's numbers as live bindings (`RIM`, `BOARD`, `GRAVITY`, ...), so the rest of the code reads
them as before; `play/court.js` `useCourt(id)` switches all of it (and the art) at once. Players only get the
gym for now. The test courts (`test: true`, the gym with low gravity or wind) are only reachable from `?debug`:
`await window.game.setCourt("gym-low-gravity")` before starting a game, or `?debug&court=<id>` to start on it. A
new court needs its own art, and a look at the Around the World spots (`content/around.js`), which are placed
round the hoop by angle and distance.

The gym (`gym`) is pixel art built in Blender (`art/iso/gym/`, see `docs/art/isometric.md`): 2400 court pixels,
a smaller glass board, one rack by the bench. The first, painted gym isn't played any more: its numbers stay as
`REFERENCE_COURTS["gym-old"]` in `content/courts.js`, only for the art check (`tools/pixelart/iso_eval.py`). Its
`contest` gives the 3-point contest its own look: while the contest is played (`contestArt` in `modes/threes.js`),
`play/scene.js` swaps the court picture for the contest one (`art/iso/gym-contest/`: the racks' shadows in the
floor, no racks), and `modes/threes.js` draws each rack from its baked picture for the number of balls left
(`assets/props/rack/`), inside the arc and pointing at the hoop. The spots he shoots from stay `RACK_LAYOUT`'s.

**Loading.** The page starts as `assets/courts/gym/loading.webp` (`games/shootaround/index.html`, preloaded): the
gym shut on its street in one picture at art pixels, placed exactly where the game then draws the same scene, which
takes it away once it has drawn (`dropLoading` in `play/scene.js`). The title's words are on the gym itself: the
billboard on its roof says Shootaround, and an LED sign on its left wall shows the loading bar and then flashes Tap
to play (`titleSign` in `play/scene.js`, `engine/ledboard.js`); the page's own title and Tap to play stay for screen
readers, and show as they are only on a court without the sign, or if the game couldn't load.

**The box opening** (`play/fold.js`). The gym also comes shut as a box (`panels`: `assets/courts/gym/panels.json`,
written by `tools/pixelart/iso_export.py` from `art/iso/gym-box/`: the thick front walls from outside, the roof, and
plain walls for the front walls' insides). Out of a game the gym stands shut on its street (the title and the menus; a finished game and its replay show
the court open). Every game (`startGame` in `play/round.js`) starts with the box shut and
a big START button lying on one half of its roof, clear of the split, which folds away with that half (`placeStart` in `play/scene.js`); the clock and shots wait (`opening()` in
`canShoot` and the clock). START, a tap anywhere or Space (`press` in `game.js`) opens it (`openBox`): the roof
splits in two down the middle, each half folds back over its back wall and drops behind it, and the front walls
fold down outwards until they lie flat, where they stay for the game; the game's start sound and call wait for
it. The box is drawn on its own canvas over the whole screen (`.box-layer`, redrawn only when it changes), so the
walls can lie beyond the court's square, over the court picture, which stays as it is. A flat panel turning about
its hinge is the same picture under one affine transform; past the angle where the camera sees its other side, a
front wall shows a plain wall picture moved to the front and a roof half a plain ceiling, and the walls' thickness
is drawn as flat faces. In Free play the joystick and shoot button (`play/controls.js`) lie on the flat front walls,
the joystick on the left and the shoot button on the right, standing up off them (`placeControls` in
`play/scene.js`). While the box shows, the street round the gym and the sky (`art/iso/street/`, written as one picture,
`assets/courts/gym/street.webp`) are drawn behind the court on another screen-sized canvas, and the street covers
the sides of the floor slab so the gym stands on it. On a tall screen the court zooms in as the box opens, until
the corners of the court's lines touch the sides of the screen (`.zoomed` in `styles.css`). Reduced motion opens it
at once. A pixel-art court gives `scoreboard` (where the scoreboard prop hangs and its
face, from the prop's `prop.json`):
`engine/pixelboard.js` works out which art pixels of the court show each face pixel, and repaints them with the
mode's labels (a 3x5 pixel font) and lit digit segments whenever the score changes.
It can also give `led`, a long LED screen along the top of the hoop wall: `engine/ledboard.js` repaints its art
pixels the same way, and the announcer's calls (`state.banner`) light up on it in 5x7 LED letters while the room
can be seen, scrolling once across it when they're too long (a few words at a time with reduced motion). While
the box is shut or opening, or on a court without one, the call is drawn big over the court instead
(`drawBanner` in `engine/draw.js`).
HORSE's letters are on the side wall too (`horseBoard`, `engine/letterboard.js`): a board under the windows with
each player's name and five tiles, the ones they've got lit red and the shooter's name yellow, repainted on the
court's art pixels the same way (`wallFace` in `engine/ledboard.js`). It's drawn by the mode's `drawWall` hook,
behind the players.

## Player attributes

What each player is good at, in `content/attributes.js` (`PLAYER_ATTRIBUTES`, by player id): `timing` (the green
zone's width, times this), `jump` (metres higher at the top of the jump: drawn higher, and the ball leaves from
there) and `three` (on a 3-pointer, timing mistakes and wobble are divided by this). Everyone is neutral
(`timing: 1, jump: 0, three: 1`, exactly how the game always played) until values are set there; players made on
a device are always neutral. The picker shows a player's skills only when they have some. The server needs no
change: it checks scores from the shot log, and the release timing in the log is measured in that player's own
green-zone widths.

## Feature flags

Things that are built but not out yet are hidden behind a feature flag until Luke switches them on, so
`main` can ship while they're finished. No outside service: the list is `shared/flags.js` (a key, a name,
what it hides, and the modes or builder bodies it covers), and the `flags` table (`0022_flags.sql`) holds
the ones switched on or off, and which idea each delivers. A flag with no row is off.

- **Admin:** the Flags section (`/admin/flags`) lists every flag with what it hides, its idea and a switch
  (`GET` and `POST /api/admin/flags`, behind Access and the token check like every admin change). Each idea
  on the Ideas section has the same link from its side.
- **Ideas:** a flag can be linked to the idea it delivers (optional: many ideas won't map to one flag, and
  flags like `baked` don't come from an idea). While the flag is off, `GET /api/ideas` marks the idea
  `coming_soon` and the board shows "Coming soon" (never the flag's name). Switching the flag on marks the
  idea done and sets its `done_at` if it has none, so there's no separate step; a hidden idea stays hidden.
- **Public:** `GET /api/flags` answers `{ flags: { key: true/false } }`, edge-cached like the boards (a change
  clears it here; elsewhere it's up to a minute old).
- **Game and builder:** `flags.js` uses the copy kept on the device straight away (so a page never waits
  for the server, and it works offline: the service worker never caches `/api`); a copy over 10 minutes
  old is refreshed in the background for the next page. Only a first visit waits for the server (up to
  1.5 s), else everything is off, so nothing unreleased leaks. So each device asks at most once every
  10 minutes (a Worker request on the free tier; the answer comes from the edge cache, not D1), and a flag
  switched on reaches a device on its next page after that. Switching one in admin clears that browser's
  copy, so Luke sees it at once. `flagOn(key)` says whether to show it; `released(key)` whether
  it's really out (so what it sends will count). For testing, a `?flags=` list changes only the flags it names
  (`applyFlagList` in `shared/flags.js`): `?flags=christmas` adds one to what the server has on, `?flags=-freeplay`
  takes one off, `?flags=all` is every flag and `?flags=none` none (`?flags=none,gear` is gear alone). It lasts for
  the rest of the browser tab (kept in sessionStorage, as the game's links drop the query; `?flags=server` ends
  it). `?debug` turns on all of them, and a list with it changes that (`?debug&flags=none` is test mode with
  everything off); the server still refuses what they'd send.
- **Server:** the Worker refuses a score, a preview or coins for a mode whose flag is off
  (`requireModeOut`), a builder player with a hidden body (`requireBodyOut`), and a player with a size (no
  body changes size). It reads the table at most every 10 s per isolate.

The flags now:
- `threepoint` (the 3-point contest) and `freeplay` (Free play): their cards, tabs and help.
- `gear` (what kids baked from 3D wear: caps, a beanie, a headband, glasses, goggles, face paint, wristbands, a sleeve,
  long socks, high-tops, flame shoes, jersey prints and a hoodie; only shows with `baked`).
- `baked` (the kids baked from our own 3D model, `tools/art3d/`): Orson is drawn as one (`loadRoster()` gives Orson
  the `baked` entry's sheet, which is never a player of its own), and so is every builder body
  (`useBakedKid()`: an entry in the bodies list with `as: "<body>"` takes that body's place). Off, all are
  as drawn, and Orson is his art from video (`?old` plays his earlier art, `assets/sprites.webp`). A kid's gear goes on before his colours (`patchGearSteps` in `players/gear.js`), and his number prints
  on patches the bake wrote (`faces`).
- `christmas` (Christmas on the game as it is; switched off again after Christmas). Four things, and nothing that
  scores:
  - **Decorations:** a court's `christmas` pictures (`content/courts.js`; the gym's are
    `assets/courts/gym/christmas.webp`, drawn in art pixels by `tools/pixelart/christmas_gym.py`: lights, a
    garland, a wreath, tinsel, a tree) is an `<img>` over the court art and under the game's canvas
    (`play/christmas.js`), so players, balls, the rim and the timing bar are always drawn over it. The shut box
    (the title and menus) wears `christmas-out-left`, `-right` and `-roof` (snow along the walls' tops, lights, a
    wreath on each wall; drifts, a snowman and lights on the roof), laid on by `dressBox()` in `play/fold.js`. Each
    has a `-2` with the other bulbs lit, and the two sets swap every 0.7 s so the lights twinkle (not with
    reduced motion).
  - **Snow** (`effects/snow.js`): its own small canvas, one pixel for each art pixel of the screen, behind the
    court picture, so it only shows on the street outside the walls. At most 220 flakes moved 15 times a second;
    drawn once and left still with reduced motion. `play/scene.js` only calls `dressCourt()` in
    `play/christmas.js` while the flag is on: off, none of it runs and none of its pictures are fetched (its code,
    about 1 KB, is in the game's bundle).
  - **Snow off the Snowball** (`effects/ball-snow.js`, one of `fx.js`'s effects): while their ball is the Snowball,
    a plain ball in flight sheds flakes along its path and a puff when it hits something (`ballTrail()` in
    `play/replay.js`, used by the round and the replay; fire takes its place while they're on fire; none with
    reduced motion). It needs no flag: the ball is theirs for good.
  - **Limited-edition things** (`LIMITED` in `shared/shop.js`: the Snowball and Candy cane balls and the Santa
    hat, each with its flag and a last day): `onSale()` is true only with the flag on and the last day not over
    everywhere. The shop and the builder show a limited thing while it's on sale (marked "Limited") or once it's
    theirs (`inShop()` in `progress.js`); the Worker's `buy` refuses it otherwise ("That one isn't in the shop
    right now."). Owning one is never checked against the flag: `progress_items` keeps it, and using a ball or
    wearing gear only asks whether it's theirs. The Santa hat is gear (so it also needs `gear` and `baked`), with
    colours of its own (`fixed` in `content/gear.json`) instead of the player's; its layers were made over the
    kids' sheets as they are (`bake_toon.py layer`), without packing the kids again.

Jogging between shots, facing the hoop from each side and the extra moves aren't flagged on their own: the
game only does them when the player's sheet has those moves (`canJog()`, `hasMove()`), so with
`baked` off the drawn builder bodies move as before. To retire a flag once something is out for good, take out
its checks, then its entry. Anything a flag reveals that scores or shows on a card still follows
`FEATURE_FROM` in `worker/src/scores.ts`: it counts from when it went live.

## Admin stats

The admin's Stats tab (`/admin/stats`, `worker/src/stats.ts`) shows the last 30 days of use and feature
adoption, worked out from what's already saved, so nothing new is collected from players and nothing goes to
another service:

- **Games** are the coin claims in `progress_games` (every finished game played online, HORSE included).
- **Saves** stand in for players: one `progress` is a device, or devices joined with a code. Active saves
  today, this week and this month; saves that came back on another day; saves made 1 to 5 weeks ago that
  played again a week after their first game.
- **Features** are counted over the saves that played: on a leaderboard (`scores.device = progress.board`),
  daily challenge (the save's `daily.done`), bought or using a ball, made a player (the save's `players`),
  joined with a code (more than one `progress_devices` row), played HORSE. Leaderboard sends add how people
  play (input), who they play as and which game versions are about.
- **Page views** come from Cloudflare's own analytics (sampled, no cookies). Cloudflare keeps them about a
  month, so the daily cron (00:30 UTC) copies each page's views and visits into `page_views` with a token
  that can only read this zone's analytics (`CF_ANALYTICS_TOKEN`). Working out the stats copies them too
  (from the last day copied to today), so a new day shows straight away; if Cloudflare fails, the page says
  why and shows the rest.

Only totals are shown, never one save's history. It's admin-only (Access plus the token check), indexed by
day (`0016_stats.sql`), and the answer is reused for 5 minutes, so the cost doesn't grow with players.

## How a score gets on the board

```mermaid
sequenceDiagram
  participant G as Game
  participant W as Worker
  participant D as D1
  G->>W: POST /api/games
  W-->>G: signed start token
  Note over G: play, logging every shot<br/>(bonus balls come from the token)
  G->>W: POST /api/scores/preview (score, nickname)
  W->>D: where would it land this week?
  W-->>G: the board around them, or "your best stays"
  G->>W: POST /api/scores (token, shot log, score, Turnstile)
  W->>W: reject the impossible: bad or reused token, too soon,<br/>score not matching its shots, bonus balls the token didn't give,<br/>shots too close together, debug mode
  W->>W: flag the odd: script-like timing, big jump on the device's best,<br/>first game straight into the week's top 3, too-quick trip, lucky token
  W->>D: insert (status shown, flags)
  W-->>G: rank
  Note over D: flagged scores show in the admin inbox<br/>until marked fine or hidden
```

The game and the Worker use the same scoring rules from `shared/rules.js` (`recountScore`, `ballKind`,
`ballPoints`, `FIRE_RULES`, modes), so the server recounts a game exactly as the game scored it. The checks in
the middle are `checkGame` and `oddFlags` in `worker/src/scoring.ts`.

The Leaderboard screen shows each board's top 10 (`GET /api/scores`, cached briefly). When this device's best game
on that board (from the games it sent, kept in the browser) is further down, the game also asks
`GET /api/scores/around?mode&range&score` and shows "Your place": the two players above and below that score, with
its own row between them (`drawNear` in `leaderboard.js`). No device id is sent, so the answer is the same for
everyone asking about that score and is cached briefly too (`cache.ts`), and it's limited per IP. Neither it nor the
game-over preview reads the board: `nearScore` in `worker/src/scores.ts` counts the scores better than it (at most
2000; further down, it doesn't give a place), reads the 30 nearest scores each way on the `scores_mode_score` index,
then those players' bests on `scores_device`. On a board of 20,000 games that's a few hundred rows a miss, where
reading the board was about 86,000.

In the admin's Scores tab a score can be hidden, kept, or renamed: a new nickname (checked like a player's
own) goes on every game by that device and player, since the board shows them as one row. Names someone
reported (see **Report** above) show in the inbox with the rename box open and a "Looks fine" button.

## How an idea becomes a feature

```mermaid
stateDiagram-v2
  [*] --> Inbox: kid sends an idea (Turnstile, rude-word filter)
  Inbox --> Board: Add to board (title, description, credit)
  Inbox --> Merged: Add to an existing idea<br/>(can edit it, upvote, credit the sender)
  Inbox --> Rejected
  Inbox --> KindWords: Keep as kind words<br/>(a compliment, off the board, kept to read)
  Board --> Planned
  Planned --> Done: released (done_at set)
  Board --> Done
  Board --> Hidden
  Merged --> [*]
  Rejected --> [*]
  KindWords --> [*]
  Done --> [*]
```

Kids upvote ideas on `/ideas/` (one vote per idea per device). The admin can move an idea to another game or
app, and edit any of its fields.

Ideas for the Shootaround app (the paid game on iPhone and iPad, built outside this repo) are their own
category, `shootaround-app`, apart from the game on the website (`basketball`). Kids see one Shootaround
with a second choice under it (`feedback/places.js`): on the board, picking Shootaround shows Both, Website
and App; in Got an idea?, picking Shootaround shows Website and App. The admin lists the two as separate
categories, and moves an idea by changing its game. A third category, `shootaround-both`, is for an idea
that is in the website's game and the app alike: only the admin files an idea there, it shows under Website
and under App with a "Website and app" label, and Got an idea? never offers it. The app doesn't link to the board: kids reach it from
the website. On the board, Got an idea? starts on what its filter buttons are showing (Shootaround on the
website while they show All or Both), so an idea sent while looking at the app's ideas is filed under the
app.

## The game's screens

```mermaid
stateDiagram-v2
  [*] --> Title
  Title --> ChooseGame: tap or Space
  ChooseGame --> ChoosePlayer: the first time, or HORSE
  ChooseGame --> Playing: a player chosen before
  ChoosePlayer --> Playing
  ChoosePlayer --> Turn: HORSE, 2 to 4 players, Start
  Turn --> Playing: Ready (the leader picks a spot)
  Playing --> Turn: HORSE, after each shot ("Pass to Jethro!")
  Turn --> Title: Quit
  Playing --> GameOver: time up / first miss / last spot / one left without HORSE
  Playing --> ChooseGame: Free play - Escape or back
  GameOver --> Playing: Play again
  GameOver --> Replay: Replay (best shot, slow motion)
  Replay --> GameOver: done, or tap to skip
  GameOver --> ChooseGame: Change game
  GameOver --> ChoosePlayer: Change player
  GameOver --> Title: Close
  ChooseGame --> Title: Back
  ChoosePlayer --> ChooseGame: Back
  Playing --> Paused: pause button, Escape, or leaving the app or tab
  Paused --> Playing: Resume / Restart
  Paused --> Title: Quit
  Title --> Menu: menu button
  Menu --> ChooseGame: Play
```

The menu, help, the leaderboard and the shop open over any of these and return to where they were.

In the code these are `state.phase`, and `PHASES` in `play/state.js` lists where each can go (the title is
always allowed); change it only with `setPhase()`, which warns about a move the table doesn't list (an
error in `?debug`). Between Playing and GameOver there's a short `ending` phase: time's up (or the game is
decided), balls already in the air still count, and no new shot can start. A shot can only be taken while
`canShoot()` (playing, not paused), so every ball that can score is in the shot log, and a ball is called
made or missed once: a ball still sitting on the rim isn't called until it drops in (it counts) or
falls off, or just before it's cleared away (5 seconds), and a ball called a miss can't count later. Both keep the
score the game shows equal to the server's recount of its shot log.

**The page is laid out like an app**, the same on the web and in the iOS app (`games/shootaround/index.html`,
the game page section of `styles.css`). There's no site bar: the website's pages are links at the bottom of
the menu, which the iOS app leaves out (`IN_APP`). The page fills the screen inside the safe areas and never
scrolls. The court (`#stage`, a square) is as big as fits in the middle: on a tall screen, less a row of
buttons above and the same space below; on a wide screen, less a column each side. Never less than 85% of
the most that fits, so on a nearly square screen the buttons sit over the court's empty top corners. The
buttons are in the top corners (menu, leaderboard and shop on the left; how to play, music and sound on the
right); mid-game only pause, music and sound stay. Pausing stops the game's update (`state.paused`), so the clock and the ball freeze; quitting sends nothing. The bottom corners are kept free for thumbs and, later, a
joystick and buttons. The score and clock stay on the wall scoreboard in the court art. Every other screen
is a sheet that fills the whole screen, with its heading stuck to the top and back (or close) at the top
left; Escape does the same as that button. The whole page takes presses, so a thumb can hold anywhere
outside the buttons and sheets.

**HORSE (pass and play)** is a mode (`modes/horse.js`) with a few optional hooks no other mode uses
(documented in `modes/index.js`): `passAndPlay` makes choosing a player pick 2 to 4 players in turn order
(the same picker, remembered as `orson-hoops-team`), `setPlayers` and `begin` start it, and between shots
the phase is `turn`, where the game calls the mode's `betweenTurns(dt)` and the turn screen
(`screens/horse.js`) shows who's up, everyone's letters and the spot on a little map of the court. The leader
picks a spot (one is picked at random to start from, from the seeded "spots" stream); if they make it, each
other player still in has to make the same shot or get a letter; a missed lead shot passes the lead on.
Each turn plays as that player without changing the device's chosen player (`useCharacter(id, { remember:
false })`; the title and choose-a-game screens switch back). There's no fire (every shot is the same for
everyone), no bonus balls, no best, no daily challenge and no leaderboard; a finished match does get a start token and earns flat coins
(see saved progress above), so it's counted in the admin's stats like any other game.

## Players' art

```mermaid
flowchart LR
  T["art/character-template.png<br/>14 poses, 16:9"] --> S["sheet drawn by Luke<br/>art/characters/…jpg"]
  S --> BC["tools/build_character.py<br/>cut out, scale, pack"]
  BC --> A["sprites.webp + sprites.json<br/>+ thumb.webp"]
  BC -- "--base" --> R["tools/build_regions.py<br/>skin, hair, jersey, team, shoes"]
  R --> M["regions.png + region colours"]
  A & M --> RC["players/recolor.js<br/>in the browser"]
  RC --> P["a builder player in their colours"]
```

Orson is made from generated videos instead (green screen, one move and direction each, listed in
`art/video/orson.json`):

```mermaid
flowchart LR
  V["videos: dribble, turn, shots<br/>per direction"] --> B["tools/pixelart/video_body.py"]
  B --> PX["orson-pixel/: one colour per art pixel,<br/>parts, jersey faces"]
  B --> FD["orson-detail/: full detail sheet<br/>+ regions.png"]
  PX & FD --> G["play/players.js<br/>faces the hoop, recolours,<br/>prints number and name"]
```

- **Moves per direction:** the game's moves are named by facing (`dribble-bl`, `jump-b`, ...); `faceHoop()`
  picks one of eight ways from where he stands: whichever is nearest the hoop's direction on screen, with
  the diagonals along the court's own lines (flatter than 45°, as the isometric art draws them). A move not
  drawn that way uses the nearest way it is drawn, then the plain name. Orson dribbles back-right, right,
  front-left and front-right from their videos; he shoots front-left from its video, and his back-right,
  right and front-right shots are his back-left, left and front-left shots mirrored.
- **Number and team name:** each frame has a four-cornered face laid on his jersey, smoothed across the
  move; the text is set flat in the pixel font and warped onto it, only where jersey shows
  (`players/pixelkit.js`). The full-detail sheet borrows the faces from its pixel-art twin.
  `tools/dev/check_prints.mjs` checks every frame keeps the print on the jersey.
- **Recolouring:** the full-detail sheet has a `regions.png` like the builder bodies; `?jersey=...&number=`
  on the game URL tries a kit on Orson.
- **Kits: jersey, shorts and trim.** The region map has one "team" region for the jersey's trim and the
  shorts. `recolor()` splits it when a player has `shorts` of their own: team pixels within 4 pixels of the
  jersey are the trim (and the number's ink), the rest the shorts (`shortsMask()`, once per sheet). No
  `shorts` (players made before, the `players` table's null): the shorts are the team colour, as before.
- **Shade ramps** (`players/shades.js`, used by `recolor()` for hair only): the hair's pixels are ranked by
  lightness within each frame (worked out once per sheet, contrast-limited so flat areas don't go blotchy; a
  frame showing little hair leans on the whole sheet's ranks), so hair that's lighter in some video frames
  than others doesn't flicker.
  A chosen colour becomes 6 shades in OKLCH (three shadows, the colour, two highlights; squeezed near black
  or white rather than greyed), and a 256-entry table maps each pixel's lightness to its place on that ramp,
  so black hair keeps its curls and blonde stays blonde. Skin, kit and shoes keep the plain scaling, which
  leaves eyes and freckles drawn on the skin as they are.

### Kids baked from 3D

The way new players and gear are made (`tools/art3d/`, the `bake-player` skill). A kid is a file of numbers
(`tools/art3d/kids/<id>.py`: colours, build, head, hair); `bake_kid.py` models him in Blender, rigs and poses
him, and renders two passes a frame; `bake_toon.py` turns them into shaded, outlined pixel art.

```mermaid
flowchart LR
  K["kids/&lt;id&gt;.py<br/>numbers"] --> B["bake_kid.py (Blender)<br/>model, rig, moves, 8 directions"]
  B --> T["bake_toon.py<br/>toon shading, outlines, face"]
  T --> S["assets/characters/&lt;id&gt;/<br/>sheet, region map, sprites.json"]
  B -- "again, wearing an item" --> G["gear layer<br/>assets/characters/gear/&lt;item&gt;/&lt;kid&gt;"]
```

- **So far:** ten kids behind the `baked` flag, one for each builder body (an entry in
  `assets/characters/baked.json`, their own list, with `as: "<body>"`; read only with the flag on); Orson is drawn as the first,
  `baked`, who is also Spiky. They share a skeleton and every move, and differ in their colours, their
  hair (`pieces` for a ponytail, buns, braids' ends, a mullet's back), their build and jaw (`BUILD` and
  `FACE_ROWS_OF` in `kids/baked.py`), their face (`LOOK`: lashes, brows, mouth, freckles, blush) and what two
  of them always wear (`WEARS`: glasses, a backwards cap; the body drawn as Headband is baked as Wavy, a boy
  with long hair, and his headband is gear). Glasses and Cap are `retired` in
  `baked.json`: glasses and caps are gear any kid can wear, so those two bodies aren't on the builder's wall
  (a player who already has one still sees it). Plain glasses are drawn on the face by `stamp_face`
  (`STAMPED` in `bake_toon.py`), not modelled, and so is face paint, so their gear layers need no bake of their own. Without the flag every body is its hand-drawn sheet and
  Orson his sheet from video.
- **The sheet** is true pixel art (`meta.pixel`, 5 court pixels to an art pixel), small enough that it needs
  no smaller copies for phones. Its region map marks skin, hair, jersey, team and shoes in red and his shorts
  in green (`shortsMap`), so they recolour like any builder body.
- **Number and team name** print on chest and back patches the bake wrote for each frame (`faces` in
  `sprites.json`; `regionFaceLayersSteps` in `players/pixelkit.js`), on a layer finer than the art.
- **Gear** (`content/gear.json`) is a layer over the kid, never part of the body: he's baked again wearing the
  item and only what changes is kept (the item's pixels, the body pixels it hides, and bits of him that look
  different under it). `patchGearSteps` in `players/gear.js` puts worn items into his sheet and region map
  before he's recoloured. Picked in the builder's Gear tab (only items `ready` for that kid; the `gear` flag);
  `?debug&gear=cap` tries one (only in test mode: anywhere else a link would be gear for free). Fourteen items are modelled, each once for every kid: cap, backwards cap, beanie, headband,
  sunglasses, goggles, wristbands, an arm sleeve, long socks, high-tops, flame shoes, a hoodie and two jersey
  prints (stripes beside his number, a lightning bolt on each side of him: his number keeps his chest and back,
  since it prints only on jersey pixels; the hoodie covers it). Glasses and face paint are drawn on his face. A kid's own player made on the Headband body before gear (nothing saved for what they wear) keeps the band and owns it on that player (`cameWith` in `players/gear.js`); a sent-in player wears only what's stored with them. Gear is bought with coins
  like a ball style (`GEAR_PRICES` in `shared/shop.js`; the Worker's `/api/progress/buy` checks the price and
  the `gear` flag): tapping an item they don't have tries it on, with Buy or Cancel. The game's shop (`screens/shop.js`) sells the same gear under its balls while the `gear` and `baked` flags are on, shown on one of the builder's kids; it's put on in the builder. Bought once, it's theirs
  for every player they make, and only bought gear is saved with a player (on their device and in their save).
  A player sent in takes their gear with them (`gear` on the server's `players`, JSON `{ slot: item }`; the Worker
  refuses any while the `gear` flag is off): the admin draws them wearing it, and once approved everyone who picks
  them sees it (`GET /api/players`). The Worker tidies it like a save (`parseGear` in `worker/src/players.ts`: known
  slots, items with a price, each once) and keeps only what's theirs (`theirGear`): items bought with the coins of
  the device's key, which the builder sends along (`ownedGear` in `worker/src/progress.ts`), or what the body came
  with (`GEAR_CAME_WITH` in `shared/shop.js`). Anything else is left off and the player still goes in. In the
  admin, a player's editor has a choice per slot to change or take off what they wear (not checked against what
  the kid bought: it's Luke's choice).
- **Moves:** idle, turn, dribble, run, gather, jump, release, recover, start, in 8 directions. The game uses
  the extra moves when a sheet has them (`canJog()`, `hasMove()` in `play/players.js`). The jump, release,
  landing (recover) and pick-up (start) are drawn at two frames for each of the game's (`steps` in
  `sprites.json`): `frameCount()` still counts the game's frames, so the timing a shot is judged by is the
  same, and `currentFrame()` shows two in the time of one. The run plays at the speed he's moving and he
  eases in and out of it between spots (`runPace`, `alongPath` in `play/round.js`).

### Sheets of every kind

- **Sheet sizes** (the roster entry's `sizes`, `pixels`, `maxPixels`; made by `tools/pixelart/sheet_sizes.py`
  at the end of `video_bases.py`): Orson's sheet from video also comes at `small` (2/3). A size is only used
  where it loses nothing: `pickSize()` in `players/recolor.js` takes `k`, the screen pixels per full-sheet
  pixel where it's drawn, and picks the smallest size whose pixels aren't drawn enlarged, else full. The game
  works `k` out from its court's canvas (`gameScale()`) and checks again when the court is resized
  (`recheckSheet()`). On iOS a canvas holds at most 16.7 megapixels; `npm run check` fails if any sheet iOS
  could load is over. `?small` and `?full` try a size.
- **Orson's number and team name** come from his pixel twin's jersey faces (`printsFrom`,
  `assets/characters/orson-pixel/`), placed per frame by `video_body.py`.
- **The held ball:** where a sheet has `meta.balls` (Orson from video), the game draws its own ball in his
  hands, behind his fingers (`drawPlayer()` in `play/scene.js`), so the shop's ball styles show. A drawn or
  baked body's ball is part of its art.
- **Building a player** (`loadBuilt()` in `players/built.js`, `repaint()` in the builder) works on pixels
  already on the CPU. Picker and leaderboard faces recolour only their card frame (`thumbnail()`), never the
  whole sheet. The shoes for the fire are found per frame from the region map (`feetIn()` in `engine/draw.js`).
- **Boot** shows the title while the chosen player's sheet loads (`playerReady` in `game.js`); choosing a
  player waits for it, and only the latest one asked for is used.
- **Kept between visits** (`play/kept.js`): a finished builder player's sheet and frame list go in Cache
  Storage (`built-players`, the newest 6), named by a hash of the sheets' stamps, the colours, the gear and the
  code that builds players. The builder makes it ahead (`prepareBuilt` in `players/built.js`), so the game
  finds it ready. A pixel sheet with a number layer is built each time instead (the layer is finer than the art).

## How work gets from a session to live

```mermaid
flowchart LR
  W["Worker session<br/>(own worktree)"] -- ready --> R["check, review<br/>(fresh reviewer),<br/>merge note, links"]
  R --> C["Coordinator merges<br/>into its own branch,<br/>npm run check"]
  C --> L["Luke looks"]
  L -- "go live" --> G["go-live skill"]
```

- **`npm run check`** (`tools/dev/check.mjs`): build, Worker tests and types, and house-rule greps (no emoji,
  no native dialogs, new `innerHTML` only with constant text, card stats in `FEATURE_FROM`, a clip for every
  announcer line, no secrets files). `docs/rules.md` pairs each house rule with what enforces it.
- **Skills** (`.claude/skills/`): `verify` (the agent's eyes), `review` (a reviewer that isn't the implementer,
  using `docs/coding-standards.md`), `pr` (the merge note: door, blast radius, before/after; facts from
  `tools/dev/blast_radius.mjs`), `ready`, `coordinate`, `retro` (repeated corrections become checks).
- **Outer loop:** triggers make lists and Luke decides. The weekly digest (`worker/src/digest.ts`, Monday
  cron, before the ntfy nudge) snapshots odd games still unchecked and names with open reports into `digests`;
  the newest unseen one is a card at the top of the admin inbox until "Got it" (`POST /api/admin/digests/:id`).
  It never changes the board. The `ideas-triage` skill writes to the live inbox only on Luke's yes per item;
  the `dependabot` skill checks a Dependabot PR locally and writes a merge note, and Luke merges.
- A `SessionStart` hook (`tools/dev/behind.sh`) says how far a worktree is behind `main`.

## Going live

Database migration first, then the Worker (it may need the new table), then the site (it may need the new
Worker). Details in the `go-live` skill.
