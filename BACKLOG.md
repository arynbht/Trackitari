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
- 2026-12-31 [crash] `/today?day=0001-01-01` should crash the page: `instantAt("0001-01-01", …)` throws (confirmed in a temporary test; the page itself was not opened). · seen on T-0001
- 2026-12-31 Clicking an empty cell can't preselect that row's project, because `Editing` kind "new" carries only a date (`src/app/(app)/_time/entry-dialog.tsx`). · seen on T-0001
- 2026-12-31 `DESIGN.md` lists an `Empty` part in `src/ui`, but there is none. · seen on T-0001
- 2026-12-31 [tool] `pnpm build` fails in an operatari worktree: Turbopack won't follow the `node_modules` link to the main checkout. · seen on T-0001
- 2026-12-31 [tool] Builder permissions refuse starting the demo server, so a page can't be checked as it renders. · seen on T-0001
- 2026-12-31 The CSV has no byte-order mark, so Excel may garble names with accents when the file is opened directly. · seen on T-0004
- 2026-12-31 [tool] Builder permissions block reading `node_modules/next/dist/docs/`, because `node_modules` links outside the worktree. · seen on T-0004
- 2026-12-31 Import reads "1,5" hours, "09.12.2026" dates and "1:30:00" durations as problems; spreadsheets set to European formats and some time tracker exports may write them (`src/domain/import-rows.ts`). · seen on T-0005
- 2026-12-31 `suggestDay` gives an unchanged draft a new id, so Accept or "It was a break" on a page opened before the refresh does nothing and says nothing (`acceptSuggestion` in `src/server/time.ts` returns quietly). · seen on T-0007
- 2026-12-31 A timer left running since two or more days before isn't cut out of a day's suggestions, because `daysOf` files it under the day it started (`src/server/activity.ts` looks one day back). · seen on T-0007
- 2026-12-31 `src/server/projects.ts` repeats the "unbilled" sum of `src/server/unbilled.ts`; the two could drift apart. · seen on T-0003
- 2026-12-31 `src/server/projects.ts` repeats the hourly-rate form rule of `src/app/(app)/clients/actions.ts`. · seen on T-0003
- 2026-12-31 `src/app/(app)/clients/client-list.tsx` still says the client's page doesn't exist and casts its link with `as Route`. · seen on T-0003
- 2026-12-31 [crash] supabase/migrations/20270101000000_base.sql:607: `lpad(..., 4, '0')` cuts numbers longer than 4 digits, so invoice 10000 is numbered like 1000 and hits the unique rule on `(workspace_id, number)`. The settings page shows the full number. · seen on T-0008
- 2026-12-31 src/server/member.ts:51: `member.timezone` is the workspace's time zone, not the person's, so the time zone a person saves under You changes no screen yet. CONSTRAINTS.md says a day is the person's own. · seen on T-0008
- 2026-12-31 src/app/welcome/actions.ts:11: its time zone check now has a twin in `src/server/settings.ts`; both could use one shared check. · seen on T-0008
- 2026-12-31 src/app/(app)/settings/actions.ts: no test covers the form's input rules (rate text to cents, payment days 0 to 365, length limits). · seen on T-0008
- 2026-12-31 The Team page shows only the current week, so from Monday nobody can approve or reopen an earlier week there. · seen on T-0009
- 2026-12-31 A member can delete their own approved time: `guard_entry` in `supabase/migrations/20270101000000_base.sql` covers insert and update, not delete. · seen on T-0009
- 2026-12-31 Removing someone leaves their `device_tokens` unrevoked, so whatever comes to accept those tokens must check membership too. · seen on T-0009
- 2026-12-31 A server action takes 1 MB by default, so a 5,000 row file with long descriptions is refused; `serverActions.bodySizeLimit` in `next.config.ts` would raise it. · seen on T-0006
- 2026-12-31 The size check on Import runs before names are changed: pointing thousands of rows at a much longer client or project name could still pass 1 MB (`src/app/(app)/import/import-steps.tsx`, not run). · seen on T-0006
- 2026-12-31 The database does not lock a sent estimate: only `src/server/estimates.ts` refuses, so a manager writing to the tables directly could change or delete what a client was sent or accepted. A trigger like `lock_sent` on invoices would close it. · seen on T-0011
- 2026-12-31 A project started from an estimate bills at the client's usual rate, even when the estimate's lines quote another one. · seen on T-0011
- 2026-12-31 supabase/migrations/20270101000000_base.sql: nothing in the database locks an invoiced expense, so a member can change the amount of their own one through the database API; only a delete is stopped. Add a trigger like `lock_billed_entry`. · seen on T-0010
- 2026-12-31 src/server/invoices.ts:94: Unproven (read, not run): `draftInvoice` reads expenses without holding them, so one edited while its draft is being made can be billed at the old amount. · seen on T-0010
- 2026-12-31 A rate is fixed on an hour when it is logged, so setting a client's rate does not reprice hours already at $0, and the "has no rate" link on `/money/close` leads to a page that can't fix them. · seen on T-0016
- 2026-12-31 A sent estimate's link is shown only once, right after sending; its page has no "Get a link" button, so a lost link has to be made again from an invoice. · seen on T-0012
- 2026-12-31 A draft estimate can't be deleted from any page, though `deleteEstimate` exists. · seen on T-0012
- 2026-12-31 The quick-add parser has no way to read a length alone, and refuses more than a day (`src/domain/quick-add.ts`). · seen on T-0012
- 2026-12-31 No page lets a person delete an automation: `removeAutomation` exists in `src/server/automations.ts`, but no criterion of T-0015 offers it. · seen on T-0015
- 2026-12-31 The automation preview says it would email a client who has no email address; that run then fails and says why. The preview could say so first. · seen on T-0015
- 2026-12-31 Adding, changing or removing a line on a draft does not show in History: the card reads only the invoice and its payments, so "changed the draft" covers terms, discount, tax and note. · seen on T-0017
- 2026-12-31 `audit_log.at` is the database's own time, not `now()` from `src/server/clock.ts`, so in the sample workspace History shows the real day next to invoices dated 2026. · seen on T-0017
- 2026-12-31 The History section on `/money/[id]` has not been seen rendered, wide or on a phone. Open a sent, a paid and a void invoice at both sizes. · seen on T-0017
- 2026-12-31 Done since they were parked: the CSV's byte-order mark (T-0004), the client page (T-0003), invoice numbers over 9999 (T-0008), a member deleting approved time (T-0009), rates on $0 hours (T-0016) and an estimate's own rate (T-0011). · seen on the fuller pages
- 2026-12-31 A weekly bill turned monthly can overlap its last weeks, because the month it starts in is named whole. · seen on the money review
- 2026-12-31 An accepted estimate with hours and fixed amounts becomes an hourly project, and its fixed amounts have to be put on the bill by hand. · seen on the money review
- 2026-12-31 Two people changing money at once is judged by reading: the test database has one connection. · seen on the money review
- 2026-12-31 Whether Supabase itself asks for the second step before a password, email or device change has to be tried on the real project. · seen on the security review
- 2026-12-31 Time kept while offline stays readable in the browser's storage until it is sent. · seen on the security review
- 2027-01-01 [tool] `pnpm check` stops at `pnpm deadcode` on files this card doesn't touch: `pdf-lib` and `@pdf-lib/fontkit` unused, five unused exports in `src/ui/part.tsx`. · seen on T-0101
- 2027-01-01 `acceptSuggestion` (`src/data/time.ts`) prefixes "From " to the label, so an accepted meeting reads "From From your calendar". · seen on T-0114
- 2027-01-01 `acceptSuggestion` goes through the clock time, so a suggestion in the second 1:00 to 2:00 on the night the clocks go back is logged an hour early. · seen on T-0114
- 2027-01-01 `sessionsFrom` labels a stretch with its first event's folder, so one project with two folders can name one and count commits from both. · seen on T-0114
- 2027-01-01 `leftOf` in `src/domain/sessions.ts` is not exported, so `freeOf` in `src/data/suggest.ts` repeats its cutting. · seen on T-0114
- 2027-01-01 The older Settings parts and Look use their own column widths (220px/520px), so they don't line up with the parts from `src/ui` (260px/620px). · seen on T-0102
- 2027-01-01 Whatever issues an invoice must move `business.next_invoice` past the number it used, or Save under "How you get paid" is refused until the number is raised. · seen on T-0102
- 2027-01-01 `action()` logs unknown errors whole, and Drizzle's errors quote the values being written, so other private values (such as calendar addresses) may reach the console. · seen on T-0102
- 2027-01-01 The sample's `backupNow` and `restore` do nothing, so in `pnpm dev` the page says a copy was made or gone back to while the list stays the same. · seen on T-0118
- 2027-01-01 `newDraft` in `src/data/drafts.ts` fixes a draft's currency when it is made, so changing the currency in Settings leaves an open draft, and the invoice it becomes, in the old one. · seen on T-0103
- 2027-01-01 T-0120 reads a calendar before keeping it, but the `webcal:` to `https:` step (`calendarAddress` in `src/data/tools.ts`) is private, so a `webcal:` address reaches `native.calendar` as typed; export it or have the reader accept `webcal:`. · seen on T-0115
- 2027-01-01 src/data/drafts.ts: `removeLine` and `saveLine` don't check the discount, so taking a line off a discounted draft can leave its total below zero until the discount is lowered. · seen on T-0105
- 2027-01-01 src/domain/time.ts: `formatDate` has no "January 14" style, so `invoice-sheet.tsx` formats that one itself. · seen on T-0105
- 2027-01-01 A failed or recovered read doesn't make screens read again (A5: only for something new), so an open Tools page keeps the old `problem` and `read_at` until it is opened again. · seen on T-0116
- 2027-01-01 Reads go one at a time and `fillDay` has no time limit on `native.commits`, `sessions` or `calendar`, so one that never answers stops all later reads until the app restarts; the Rust commands need their own limits. · seen on T-0116
- 2027-01-01 A Claude Code read that fails is shown nowhere but the console. · seen on T-0116
- 2027-01-01 T-0106 should make the PDF before it gives the invoice its number: a letter the font can't draw is refused by `invoicePdf`, and an invoice numbered first would be locked with no file. · seen on T-0107
- 2027-01-01 [tool] `pnpm deadcode`, and so `pnpm check`, fails: knip reports `pdf-lib` and `@pdf-lib/fontkit` as unused dependencies. · seen on T-0104
- 2027-01-01 The sample's harbor-booking and northline-app commits aren't tied to their folders (`src/sample/fill.ts`), so `pnpm dev` shows "No commits of yours seen yet" where `design/next/tools.png` shows a last commit. · seen on T-0117
- 2027-01-01 [tool] `pnpm deadcode` fails because nothing imports `pdf-lib` or `@pdf-lib/fontkit` yet, so `pnpm check` can't pass. This card doesn't touch either. · seen on T-0117
- 2027-01-01 The Tools rows can't say "Two sessions today" or "One meeting left today" as `design/next/tools.png` does: no function in `src/data` returns those counts. · seen on T-0120
- 2027-01-01 `withoutAddress` in `src/work/fill-day.ts` and `repeatsAddress` in `src/screens/tools/connect-actions.ts` are two rules for one thing, and the second also catches a part of the path or a value after "?". One shared function would serve both. · seen on T-0120
- 2027-01-01 src/screens/clients/latest.module.css:1: a project's latest time has six cells in a seven-column row, so the time taken sits in the 92px column and the amount in the 42px one. Read from the code, not looked at in a browser. · seen on T-0109
- 2027-01-01 [tool] `pnpm shots` can't picture one invoice's page, because its address has a random id. · seen on T-0106
- 2027-01-01 Copies in the second place are not encrypted, and hold the bank details and the calendars' secret addresses; a cloud folder keeps them on someone else's computer. · seen on T-0113
- 2027-01-01 Two computers that choose the same second folder clear out each other's copies, because the limits count every file in `Trackitari`. · seen on T-0113
- 2027-01-01 `src-tauri/src/lib.rs` makes the daily copy before it sends `tick`, so a second place on a network drive that hangs would also hold up the tick. · seen on T-0113
- 2027-01-01 Nothing says how old the newest copy in the second place is; after one failed notice it can stay stale unseen. · seen on T-0113
- 2027-01-01 There is no `docs/restore.md` telling someone how to get a copy back when the app can't open or the computer is gone. · seen on T-0113
- 2027-01-01 [tool] `pnpm test:rust` in this worktree builds into `/home/user/sensi/src-tauri/target`, another project's folder. · seen on T-0110
- 2027-01-01 On the first page a folder's client list offers no client, because the one being typed isn't saved until `Start my day`. The folder has to be given its client later, in Tools. · seen on T-0119
- 2027-01-01 The list of client colours and their names is now in both `src/screens/clients/client-dialog.tsx` and `src/screens/start/start-screen.tsx`. · seen on T-0119
- 2027-01-01 [tool] `pnpm dev` and `pnpm shots` can't show the first page, because the sample is always started. · seen on T-0119
- 2027-01-01 [tool] happy-dom has no `document.fonts`, so a test that renders Today with its data crashes in `captions.tsx`. `src/app.test.tsx` now supplies it; `test/open.ts` could do it for every test. · seen on T-0119
- 2027-01-01 src/data/seen.ts:50: every read of the tools saves each Claude Code mark it is given again, one insert at a time inside one write, so screens' saves may wait after a busy fortnight. Unproven: read from the code, not timed. · seen on T-0111
