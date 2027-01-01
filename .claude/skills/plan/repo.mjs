// What /plan asks about the repo before it plans: whether there is a map, a look and a setup
// that fits the code, and the next card's number. plan.mjs has the commands.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

/**
 * What the floorplan plugin has drawn in `repo/floorplan/`:
 * - `none`: no map and no blueprint;
 * - `blueprint`: only `plan.json`, floorplan's draft of the parts from a product doc;
 * - `fresh`: a map (`architecture.json`, else `index.html`) with no commit after it;
 * - `stale`: a map with `commitsSince` commits after it (null when git can't say).
 * The map's time is its file's mtime: floorplan ignores its folder in git.
 */
export function mapStatus(repo) {
  const dir = join(repo, "floorplan");
  const mapFile = ["architecture.json", "index.html"]
    .map((f) => join(dir, f))
    .find((f) => existsSync(f));
  if (!mapFile) {
    const state = existsSync(join(dir, "plan.json")) ? "blueprint" : "none";
    return { state, drawnAt: null, commitsSince: null };
  }
  const drawn = statSync(mapFile).mtime;
  let commitsSince = null;
  try {
    const out = execFileSync(
      "git",
      ["rev-list", "--count", `--since=@${Math.floor(drawn.getTime() / 1000)}`, "HEAD"],
      { cwd: repo, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    );
    commitsSince = Number(out.trim());
  } catch {
    commitsSince = null;
  }
  return {
    state: commitsSince === 0 ? "fresh" : "stale",
    drawnAt: drawn.toISOString(),
    commitsSince,
  };
}

/**
 * Whether a DESIGN.md says anything: a line that isn't a heading, the `Status:` line, a
 * comment, a `<placeholder>` or a label with nothing after it. The runner's preflight has
 * the same rule (packages/runner/src/preflight/checks.ts, `designFilled`).
 */
export function designFilled(text) {
  return text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/`[^`\n]*`/g, "code")
    .split(/\r?\n/)
    .filter((l) => !/^\s*#|^Status:|<[^<>]+>/.test(l))
    .some((l) => /[a-z0-9]/i.test(l.replace(/^[^:]*:\W*$/, "")));
}

/** Whether the repo's DESIGN.md gives a look to build to: `ready`, `unfilled` or `missing`. */
export function lookState(repo) {
  const file = join(repo, "DESIGN.md");
  if (!existsSync(file)) return "missing";
  return designFilled(readFileSync(file, "utf8")) ? "ready" : "unfilled";
}

/**
 * What `/setup`'s own comparison says (kit/setup/drift.mjs). It is on this machine with
 * /setup, beside this skill or in the user's folder; a repo has no copy.
 */
export function setupLines(repo, env = process.env) {
  const places = [
    fileURLToPath(new URL("../setup", import.meta.url)),
    join(env.OPERATARI_KIT_TARGET || join(homedir(), ".claude"), "skills", "setup"),
  ];
  const script = places.map((p) => join(p, "drift.mjs")).find((p) => existsSync(p));
  if (!script) return "Not compared: this machine has no /setup, or an old one (node install.mjs --update)";
  const r = spawnSync(process.execPath, [script, repo], { encoding: "utf8", timeout: 60_000, windowsHide: true });
  return r.stdout?.trim() || `Not compared: ${(r.stderr || r.error?.message || "it said nothing").trim().split("\n").at(-1)}`;
}

/** The first id after every card the repo has or had: in cards/, a plan, or the log of what was built. */
export function nextId(repo) {
  const text = (file) => (existsSync(file) ? readFileSync(file, "utf8") : "");
  const names = (dir) => (existsSync(join(repo, dir)) ? readdirSync(join(repo, dir)) : []);
  const seen = [
    ...names("cards"),
    ...names("cards/done"),
    ...names("days").filter((f) => f.endsWith("-plan.json")).map((f) => text(join(repo, "days", f))),
    text(join(repo, ".operatari/metrics/cards.ndjson")),
  ].join("\n");
  const last = Math.max(0, ...[...seen.matchAll(/\bT-(\d+)\b/g)].map((m) => Number(m[1])));
  return `T-${String(last + 1).padStart(4, "0")}`;
}
