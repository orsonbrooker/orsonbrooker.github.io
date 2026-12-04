// What a sent-in player wears (gear, for kids baked from 3D): tidied and stored by createPlayer, refused
// while the gear flag is off, kept only when it's theirs (bought, or what the body came with), sent out with
// the public players list and the admin's, and changed or taken off by the admin.
// Run: npm --prefix worker test
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { GEAR_PRICES } from "../../shared/shop.js";
import { tidySave } from "../../shared/save.js";
import { forgetFlags } from "../src/flags.ts";
import { HttpError } from "../src/http.ts";
import { createPlayer, GEAR_SLOTS, gearOf, listPlayers, parseGear } from "../src/players.ts";
import { hash } from "../src/util.ts";
import type { Env } from "../src/util.ts";
import { fakeEnv } from "./fake-d1.ts";

// The robot check always passes here.
globalThis.fetch = (async () => new Response(JSON.stringify({ success: true }))) as typeof fetch;

// The admin page's HTML comes in with Vite's "?raw" (admin.ts): the same here, as a string.
registerHooks({
	load(url, context, next) {
		if (!url.endsWith(".html?raw")) return next(url, context);
		const text = readFileSync(new URL(url.slice(0, -4)), "utf8");
		return { format: "module", source: `export default ${JSON.stringify(text)};`, shortCircuit: true };
	},
});
const { admin } = await import("../src/admin.ts");

beforeEach(() => forgetFlags());

// A device's key whose coins bought these items (progress.ts).
let keys = 0;
async function buyer(env: Env, db: Db, items: string[]): Promise<string> {
	const key = (++keys).toString(16).padStart(48, "0");
	const { id } = db.prepare("INSERT INTO progress DEFAULT VALUES RETURNING id").get() as { id: number };
	db.prepare("INSERT INTO progress_devices (key_hash, progress_id) VALUES (?, ?)").run(await hash(env, `progress:${key}`), id);
	for (const item of items) db.prepare("INSERT INTO progress_items (progress_id, item) VALUES (?, ?)").run(id, item);
	return key;
}

type Db = ReturnType<typeof fakeEnv>["db"];
const gearOn = (db: Db, on = true) => {
	db.prepare("INSERT INTO flags (key, enabled) VALUES ('gear', ?1) ON CONFLICT(key) DO UPDATE SET enabled = ?1").run(on ? 1 : 0);
	forgetFlags();
};

let n = 0;
function send(env: Env, fields: Record<string, unknown>) {
	const body = {
		name: `Geary ${++n}`,
		base: "curly",
		colours: { skin: "#8d5a37", hair: "#26222a", jersey: "#d63a3a", team: "#f2f2ef", shoes: "#26222a" },
		turnstileToken: "ok",
		...fields,
	};
	const request = new Request("http://localhost/api/players", {
		method: "POST",
		headers: { "Content-Type": "application/json", "CF-Connecting-IP": `203.0.113.${n % 250}` },
		body: JSON.stringify(body),
	});
	return createPlayer(request, env);
}
const stored = (db: Db) => (db.prepare("SELECT gear FROM players ORDER BY id").all() as { gear: string | null }[]).map((r) => r.gear);
const listed = async (env: Env) => ((await (await listPlayers(env)).json()) as { players: { name: string; gear: Record<string, string> | null }[] }).players;

test("gear is tidied: known slots, items for sale, each item once", () => {
	assert.deepEqual(parseGear({ head: "cap", legs: "socks" }), { head: "cap", legs: "socks" });
	// an unknown slot, an item with no price, things that aren't ids
	assert.deepEqual(parseGear({ head: "cap", hat: "beanie", jersey: "cape", face: "<b>", arms: 3, legs: null }), { head: "cap" });
	// the same item twice: once
	assert.deepEqual(parseGear({ head: "cap", face: "cap" }), { head: "cap" });
	for (const v of [undefined, null, "cap", ["cap"], 7, {}, { head: "crown" }, { __proto__: "cap" }, { head: "constructor" }]) assert.equal(parseGear(v), null, JSON.stringify(v));
	// always in the same order, whatever order it came in
	assert.equal(JSON.stringify(parseGear({ shoes: "hightops", head: "cap" })), JSON.stringify({ head: "cap", shoes: "hightops" }));
});

test("the slots are the save's slots", () => {
	const all = Object.fromEntries(GEAR_SLOTS.map((slot) => [slot, "cap"]));
	const saved = tidySave({ players: [{ id: "me1", name: "Zip", base: "curly", colours: { skin: "#8d5a37", hair: "#26222a", jersey: "#d63a3a", team: "#f2f2ef", shoes: "#26222a" }, gear: { ...all, hat: "cap" } }] });
	assert.deepEqual(Object.keys(saved.players[0].gear ?? {}).sort(), [...GEAR_SLOTS].sort());
});

test("stored gear is read back tidy, and nothing odd breaks the list", () => {
	assert.deepEqual(gearOf('{"head":"cap"}'), { head: "cap" });
	assert.deepEqual(gearOf('{"head":"cap","face":"gone-from-the-shop"}'), { head: "cap" });
	for (const v of [null, undefined, "", "not json", "[]", '"cap"', "{}"]) assert.equal(gearOf(v), null, String(v));
});

test("a player sent wearing gear: refused while gear is off, stored tidy once it's on", async () => {
	const { env, db } = fakeEnv();
	await assert.rejects(send(env, { gear: { head: "cap" } }), (err: unknown) => err instanceof HttpError && err.status === 400 && /out yet/.test(err.message));
	assert.deepEqual(stored(db), []);
	// wearing nothing is fine either way
	await send(env, {});
	await send(env, { gear: {} });
	await send(env, { gear: null });
	assert.deepEqual(stored(db), [null, null, null]);

	gearOn(db);
	const key = await buyer(env, db, ["cap", "socks", "beanie"]);
	await send(env, { key, gear: { head: "cap", legs: "socks", hat: "beanie", jersey: "cape" } });
	assert.deepEqual(stored(db).at(-1), JSON.stringify({ head: "cap", legs: "socks" }));
	// nothing left after tidying: sent in wearing nothing
	await send(env, { key, gear: { head: "crown" } });
	assert.equal(stored(db).at(-1), null);
	assert.ok(Object.keys(GEAR_PRICES).includes("cap"));
});

test("sending the same waiting player again takes their new gear", async () => {
	const { env, db } = fakeEnv();
	gearOn(db);
	const same = { name: "Same", device: "device-abcdefghijklmnop", localId: "me1700000000000", key: await buyer(env, db, ["cap", "beanie", "shades"]) };
	await send(env, { ...same, gear: { head: "cap" } });
	await send(env, { ...same, gear: { head: "beanie", face: "shades" } });
	assert.deepEqual(stored(db), [JSON.stringify({ head: "beanie", face: "shades" })]);
	await send(env, { ...same });
	assert.deepEqual(stored(db), [null]);
});

test("the public list has each approved player's gear", async () => {
	const { env, db } = fakeEnv();
	gearOn(db);
	const key = await buyer(env, db, ["cap", "wrist", "beanie"]);
	await send(env, { name: "Capped", key, gear: { head: "cap", arms: "wrist" } });
	await send(env, { name: "Plain" });
	await send(env, { name: "Waiting", key, gear: { head: "beanie" } });
	assert.deepEqual(await listed(env), []); // none approved yet
	db.prepare("UPDATE players SET status = 'approved' WHERE name != 'Waiting'").run();
	assert.deepEqual(
		(await listed(env)).map((p) => [p.name, p.gear]),
		[
			["Capped", { head: "cap", arms: "wrist" }],
			["Plain", null],
		],
	);
});

test("only gear that's theirs goes in: bought with their key's coins, or what the body came with", async () => {
	const { env, db } = fakeEnv();
	gearOn(db);
	const key = await buyer(env, db, ["cap", "midnight"]);
	// one bought, one not: the player still goes in, without the one that isn't theirs
	await send(env, { key, gear: { head: "cap", face: "shades" } });
	assert.equal(stored(db).at(-1), JSON.stringify({ head: "cap" }));
	// no key, a key the server doesn't know, a key that isn't one: nothing's theirs
	for (const k of [undefined, "f".repeat(48), "nope", 7, { key }]) {
		await send(env, { key: k, gear: { head: "cap" } });
		assert.equal(stored(db).at(-1), null, String(k));
	}
	// someone else's key only gets what they bought
	await send(env, { key: await buyer(env, db, ["socks"]), gear: { head: "cap", legs: "socks" } });
	assert.equal(stored(db).at(-1), JSON.stringify({ legs: "socks" }));
	// the Headband body came with its band: theirs without buying, on that body only
	await send(env, { base: "headband", gear: { head: "headband", face: "shades" } });
	assert.equal(stored(db).at(-1), JSON.stringify({ head: "headband" }));
	await send(env, { base: "curly", gear: { head: "headband" } });
	assert.equal(stored(db).at(-1), null);
});

test("the admin changes what a player wears, or takes it off; left out, it stays", async () => {
	const { env, db } = fakeEnv();
	Object.assign(env, { DEV_ADMIN: "1", SITE_URL: "http://localhost:8787" });
	gearOn(db);
	await send(env, { name: "Dressed", key: await buyer(env, db, ["cap"]), gear: { head: "cap" } });
	const { id } = db.prepare("SELECT id FROM players").get() as { id: number };
	const edit = (body: unknown) => {
		const url = `http://localhost/api/admin/players/${id}`;
		return admin(new Request(url, { method: "POST", headers: { "Content-Type": "application/json", "Sec-Fetch-Site": "same-origin" }, body: JSON.stringify(body) }), env, new URL(url));
	};
	await edit({ name: "Dressed", action: "approve" });
	assert.deepEqual(stored(db), [JSON.stringify({ head: "cap" })]);
	// Luke's choice: not checked against what the kid bought, but still tidied
	await edit({ name: "Dressed", gear: { head: "beanie", legs: "socks", face: "crown" } });
	assert.deepEqual(stored(db), [JSON.stringify({ head: "beanie", legs: "socks" })]);
	assert.deepEqual((await listed(env))[0].gear, { head: "beanie", legs: "socks" });
	await edit({ name: "Dressed", gear: {} });
	assert.deepEqual(stored(db), [null]);
});
