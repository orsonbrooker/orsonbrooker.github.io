// What a sent-in player wears (gear, for kids baked from 3D): tidied and stored by createPlayer, refused
// while the gear flag is off, and sent out with the public players list and the admin's.
// Run: npm --prefix worker test
import { beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { GEAR_PRICES } from "../../shared/shop.js";
import { tidySave } from "../../shared/save.js";
import { forgetFlags } from "../src/flags.ts";
import { HttpError } from "../src/http.ts";
import { createPlayer, GEAR_SLOTS, gearOf, listPlayers, parseGear } from "../src/players.ts";
import type { Env } from "../src/util.ts";
import { fakeEnv } from "./fake-d1.ts";

// The robot check always passes here.
globalThis.fetch = (async () => new Response(JSON.stringify({ success: true }))) as typeof fetch;

beforeEach(() => forgetFlags());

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
	assert.deepEqual(parseGear({ head: "cap", hat: "beanie", jersey: "hoodie", face: "<b>", arms: 3, legs: null }), { head: "cap" });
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
	await send(env, { gear: { head: "cap", legs: "socks", hat: "beanie", jersey: "hoodie" } });
	assert.deepEqual(stored(db).at(-1), JSON.stringify({ head: "cap", legs: "socks" }));
	// nothing left after tidying: sent in wearing nothing
	await send(env, { gear: { head: "crown" } });
	assert.equal(stored(db).at(-1), null);
	assert.ok(Object.keys(GEAR_PRICES).includes("cap"));
});

test("sending the same waiting player again takes their new gear", async () => {
	const { env, db } = fakeEnv();
	gearOn(db);
	const same = { name: "Same", device: "device-abcdefghijklmnop", localId: "me1700000000000" };
	await send(env, { ...same, gear: { head: "cap" } });
	await send(env, { ...same, gear: { head: "beanie", face: "shades" } });
	assert.deepEqual(stored(db), [JSON.stringify({ head: "beanie", face: "shades" })]);
	await send(env, { ...same });
	assert.deepEqual(stored(db), [null]);
});

test("the public list has each approved player's gear", async () => {
	const { env, db } = fakeEnv();
	gearOn(db);
	await send(env, { name: "Capped", gear: { head: "cap", arms: "wrist" } });
	await send(env, { name: "Plain" });
	await send(env, { name: "Waiting", gear: { head: "beanie" } });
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
