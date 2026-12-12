// The ideas board's choices: Shootaround is one choice, with the website or the app under it.
// Run: npm --prefix worker test
import { test } from "node:test";
import assert from "node:assert/strict";
import { choices } from "../../feedback/places.js";

const row = (slug: string) => ({ slug, name: slug });
const slugs = (list: { slug: string }[]) => list.map((a) => a.slug);

test("with the app's row, Shootaround is one choice with the website and the app under it", () => {
	const { top, under, headOf } = choices(["new-game", "basketball", "shootaround-app", "website"].map(row));
	assert.deepEqual(slugs(top), ["new-game", "basketball", "website"]);
	assert.deepEqual(under, {
		basketball: [
			["basketball", "Website"],
			["shootaround-app", "App"],
		],
	});
	assert.equal(headOf("shootaround-app"), "basketball");
	assert.equal(headOf("basketball"), "basketball");
	assert.equal(headOf("website"), undefined);
	assert.equal(headOf("not-a-thing"), undefined);
	assert.equal(headOf(null), undefined);
});

test("without the app's row (before its migration), the choices are the table's rows and nothing sits under one", () => {
	const { top, under, headOf } = choices(["new-game", "basketball", "website"].map(row));
	assert.deepEqual(slugs(top), ["new-game", "basketball", "website"]);
	assert.deepEqual(under, {});
	assert.equal(headOf("basketball"), undefined);
});

test("the app's row without the website game's stays a choice of its own", () => {
	const { top, under } = choices(["shootaround-app", "website"].map(row));
	assert.deepEqual(slugs(top), ["shootaround-app", "website"]);
	assert.deepEqual(under, {});
});

test("an idea that's in the website's game and the app alike shows under either, and isn't a choice of its own", () => {
	const { top, under, headOf, shows, label } = choices(["new-game", "basketball", "shootaround-app", "shootaround-both", "website"].map(row));
	assert.deepEqual(slugs(top), ["new-game", "basketball", "website"]);
	assert.deepEqual(
		under.basketball.map(([slug]: string[]) => slug),
		["basketball", "shootaround-app"],
		"the form's switches never offer it",
	);
	assert.equal(headOf("shootaround-both"), "basketball");
	// which ideas each of the second row's buttons shows: Both, Website, App
	const seen = (place: string | null) => ["basketball", "shootaround-app", "shootaround-both", "website"].filter((slug) => shows("basketball", place, slug));
	assert.deepEqual(seen(null), ["basketball", "shootaround-app", "shootaround-both"]);
	assert.deepEqual(seen("basketball"), ["basketball", "shootaround-both"]);
	assert.deepEqual(seen("shootaround-app"), ["shootaround-app", "shootaround-both"]);
	assert.equal(label("basketball", "basketball"), "Website");
	assert.equal(label("basketball", "shootaround-app"), "App");
	assert.equal(label("basketball", "shootaround-both"), "Website and app");
});

test("without the both row, the website and the app each show only their own", () => {
	const { headOf, shows } = choices(["basketball", "shootaround-app"].map(row));
	assert.equal(headOf("shootaround-both"), undefined);
	assert.equal(shows("basketball", "shootaround-app", "basketball"), false);
	assert.equal(shows("basketball", null, "shootaround-both"), false);
});

test("the both row without the app's row is a choice of its own (nothing to sit under)", () => {
	const { top, under } = choices(["basketball", "shootaround-both"].map(row));
	assert.deepEqual(slugs(top), ["basketball", "shootaround-both"]);
	assert.deepEqual(under, {});
});
