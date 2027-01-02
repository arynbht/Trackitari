# Trackitari

**For people who bill by the hour and lose some of those hours.**

Trackitari is time tracking and invoicing in one place. It draws your day as a
skyline: a block is as wide as the time took and as tall as its hourly rate, so its area is what you
earned. Work the app can see and you haven't logged, such as three commits between two calls, shows
as a dashed hole with a price on it.

![Today, in the sample workspace](design/today.png)

## What it does

- **Fills the day in for you.** It reads your commits on GitHub, your calendar and your Claude Code
  sessions, and offers the time they show. You accept, change or skip each one.
- **Bills it.** One click drafts an invoice from everything a client hasn't been billed for, and the end
  of the month drafts them all at once. Repeating bills, expenses, tax and discounts are included.
- **Gets you paid.** Each client has a private link to their invoices, where they can pay by card and
  accept an estimate. An accepted estimate becomes a project with its agreed rate and budget.
- **Does the chores.** Remind a late client, warn you when a budget is nearly gone, draft an invoice at an
  amount you choose, or catch a timer left running. Each one shows what it would do before you turn it on.
- **Works for a team.** Owners and managers approve hours before they are billed. Team members never see
  rates or invoices.
- **Brings your past with you.** Import time from any CSV file. It guesses the columns, and you check them.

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
  security applies even if a page forgets to check. Supabase's public roles can read nothing. `src/db/rules.test.ts` attacks it: another
  workspace, a team member looking at money, a client's link pointed at someone else's invoice.
- **Money is whole cents and time is whole minutes.** Totals, "billed" and "overdue" are worked out
  from the facts by one database view, never stored, so no screen can disagree with another.
- **A sent invoice can't change.** The database locks it, its lines and the hours on it. An hour can be
  on one live invoice only.
- **Little is collected.** From GitHub it keeps who committed, when, and the first line of the message.
  From a calendar it keeps meetings that name a client and skips the rest. From Claude Code it gets a
  repository's name and the time.
- **Suggestions are never counted.** Time the app worked out from commits or a calendar earns nothing
  until a person accepts it.

`CONSTRAINTS.md` has the rules the code follows, and `DESIGN.md` has the look.

## Run it for real

1. Create a [Supabase](https://supabase.com) project and apply `supabase/migrations` with
   `supabase db push`.
2. In Supabase, turn on email sign-in, and put `{{ .Token }}` in the sign-in email so it carries a code.
   Under multi-factor sign-in, leave authenticator apps on, for people who want a second step.
3. Copy `.env.example` to `.env.local` and fill it in.
4. `pnpm dev`, or deploy to any host that runs Next.js.
5. Have the host's scheduler call `/api/jobs/nightly` once a night with the header
   `Authorization: Bearer <CRON_SECRET>`. Vercel does this by itself from `vercel.json`.

### Fill the day from GitHub

Make a [GitHub App](https://github.com/settings/apps/new) with these settings, then copy its values
into the environment. `.env.example` names them.

- Callback URL: `<your address>/api/github/callback`
- Webhook URL: `<your address>/api/github`, with a long random secret
- Repository permission: Contents, read only. Nothing else.
- Event: Push

Each person puts their GitHub name in Settings. An owner or manager links repositories to projects and
connects GitHub on the Connections page. The same page connects a calendar and Claude Code, and neither
needs an account or a key from you.

### Notes from commits

Add `ANTHROPIC_API_KEY` and `CLAUDE_MODEL`, then an owner turns it on in Settings. "Write the note" on a
suggestion then asks Claude for one plain sentence. It is sent the titles of those commits, and nothing
about who wrote them or for whom.

## Checks

```bash
pnpm check
```

```bash
pnpm build && pnpm e2e
```

The first runs lint, types, unused code, and the tests, including those on a real Postgres. The second
drives the built app in a browser, at desktop and phone size.

## What else is in this repo

Built by [Aryan Bhatia](https://github.com/arynbht) with
[Operatari](https://github.com/arynbht/Operatari), which plans the work as small cards, builds each one
and has it reviewed. Its files sit beside the code:

| Path | What it is |
| --- | --- |
| `cards/`, `BACKLOG.md` | Each piece of work as a card, with what it built and how it was checked, and the list of what comes next |
| `days/` | The plan and the record for each working day |
| `CHECKLIST.md` | What must stay true for the app, and the check that proves each line |
| `CLAUDE.md`, `AGENTS.md`, `skills/`, `.claude/`, `operatari.json` | Instructions and settings for the coding sessions that do the work |

## License

Trackitari's source is public under the [PolyForm Noncommercial License 1.0.0](LICENSE.md). You can read
it, run it and change it for personal and other noncommercial uses. Using it commercially needs
permission from [Aryan Bhatia](https://github.com/arynbht). The license has the exact terms.
