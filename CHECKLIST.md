# Checklist

Stage: Building, decided by the open lines under cloud, legal and observability.

What must stay true for this repo. `[x]` passed when it was last run, `[ ]` is still to do.

## accessibility

- [x] every control has a name and works from the keyboard · stage: building · check: `pnpm e2e` finds each by its role and name
- [ ] each page passes an automated accessibility scan · stage: hardening · check: none yet

## cicd

- [x] CI runs secrets, code and package scans, lint, types, tests and the build on every PR · stage: foundation · check: `.github/workflows/ci.yml`

## cloud

- [ ] production and preview use different Supabase projects · stage: live · check: the host's settings
- [ ] a backup was restored once, and it worked · stage: live · check: a dated note in `docs/`

## data

- [x] the TypeScript tables match the migrations · stage: foundation · check: `src/db/schema.test.ts`
- [x] every table has row level security · stage: foundation · check: `src/db/rules.test.ts`

## development

- [x] it builds · stage: foundation · check: `pnpm build`

## documentation

- [x] the README says how to run it · stage: foundation · check: `pnpm install && pnpm demo`

## hygiene

- [x] dependencies are locked, and none is unused · stage: foundation · check: `pnpm deadcode`

## legal

- [ ] a person can export and delete everything about them · stage: live · check: none yet
- [ ] privacy page · stage: live · check: none yet

## observability

- [ ] errors in production reach a person · stage: live · check: none yet

## performance

- [ ] Today opens in under a second on a normal connection · stage: hardening · check: none yet

## product

- [x] the sample workspace opens with no accounts · stage: building · check: `pnpm demo`

## quality

- [x] lint fails on unused code, tangled functions and long files · stage: foundation · check: `eslint.config.mjs`

## security

- [x] no secrets in the repo · stage: foundation · check: the CI secret scan
- [x] pages send a strict content security policy · stage: building · check: `src/proxy.ts`, and `pnpm e2e` fails on any refusal
- [ ] a stranger's attempts fail on the running app · stage: live · check: `operatari stranger`

## testing

- [x] money, time and access rules are tested on a real Postgres · stage: foundation · check: `pnpm test`

## ux

- [x] no page scrolls sideways on a phone · stage: building · check: `e2e/today.spec.ts`
