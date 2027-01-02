# Backlog

Two lists. I order "Next up". Sessions park into their card's "Parked" and never edit this file; the merger appends those lines to "Parked" here on the integration branch.

## Next up

Ordered. The top line becomes the next `CARD.md`. One line each, as `1. <what> · from <spec section, issue or parked line>`.

1. Update rusqlite so the SQLite inside the app is 3.54 or later, and take RUSTSEC-2026-0459 out of `.github/workflows/ci.yml` · from `/setup ci`, `cargo audit`
2. Update zbus to 5.19.3 or later in `src-tauri/Cargo.lock`, and take RUSTSEC-2026-0752 out of `.github/workflows/ci.yml` · from `/setup ci`, `cargo audit`

## Parked

Anything noticed while working on something else. One line, no fixing.
Format: `- YYYY-MM-DD [product|tool|checklist] <what> · seen on T-NNNN · <file or command>`
A `[checklist]` line proposes a line for `CHECKLIST.md`.
- 2026-12-31 The quick-add parser has no way to read a length alone, and refuses more than a day (`src/domain/quick-add.ts`). · seen on T-0012
- 2026-12-31 A weekly bill turned monthly can overlap its last weeks, because the month it starts in is named whole. · seen on the money review
- 2027-01-01 `leftOf` in `src/domain/sessions.ts` is not exported, so `freeOf` in `src/data/suggest.ts` repeats its cutting. · seen on T-0114
- 2027-01-01 The sample's `backupNow` and `restore` do nothing, so in `pnpm dev` the page says a copy was made or gone back to while the list stays the same. · seen on T-0118
- 2027-01-01 src/data/drafts.ts: `removeLine` and `saveLine` don't check the discount, so taking a line off a discounted draft can leave its total below zero until the discount is lowered. · seen on T-0105
- 2027-01-01 src/domain/time.ts: `formatDate` has no "January 14" style, so `invoice-sheet.tsx` formats that one itself. · seen on T-0105
- 2027-01-01 The sample's harbor-booking and northline-app commits aren't tied to their folders (`src/sample/fill.ts`), so `pnpm dev` shows "No commits of yours seen yet" where `design/next/tools.png` shows a last commit. · seen on T-0117
- 2027-01-01 [tool] `pnpm shots` can't picture one invoice's page, because its address has a random id. · seen on T-0106
- 2027-01-01 [tool] `pnpm test:rust` in this worktree builds into `/home/user/sensi/src-tauri/target`, another project's folder. · seen on T-0110
- 2027-01-01 The list of client colours and their names is now in both `src/screens/clients/client-dialog.tsx` and `src/screens/start/start-screen.tsx`. · seen on T-0119
- 2027-01-01 [tool] happy-dom has no `document.fonts`, so a test that renders Today with its data crashes in `captions.tsx`. `src/app.test.tsx` now supplies it; `test/open.ts` could do it for every test. · seen on T-0119
