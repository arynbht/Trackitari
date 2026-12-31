# Constraints

The rules this codebase holds to. A change that breaks one is wrong even when its tests pass.

## Money and time

- Money is whole cents and time is whole minutes. Never a fraction, never a float in between.
  `src/domain/money.ts` and `src/domain/time.ts` format and read them.
- Rates come from the database (the view `project_terms`), and are fixed on an entry when it is logged.
  A form never sends a rate, a total or a charge that is then trusted.
- Every total is worked out from the facts. None is stored, so none can disagree with them.
- A day is the person's own day (`me.timezone`). Use `localDate` and `instantAt`, never
  `toISOString().slice(0, 10)` or `new Date(date)`.
- The time is `now`, which every read and change is given, never `new Date()`: the sample stands still
  on one Wednesday.

## Data

- Everything is in one SQLite file on the person's computer. Nothing is sent anywhere unless they ask.
- A screen reads with `useLoad` and changes with an `action(schema, work)`: it checks what was typed,
  saves all of it or none of it, and every screen reads again.
- Screens hold no queries. They call `src/data/*.ts`, whose functions take `tx` first, then `me` when
  they need the person's time zone or currency.
- A rule that must always hold is a check or a trigger in `migrations/`, and `src/data/db.test.ts`
  attacks it. A screen that also checks is being kind, not safe.
- A schema change is a new file in `migrations/`, added to the lists in `src/data/memory.ts` and
  `src-tauri/src/db.rs`, and the same change in `src/data/schema.ts`. A test fails when they differ.
  Never edit one that someone's installed app may have run.

## Layout

- `src/domain`: sums and rules with no database, screen or clock. Lint enforces the order below.
- `src/data`: the tables and everything read from or written to them.
- `src/native`: the boundary. `Native` is everything the screens can't do themselves. `installed.ts`
  calls Rust, `sample.ts` is the made-up business in a browser.
- `src/screens`: one folder per screen, with the parts only it uses.
- `src/ui`: parts more than one screen uses. They know nothing about clients or time.
- `src-tauri`: Rust. It keeps the file, backs it up and carries things. It decides nothing about time or money.
- A test sits beside the file it tests. Browser tests are in `e2e/`.

## Dependencies

- Ask before adding one. Prefer the platform: `<dialog>`, `<input type="date">`, `Intl`, CSS.

## Errors

- A person sees what went wrong and what to do, in one sentence. Throw `Refusal` for something
  they can fix. Anything else goes to the console and says nothing was saved.
- Never swallow an error, and never return a made-up value in place of one.

## Tests

- Logic is tested in `src/domain` with plain values. Everything that reads or writes is tested on a real
  SQLite in memory (`memoryStore`), never on a mock of the database.
- A component test starts with `// @vitest-environment happy-dom` and checks what a person sees.
- A test's name says what must be true, in words the owner of the business would use.

## Structure

How code here is laid out. Defaults from the direction kit, for you to edit for this
repo. The runner's builder follows this list, and its reviewer reports a miss as a note.

- A function does one thing at one level of detail: a high-level function reads as a
  short list of named steps, and the detail sits in the functions it calls.
- Extract a function when its name makes the caller easier to read, never to get under a
  size limit.
- Code that changes together stays together. Split a file only when each part makes sense
  on its own.
- Files and folders are named for what they do in the product, not for the kind of code
  they hold (`utils`, `helpers`, `misc`).
- One name per idea, taken from the repo's glossary or the product's own words.
- Add a type or interface when it names an idea or rules out a wrong state. Write the
  plain function first; a pattern waits for a second real case.

## Slop

Defaults from the direction kit, for you to edit for this repo: delete a line that
doesn't apply here and add any this repo needs. The `deslop` skill removes what this list
names from a card's diff.

- comments that restate the code, or narrate the change ("added", "now we", "fix")
- try/catch that only logs, rethrows or swallows
- null and type checks on values the types already guarantee
- a helper, wrapper or abstraction used once, unless its name makes the caller clearer
- unused exports, parameters, variables and branches; leftover debug logging
- `any`, casts and suppressions used to quiet the type checker or linter
- logic that duplicates an existing utility (search before writing)
- fallbacks, flags and compatibility shims nobody asked for
- renaming or reformatting lines the card didn't need to touch
- a new dependency for something small
- tests that assert the mock or the implementation, not the behaviour
- docs, READMEs, banners and emoji nobody asked for
