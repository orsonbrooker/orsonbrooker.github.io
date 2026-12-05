// Saved progress: coins earned by playing, the ball styles they buy, and pairing another device.
//
// No accounts with names or passwords. The first game that earns coins makes a progress and gives the
// device a random key (kept in its browser, stored here only as a keyed hash). To carry it to another
// device, one device asks for a pairing code (works once, for 10 minutes) and the other types it in.
// Coins come only from checked games (the same checks as the leaderboard, scoring.ts), one claim per
// game, so they can't be made up any more easily than a score.
//
// The rest of a device's save (bests, daily streak, builder players, nickname; shared/save.js) comes
// along too: a device sends its own with each call, it's merged into the stored one (nothing lost), and
// the merged save goes back for the device to keep. It's only ever sent to devices holding the key.
//
// Leaderboard rows follow too: each device's hashed leaderboard id is noted against its key, the
// progress has one (`board`, its first device's) that all its devices' games go on (boardOf in
// scores.ts), and joining moves the joining device's earlier rows onto it.

import { HORSE_MATCH, MODES, coinsFor, modeOf } from "../../shared/rules.js";
import { mergeSaves, sameSave, tidySave } from "../../shared/save.js";
import { BALL_STYLES, DEFAULT_BALL, GEAR_PRICES, ballStyle, gearItem, onSale } from "../../shared/shop.js";
import { readFlags, requireFlag, requireModeOut } from "./flags.ts";
import { HttpError } from "./http.ts";
import { forget } from "./cache.ts";
import { checkGameToken } from "./scores.ts";
import { checkGame } from "./scoring.ts";
import { clean, hash, ipKey, isUnfriendly, json, rateLimit, readJson } from "./util.ts";
import type { Env } from "./util.ts";

const NEW_PER_DAY = 30; // new progresses from one IP (a class on one network shares an IP)
const GAMES_PER_DAY = 300; // coin claims from one IP
const CODES_PER_DAY = 30; // pairing codes asked for
const TRIES_PER_DAY = 15; // pairing codes typed in (also stops guessing)
const SAVES_PER_DAY = 300; // saves that changed something
const CODE_MINUTES = 10;
// No 0/O, 1/I/L: easy to read out and type. 8 of these is about 40 bits, with 15 tries a day.
const CODE_LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

type Progress = { id: number; coins: number; earned: number; ball: string };

const keyHash = (env: Env, key: string) => hash(env, `progress:${key}`);
const codeHash = (env: Env, code: string) => hash(env, `pair:${code}`);

function newKey(): string {
	return [...crypto.getRandomValues(new Uint8Array(24))].map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function newCode(): string {
	const bytes = crypto.getRandomValues(new Uint8Array(8));
	return [...bytes].map((b) => CODE_LETTERS[b % CODE_LETTERS.length]).join(""); // 256 % 31 bias is tiny and harmless here
}

// A typed code: letters and numbers only, upper case (so "abcd-efgh" and "ABCDEFGH" both work).
export const tidyCode = (value: unknown) =>
	clean(value, 20)
		.toUpperCase()
		.replace(/[^0-9A-Z]/g, "");

async function findProgress(env: Env, key: unknown): Promise<Progress | null> {
	const k = clean(key, 64);
	if (!/^[0-9a-f]{48}$/.test(k)) return null;
	return env.DB.prepare("SELECT p.id, p.coins, p.earned, p.ball FROM progress_devices d JOIN progress p ON p.id = d.progress_id WHERE d.key_hash = ?")
		.bind(await keyHash(env, k))
		.first<Progress>();
}

/** The gear a device's key has bought: nothing for no key, or one the server doesn't know. */
export async function ownedGear(env: Env, key: unknown): Promise<Set<string>> {
	const p = await findProgress(env, key);
	if (!p) return new Set();
	const items = await env.DB.prepare("SELECT item FROM progress_items WHERE progress_id = ?").bind(p.id).all<{ item: string }>();
	return new Set(items.results.map((r) => r.item).filter((id) => Object.hasOwn(GEAR_PRICES, id)));
}

async function mustFind(env: Env, key: unknown): Promise<Progress> {
	const found = await findProgress(env, key);
	if (!found) throw new HttpError(404, "We couldn't find your coins on this device.");
	return found;
}

// A device's leaderboard id, hashed as the scores table keeps it (null if it didn't send one).
async function deviceHash(env: Env, device: unknown): Promise<string | null> {
	const d = clean(device, 64);
	return d.length >= 16 ? hash(env, `device:${d}`) : null;
}

// Notes which leaderboard id goes with this key (one key per id: a newer key takes it over), gives the
// progress its shared id if it has none yet (this device's), and moves any of this device's rows still on
// its own id onto the shared one (a score sent while it was joining lands there). Writes nothing when
// everything is already in place.
async function linkDevice(env: Env, id: number, key: unknown, device: unknown): Promise<void> {
	const d = await deviceHash(env, device);
	const k = clean(key, 64);
	if (!d || !/^[0-9a-f]{48}$/.test(k)) return;
	const kh = await keyHash(env, k);
	await env.DB.batch([
		env.DB.prepare("UPDATE progress_devices SET device_hash = NULL WHERE device_hash = ?1 AND key_hash != ?2").bind(d, kh),
		env.DB.prepare("UPDATE progress_devices SET device_hash = ?1 WHERE key_hash = ?2 AND device_hash IS NOT ?1").bind(d, kh),
		env.DB.prepare("UPDATE progress SET board = ? WHERE id = ? AND board IS NULL").bind(d, id),
		env.DB.prepare("UPDATE scores SET device = (SELECT board FROM progress WHERE id = ?2) WHERE device = ?1 AND device != (SELECT board FROM progress WHERE id = ?2)").bind(d, id),
		...teamMoves.map((sql) =>
			env.DB.prepare(sql.replaceAll("{FROM}", "device = ?1").replaceAll("{TO}", "(SELECT board FROM progress WHERE id = ?2)").replaceAll("{WHEN}", "?1 != (SELECT board FROM progress WHERE id = ?2)")).bind(d, id),
		),
	]);
}

// Moving a device's community teams (teams.ts) onto the board it now shares, like its scores: the teams
// it's on and the ones it made. {FROM} picks the old boards (written for a `device` column), {TO} is the
// new one and {WHEN} says when to move at all.
const teamMoves = [
	`INSERT OR IGNORE INTO team_members (board, team_id, joined_at) SELECT {TO}, team_id, joined_at FROM (SELECT board AS device, team_id, joined_at FROM team_members) WHERE {WHEN} AND {FROM} AND device != {TO}`,
	`DELETE FROM team_members WHERE board IN (SELECT device FROM (SELECT board AS device FROM team_members) WHERE {WHEN} AND {FROM} AND device != {TO})`,
	`UPDATE community_teams SET owner = {TO} WHERE id IN (SELECT id FROM (SELECT id, owner AS device FROM community_teams) WHERE {WHEN} AND {FROM} AND device != {TO})`,
];

type Save = ReturnType<typeof tidySave>;

const parseSave = (text: string): Save => {
	try {
		return tidySave(JSON.parse(text));
	} catch {
		return tidySave({});
	}
};

// A save a device sent: tidied, without any rude or blocked names (typed by kids, though only ever shown
// back to them).
async function sentSave(env: Env, value: unknown): Promise<Save> {
	const s = tidySave(value);
	const ok = await Promise.all(s.players.map(async (p) => !(await isUnfriendly(env, p.name, p.colours.teamName))));
	s.players = s.players.filter((_, i) => ok[i]);
	if (await isUnfriendly(env, s.nickname.name)) s.nickname = { name: "", at: 0 };
	if (await isUnfriendly(env, s.team.name)) s.team = { name: "", at: 0 };
	return s;
}

// Merges what a device sent into the stored save (only written if that changed anything).
async function mergeSave(request: Request, env: Env, id: number, sent: unknown): Promise<void> {
	if (sent === undefined || sent === null) return;
	const row = await env.DB.prepare("SELECT save FROM progress WHERE id = ?").bind(id).first<{ save: string }>();
	const stored = parseSave(row?.save ?? "{}");
	const merged = mergeSaves(await sentSave(env, sent), stored);
	if (sameSave(merged, stored)) return;
	await rateLimit(request, env, "progress-save", SAVES_PER_DAY, "That's a lot of saving for one day! Try again tomorrow.");
	await env.DB.prepare("UPDATE progress SET save = ? WHERE id = ?").bind(JSON.stringify(merged), id).run();
}

// What the game shows: coins, the ball in use, what they own (Classic always) and the rest of the save.
async function view(env: Env, id: number, key?: string) {
	const [p, items] = await env.DB.batch([
		env.DB.prepare("SELECT coins, earned, ball, save FROM progress WHERE id = ?").bind(id),
		env.DB.prepare("SELECT item FROM progress_items WHERE progress_id = ?").bind(id),
	]);
	const row = p.results[0] as { coins: number; earned: number; ball: string; save: string };
	const owned = new Set([DEFAULT_BALL, ...(items.results as { item: string }[]).map((r) => r.item)]);
	return {
		...(key ? { key } : {}),
		coins: row.coins,
		earned: row.earned,
		ball: row.ball,
		items: [...BALL_STYLES.map((s) => s.id), ...Object.keys(GEAR_PRICES)].filter((id) => owned.has(id)),
		save: parseSave(row.save),
	};
}

// A new progress with this device's key in it.
async function create(request: Request, env: Env): Promise<{ id: number; key: string }> {
	await rateLimit(request, env, "progress-new", NEW_PER_DAY, "That's a lot of new players for one day! Try again tomorrow.");
	const key = newKey();
	const row = await env.DB.prepare("INSERT INTO progress DEFAULT VALUES RETURNING id").first<{ id: number }>();
	if (!row) throw new HttpError(500, "Something went wrong.");
	await env.DB.prepare("INSERT INTO progress_devices (key_hash, progress_id) VALUES (?, ?)").bind(await keyHash(env, key), row.id).run();
	return { id: row.id, key };
}

/** POST /api/progress { key, device?, save? }: their coins, ball styles and save (with this device's merged in). */
export async function getProgress(request: Request, env: Env): Promise<Response> {
	const body = await readJson(request);
	const p = await mustFind(env, body.key);
	await linkDevice(env, p.id, body.key, body.device);
	await mergeSave(request, env, p.id, body.save);
	return json(await view(env, p.id));
}

/**
 * POST /api/progress/games { key?, device?, token, mode, score, shots, save? }: a finished game earns its coins.
 * Checked like a leaderboard score, once per game; a finished HORSE match (mode "horse", no score)
 * earns a flat amount instead (HORSE_MATCH in shared/rules.js). Without a key (their first coins), a new
 * progress is made and its key sent back.
 */
export async function claimGame(request: Request, env: Env): Promise<Response> {
	const body = await readJson(request);
	if (body.debug) throw new HttpError(400, "Games in test mode don't earn coins.");
	let mode: string;
	let coins: number;
	if (body.mode === HORSE_MATCH.mode) {
		// A finished HORSE match: no score to check, just that it really started that long ago.
		mode = HORSE_MATCH.mode;
		await checkGameToken(env, body.token, HORSE_MATCH.minSeconds);
		coins = HORSE_MATCH.coins;
	} else {
		mode = modeOf(body.mode);
		await requireModeOut(env, mode); // a mode that isn't out yet (flags.ts) earns nothing
		const game = checkGame(modeOf(body.mode), Number(body.score), body.shots, body.token);
		await checkGameToken(env, body.token, game.minSeconds);
		coins = coinsFor(game.shots);
		if (coins < 1) throw new HttpError(400, "No coins in that game.");
	}
	await rateLimit(request, env, "progress-game", GAMES_PER_DAY, "That's a lot of games for one day! Try again tomorrow.");

	let found = await findProgress(env, body.key);
	let key: string | undefined;
	if (!found) {
		const made = await create(request, env);
		key = made.key;
		found = { id: made.id, coins: 0, earned: 0, ball: DEFAULT_BALL };
	}
	const claimed = await env.DB.prepare("INSERT OR IGNORE INTO progress_games (token, progress_id, mode, coins, ip_hash) VALUES (?, ?, ?, ?, ?) RETURNING token")
		.bind(String(body.token), found.id, mode, coins, await ipKey(request, env))
		.first();
	if (!claimed) throw new HttpError(400, "That game's coins are already in.");
	await env.DB.prepare("UPDATE progress SET coins = coins + ?1, earned = earned + ?1 WHERE id = ?2").bind(coins, found.id).run();
	await linkDevice(env, found.id, key ?? body.key, body.device);
	await mergeSave(request, env, found.id, body.save);
	return json({ ...(await view(env, found.id, key)), got: coins });
}

/** POST /api/progress/buy { key, item }: spend coins on a ball style (which goes straight in their hands) or a piece of gear. */
export async function buy(request: Request, env: Env): Promise<Response> {
	const body = await readJson(request);
	const p = await mustFind(env, body.key);
	const ball = ballStyle(body.item);
	const style = ball ?? gearItem(body.item);
	if (!style || style.price < 1) throw new HttpError(400, "That's not in the shop.");
	if (!ball) await requireFlag(env, "gear"); // gear isn't out until its flag is on
	// A limited-edition thing is only sold while its flag is on and its last day isn't over (LIMITED in
	// shared/shop.js). One already bought is never taken away: nothing else here looks at this.
	const flags = await readFlags(env);
	if (!onSale(style.id, (key) => flags[key] === true)) throw new HttpError(400, "That one isn't in the shop right now.");
	const poor = () => new HttpError(400, "You need more coins for that one. Keep shooting!");
	const owned = () => new HttpError(400, "You've already got that one.");
	if (await env.DB.prepare("SELECT 1 FROM progress_items WHERE progress_id = ? AND item = ?").bind(p.id, style.id).first()) throw owned();
	if (p.coins < style.price) throw poor();
	// The item first: its key means a double tap can't add (or pay for) it twice. Then the coins, only
	// if they still have enough (another buy might have just spent them); if not, the item goes again.
	const added = await env.DB.prepare("INSERT OR IGNORE INTO progress_items (progress_id, item) VALUES (?, ?) RETURNING item").bind(p.id, style.id).first();
	if (!added) throw owned();
	const paid = await env.DB.prepare("UPDATE progress SET coins = coins - ?1, ball = COALESCE(?3, ball) WHERE id = ?2 AND coins >= ?1 RETURNING id")
		.bind(style.price, p.id, ball ? ball.id : null)
		.first();
	if (!paid) {
		await env.DB.prepare("DELETE FROM progress_items WHERE progress_id = ? AND item = ?").bind(p.id, style.id).run();
		throw poor();
	}
	return json(await view(env, p.id));
}

/** POST /api/progress/ball { key, ball }: use a ball style they own. */
export async function useBall(request: Request, env: Env): Promise<Response> {
	const body = await readJson(request);
	const p = await mustFind(env, body.key);
	const style = ballStyle(body.ball);
	if (!style) throw new HttpError(400, "That's not a ball.");
	const owned =
		style.id === DEFAULT_BALL || (await env.DB.prepare("SELECT 1 FROM progress_items WHERE progress_id = ? AND item = ?").bind(p.id, style.id).first());
	if (!owned) throw new HttpError(400, "Get that one in the shop first.");
	await env.DB.prepare("UPDATE progress SET ball = ? WHERE id = ?").bind(style.id, p.id).run();
	return json(await view(env, p.id));
}

/** POST /api/progress/pair { key }: a code to type on another device (once, within 10 minutes). */
export async function pairCode(request: Request, env: Env): Promise<Response> {
	const body = await readJson(request);
	const p = await mustFind(env, body.key);
	await rateLimit(request, env, "pair-code", CODES_PER_DAY, "That's a lot of codes for one day! Try again tomorrow.");
	const code = newCode();
	await env.DB.prepare(`INSERT INTO pair_codes (code_hash, progress_id, expires_at) VALUES (?, ?, datetime('now', '+${CODE_MINUTES} minutes'))`)
		.bind(await codeHash(env, code), p.id)
		.run();
	return json({ code: `${code.slice(0, 4)}-${code.slice(4)}`, minutes: CODE_MINUTES });
}

/**
 * POST /api/progress/join { key?, device?, code, save? }: this device joins the progress the code came
 * from. Any coins, balls and save this device already had are added to it, so nothing's lost, and its
 * leaderboard rows (and those of any devices it was already joined with) move onto the shared ones.
 */
export async function joinCode(request: Request, env: Env): Promise<Response> {
	const body = await readJson(request);
	await rateLimit(request, env, "pair-join", TRIES_PER_DAY, "That's a lot of tries for one day! Try again tomorrow.");
	const code = tidyCode(body.code);
	if (code.length === 9 && code.startsWith("T")) throw new HttpError(400, "That's a team code. Type it in the player builder's Team tab."); // teams.ts
	if (code.length !== 8) throw new HttpError(400, "A code is 8 letters and numbers.");
	const pair = await env.DB.prepare("DELETE FROM pair_codes WHERE code_hash = ? RETURNING progress_id, expires_at > datetime('now') AS fresh")
		.bind(await codeHash(env, code))
		.first<{ progress_id: number; fresh: number }>();
	if (!pair?.fresh) throw new HttpError(400, "That code didn't work. Codes only last 10 minutes: get a new one and try again.");
	const into = pair.progress_id;

	const mine = await findProgress(env, body.key);
	if (mine && mine.id === into) return json(await view(env, into)); // already together
	let key = clean(body.key, 64);
	if (mine) {
		// Bring this device's coins, balls, save and leaderboard rows along, then move its devices across.
		// Each step only happens while both progresses are still there: if another join merged either one
		// away a moment ago (two devices typing each other's codes at once), nothing moves and they're
		// asked to try again, rather than anything ending up in a progress that's gone.
		const both = "EXISTS (SELECT 1 FROM progress WHERE id = ?1) AND EXISTS (SELECT 1 FROM progress WHERE id = ?2)";
		const step = (sql: string) => env.DB.prepare(sql).bind(into, mine.id);
		const old = await env.DB.prepare("SELECT save FROM progress WHERE id = ?").bind(mine.id).first<{ save: string }>();
		await mergeSave(request, env, into, parseSave(old?.save ?? "{}"));
		await env.DB.batch([
			// A progress from before devices were noted has no shared id yet: it takes this one's.
			step(`UPDATE progress SET board = (SELECT board FROM progress WHERE id = ?2) WHERE id = ?1 AND board IS NULL AND ${both}`),
			// Rows next, while its devices are still listed under its old progress: its shared ones and each device's own.
			step(`UPDATE scores SET device = (SELECT board FROM progress WHERE id = ?1)
			      WHERE ${both} AND (SELECT board FROM progress WHERE id = ?1) IS NOT NULL AND device != (SELECT board FROM progress WHERE id = ?1)
			        AND (device = (SELECT board FROM progress WHERE id = ?2) OR device IN (SELECT device_hash FROM progress_devices WHERE progress_id = ?2 AND device_hash IS NOT NULL))`),
			// Its community teams (teams.ts) too: the ones its devices are on, and the ones they made.
			...teamMoves.map((sql) => step(sql.replaceAll("{FROM}", `(device = (SELECT board FROM progress WHERE id = ?2) OR device IN (SELECT device_hash FROM progress_devices WHERE progress_id = ?2 AND device_hash IS NOT NULL))`).replaceAll("{TO}", "(SELECT board FROM progress WHERE id = ?1)").replaceAll("{WHEN}", `${both} AND (SELECT board FROM progress WHERE id = ?1) IS NOT NULL`))),
			// Its coins as they are now (not as read above: one of its devices may have just earned more).
			step(`UPDATE progress SET coins = coins + (SELECT coins FROM progress WHERE id = ?2), earned = earned + (SELECT earned FROM progress WHERE id = ?2) WHERE id = ?1 AND ${both}`),
			step(`INSERT OR IGNORE INTO progress_items (progress_id, item, created_at) SELECT ?1, item, created_at FROM progress_items WHERE progress_id = ?2 AND ${both}`),
			step(`DELETE FROM progress_items WHERE progress_id = ?2 AND ${both}`),
			step(`UPDATE progress_devices SET progress_id = ?1 WHERE progress_id = ?2 AND ${both}`),
			step(`UPDATE progress_games SET progress_id = ?1 WHERE progress_id = ?2 AND ${both}`),
			step(`DELETE FROM pair_codes WHERE progress_id = ?2 AND ${both}`),
			step(`DELETE FROM progress WHERE id = ?2 AND ${both}`),
		]);
		if ((await findProgress(env, key))?.id !== into) throw new HttpError(409, "That didn't quite work. Get a new code and try again.");
	} else {
		key = newKey();
		const added = await env.DB.prepare("INSERT INTO progress_devices (key_hash, progress_id) SELECT ?1, ?2 WHERE EXISTS (SELECT 1 FROM progress WHERE id = ?2) RETURNING progress_id")
			.bind(await keyHash(env, key), into)
			.first();
		if (!added) throw new HttpError(409, "That didn't quite work. Get a new code and try again."); // merged into another a moment ago
	}
	// This device's own rows come across here (and its shared id is set if the progress had none).
	await linkDevice(env, into, key, body.device);
	await forget(new URL(request.url).origin, { boards: [...MODES] }); // the boards show the joined rows straight away
	await mergeSave(request, env, into, body.save);
	return json(await view(env, into, key));
}
