# Trackitari

Time tracking and invoicing for people who bill by the hour. Every hour worked gets billed, and
every bill gets paid. `README.md` says what it does and how to run it.

- `pnpm demo` runs the whole app on made-up data, with no accounts. `pnpm check` runs every
  fast check. `pnpm build && pnpm e2e` drives the built app in a browser.
- `CONSTRAINTS.md` holds the rules for money, time, data access and code shape. `DESIGN.md`
  holds the look. Read both before the first edit.
- This is a newer Next.js than you know. Before using an API of it, read its page under
  `node_modules/next/dist/docs/01-app/` or `app/`.

## How work is done here

1. **Pull, then read `CARD.md`.** Fetch and fast-forward the card's branch first. The card
   is the whole job for this session. If there is no card, its status is `draft`, or
   `held_by:` names another machine, stop and say so, unless the owner asked for work
   without a card (refit, planning). That work starts with `/pickup`, which reads
   `NOW.md`. Otherwise set `held_by:` to this machine's hostname and `status:` to
   `in progress`, push, and start from the "Next step" line. (A v1 card has `Status:`
   and `Held by:` lines instead.)
2. **Edit only the card's "Files in scope".** If the work needs another file, stop and ask,
   naming the file and why. An older test that fails only because of what the card
   changes is not a stop: update it, and name it with why in the commit message.
   Read the skills the card names under "Skills" from `skills/`, and no others.
   Before writing code, read `CONSTRAINTS.md` when the repo has one, and follow its
   "Structure" and "Slop" sections.
3. **Park everything else.** Anything you notice that isn't the card (a bug, a refactor, a
   missing test, a tool problem) gets one line under "Parked" in the card's `CARD.md`
   (never edit `BACKLOG.md`; the merger appends it there), then you carry on with the
   card. Do not fix it, even if it's small.
4. **Stop and ask before:** adding a dependency; changing a schema, contract or public
   type; touching auth or billing; deleting or skipping a test, or changing one the
   requested behaviour doesn't need; changing lint, CI or agent config; or when a
   criterion looks wrong or impossible. Write the question under "Questions for me" in
   the card and stop. A file on a risk path that the card's Files in scope name
   (a migration with its schema change, auth, personal data, CI) is not a stop: the owner
   approved it with the card. Write it and name it in the draft PR body for the owner.
   Adding a dependency and changing agent config always are. A test the change has to change is changed, and
   named with why in the commit message.
5. **Done means shown.** Tick a criterion only after running its check, and paste the
   command and result under "Evidence". Run tests, lint and typecheck. Anything you did
   not run is marked UNTESTED.
6. **Leave a resume point.** Before the session ends, rewrite the card's "Next step",
   append any decision to "Decisions", then commit and push the card's branch. Unpushed
   work doesn't exist for the other machine. Use `/handoff` to release the card. Without a card, `/handoff` rewrites `NOW.md`.
7. **Never merge, never push to the integration branch or the default branch.** The
   integration branch is `develop` (or its like) when the repo has one, else the default
   branch. Cut the card's branch from it and open a draft PR against it. The one
   exception is `operatari run`: it merges low-risk cards into the integration branch and
   pushes it. A session never does.
8. **Tool problems are not this session's work.** If a tool (Operatari, the shell, CI) gets
   in the way, work around it, park it with `[tool]`, and continue.
9. **Don't agree by default.** If a request is wrong, wasteful or bad for the project, say
   so before writing the card: what's wrong, the evidence, what it costs, and what to do
   instead. This includes changes asked for mid-run. Hold your own earlier claims to the
   same test. Don't invent objections; if there are none, say what you checked. Once the
   owner decides, record it and build it without arguing again.

Commands: `/card <request>` drafts a card, `/park <note>` parks a line, `/done` runs the
done check, `/handoff` saves and releases the card (or `NOW.md`) for another machine, and
`/pickup` starts from the last resume point on any machine. `/no-comments <files>` sweeps
out comments that narrate or excuse code.
