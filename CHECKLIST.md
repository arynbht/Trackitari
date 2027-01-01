# Checklist

Stage: Building, decided by the open lines under data, legal and product.

What must stay true for this repo. `[x]` passed when it was last run, `[ ]` is still to do.

## accessibility

- [x] every control has a name and works from the keyboard · stage: building · check: `pnpm e2e` finds each by its role and name
- [ ] each screen passes an automated accessibility scan · stage: hardening · check: none yet

## cicd

- [x] CI runs secrets, code and package scans, lint, types, tests and the build on every PR, and the Rust package scan, lint, format and tests when Rust files or migrations changed · stage: foundation · check: `.github/workflows/ci.yml`
- [x] CI builds the Windows installer · stage: hardening · check: the last "Installers" run on `installed-app` passed

## cloud

- n/a: nothing runs on a server

## data

- [x] the installed app and the sample run the same migrations · stage: foundation · check: `src/data/memory.ts` and `src-tauri/src/db.rs` read the same files
- [x] the TypeScript tables match the migrations · stage: foundation · check: `src/data/schema.test.ts`
- [x] the data file is copied every day the app runs · stage: building · check: `pnpm test:rust`
- [ ] a backup was put back once on a real computer, and it worked · stage: live · check: a dated note in `docs/`

## development

- [x] it builds · stage: foundation · check: `pnpm build`

## documentation

- [x] the README says how to run it · stage: foundation · check: `pnpm install && pnpm dev`

## hygiene

- [x] dependencies are locked, and none is unused · stage: foundation · check: `pnpm deadcode`, `src-tauri/Cargo.lock`
- [ ] merge CLAUDE.kit.md into CLAUDE.md (hygiene) · stage: building · check: no `*.kit.*` file is left outside .git

## legal

- [x] a person can take all their data out and delete it · stage: live · check: `pnpm e2e e2e/settings.spec.ts`, `src/data/take-out/take-out.test.ts`, the erase tests in `src-tauri/src/backup.rs`

## observability

- n/a: nothing is reported to anyone. A problem is said on the screen

## performance

- [ ] the app opens in under two seconds · stage: hardening · check: none yet

## product

- [x] the sample opens with no accounts · stage: building · check: `pnpm dev`
- [ ] someone who has never seen it can set it up alone · stage: live · check: a dated note in `docs/`

## quality

- [x] lint fails on unused code, tangled functions and long files · stage: foundation · check: `eslint.config.js`

## security

- [x] no secrets in the repo · stage: foundation · check: the CI secret scan
- [x] the installed app has a strict content security policy · stage: building · check: `src-tauri/tauri.conf.json`

## testing

- [x] money and time rules are tested on a real SQLite · stage: foundation · check: `pnpm test`

## ux

- [x] no screen scrolls sideways on a phone or a narrow window · stage: building · check: `e2e/today.spec.ts`
