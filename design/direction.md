# Agent tab: design direction

## v3 (current): the board

Mockup: `design/mockup-v3.html` (same switcher, or `?state=needs|running|empty|error|long&theme=light|dark`). v2's single sheet of rows is gone. The owner asked for every thread to be its own floating note, like a sticky note on a board.

### Direction (v3)

- The board is the v2 field: grainy washes that change with the state, the plus grid, and three soft shapes resting in the bottom right corner. The hairlines are dropped; the notes give enough structure.
- One note per thread: 208px paper square, 3px corners with one lifted corner, soft shadow, a rotation between -1.8 and 2 degrees and a few pixels of vertical scatter. It carries the project, the title (up to 3 lines), the context fill as eight cells with a percentage, and the status with its time in words.
- Colour by status: needs you yellow, failed coral (and the word "failed"), running sky, finished mint. Paper white for the limits strip and the blank note, grey for the error note. Ink is the same dark tone on every note in both themes; in dark mode the notes are deeper tones of the same hues on a dark board.
- Order is needs, running, finished, in the DOM and on screen, so the keyboard follows it. Needs notes are larger (248px, 19px medium title).
- One line on the board: the headline. All small text is on a note.
- Codex limits: a paper strip taped to the top right corner. It also carries the name, date and time, and "Last seen 3 h ago".
- More than three finished threads collapse into one pile ("9 finished, not opened yet", first three titles, "Spread them out"), which opens into notes and moves focus to the first.
- Under 860px the strip moves below the notes. Under 560px notes sit in two narrow columns and needs notes take the full width.

### States (v3)

- Needs you: warm washes. Yellow and coral notes come first and are larger; the first one lifts 7px and turns 1.4 degrees on a 2.8 second loop.
- Running only: cool washes. Each sky note sways 3px and about 1 degree on its own 5.6 to 8.3 second loop with its own offset, so no two move together. Finished notes are still.
- Nothing going on: palest washes, shapes only breathe. One dashed paper note reads "Start a new thread" (`t3code://new`), followed by flat, pale "Pick up again" notes for recent projects.
- Error: the board drains to fog and one grey note holds the message, the command with a copy button and the raw error.

### Contrast on notes (computed, WCAG ratio)

| Note | Light: ink / muted | Dark: ink / muted |
|------|--------------------|-------------------|
| Needs you (yellow) | 14.0 / 8.6 | 11.2 / 8.4 |
| Failed (coral) | 9.8 / 6.0 | 7.6 / 5.6 |
| Running (sky) | 12.5 / 7.7 | 9.3 / 6.9 |
| Finished (mint) | 14.0 / 8.6 | 10.6 / 7.9 |
| Paper (limits, blank note) | 17.0 / 10.4 | 13.2 / 9.8 |
| Grey (error) | 13.2 / 8.1 | 7.1 / 5.3 |
| Pale (recent project) | 16.3 / 10.0 | 10.8 / 8.1 |

Headline on the strongest wash: 11.3 in light and 11.3 in dark. The paper grain is not included in these figures; it is dark specks at low alpha.

### Motion and cost (v3)

- Only `transform`, `translate`, `scale`, `rotate` and `opacity` change. Hover lift is 180ms; the deeper shadow of a lifted note is a second layer that fades in, so no shadow animates.
- Looping layers: the wash, three shapes, the first needs note and each running note. Finished notes, the pile and the strip never move.
- No blur, blend mode, canvas or WebGL. Grain is one static SVG noise tile per layer.
- Hidden tab pauses every animation; reduced motion removes them all.

### Open points (v3)

- A board with many running notes (ten or more) has that many swaying layers. Not profiled.
- Recent-project notes and their data are still not sent by the host.
- The note colours are fixed tokens; nothing is user-configurable.

---

## v2 (rejected): shapes and weather

Mockup: `design/mockup-v2.html` (same switcher, or `?state=needs|running|empty|error|long&theme=light|dark`). v1 was rejected: the numeral was too big and the page too stern. v2 follows the project's design exceptions: gradients are the visual language, slow ambient motion is allowed, the count stays small.

### References (v2)

Each one was loaded and looked at.

1. The owner's image (`image.png`, St. Martin poster). Grainy iridescent bands of orange, peach, green and sky blue; small mono type; thin vertical hairlines as a loose grid; a tiny grid of plus signs; one large thin arrow. Take: the grain, the six colours, the hairlines, the plus grid, the thin arrow, the empty space. Leave: the all-caps headline and the marquee.
2. https://css-tricks.com/grainy-gradients/ The article page itself: a soft pink-to-peach field with the reading text on a white card on top. Take: the technique (one SVG `feTurbulence` tile over a CSS gradient) and the rule that text sits on a solid card, not on the colour.
3. https://stripe.com/ A vivid orange, pink and violet ribbon held to one corner, text on white, hairline column guides. Take: colour gets its own zone and the content stays on a clean surface.
4. https://meshgradient.com/ Large soft blobs of sky blue, peach and violet with slow falloff. Take: few, big, soft colour areas instead of many small ones.
5. https://shaders.paper.design/ A very pale warm page, lots of air, small quiet type. Take: how light the page can be while still feeling warm.

Not usable: grainient.supply (the hero rendered without its gradients in headless Chrome) and awwwards.com/websites/gradient/ (rendered under a dimmed overlay). mobbin.com skipped.

### Direction (v2)

The one idea: the page has weather. A soft grainy field and four floating gradient shapes (an arch, a pebble, a pill and a sun) show the state by colour and by how they move. Everything you read sits on one solid sheet that floats on the field.

- Layout: field behind everything. Left: the shapes, then one headline and at most one button. Right: the sheet with a one-line summary, the thread groups and Codex limits. Under 860px the shapes become a 210px band, then headline, then sheet.
- Field: a base colour plus three large radial washes per state, painted once. Light washes stay at lightness 0.87 or above and dark ones at 0.31 or below, so the headline always has at least 9:1.
- Shape colours (light / dark, OKLCH): yellow 0.91 0.15 95 / 0.84 0.14 95, orange 0.77 0.17 50 / 0.71 0.16 50, pink 0.81 0.13 5 / 0.70 0.13 5, green 0.85 0.15 150 / 0.75 0.13 150, sky 0.81 0.10 235 / 0.70 0.10 235, lilac 0.81 0.10 300 / 0.70 0.10 300.
- Reading surface: sheet 0.995 0.003 85 light, 0.205 0.008 85 dark. Text, muted, line and status tokens are the v1 values, already checked at 4.5:1 or better.
- Type: Archivo 400 and 500, headline 30 to 48px. Martian Mono for times and percentages. Same files in `design/fonts`.
- Spacing scale unchanged: 4, 8, 12, 16, 24, 32, 48, 64, 96. Radii: rows 12, sheet 24 (12 + 12 padding), buttons fully round.
- Small text never sits on the field. Only the headline, the button and the count inside the sun do, and all three are large or on a solid fill.
- Thin-line structure from the reference: four vertical hairlines, a 4 by 2 grid of plus signs, one thin arrow next to the button when something needs you.

### States (v2)

- Needs you: the washes turn peach, pink and butter. The sun leaves the group, rises to the edge of the sheet beside the needs list, carries the count at 30px and swells by 8% every 3.4s. A thin arrow next to "Open the oldest" nudges toward the list.
- Running only: sky, mint and a little peach. All four shapes drift a few percent and turn a few degrees on 17 to 23 second loops; running dots fade in and out.
- Nothing going on: lilac, pale blue and cream, shapes at 82% opacity. No travel, only a 4.5% breath over 9 seconds. Headline "All quiet here", one button "Start a new thread", and "Or pick up a recent project" on the sheet.
- Error: the colour drains to fog, shapes go grey and stop. The sheet says what to run.
- Long list: the left side stays put while the sheet scrolls; finished threads show five, then "Show n more".

### Motion and cost (v2)

- Only `transform`, `translate`, `scale` and `opacity` animate. Nothing animates a filter, a blur, a gradient or a layout property.
- No blur anywhere. The soft look comes from gradients and one static grain tile (SVG noise in a data URI, about 500 bytes), rasterised once per layer. No blend modes, no canvas, no WebGL, no animation JavaScript.
- Six moving layers at most: the wash and the shapes, each promoted with `will-change: transform`, plus the running dots.
- `visibilitychange` sets a class that pauses every animation while the tab is hidden. `prefers-reduced-motion` removes all animation and transitions.
- Interaction motion: sun rise 280ms, button 160ms, row hover 120ms.
- The error state's `saturate` filter is static, on shapes that do not move.

### Open points (v2)

- Recent projects and "threads finished today" still need data the host does not send.
- The wash is fixed per state. Mixing states (for example warm and cool when both needs and running are high) is not designed.

---

## v1 (rejected): the lamp

Mockup: `design/mockup.html` (state switcher bottom right, or `?state=needs|running|empty|error|long&theme=light|dark`).

## References

Each one was loaded and looked at as a screenshot. Nothing here is described from memory.

1. https://collectui.com/designers/0xPaulius (found on https://collectui.com/challenges/dashboard). A dashboard whose headline is a sentence with the data inside it ("You used 498M tokens so far, made 15 commits and worked on 3 projects"), over a grid of small cells. Take: the status is a sentence, not a widget; small cells as the only chart form.
2. https://continuance.ai/ (Awwwards developer list). A flat grey field with one small dark square and a segmented block progress bar. Take: segmented cells for every meter (context fill, plan limits, the running strip); a flat field with very little on it.
3. https://www.contentarchitecture.dev/ (Awwwards developer list). The viewport is cut into a light half and a dark half; grotesk headline, mono for small text, one orange dot as the only accent. Take: the hard two-half split; mono for measurements; one accent colour used as a signal. Leave: all-caps labels and the two-button hero.
4. https://groteskly.xyz (Awwwards typography winners). Type set very large in flat two-colour blocks is the whole visual. Take: scale as the image; flat colour block, no effects.
5. https://recent.design/i/mysyrbt-interfere (the recent.design detail panel itself). Label left in grey, value right, hairline between rows. Take: the row structure for threads and limits.
6. Interfere, as shown in the same recent.design entry (small preview only, the live site was not opened). Large two-line headline on the left, small supporting text on the right. Take: the left-heavy asymmetry. Leave: its gradient and the italic last word.
7. https://bfcm.stripe.com/ (Awwwards typography winners; it now redirects to a Stripe newsroom article). Large medium-weight headline, tight leading, left aligned on a visible column grid. Take: headline weight and leading.

Blocked or not usable:
- collectui.com and awwwards.com list pages return no designs or only site names through a text fetch. Headless Chrome screenshots worked for Collect UI; Awwwards was used only as a list of sites to open.
- neuemontreal.com, exat.hottype.co and bymonolog.com showed only a loading screen in headless Chrome. Not used.
- mobbin.com skipped (needs a login). mesh3d.gallery and threeui.com skipped: 3D does not fit a page that is opened fifty times a day.

## Direction

The one idea: the page is a lamp. The left half of every new tab is a flat field holding one very large numeral, and that field and numeral are the status. Amber field with the count of threads that need you; quiet field with the count of running agents in blue; plain page with the time when there is nothing. You can read the state from across the room, and from a thumbnail on X.

- Layout: two halves, 5fr and 7fr. Left is sticky and full height: name and date on top, numeral plus one sentence in the middle, Codex limits at the bottom. Right is the thread list. Below 860px the halves stack.
- Palette (OKLCH, every neutral on hue 85):
  - Light: bg 0.975 0.006 85, surface 0.94 0.009 85, fg 0.21 0.012 85, muted 0.46 0.012 85, line 0.885 0.009 85, hover 0.945 0.008 85.
  - Dark: bg 0.165 0.006 85, surface 0.205 0.008 85, fg 0.94 0.008 85, muted 0.70 0.01 85, line 0.29 0.008 85, hover 0.225 0.008 85.
  - Signal field: 0.84 0.165 84 (light), 0.82 0.16 84 (dark). Text on it: 0.21 0.03 80 and 0.37 0.055 80. Inside the field the semantic tokens (fg, muted, line, ring) are re-scoped, so components never name a colour.
  - Status: needs 0.62 0.15 65 / 0.80 0.15 80, running 0.50 0.13 245 / 0.76 0.11 245, done 0.50 0.11 150 / 0.78 0.12 150, failed 0.52 0.19 27 / 0.74 0.15 27.
  - Contrast, computed: body 16:1, muted text 6.0 to 7.2:1, text on the signal field 10:1 and 5.9 to 6.4:1, failed text 5.7:1 light and 7.9:1 dark, running numeral 5.0:1 light.
- Type: Archivo variable (OFL, width and weight axes) for language; the numeral uses width 62, weight 500. Martian Mono (OFL) regular for measurements: times, percentages, commands. Weights 400 and 500 only. Files: `design/fonts/Archivo-Variable.ttf`, `MartianMono-Regular.ttf`, `MartianMono-Medium.ttf`. Sources: github.com/Omnibus-Type/Archivo and github.com/evilmartians/mono. Ship each font's OFL.txt with the extension, and convert to woff2 to cut about 650 KB to roughly a third.
- Spacing scale: 4, 8, 12, 16, 24, 32, 48, 64, 96. Radii: 8 for rows and buttons, 12 for the floating switcher (8 + 4 padding). The two halves have no radius: they are the page, not cards.
- Motion: field colour changes in 200ms, row hover in 120ms, one easing curve, no bounce. Running state only: one lit cell steps along a 24-cell strip, one instant step every 400ms. Everything stops under prefers-reduced-motion. No entrance animation at all: a new tab should be there the moment it opens.
- No icons, no shadows except the mock switcher, no gradients. The favicon is a flat square that takes the lamp's colour.

## States

- Needs you: left half amber, numeral is the count, sentence "threads need you", then how many wait, how long the oldest has waited, how many failed. One button, "Open the oldest". On the right that group is set larger than the rest.
- Running only: left half the quiet surface colour, numeral is the running count in blue, "agents are running", "Nothing needs you right now", and the stepping strip.
- Empty: left half is the plain page, numeral is the current time in grey, "Nothing is running", "And nothing is waiting on you". Right: one line on what got finished today, one button "Start a new thread" (`t3code://new`), and a short list of recent projects.
- Error: quiet surface, no numeral, "Can't read T3 Code right now", "Your threads are fine. This page just can't see them." Right: what to run, with a copy button, and the raw error in mono.
- Long list: the left half stays put, the right scrolls. Finished threads show five, then "Show n more".

## New data, as designed

- Context fill per thread: eight cells plus a percentage on needs and running rows; the cells turn amber from 85%. Hidden under 560px.
- Codex limits: two rows of twenty cells at the bottom of the left half, with "last seen 3 h ago" in the header so the age is always stated. Claude limits have no place reserved; if they arrive they are a second block of the same shape.

## Open points for the build

- "Pick up a recent project" and "All 6 threads from today are finished and read" need data the host does not send yet. Recent project rows link to `t3code://new` in the mock because no per-project link is known.
- If a 5-hour reset time is already in the past when the page loads, the row should say so instead of showing a stale percentage. Not drawn.
- The date and time are forced to en-GB in the mock so the copy stays in one language.
