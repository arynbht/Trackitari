# Constraints

The rules this codebase holds to. A change that breaks one is wrong even when its tests pass.

## Money and time

- Money is whole cents and time is whole minutes. Never a fraction, never a float in between.
  `src/domain/money.ts` and `src/domain/time.ts` format and read them.
- Rates come from the database (`private.rate_for`), and are fixed on an entry when it is logged.
  A form never sends a rate, a total or a price that the server then trusts.
- "Billed", "overdue" and every total are worked out from the facts (`invoice_totals`). They are
  never stored, so they can't disagree with them.
- A sent invoice, its lines and its hours are locked by the database. A mistake is fixed by
  voiding it.
- A day is the person's own day (`member.timezone`). Use `localDate` and `instantAt`, never
  `toISOString().slice(0, 10)` or `new Date(date)`.
- The time is `now()` from `src/server/clock.ts`, never `new Date()` in a page or an action: the
  sample workspace stands still on one Wednesday.

## Data access

- Every query runs inside `asUser(userId, (tx) => …)`, so the database's own rules decide what a
  person can see. `asService` skips them: only for the nightly job and a webhook whose signature
  was checked, and it filters by workspace itself.
- A page starts with `requireMember()`. A change is a `memberAction(schema, work)`: it checks the
  person, checks the input, runs in one transaction and refreshes the page.
- Pages and actions hold no queries. They call `src/server/*.ts`, whose functions take
  `(tx, member, …)`, so a test can call them on the real database rules.
- Hiding a button is not a permission. The rule lives in the database, and a test proves it.
- A schema change is a new file in `supabase/migrations`, and the same change in
  `src/db/schema.ts`. A test fails when they differ. Never edit a migration that is on `develop`.

## Layout

- `src/domain`: sums and rules with no database, framework or clock. Lint enforces it.
- `src/db`: the connection, the tables, the sample workspace.
- `src/server`: what the app can do. Reads, writes, sign-in, settings, outside services.
- `src/ui`: parts more than one page uses. They know nothing about clients or invoices.
- `src/app`: one folder per page, with the parts only it uses beside it. Folders that start with
  `_` are shared by a few pages.
- A test sits beside the file it tests. Browser tests are in `e2e/`.

## Dependencies

- Ask before adding one. Prefer the platform: `<dialog>`, `<input type="date">`, `Intl`, CSS.

## Errors

- A person sees what went wrong and what to do, in one sentence. Throw `Refusal` for something
  they can fix. Anything else is logged and says nothing was saved.
- Never swallow an error, and never return a made-up value in place of one.

## Tests

- Logic is tested in `src/domain` with plain values. Rules and services are tested on a real
  Postgres in memory (`test/database.ts`), never on a mock of the database.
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
