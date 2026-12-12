// Which choices the ideas board and the Got an idea? form show, from the rows of the apps table.

// Shootaround is one choice with a second choice under it: the game on the website, or the app. Each has
// its own row in the apps table (the admin files an idea under one of them); the board and the form show
// the second choice only when the table has both. `both` is a third row, for an idea that is in the
// website's game and the app alike: the admin files it there, the board shows it under either place, and
// the form never offers it.
export const PLACES = {
	basketball: {
		places: [
			["basketball", "Website"],
			["shootaround-app", "App"],
		],
		both: ["shootaround-both", "Website and app"],
	},
};
// The choices to show: `top` is the apps without the ones that sit under another, `under` is the places
// under each (by its slug), `headOf` finds the top choice a slug belongs to, `shows` says whether an idea
// filed under `slug` shows with `head` picked and `place` lit (no place: all of them), and `label` is the
// place's name for a card.
export function choices(apps) {
	const has = (slug) => apps.some((a) => a.slug === slug);
	const under = {};
	const both = {};
	for (const [head, group] of Object.entries(PLACES)) {
		const there = group.places.filter(([slug]) => has(slug));
		if (!has(head) || there.length < 2) continue;
		under[head] = there;
		if (has(group.both[0])) both[head] = group.both;
	}
	const isBoth = (head, slug) => both[head]?.[0] === slug;
	const headOf = (slug) => Object.keys(under).find((head) => isBoth(head, slug) || under[head].some(([s]) => s === slug));
	const shows = (head, place, slug) => isBoth(head, slug) || (place ? slug === place : under[head].some(([s]) => s === slug));
	const label = (head, slug) => (isBoth(head, slug) ? both[head][1] : (under[head].find(([s]) => s === slug)?.[1] ?? ""));
	return { top: apps.filter((a) => !headOf(a.slug) || under[a.slug]), under, headOf, shows, label };
}
