# Backlog

Two lists. I order "Next up". Sessions park into their card's "Parked" and never edit this file; the merger appends those lines to "Parked" here on the integration branch.

## Next up

Ordered. The top line becomes the next `CARD.md`. One line each, as `1. <what> · from <spec section, issue or parked line>`.

## Parked

Anything noticed while working on something else. One line, no fixing.
Format: `- YYYY-MM-DD [product|tool|checklist] <what> · seen on T-NNNN · <file or command>`
A `[checklist]` line proposes a line for `CHECKLIST.md`.
- 2026-12-31 `src/server/action.ts` logs the whole error for an unexpected failure; a database error carries the query's values, so a client's name, email or address can reach the server log. · seen on T-0002
- 2026-12-31 [tool] `pnpm build` fails in a card worktree: "Could not find the Next.js package" (Turbopack, with the shared `node_modules`). · seen on T-0002
- 2026-12-31 `pnpm deadcode` now hints that `@testing-library/react` can leave `ignoreDependencies` in `knip.json`. · seen on T-0002
- 2026-12-31 A `Dialog` opened from inside `PageTop` would take the dark field's button and focus colours. · seen on T-0002
