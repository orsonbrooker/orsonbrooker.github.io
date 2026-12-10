// Which choices the ideas board and the Got an idea? form show, from the rows of the apps table.

// Shootaround is one choice with a second choice under it: the game on the website, or the app. Each has
// its own row in the apps table (the admin files an idea under one of them); the board and the form show
// the second choice only when the table has both.
export const PLACES = {
	basketball: [
		["basketball", "Website"],
		["shootaround-app", "App"],
	],
};
// The choices to show: `top` is the apps without the ones that sit under another, `under` is what sits
// under each (by its slug), and `headOf` finds the top choice a slug belongs to.
export function choices(apps) {
	const has = (slug) => apps.some((a) => a.slug === slug);
	const under = {};
	for (const [head, places] of Object.entries(PLACES)) {
		const there = places.filter(([slug]) => has(slug));
		if (has(head) && there.length > 1) under[head] = there;
	}
	const headOf = (slug) => Object.keys(under).find((head) => under[head].some(([s]) => s === slug));
	return { top: apps.filter((a) => !headOf(a.slug) || under[a.slug]), under, headOf };
}
