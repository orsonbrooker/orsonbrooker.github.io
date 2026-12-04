// The bar across the top of every page. Add to a new page with:
//
//   <nav class="site-nav" data-site-nav></nav>              (first thing in <body>)
//   <script type="module" src="/ui/nav.js"></script>
//
// Pages that go with the game also get a "Back to game" link at the top of their content:
//   <a class="back-link" data-back-link href="/games/shootaround/"></a>

import { IN_APP } from "../api.js";
import "./flag-preview.js"; // a ?flags= test preview on any page lasts for the tab
import { fillIcons, icon } from "../ui/icons.js";
import "./keys.js"; // the arrow keys and focus, the same on every page

const LINKS = [
  { href: "/games/shootaround/", label: "Play", icon: "play" },
  { href: "/games/shootaround/players/", label: "Players", icon: "players" },
  { href: "/ideas/", label: "Ideas", icon: "ideas" },
];

const here = location.pathname.replace(/index\.html$/, "");

// The iOS app is just the game: no bar to the website's other pages.
if (IN_APP) for (const nav of document.querySelectorAll("[data-site-nav]")) nav.remove();

for (const nav of document.querySelectorAll("[data-site-nav]")) {
  nav.setAttribute("aria-label", "Site");
  nav.dataset.keys = "row"; // the arrow keys move along it (ui/keys.js)
  nav.innerHTML = `
    <a class="site-nav-home" href="/">${icon("home")}<span>Orson Brooker</span></a>
    <ul>
      ${LINKS.map(
        (l) =>
          `<li><a href="${l.href}"${here === l.href ? ' aria-current="page"' : ""}>${icon(l.icon)}<span>${l.label}</span></a></li>`,
      ).join("")}
    </ul>`;
}

for (const link of document.querySelectorAll("[data-back-link]")) {
  link.innerHTML = `${icon("back")}<span>Back to game</span>`;
}

fillIcons();
