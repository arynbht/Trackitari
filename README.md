# Trackitari

**For people who bill by the hour and lose some of those hours.**

Trackitari is an app you install. It draws your day as a skyline: a block is as wide as the time took
and as tall as its hourly rate, so its area is what you earned. Your time, clients and projects stay in
one file on your computer. There is no account and no server.

![Today, in the sample business](design/today.png)

## What it does

- **Tracks your time.** A timer, a week you type into like a sheet, or plain words: press Ctrl K and
  type "45m call with Harbor at 2".
- **Keeps clients and projects.** Each has its own rate, rounding, budget or fixed price. A project says
  how much of its budget is left, and warns you when the unfinished tasks won't fit.
- **Reports on the work.** What you earned, billed and were paid by client, project or month, what is left
  after expenses, what isn't billed, what is owed, and the days you worked. Each saves as CSV or PDF, one
  client's work can be sent to them, and a year of invoices, credits, payments and expenses goes to your
  accountant as one file.
- **Finds what you did.** Every piece of time can be searched, filtered, changed many at once and saved
  as a CSV file for a spreadsheet.
- **Backs itself up.** Once a day it copies your data file and keeps the last copies.

Next: invoices with your bank details on them, then filling in the day from your commits, your calendar
and your Claude Code sessions.

## Try it

You need Node 22 and pnpm. This opens a made-up business in your browser, on a Wednesday afternoon that
never ends. Nothing you change is kept.

```bash
pnpm install
```

```bash
pnpm dev
```

Open http://localhost:5174.

To run the real app you also need [Rust and Tauri's own needs](https://tauri.app/start/prerequisites/).
`pnpm app` runs it, and `pnpm build:app` makes the installer.

## How it is built

- **Tauri and Rust** for the window, the data file, its backups and the tray.
- **React** for the screens, in TypeScript with plain CSS.
- **SQLite** for the data, with **Drizzle** for typed queries.

Some decisions worth a look:

- **The rules are in the database.** What an hour costs, how it is rounded and that only one timer runs
  are checks and triggers in `migrations/`, so no screen can get around them.
- **The sample and the tests run the same database.** Both use real SQLite with the same migrations as
  the installed app, so nothing is tested against a stand-in.
- **Money is whole cents and time is whole minutes.** Totals are worked out from the facts and never
  stored, so no screen can disagree with another.
- **A change saves completely or not at all.** Half a change left by a crash is dropped the next time the
  app starts.

If the app ever can't open, `docs/restore.md` says how to get your data back from a copy.

`CONSTRAINTS.md` has the rules the code follows, and `DESIGN.md` has the look.

## Checks

```bash
pnpm check
```

```bash
pnpm e2e
```

```bash
pnpm test:rust
```
