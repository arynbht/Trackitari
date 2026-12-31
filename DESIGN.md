# Design

One idea: **a day is a skyline.** A block is as wide as the time took and as tall as its hourly
rate, so its area is the money. Everything else on the page explains or acts on that picture.
Trackitari should feel like a good instrument: exact, calm, quick, and a little bold in colour.

Pictures to match: `design/today-phone.png` and `design/today.png`. Every new page belongs beside
them.

## Colour, by what it means

Tokens are in `src/app/globals.css`. Use the token, never a hex value in a component.

| Token | Means |
| --- | --- |
| `--deep` | The dark field at the top of every page, by day and by night |
| `--solid`, `--on-solid` | Off the field: main buttons, the chosen one of a few, and the text on them |
| `--rule` | Off the field: strong lines and focus rings |
| `--on-colour` | Text on a client's colour. Always dark, because the colours don't change at night |
| `--deep-2`, `--grid`, `--pale` | On the dark field: raised parts, rules, quiet text |
| `--paper`, `--band` | White for what you read, pale green-grey for the ground below it |
| `--ink`, `--sub` | Text and quiet text on light |
| `--edge` | Borders of boxes on light |
| `--sun` | Harbor-style client blocks, and anything that needs attention on the dark field |
| `--coral`, `--sky`, `--mint`, `--lilac`, `--sand` | Client colours. A client keeps one everywhere |
| `--late` | Overdue, and errors on light. Nothing else is red |

A client's colour is a fill with `--on-colour` on it, never coloured text.

Every page works by day and by night: the tokens change, the client colours and the dark field
don't. A colour that isn't a token breaks one of the two. An invoice is paper, so it stays white.

## Type

Schibsted Grotesk only. The page headline is a plain sentence with the page's one number in it,
56% weight and tight (`PageTop` sets it). Section headings are 17px and 650. Body is 15px, small is
13px, and nothing is smaller. Amounts are heavier than their labels. Sentence case everywhere. Never `tabular-nums`: this font's table
figures leave gaps around colons and commas ("$2 , 385").

## Shape and space

- The dark field runs edge to edge with square corners. Below it, white and `--band` sections
  also run edge to edge, with `--gutter` at the sides. Sections are separated by ground colour or
  space, not by boxes in boxes.
- Radii: 10px on controls, 9px on small tiles, 5px on top of blocks, 14px on windows.
- Rows, not cards. A list of invoices is rows with aligned columns and a thin rule or space
  between them.
- Bars that show an amount are square-ish, 22px high, in the client's colour.

## Motion

- Buttons press to 97% in 150ms (`--press`). New blocks grow from the ground in 420ms, once.
- Nothing else moves without a reason you can say. Never over 420ms. Reduced motion turns it off.

## Words

- Say what happened and what to do, as a person would. "Everything you have finished is on an
  invoice." "Marsh Bakery is 9 days late on $940."
- A button says what it does: "Add to Harbor", "Send invoice", "It was a break". Never "Submit",
  "OK" or "Confirm".
- An empty page is one sentence and the one next step (`Empty`).
- No typed arrows, middle dots, emoji, all capitals, labels above headings, or exclamation marks.

## Phone

- 760px and below. The day turns: down is later. Targets are at least 44px. Inputs are 16px, so
  the page doesn't zoom. A table becomes rows that read top to bottom, never a sideways scroll.

## Parts to use

`PageTop`, `Button`, `TextField`, `SelectField`, `Dialog`, `Problem`, `Empty` in `src/ui`. Make a
new shared part only when a second page needs it.

## What this look never does

Grids of equal cards with a big number in each, gradients, glass, glows, shadows on things that
don't float, pill-shaped everything, icons as decoration, left borders in a colour, purple, or a
chart that doesn't answer a question on the page.
