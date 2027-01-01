#!/usr/bin/env node
// Checks a plan, or cards already written, against the repo before anything is built:
// files that don't exist, protected files inside a folder a card names, code and tests
// that use what a card changes, screens that don't say where their data comes from, and cards that can only go one after another. Each of
// these stopped or slowed cards in the first full run (DECISIONS.md D-29). Plain JS with
// no dependencies, so it installs with the skill.
//
// Usage, from the repo: node faults.mjs <plan.json>
//                       node faults.mjs <card.md> [<card.md> ...]
// A file a card makes goes in its "creates" as well as its "files"; in a card file, that
// is `path` (new).
// Exit: 0 nothing to fix; 1 something to fix; 2 bad arguments.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { basename, join, posix, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { dataOf, globToRegExp, riskTier } from "./plan.mjs";

/** Cards that follow one another; past this many, the run's three lanes stand idle. */
const LONG_CHAIN = 5;
/** Cards that name one file: they go one at a time, in whatever order. */
const SHARED_BY = 3;
/** Names listed before "and n more", and the most shared files told. */
const SHOWN = 6;

const count = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
const norm = (p) => p.replace(/\\/g, "/").replace(/^\.\//, "").replace(/\/$/, "");
const isGlob = (p) => /[*?{[]/.test(p);
const isTest = (p) =>
  /(^|\/)(e2e|tests?|__tests__|__snapshots__)\/|\.(test|spec)\.[cm]?[jt]sx?$/.test(p);
const some = (list) =>
  list.length > SHOWN
    ? `${list.slice(0, SHOWN).join(", ")} and ${list.length - SHOWN} more`
    : list.join(", ");

/** The repo's files an entry of "Files in scope" covers: itself, a folder's, or a glob's. */
function covered(entry, files) {
  if (isGlob(entry)) return files.filter((f) => globToRegExp(entry).test(f));
  return files.filter((f) => f === entry || f.startsWith(`${entry}/`));
}

/** The ids a card waits for, directly or through another card. */
function waitsFor(id, byId, seen = new Set()) {
  for (const d of byId.get(id)?.dependsOn ?? [])
    if (!seen.has(d)) {
      seen.add(d);
      waitsFor(d, byId, seen);
    }
  return seen;
}

/**
 * Files that don't exist and that nobody is said to make, a line for each card. One that a
 * card waiting for it names again is told once, on the first card.
 */
function missingFiles(cards, files, byId) {
  const makers = new Map();
  for (const c of cards) for (const f of c.creates ?? []) makers.set(norm(f), c.id);
  const gone = new Map(
    cards.map((c) => [
      c.id,
      (c.files ?? []).map(norm).filter((f) => makers.get(f) !== c.id && covered(f, files).length === 0),
    ]),
  );
  return cards.flatMap((c) => {
    const before = waitsFor(c.id, byId);
    const lines = [];
    const unknown = [];
    for (const f of gone.get(c.id)) {
      const maker = makers.get(f);
      if (before.has(maker) || [...before].some((d) => gone.get(d)?.includes(f))) continue;
      if (maker) lines.push(`${c.id} names ${f}, which ${maker} makes: let it depend on ${maker}`);
      else {
        const like = files.filter((x) => basename(x) === basename(f));
        unknown.push(like.length > 0 ? `${f} (there is ${some(like)})` : f);
      }
    }
    if (unknown.length > 0)
      lines.push(`${c.id} names files that don't exist: ${unknown.join(", ")}. Correct the name, or mark it new if the card makes it`);
    return lines;
  });
}

/**
 * A screen needs a file that gives it its data, and plans left that file out three times. A
 * new look alone needs none.
 */
function screensWithoutData(cards, files, byId) {
  const known = new Set(files);
  return cards.flatMap((c) => {
    if (!c.ui || c.redesign) return [];
    if (c.data === undefined || [c.data].flat().length === 0)
      return [`${c.id} changes a screen and doesn't say what gives it its data: name that file in "data", or write "none: <why>"`];
    const made = [c.id, ...waitsFor(c.id, byId)].flatMap((id) => byId.get(id)?.creates ?? []).map(norm);
    const gone = dataOf(c).map(norm).filter((f) => !known.has(f) && !made.includes(f));
    return gone.length ? [`${c.id} gets its data from ${some(gone)}, which doesn't exist and no card before it makes`] : [];
  });
}

/** A file a screen reads that only I may change, and that the card doesn't name: the run stops there. */
function protectedData(cards, riskPaths) {
  return cards.flatMap((c) => {
    const mine = new Set((c.files ?? []).map(norm));
    const { hits } = riskTier(dataOf(c).map(norm).filter((f) => !mine.has(f)), riskPaths);
    return hits.length ? [`${c.id} reads ${some(hits.map((h) => `${h.file} (${h.group})`))}. If it has to change that, name it in the card's files`] : [];
  });
}

/** A folder hides a protected file: the run stops the card, after it was built. */
function protectedInside(cards, files, riskPaths) {
  return cards.flatMap((c) => {
    const named = new Set((c.files ?? []).map(norm));
    return [...named].flatMap((entry) => {
      const inside = covered(entry, files).filter((f) => f !== entry && !named.has(f));
      const { hits } = riskTier(inside, riskPaths);
      if (hits.length === 0) return [];
      const what = [...new Set(hits.map((h) => `${h.file} (${h.group})`))];
      return [`${c.id} names ${entry}, which holds ${some(what)}: name those files, or leave them out`];
    });
  });
}

/** Imports of the repo's own files: relative, or from its root as `@/` and `~/`, which tools set up. */
const IMPORT = /(?:\bfrom|\bimport|\brequire\()\s*\(?\s*["']((?:\.|[@~]\/)[^"']+)["']/g;
const ROOTS = ["src", "app", "."];
const ENDINGS = [".ts", ".tsx", ".js", ".jsx", ".mjs", "/index.ts", "/index.tsx", "/index.js"];
const CODE = /\.[cm]?[jt]sx?$/;

/** For each file, the files that import it, from the imports in the repo's code. */
function importers(files, read) {
  const known = new Set(files);
  const users = new Map();
  for (const file of files.filter((f) => CODE.test(f)))
    for (const [, spec] of read(file).matchAll(IMPORT)) {
      // A workspace package keeps its own `src` above the file that says `@/`.
      const above = (root) => file.split("/").slice(0, -1).map((_, i, all) => posix.join(...all.slice(0, all.length - i), root, spec.slice(2)));
      const tos = spec.startsWith(".") ? [posix.join(posix.dirname(file), spec)] : ROOTS.flatMap((root) => [...above(root), posix.join(root, spec.slice(2))]);
      const hit = tos.flatMap((to) => [to, ...ENDINGS.map((e) => to.replace(/\.[cm]?jsx?$/, "") + e)]).find((p) => known.has(p));
      if (hit) users.set(hit, [...(users.get(hit) ?? []), file]);
    }
  return users;
}

/** What uses the files a card changes and isn't on its list: where its change can break something. */
function affected(cards, files, read) {
  const users = importers(files, read);
  return cards.flatMap((c) => {
    const mine = new Set((c.files ?? []).map(norm).flatMap((f) => covered(f, files)));
    const others = new Set([...mine].flatMap((f) => users.get(f) ?? []).filter((f) => !mine.has(f)));
    if (others.size === 0) return [];
    const tests = [...others].filter(isTest);
    const code = [...others].filter((f) => !isTest(f));
    const parts = [
      ...(tests.length > 0 ? [`tests: ${some(tests)}`] : []),
      ...(code.length > 0 ? [`code: ${some(code)}`] : []),
    ];
    return [`${c.id} changes what these use. ${parts.join("; ")}`];
  });
}

/** The cards that have to follow one another and take the longest, by their estimated lines. */
export function longestChain(cards) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  const best = new Map();
  const chain = (id, above) => {
    if (best.has(id)) return best.get(id);
    const c = byId.get(id);
    let top = { ids: [], lines: 0 };
    for (const d of c.dependsOn ?? [])
      if (byId.has(d) && !above.includes(d)) {
        const got = chain(d, [...above, id]);
        if (got.lines > top.lines) top = got;
      }
    const mine = { ids: [...top.ids, id], lines: top.lines + (c.lines ?? 1) };
    best.set(id, mine);
    return mine;
  };
  return cards.reduce(
    (long, c) => {
      const got = chain(c.id, []);
      return got.lines > long.lines ? got : long;
    },
    { ids: [], lines: 0 },
  );
}

function slowSpots(cards) {
  const { ids, lines } = longestChain(cards);
  const total = cards.reduce((n, c) => n + (c.lines ?? 1), 0);
  const share = Math.round((100 * lines) / (total || 1));
  const by = new Map();
  for (const c of cards)
    for (const f of new Set((c.files ?? []).map(norm))) by.set(f, [...(by.get(f) ?? []), c.id]);
  const shared = [...by]
    .filter(([, who]) => who.length >= SHARED_BY)
    .sort((a, b) => b[1].length - a[1].length)
    .slice(0, SHOWN);
  return [
    ...(ids.length >= LONG_CHAIN
      ? [
          `${ids.length} cards follow one another, ${share}% of the work, and no number of agents makes the run shorter than that: ${ids.join(" > ")}. Cut a dependency that isn't needed, or split a card so the next one can start sooner`,
        ]
      : []),
    ...shared.map(
      ([f, who]) => `${who.length} cards name ${f}, so they go one at a time: ${some(who)}. Give it to one card, or split the file first`,
    ),
  ];
}

/**
 * What to fix before the cards run (`fix`), and what to look at (`look`), a line each.
 * `files` are the repo's tracked files and `read` gives one's text.
 */
export function findFaults({ cards, riskPaths = {} }, { files, read }) {
  const byId = new Map(cards.map((c) => [c.id, c]));
  return {
    fix: [...missingFiles(cards, files, byId), ...screensWithoutData(cards, files, byId), ...protectedInside(cards, files, riskPaths)],
    look: [...slowSpots(cards), ...protectedData(cards, riskPaths), ...affected(cards, files, read)],
  };
}

/** The part of a card file these checks need. */
export function readCard(text) {
  const front = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  const field = (k) => new RegExp(`^${k}:\\s*(.*)$`, "m").exec(front)?.[1]?.trim();
  const scope = text.split(/^## Files in scope\s*$/m)[1]?.split(/^## /m)[0] ?? "";
  const rows = [...scope.matchAll(/^\s*- `([^`]+)`(.*)$/gm)];
  return {
    id: field("id"),
    dependsOn: (field("depends_on") ?? "").replace(/[[\]]/g, "").split(",").map((s) => s.trim()).filter(Boolean),
    files: rows.map((m) => m[1]),
    creates: rows.filter((m) => /\(new\b/i.test(m[2])).map((m) => m[1]),
  };
}

function load(paths, repo) {
  if (paths.length === 1 && paths[0].endsWith(".json")) return JSON.parse(readFileSync(resolve(paths[0]), "utf8"));
  // The second is the name before the system was renamed.
  const config = ["operatari.json", "rachetari.json"].map((name) => join(repo, name)).find((f) => existsSync(f));
  return {
    cards: paths.map((p) => readCard(readFileSync(resolve(p), "utf8"))),
    riskPaths: config ? JSON.parse(readFileSync(config, "utf8")).riskPaths : {},
  };
}

function main(paths) {
  if (paths.length === 0) {
    console.error("usage: node faults.mjs <plan.json> | <card.md> [<card.md> ...]");
    return 2;
  }
  const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 26 });
  const repo = git("rev-parse", "--show-toplevel").trim();
  const files = git("-C", repo, "ls-files", "-z").split("\0").filter(Boolean);
  const read = (f) => (existsSync(join(repo, f)) ? readFileSync(join(repo, f), "utf8") : "");
  const plan = load(paths, repo);
  const { fix, look } = findFaults(plan, { files, read });
  const say = (title, lines) => {
    if (lines.length > 0) console.log([title, ...lines.map((l) => `- ${l}.`), ""].join("\n"));
  };
  say("Fix before the cards run:", fix);
  say("Look at:", look);
  if (fix.length + look.length === 0) console.log("Nothing found.");
  const long = longestChain(plan.cards);
  const total = plan.cards.reduce((n, c) => n + (c.lines ?? 1), 0);
  if (plan.cards.length > 1)
    console.log(`Longest chain: ${count(long.ids.length, "card")}, ${Math.round((100 * long.lines) / (total || 1))}% of the lines (${long.ids.join(" > ")}).`);
  return fix.length > 0 ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href)
  process.exitCode = main(process.argv.slice(2));
