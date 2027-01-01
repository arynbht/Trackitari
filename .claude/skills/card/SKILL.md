---
name: card
description: Draft CARD.md for one piece of work from a request, a spec section, the top of BACKLOG.md, or the bugs a run left for the owner (/card bugs). Use when the user types /card.
disable-model-invocation: true
---

Draft a card. Do not edit any code in this session step.

Request: $ARGUMENTS

1. If `CARD.md` exists and its status isn't `done`, stop and say which card is open.
2. If the request is empty, take the top line of "Next up" in `BACKLOG.md`. If it is
   `bugs`, follow "Bugs from a run" below first.
3. Read only what you need to name the files: the request, the spec section it cites, and
   the files it would touch.
   Then say what is wrong with the request, if anything (`CLAUDE.md` 9): the evidence, what
   it costs, and what to do instead. If nothing is, say what you checked. Wait for my
   decision on an objection before you write the card, and put it under "Decisions".
4. Ask me one question at a time until every acceptance criterion has a check that can be
   run or looked at. Stop asking as soon as that's true.
5. Fetch, pick the next id not used by any `card/*` branch or file in `cards/`, create
   branch `card/<id>` from the integration branch (`develop` or its like; the default
   branch when there is none) and push it at once. If the push is refused because the
   branch exists, take the next id and try again.
   Write `CARD.md` on that branch from the template in `cards/TEMPLATE.md`: fill the
   frontmatter (`id`, `branch`, `created`, `source`, and `risk`: `needs-you` when it
   touches a risk path, else `low`), and list what the card takes as given under
   "Assumptions" (`- none` when nothing). Fill
   "Out of scope" with the two or three adjacent things most likely to tempt a session.
   For "Skills", run `node <plan skill>/skills.mjs pick CARD.md` (`<plan skill>` is
   `.claude/skills/plan`, or `~/.claude/skills/plan`). It prints up to three that fit the
   card's files and title. Put in those that do, then run it with `add` in place of `pick`:
   it copies them into the repo's `skills/`. Commit that with the card.
   When the request is a redesign or an overhaul of a screen, stop and say to use `/plan`,
   which shows me three designs to pick from first.
   Then run `node <plan skill>/faults.mjs CARD.md`. Fix what it lists under "Fix": a file
   that doesn't exist (write `(new)` after one the card makes), or a protected file inside a
   folder the card names. Read what it lists under "Look at".
6. A card may be a vertical slice (a migration, schema, route, component and their
   tests). If the work needs more than about ten files, five criteria or 600 lines with
   its tests,
   propose splitting it and put the remainder in "Next up".
7. Leave `status: draft` and `held_by: nobody`, commit and push the card, and
   show it to me. I change it to `ready`.

## Bugs from a run

`.operatari/bugs.md` lists what the agents noticed and left alone, on this machine only.
I write `fix`, `keep` or `drop` after each "Decision:".

1. If nothing on the list is decided, show me what is there, crashes and lost data first,
   then what a user would notice. Say which ones you would fix, keep and drop, and why.
   Check in the code that each of those is still true. Wait for my answer and write it
   after each "Decision:".
2. Group the `fix` ones that belong in one change. One group: that is the request; go on
   at step 3 above. More: draft the first, and put a line for each other under "Next up" in
   `BACKLOG.md`. More than three: say to give them to `/plan` instead, so a run can build
   them.
3. On the card's branch, make sure each `keep` has its line under "Parked" in
   `BACKLOG.md`, and take the line of each `fix` and `drop` out of there. The runner may
   have put it there already. With nothing to fix, do this on a branch of its own.
4. Once that is pushed, take the decided ones out of `.operatari/bugs.md`. Leave the rest
   as they are.
