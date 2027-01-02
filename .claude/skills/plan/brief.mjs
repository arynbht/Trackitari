#!/usr/bin/env node
// What a big plan has to carry besides its cards: a one-page brief I accepted, the stage it
// builds, and a word on each of the fifteen areas. And how far past guesses were from what
// was built. plan.mjs refuses a big plan without the first three (DECISIONS.md D-42).
//
// Usage: node brief.mjs check <brief.md>   what the brief still lacks
//        node brief.mjs past [<repo dir>]  what the last cards were guessed at, and came out as
// Exit: 0 ok; 1 the brief isn't ready; 2 bad arguments.
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

/** More cards than this and the plan is big, whatever it is for. */
export const SMALL = 10;

export const AREAS = [
  "accessibility",
  "cicd",
  "cloud",
  "data",
  "development",
  "documentation",
  "hygiene",
  "legal",
  "observability",
  "performance",
  "product",
  "quality",
  "security",
  "testing",
  "ux",
];

const NEEDED = ["Who it is for", "What they can do", "What it won't do", "What it keeps, and where", "What it is built with", "Stages", "It worked if", "Not settled"];
const filled = (v) => typeof v === "string" && v.trim() !== "";

/** What a brief lacks, a line each; empty when I accepted it and every part is written. */
export function briefMissing(text) {
  const plain = text.replace(/<!--[\s\S]*?-->/g, "").replace(/`[^`\n]*`/g, "code");
  const sections = new Map(plain.split(/^## /m).slice(1).map((s) => [s.split(/\r?\n/)[0].trim(), s.split(/\r?\n/).slice(1).join("\n")]));
  const gone = NEEDED.filter((name) => !/[a-z0-9]/i.test(sections.get(name) ?? ""));
  const open = [...sections].filter(([, body]) => /<[^<>\n]+>/.test(body)).map(([name]) => name);
  const accepted = /^Accepted:[ \t]*(\S.*)$/m.exec(plain)?.[1];
  return [
    ...gone.map((name) => `the brief has nothing under "${name}"`),
    ...open.map((name) => `the brief still has a <placeholder> under "${name}"`),
    ...(!accepted || /^<.*>$/.test(accepted) ? ['I haven\'t accepted the brief: show it to me, and write my words after "Accepted:"'] : []),
  ];
}

const isBig = (plan) => (plan.cards ?? []).length > SMALL || filled(plan.brief);

const WHY_NOT = /^(?:doesn't apply, because|already:|later:|setup:) ?\S/;

function areasMissing({ areas = {}, cards }) {
  const ids = new Set(cards.map((c) => c.id));
  const odd = Object.keys(areas).filter((a) => !AREAS.includes(a));
  return [
    ...AREAS.flatMap((area) => {
      const said = areas[area];
      if (Array.isArray(said) && said.length > 0) {
        const unknown = said.filter((id) => !ids.has(id));
        return unknown.length ? [`area ${area} names ${unknown.join(", ")}, not in this plan`] : [];
      }
      return filled(said) && WHY_NOT.test(said) ? [] : [`area ${area} has no answer: its card ids, or "doesn't apply, because …", "already: …", "setup: …" or "later: …"`];
    }),
    ...odd.map((a) => `"${a}" is not one of the areas (${AREAS.join(", ")})`),
  ];
}

/**
 * What a big plan lacks, a line each; nothing for a small one. `read` gives a file's text,
 * or undefined. A big plan for something agreed already says so: `{ "none": "<where>" }`.
 */
export function bigPlanMissing(plan, read) {
  if (!isBig(plan)) return [];
  const { brief, stage } = plan;
  if (!filled(brief)) {
    const agreed = filled(brief?.none);
    return [
      ...(agreed ? [] : [`${plan.cards.length} cards and no "brief": the path of the page I accepted, or { "none": "<where I agreed to all of this>" }`]),
      ...areasMissing(plan),
    ];
  }
  const text = read(brief);
  return [
    ...(text === undefined ? [`there is no ${brief}`] : briefMissing(text)),
    ...(filled(stage?.name) && filled(stage?.usable) ? [] : ['the plan has no "stage": { "name": "…", "usable": "<what someone can use when it is done>" }']),
    ...areasMissing(plan),
  ];
}

const AREA_NAMES = { cicd: "CI and deploying", ux: "how it feels to use" };

/** The lines a big plan adds to its page: what it builds, above the cards, and the areas. */
export function bigPlanLines(plan) {
  if (!isBig(plan)) return { top: [], areas: [] };
  const { brief, stage, areas } = plan;
  return {
    top: [
      filled(brief) ? `From the brief you accepted: ${brief}.` : `No brief: ${brief.none}.`,
      "",
      ...(stage ? [`This stage, ${stage.name}, is done when: ${stage.usable}.`, ""] : []),
    ],
    areas: [
      "## The fifteen areas",
      "",
      "| Area | In this plan |",
      "| --- | --- |",
      ...AREAS.map((a) => `| ${AREA_NAMES[a] ?? a} | ${Array.isArray(areas[a]) ? areas[a].join(", ") : areas[a]} |`),
      "",
    ],
  };
}

const readLines = (file) =>
  (existsSync(file) ? readFileSync(file, "utf8") : "").split("\n").flatMap((l) => {
    try {
      return [JSON.parse(l)];
    } catch {
      return [];
    }
  });
const part = (list, share) => [...list].sort((a, b) => a - b)[Math.floor(list.length * share)];
const median = (list) => part(list, 0.5);

/** The newest cards with a guess and a result: enough to trust, few enough to be how it is now. */
const LAST = 30;
const ENOUGH = 5;

/** `{ cards, guessed, built, times, minutes, cost }` over the last finished cards, or undefined with too few. */
export function past(repo) {
  const days = join(repo, "days");
  const guesses = new Map();
  for (const name of existsSync(days) ? readdirSync(days).filter((f) => f.endsWith("-plan.json")).sort() : [])
    for (const c of whole(join(days, name)).flatMap((p) => p.cards ?? []))
      if (c.lines > 0) guesses.set(c.id, c.lines);
  const done = new Map(readLines(join(repo, ".operatari", "metrics", "cards.ndjson")).filter((c) => c.lines > 0 && guesses.has(c.id)).map((c) => [c.id, c]));
  const cards = [...done.values()].slice(-LAST).map((c) => ({ ...c, guess: guesses.get(c.id) }));
  if (cards.length < ENOUGH) return undefined;
  const sum = (pick) => cards.reduce((n, c) => n + pick(c), 0);
  return {
    cards: cards.length,
    guessed: sum((c) => c.guess),
    built: sum((c) => c.lines),
    times: median(cards.map((c) => c.lines / c.guess)),
    half: [part(cards.map((c) => c.lines), 0.25), part(cards.map((c) => c.lines), 0.75)],
    // Guesses that are all alike are a limit written down, and multiplying one says nothing.
    alike: part(cards.map((c) => c.guess), 0.9) <= 1.25 * part(cards.map((c) => c.guess), 0.1),
    minutes: median(cards.map((c) => (Date.parse(c.end) - Date.parse(c.start)) / 60_000)),
    cost: sum((c) => c.cost_usd ?? 0) / cards.length,
  };
}
const whole = (file) => {
  try {
    return [JSON.parse(readFileSync(file, "utf8"))];
  } catch {
    return [];
  }
};

export function pastLine(repo) {
  const p = past(repo);
  if (!p) return "Fewer than five finished cards to compare with. In 73 cards of three other projects, the work was twice the guess: count the tests too.";
  const times = p.times.toFixed(1);
  const say = p.alike ? ", but the guesses were all about the same, so go by what was built" : p.times > 1.2 ? `: multiply your own guess by ${times}` : p.times < 0.8 ? `: your guesses run high, multiply by ${times}` : ", so guess as you did";
  return `The last ${p.cards} cards with a guess in days/ were guessed at ${p.guessed} lines and came out at ${p.built}. The middle one was ${times} times its guess${say}. Half of them came out between ${p.half.join(" and ")} lines. A card took about ${Math.round(p.minutes)} minutes and cost $${p.cost.toFixed(2)}.`;
}

function main([cmd, file]) {
  if (cmd === "past") {
    console.log(pastLine(resolve(file ?? ".")));
    return 0;
  }
  if (cmd !== "check" || !file || !existsSync(file)) {
    console.error("usage: node brief.mjs check <brief.md> | past [<repo dir>]");
    return 2;
  }
  const missing = briefMissing(readFileSync(file, "utf8"));
  console.log(missing.length ? missing.join("\n") : "The brief is complete and accepted.");
  return missing.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = main(process.argv.slice(2));
