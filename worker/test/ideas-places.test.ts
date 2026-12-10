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
