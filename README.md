# OoT Route Trainer

A practice companion for speedrunning **The Legend of Zelda: Ocarina of Time** (Nintendo Switch 2 remake).
It walks you through a route a few steps at a time, shows the map of the area you’re in (every floor
at once inside dungeons), and times your run with splits and personal bests.

**▶ Use it:** https://paulohsandrade.github.io/oot-route-trainer/

The built-in route is **OOT26 Glitchless 100% (Classic/OOT98)**. You can also write your own routes, in the
app or as Markdown files.

---

## Contents

- [Using the trainer](#using-the-trainer)
- [Writing routes](#writing-routes)
- [Project structure](#project-structure)
- [Running it on your computer](#running-it-on-your-computer)
- [Changing things](#changing-things)
- [Publishing (GitHub Pages)](#publishing-github-pages)
- [Credits](#credits)

---

## Using the trainer

The page has three columns:

| Column    | What it shows                                                                                   |
| --------- | ----------------------------------------------------------------------------------------------- |
| **Timer** | The run timer and your splits: time per split, how far ahead/behind your PB, sum of best.       |
| **Steps** | The steps you’re on. Gold Skulltula and heart pickups show your new total next to the step.     |
| **Map**   | The map for the current step. Inside a dungeon all floors are shown and your floor is outlined. |

### Grouping: Steps / Areas / Sections

The full route has more than a thousand steps, so the step list can move in three ways (switch with the
buttons above the list, or press **V**):

- **Areas** (default) — steps are grouped by map/floor, up to 12 at a time. One key press per area.
- **Sections** — a whole route section at once (scrolls inside the column).
- **Steps** — one step at a time.

Any split you move past is recorded, whichever mode you use.

### Keys

| Key                  | Does                                                                  |
| -------------------- | --------------------------------------------------------------------- |
| **Space**            | Next group (Areas/Sections) or next section (Steps), recording splits |
| **Backspace**        | Previous group / section (doesn’t touch recorded splits)              |
| **Enter / →**, **←** | Next / previous — one step in Steps mode, one group otherwise         |
| **PgDn / PgUp**      | Jump a whole section                                                  |
| **T**                | Start / pause / resume the timer                                      |
| **M**                | Full-screen map (Esc or M to close)                                   |
| **[ / ]**            | Move the “you are here” outline to another floor                      |
| **V**                | Switch Steps / Areas / Sections                                       |
| **F**                | Focus mode (hides the extras)                                         |

Tip: the game runs on the console, so the trainer can keep keyboard focus the whole time. A cheap USB foot
pedal or numpad set to **Space** means you never take a hand off the controller.

### Pages in the top bar

- **Edit route** — a visual editor: sections on the left, steps on the right, each with a map picker,
  pickup (GS / Piece of Heart / Heart Container), split, note and extra picture. Changes save automatically.
  The built-in route is read-only; the editor offers to make an editable copy.
- **+ New route** — starts an empty route in the editor (it’s discarded if you leave it untouched).
- **Your routes** — open, duplicate, rename or delete routes. Each route keeps its own place, timer,
  splits and personal best.
- **Import / Export** — copy a route out as Markdown, or paste/open a Markdown file as a new route.
- **Settings** — how many steps to show around the current one; list of keys.
- **Dark / Light** switch next to the title.

Everything you do is stored **only in your own browser** (localStorage). Export your routes as Markdown
if you want a backup or to move them to another computer.

---

## Writing routes

Routes are plain Markdown. A short example:

```markdown
# My Route

## CHILD 1

### Deku Tree (GS:0) (HP:3) (map:"Deku Tree 1F")

- Climb the vines (map:"Deku Tree 2F")
- Get the top GS (map:"Deku Tree 3F") (gs:+1)
  > A note shown under the step
- Defeat Gohma (map:"Deku Tree B2") (split:"Deku Tree") (hp:+1)
```

The full reference — every tag, and all 60 map names — is in **[docs/route-format.md](docs/route-format.md)**.

The built-in route is [`routes/oot26-glitchless-100.md`](routes/oot26-glitchless-100.md). To improve it,
edit that file (on GitHub you can do it right in the browser) and the site updates when the change is
published.

---

## Project structure

```
index.html                 The page layout (no logic)
css/styles.css             All styling, including dark/light themes
js/app.js                  All behaviour — one ES module, no build step (see the contents list at its top)
routes/
  oot26-glitchless-100.md  The built-in route, loaded at start-up
maps/                      60 map images, one per area or dungeon floor (lower-case-with-dashes names)
icons/                     Gold Skulltula and heart icons
images/                    Extra reference pictures (Big Poe locations, Gerudo Fortress carpenters)
docs/route-format.md       The route Markdown format
.prettierrc                Code formatting settings (Prettier)
```

There are **no dependencies and no build step**: the files in the repository are exactly what the browser
loads.

---

## Running it on your computer

Because the page loads the route file with `fetch`, opening `index.html` directly from your disk won’t
work — run any small web server in the project folder instead:

```bash
# Python (already installed on most computers)
python3 -m http.server 8000
# then open http://localhost:8000
```

or `npx serve .` if you have Node.js.

---

## Changing things

Some common changes and where to make them:

| I want to…                                     | Change                                                                                            |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------- |
| Fix a step, note, split or pickup in the route | `routes/oot26-glitchless-100.md`                                                                  |
| Replace a map image                            | Overwrite the file in `maps/` (keep the name; JPG or the same extension the code expects: `.jpg`) |
| Add a new map                                  | Add the image to `maps/` and its display name to `BUILTIN_MAPS` in `js/app.js`                    |
| Add a dungeon’s floors                         | The `DUNGEONS` list in `js/app.js` (name and floors, top to bottom)                               |
| Add an extra reference picture                 | Put it in `images/`, then add it to `REFIMG` / `REFS` in `js/app.js`                              |
| Change colours or fonts                        | The variables at the top of `css/styles.css` (`--bg`, `--ink`, `--hot`, …)                        |
| Change the keyboard                            | The `keydown` handler near the end of the “actions” part of `js/app.js`                           |

Map files are named after the map’s display name in lower case, with spaces and punctuation turned into
dashes: “Kakariko Village (child)” → `maps/kakariko-village-child.jpg`.

### Contributing

1. Fork the repository and make your change.
2. Run it locally (above) and click through what you changed.
3. Format the code: `npx prettier --write .`
4. Open a pull request describing what you changed and why.

Route corrections are very welcome — please say which step and why (a video link helps).

---

## Publishing (GitHub Pages)

The site is served straight from the `main` branch by GitHub Pages
(**Settings → Pages → Deploy from a branch → `main` / root**). Every push to `main` is live within a minute
or two. The empty `.nojekyll` file tells GitHub to serve the files as they are.

### Visitor stats

`index.html` loads [GoatCounter](https://www.goatcounter.com/), a free, open-source counter that uses no
cookies and stores no personal data. It only records page loads (country, browser, screen size, where the
visitor came from). Stats are at <https://oot-route-trainer.goatcounter.com> (owner login). Visits from
`localhost` are ignored, so testing locally doesn't inflate the numbers. Forks should change or remove the
`data-goatcounter` script tag near the top of `index.html`.

Routes, splits and settings are stored only in the visitor's browser (localStorage / IndexedDB) and are
never sent anywhere.

---

## Credits

- **Route:** [OOT26 Glitchless 100%](https://docs.google.com/document/d/1IfkAofAeuitP99RydjvcYsv1_kk37xh_tmPgi4ntOnc/edit)
  by **WelshVentura**, adapted from “OOT98 Glitchless 100%” (many authors).
- **Maps:** from [Quest Fern’s Ocarina of Time Remake interactive map](https://questfern.com/oot/guides/interactive-map/).
- Fan-made practice tool, not affiliated with or endorsed by Nintendo. The Legend of Zelda and its maps and
  artwork are property of Nintendo.
