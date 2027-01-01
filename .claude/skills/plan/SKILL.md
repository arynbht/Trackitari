---
name: plan
description: Turn a day document (days/<date>.md) into one plan page of sized cards for one approval, starting from a floorplan map of the repo when there is one. A new product, a client's job or a big change gets a one-page brief first. Use when the user types /plan.
disable-model-invocation: true
model: opus
effort: high
---

Plan the day. Do not edit code and do not start any card.

Day doc: $ARGUMENTS

0. Get a picture of the repo first, so the cards fit the code that is there. When it has a
   remote, run `git fetch`, and stop if the integration branch is behind it: say by how many
   commits, and plan once I have pulled. Run
   `node "${CLAUDE_SKILL_DIR}/plan.mjs" map`. It says what the floorplan plugin has drawn
   in `floorplan/` (which git ignores) and how many commits landed since:
   - `none`, in a repo with product code: if the floorplan plugin is installed, ask me
     once whether to build the map with `/floorplan`, and run it on my yes before going
     on. With nobody to answer, or no plugin, say so and plan from the code.
   - `stale`: refresh the map with `/floorplan` before going on. The refresh re-scans
     without AI calls; only new or changed parts get new descriptions.
   - `fresh`: use it as it is.
   - `blueprint`, or `none` in a repo with no code yet: if `floorplan/plan.json` exists
     (floorplan's draft of the parts from a product document), take its parts as the
     outline of the cards.
   With a map, `node floorplan/query.mjs overview` gives the parts and flows, and
   `node floorplan/query.mjs find <words>` and `path <a> <b>` name the files for each
   piece of work. Query before reading code. Never write floorplan's files yourself.

   Then run `node "${CLAUDE_SKILL_DIR}/plan.mjs" setup`. It compares the repo's setup with
   its code and changes nothing: parts nothing checks, checks GitHub doesn't run, files of
   sign-in or money the settings don't keep for me, kit files that are out of date. Fix
   none of it here. Put its lines in step 6, above the questions, with what each means for
   this plan, such as "T-4 changes Rust code, and nothing would check it". When a card of
   the plan touches such a part, recommend the `/setup` part it names before the run, and
   always when the guard isn't complete, since nobody watches a run. For the rest, say that it
   can wait.

1. Read the day doc (if the argument is empty, the newest file in `days/`), then
   `DESIGN.md`, `CONSTRAINTS.md`, `CHECKLIST.md` and `BACKLOG.md`, and `operatari.json`
   for `riskPaths`, `reviewBudget` and `deliver`. Read code only to name files, after the map. If
   the doc has no "Must" item or its sections are still placeholders, stop and say so.
   Then write, for the top of your reply in step 6, two or three sentences on what I want
   the day to achieve, in your own words. If you can't, the doc is unclear: say what is
   missing. When it names a page, a file or a feature that isn't there, don't guess in silence:
   make it a question, with the closest thing there is as your recommendation.

   Then decide whether this is big: a new product, a job for a client, software I took over
   from someone else, or more than about ten cards by a rough count. If so, do "Agreeing on a
   big job first" below before step 2. A button, a fix or a page in a product that is agreed
   already is small: go on, and say in step 6 that you skipped it.
2. Split the outcome into cards, "Must" first. Each card has at most 10 files, at most 5
   criteria and at most about 600 lines with its tests, and every criterion has a check that can be
   run. Don't make them smaller than they need to be: under 300 lines a card costs three times
   as much for each line, and past 800 it often needs me. The runner runs lint, typecheck and the tests on every card, so don't write a
   criterion that only says they pass; name what they don't cover, such as a build. The
   builder has no browser and starts no server of its own, so every check is a test or a
   command it can run, never a screenshot or a comparison by eye. What only an eye can
   judge isn't a criterion: list it for me in step 7. Before
   you fix a card's files, search the tests for ones that record the output it changes
   (snapshots, digests, golden files, exact counts) and put those in its files too: the
   runner stops a card that needs a file you left out. Prefer a vertical slice (migration,
   schema, route, component and their tests in one card) to a chain of cards that each
   touch one layer. Take "What done means" and "What not to touch" into the criteria and
   "Out of scope". Use "Decisions already made" instead of asking about them again. With a map,
   keep each card inside one part where you can; a card that crosses parts depends on
   the card that changes the flow between them, and its "Why" names the parts. Let a card
   depend on another only when it needs that card's code. A file the card makes goes in its
   `"creates"` too.
   The runner works on up to three cards at once, but never two that name the same file
   or folder. So name files, not folders, and give a file that many cards need to one
   early card.

   Plan the whole document in one go, however long it is (of a big job, the whole stage): the
   run carries on through every approved card. The budget is my reading, so only cards that end in a pull request
   count (a risk path, or every card with `deliver: "pr"`), so keep risky files in as few
   cards as you can. A run refuses a card that changes `.claude/`, `CLAUDE.md`, `AGENTS.md`
   or `operatari.json`, and stops one that needs a new package: tell me which those are. In a repo with no product
   code, the first card is the app that starts, with every package the plan needs and one test
   that runs. Say that we build it in a session, then run `/setup` so there are checks, and that
   the run starts after it. A must over the budget stays in
   the plan, approved with the rest, and the next run starts it.
3. Give each card an `Assumptions` list (or `none`), its dependencies, its priority
   (must, should, could) and an estimate of lines changed, tests included. Run
   `node "${CLAUDE_SKILL_DIR}/brief.mjs" past` first: it compares the last plans' guesses with
   what was built, and says what to multiply yours by. Say its line in step 6, with what this
   plan would take at that pace. List the questions that would
   change a card, each with a recommended answer, and put them all in one batch, not one
   at a time. For each card that adds something new (a tool, a dependency, an
   integration, a feature), name the measured problem it fixes: a finding, a failing
   check, a `BACKLOG.md` line, a number. When there is none, add the question "Keep
   <card>? It fixes no measured problem" with the recommended answer "drop", unless the
   doc marks it Must or the accepted brief has it. For a Should or Could the doc names, recommend
   what you think, and why.
   Write the plan's `"pushback"` (`CLAUDE.md` 9): each thing I asked for that is wrong,
   wasteful or bad for the project, with the evidence, what it costs and what to do
   instead. A Must is not exempt, and neither is anything you proposed earlier. Measure
   what can be measured before you write a target into a card, and say so when a target
   is a guess. When there is nothing to object to, write `{ "none": "<what you checked>" }`.
   The helper refuses to render or approve a plan without it.
   Mark a card that adds or changes a screen `"ui": true`, and name in its `"data"` the file
   that gives the screen its data (the server function, route or query, not a component), or
   write `"none: <why>"`. Plans left that file out three times. Open it: when the screen needs
   something it doesn't give, it goes in the card's files too. The helper adds `DESIGN.md` to
   it, and preflight refuses the card while that file has no look in it. When I ask for a
   redesign, an overhaul, a new look, or say that something looks bland or generic, mark
   its cards `"redesign": true` instead. That is a new composition: what leads, the grid,
   the type, the spacing and the shapes all change, and colour comes last. It is never a
   recolor, and never a polish of the old page. Put a whole screen in one card (its markup
   and its styles), name those files, and write criteria about the new composition. The run
   sends back a card that only changes colours.
   Say which disciplines a card is about when its files and title may not show it, as
   `"disciplines"`: accessibility, cicd, cloud, data, development, documentation, hygiene,
   legal, observability, performance, product, quality, security, testing, ux. The helper in
   step 4 names its skills from that.

   Ideas: read the "## Ideas" section of `BACKLOG.md` and any `[idea]` line under
   "## Parked" (`/park --idea` writes them). Turn an idea into a card only when it fixes
   a measured problem or serves the day doc's outcome, and treat it like any other new
   thing in this step. In step 6, list each idea once: the card it became, "kept" (not
   this time), or "drop?" with one line of why. Do not edit `BACKLOG.md`.

4. Number the cards from what `node "${CLAUDE_SKILL_DIR}/plan.mjs" next` prints. Write them to `days/<date>-plan.json` (never `floorplan/plan.json`, which is
   floorplan's) and run the helper. It does the arithmetic, so don't
   do it by hand. In this order:
   - `node "${CLAUDE_SKILL_DIR}/plan.mjs" size <plan.json>`: fits the cards I read to
     the budget. It cuts could, then should, and any card that depends on a cut one, and
     lists what it cut. A must that does not fit is under `later`. It flags a card over
     the limits (split it), under `byEye` a check no run can make (make it a test, or
     move it to step 7's list), and under `unmarked` a redesign not marked as one.
   - `node "${CLAUDE_SKILL_DIR}/plan.mjs" tier <plan.json>`: sets each card's risk tier
     from `riskPaths`: `needs-you` if any file matches, else `low`.
   - `node "${CLAUDE_SKILL_DIR}/plan.mjs" look`, only when a card that wasn't cut is
     `"ui": true`. On `missing` or `unfilled`, do "Choosing a look" below before `render`.
     Do it on `ready` too when a card is a `"redesign"`; otherwise the UI cards build to
     `DESIGN.md` as it is.
   - `node "${CLAUDE_SKILL_DIR}/skills.mjs" pick <plan.json>`: names up to
     three skills on every card, by discipline (a redesign gets the design ones), and prints
     why. The builder and the reviewer get their text with the card. Read what it printed:
     turn one down that doesn't fit with `"skipSkills"`, add `"disciplines"` where one is
     missing, and run it again. If it finds no library, say so in step 6: the cards would
     be built without skills. A security, accessibility or privacy card with no skill is a
     mistake; fix it before you show me the plan.
   - `node "${CLAUDE_SKILL_DIR}/faults.mjs" <plan.json>`: checks the cards
     against the repo. Under "Fix" are files that don't exist and protected files inside a
     folder a card names: correct each and run it again until none is left. Under "Look at"
     are the longest chain of cards, files several cards wait for, and the code and tests
     that use what a card changes. Shorten the chain where you can. Put a listed file in a
     card's files when the card must change it; a test it only breaks needs no line, since
     the builder may update that one.
   - `node "${CLAUDE_SKILL_DIR}/plan.mjs" render <plan.json>`, last: prints the plan page.
   Shape of `plan.json`, budget, cards and questions: see the header of `plan.mjs`.
5. Write the page to `days/<date>-plan.md`. Run
   `node "${CLAUDE_SKILL_DIR}/plan.mjs" cards <plan.json>`, which writes each kept and later card
   to `cards/` with its risk and its questions, and check each with `operatari check-card <path>`; fix a card
   that has errors.
   Do not create branches: the runner does.
6. Show me the plan page, its "Pushback" in your reply before the questions, and say which map it was planned from: fresh, refreshed, a
   blueprint, or none. Say how many cards the longest chain has and its share of the work,
   since the run can't be shorter than that. If it has questions, stop there and ask them together. When
   I answer, reply in the one-approval form: `go`, or `go except T-3; T-5: <answer>`.
   `node "${CLAUDE_SKILL_DIR}/plan.mjs" approve <plan.json> "<my reply>"` reads it.
   Only the approved cards may run.
7. On my approval, set the approved cards' `status:` to `ready`, write my answers into
   them, and delete no others. Run `node "${CLAUDE_SKILL_DIR}/skills.mjs" add <plan.json>`,
   which copies the skills the cards name into the repo's `skills/`. Then commit the day
   doc, the plan files, the cards, `skills/` and a changed `.prettierignore` on
   the integration branch (`operatari.json` `integration`, default `develop`), and only
   those: `docs(plan): <date>, <n> cards`. A run reads the cards from that branch and
   won't start over uncommitted files. Never push it: the runner does. On another branch,
   don't switch; say that the cards have to reach the integration branch first.
   End with how to start: "Start a run" on the shell's Now, or `operatari run` to see the
   plan and `operatari run --go` to start it. Don't start it yourself. When a card changes
   a screen, add what to look at after the run: each page, at phone and desktop width, and
   what should be true of it.

## Agreeing on a big job first

Cards built from a wrong idea are the most expensive mistake there is, so I accept one page
before you write any.

1. **See what is there.** With product code in the repo, run it and its tests as its README
   and CI say, and read where it starts, each page with the file that gives it its data, the
   tables, the outside services, sign-in, and what is half done. Use the map when there is one.
   What you didn't run or read, say so; never take the README's word for what works.
2. **Write the brief.** Copy `${CLAUDE_SKILL_DIR}/BRIEF.md` to `docs/briefs/<name>.md` and fill
   it in, in plain words: one page, about 500 words besides "For a business client". A later stage of a job with an accepted brief uses that
   brief: go to step 4. Leave out "For a business client" unless it is for another company; for
   one, every line there gets an answer or "not needed: why".
3. **Ask me to accept it.** Show it with your pushback and at most five questions, each with
   your recommendation, and stop. What it is built with is one of them on a new product. Ask a
   fact only I or the client can know as a question to find out, not as a guess to agree to: it
   stays under "Not settled", and the card that needs it waits for it. Show what `setup` printed here
   too, with the parts to run before the cards. Write no cards. When I accept, put the date and my words after
   `Accepted:`. `node "${CLAUDE_SKILL_DIR}/brief.mjs" check <brief>` says what is missing. If I
   change my mind later, change the brief and ask again.
4. **Plan one stage.** Only the next stage becomes cards; the rest stay a line each in the
   brief. Put `"brief"`, `"stage"` and `"areas"` in `plan.json`. When I agreed to everything
   somewhere else already, `"brief"` is `{ "none": "<where, and when>" }`.
5. **Go through the fifteen areas** of `CHECKLIST.md`, one answer each in `"areas"`: the ids of
   the cards that do it, `"already: <what does it>"`, `"setup: <which /setup part, and when>"`, `"later: <which stage, and why it can
   wait>"` or `"doesn't apply, because <why>"`. Look before you write "already". Don't make a
   card only to fill an area.
6. **Keep people's data and money for me.** The risk paths only match usual names. When a card
   stores, shows or sends someone's details or what they pay, put the file that decides it in a
   folder a pattern covers, such as `personal-data/` or `billing/`, or name the patterns to add
   with `/setup security` before the run. Put those in the plan file's `riskPaths` before `size`,
   so the page counts my reading as it will be. Never let such a card merge by itself unless I said so
   in the plan's questions.
The helper refuses to show or approve a big plan without all of this. Commit the brief with
the plan.

## Choosing a look

Screens built without a look I picked come out bland, so I choose from real pages first.

- Read the design skills as text, all of them, before you draw: `redesign`, `impeccable`,
  `taste`, `emil-design-eng` and `hallmark`, in `~/.claude/kit-skills/ui/` (or the repo's
  `skills/ui/`). Open them with the Read tool: shell commands may be refused outside the
  repo. Run no script or hook from them.
- For a redesign, look at the page as it is first, and write one line on its composition:
  what leads, the grid, the type, the density. None of the three may keep it.
- Write three pages, `design/directions/1-<name>.html` to `3-<name>.html`. Each is one
  file that opens on its own, shows the day's main screen with this product's real words,
  and works on a phone. Make them differ in layout, type and density as well as colour.
  Then run `node "${CLAUDE_SKILL_DIR}/looks.mjs" design/directions/*.html`, with
  `--old <its HTML and stylesheets>` for a page they replace. It compares them with the
  colours taken out. Redo a page it calls one design in two paints.
- Add the question `{ "card": "look", "text": "Which look: 1 <name>, 2 <name>, 3 <name>,
  or a mix?", "recommended": "<one, and why>" }`, and give me the three paths with the plan
  page. I have to answer it in words: `approve` refuses a bare `go`. Never pick for me.
- Only when `approve` accepts my reply, write the pick into `DESIGN.md`: the idea in a
  sentence, colours by what they mean, type, spacing, shape, motion, what this look never
  does, and which page it came from, with the values that page uses. Save a picture of the
  picked page at phone size beside it (`design/directions/<page>.png`), with the browser
  the repo's own tests use, and name it in `DESIGN.md`: a run compares each built screen
  with that picture. With no browser here, ask me for a screenshot of it. When `DESIGN.md` lets a screen
  differ from that picture (a long list, large text, a small phone), list each case in the
  plan's questions and get my yes: a review accepts what `DESIGN.md` allows. Commit it all with
  the plan.
