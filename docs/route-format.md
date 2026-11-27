# Route format

Routes are plain Markdown files. You can write them in any text editor, import them on the
**Import / Export** page, and export any route back to this format. The visual **Edit route** page
reads and writes exactly the same information.

## Structure

```markdown
# Route title

<!-- Comments like this are ignored. -->

## CHILD 1

### To Deku Tree (GS:0) (HP:3) (map:"Kokiri Forest")

- Leave Link’s House
- Talk to Saria
  > From as far away as possible
- Enter the Deku Tree (split:"To Deku Tree")

### Deku Tree (GS:0) (HP:3)

- Jumpslash the Baba for a Deku Nut (map:"Deku Tree 1F")
- Get the top GS (map:"Deku Tree 3F") (gs:+1)
- Defeat Gohma (map:"Deku Tree B2") (split:"Deku Tree") (hp:+1)
```

| Line            | Meaning                                                                                        |
| --------------- | ---------------------------------------------------------------------------------------------- |
| `# Title`       | The route’s name.                                                                              |
| `## CHILD 1`    | An **era**. Any `##` heading without GS/HP numbers. Shown as the coloured chip in the top bar. |
| `### Section …` | A **section** (a split-sized chunk of the route).                                              |
| `* text`        | A **step**. `-`, `+` and `1.` list markers work too; plain lines inside a section also count.  |
| `  > text`      | A **note** shown under the step above it (smaller text). Several `>` lines are joined.         |
| `<!-- … -->`    | A comment, ignored.                                                                            |

**Writing good steps:** each step should be one thing to do (“Get the Kokiri Sword”, “Hookshot the
switch”). Advice, reasons and warnings belong in a note under the step they apply to.

## Tags

Tags go at the end of a step or section line, in brackets. Quotes are optional unless the value has
brackets in it.

| Tag                       | Where          | Meaning                                                                                                                                                                                     |
| ------------------------- | -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `(GS:42)` `(HP:9.75)`     | section        | Gold Skulltula tokens and hearts you should have **before** the section. The old style `(42GS 9.75HP)` also works.                                                                          |
| `(map:"Water Temple 1F")` | step / section | Show this map **from this step on**, until the next map tag. On a section heading it applies to the section’s first step.                                                                   |
| `(map:none)`              | step           | Hide the map from this step on.                                                                                                                                                             |
| `(split:"Deku Tree")`     | step           | Record a split time when this step is completed while the timer runs. `(split)` alone uses the section name. Put a section’s split on its last step (a boss kill, or getting the key item). |
| `(gs:+1)`                 | step           | You collect a Gold Skulltula token on this step.                                                                                                                                            |
| `(hp:+0.25)` / `(hp:+1)`  | step           | A Piece of Heart / a Heart Container.                                                                                                                                                       |
| `(ref:"big-poes")`        | step           | Show an extra picture under the map while this step is on screen. Built in: `big-poes`, `carpenters`.                                                                                       |

The trainer adds up the `gs`/`hp` tags and shows the running total on each pickup step and in the top
bar. The editor warns you when the total at the start of a section doesn’t match that section’s
`(GS:…) (HP:…)` numbers, which usually means a pickup isn’t tagged.

## Text formatting

| Write                         | Shows as                             |
| ----------------------------- | ------------------------------------ |
| `**bold**`                    | **bold**                             |
| `*italic*` or `_italic_`      | _italic_                             |
| `==needs timing==`            | highlighted “to science” text        |
| `[video](https://youtu.be/…)` | a link                               |
| `[Bug] [Empty]`               | bottle contents, highlighted in blue |

## Map names

Map names ignore capital letters, and small typos are corrected on import (the import report tells you
what it changed). Each name matches an image in `maps/` (lower case, spaces → dashes).

**Areas:** Castle Town Market, Death Mountain Crater, Death Mountain Trail, Desert Colossus, Ganons Castle, Gerudo Fortress, Gerudo Valley, Goron City, Graveyard, Haunted Wasteland, Hyrule Castle, Hyrule Field, Kakariko Village (adult), Kakariko Village (child), Kokiri Forest, Lake Hylia, Lon Lon Ranch, Lost Woods, Sacred Forest Meadow, Temple of Time, Zoras Domain, Zoras Fountain (adult), Zoras Fountain (child), Zoras River (adult), Zoras River (child)

**Dungeons** — use the dungeon name plus the floor. Inside a dungeon the trainer shows every floor and
outlines the one in the tag:

| Dungeon            | Floors (top → bottom) |
| ------------------ | --------------------- |
| Bottom of the Well | B1, B2                |
| Deku Tree          | 3F, 2F, 1F, B1, B2    |
| Dodongos Cavern    | 2F, 1F                |
| Fire Temple        | 5F, 4F, 3F, 2F, 1F    |
| Forest Temple      | 3F, 2F, 1F, B1, B2    |
| Ice Cavern         | 1F                    |
| Jabu Jabus Belly   | 2F, 1F, B1            |
| Shadow Temple      | B1, B2, B3, B4        |
| Spirit Temple      | 4F, 3F, 2F, 1F        |
| Water Temple       | 3F, 2F, 1F, B1        |

The order the floors are shown in comes from the `DUNGEONS` list in `js/app.js`.
