# Trackitari

**Every hour you work gets billed, and every bill gets paid.**

Trackitari is time tracking and invoicing for people who bill by the hour. It draws your day as a
skyline: a block is as wide as the time took and as tall as its hourly rate, so its area is what you
earned. Work the app can see and you haven't logged, such as three commits between two calls, shows
as a dashed hole with a price on it.

![Today, in the sample workspace](design/today.png)

## Try it

You need Node 22 and pnpm. This runs the whole app on made-up data, with no accounts to create.

```bash
pnpm install
pnpm demo
```

Open http://localhost:3000. You are signed in as Jordan Pike, who runs a made-up software studio, on a
Wednesday afternoon that never ends. Nothing you change is kept after you stop it.

## How it is built

- **Next.js and React** for the app, in TypeScript, with plain CSS.
- **Postgres on Supabase** for data and sign-in. The sample workspace and the tests run the same
  database, with the same rules, inside the Node process.
- **Drizzle** for typed queries.

Some decisions worth a look:

- **The database decides who sees what.** Every query runs as the signed-in person, so row level
  security applies even if a page forgets to check. `src/db/rules.test.ts` attacks it: another
  workspace, a team member looking at money, a client's link pointed at someone else's invoice.
- **Money is whole cents and time is whole minutes.** Totals, "billed" and "overdue" are worked out
  from the facts by one database view, never stored, so no screen can disagree with another.
- **A sent invoice can't change.** The database locks it, its lines and the hours on it. An hour can be
  on one live invoice only.
- **Suggestions are never counted.** Time the app worked out from commits or a calendar earns nothing
  until a person accepts it.

`CONSTRAINTS.md` has the rules the code follows, and `DESIGN.md` has the look.

## Run it for real

1. Create a [Supabase](https://supabase.com) project and apply `supabase/migrations` with
   `supabase db push`.
2. In Supabase, turn on email sign-in, and put `{{ .Token }}` in the sign-in email so it carries a code.
3. Copy `.env.example` to `.env.local` and fill it in.
4. `pnpm dev`, or deploy to any host that runs Next.js.

## Checks

```bash
pnpm check
```

```bash
pnpm build && pnpm e2e
```

The first runs lint, types, unused code, and the tests, including those on a real Postgres. The second
drives the built app in a browser, at desktop and phone size.
