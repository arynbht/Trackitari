#!/usr/bin/env node
// PreToolUse hook for the Bash and PowerShell tools. It denies the commands a
// session must leave to the owner: `gh pr merge`, `gh pr ready`, and any
// `git push` that lands on `main` or `staging`. It also enforces the machine
// rules in .claude/rules/: no recursive grep and no huge regex repeat counts
// (search.md), and no second vitest run while one is going (test-runs.md).
// Everything else passes, a command that only mentions one of these included: text in
// quotes, a commit message or a file written from a heredoc runs nothing.
//
// It reads the hook input (JSON) on stdin and, to deny, prints a PreToolUse
// decision on stdout. It fails open on input it can't parse, because the
// permission rules in settings.json still deny `gh pr merge` and `gh pr ready`.

import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const PROTECTED = new Set(["main", "staging"]);
const SHELLS = new Set([
  "bash",
  "sh",
  "zsh",
  "pwsh",
  "powershell",
  "cmd",
  "wsl",
]);
const WRAPPERS = new Set([
  "sudo",
  "env",
  "command",
  "exec",
  "time",
  "nohup",
  "xargs",
  "&",
  "start-process",
  // What a loop or a condition runs.
  ..."if then elif else while until do !".split(" "),
]);
/** They run the text they are given. */
const EVALUATORS = new Set(["eval", "invoke-expression", "iex"]);
// git options that take a separate value before the subcommand.
const GIT_VALUE_OPTS = new Set(["-c", "-C", "--git-dir", "--work-tree"]);
// `git push` options that take a separate value.
const PUSH_VALUE_OPTS = new Set([
  "--repo",
  "-o",
  "--push-option",
  "--receive-pack",
  "--exec",
  "--signed",
]);

/** Lower-cased program name without path or `.exe`. */
const program = (word) =>
  word
    .replace(/^.*[\\/]/, "")
    .replace(/\.exe$/i, "")
    .toLowerCase();

/**
 * Splits a command line into simple commands by its separators alone, with quotes dropped.
 * That reads quoted text as commands too, so it is used only for a line `readLine` can't
 * follow: there it is safer to refuse too much.
 */
export function simpleCommands(line) {
  return line
    .replace(/["'`]/g, " ")
    .split(/&&|\|\||[;|\n\r(){}]|\$\(|&(?!\S)/)
    .map((part) => part.trim().split(/\s+/).filter(Boolean))
    .filter((words) => words.length > 0);
}

/** A separator. A brace is one around commands, not inside a word: `a{2,9}`, `${x}`. */
const endsCommand = (c, word) =>
  /[;&|)]/.test(c) || (c === "{" && word === undefined) || (c === "}" && !word?.includes("{"));

/** Thrown when a line can't be followed to its end, such as at a quote that never closes. */
class Unclear extends Error {}

/**
 * Reads a command line as a shell would: quoted text is part of one word, what `$(...)` and
 * backticks run counts as commands (in double quotes too), and a heredoc's body or a comment
 * is text. Each simple command ends up in `commands` as its list of words.
 */
class Reader {
  commands = [];
  /** Heredocs whose bodies start at the next line end. */
  bodies = [];

  constructor(line) {
    this.line = line;
  }

  /** `$(` or a backtick, which runs what follows. */
  runsSomething(at) {
    return this.line.startsWith("$(", at) || this.line[at] === "`";
  }

  substitution(at) {
    return this.line[at] === "`" ? this.read(at + 1, "`") : this.read(at + 2, ")");
  }

  /** Text in single quotes, where nothing is special. */
  single(at) {
    const close = this.line.indexOf("'", at);
    if (close === -1) throw new Unclear();
    return { text: this.line.slice(at, close), next: close + 1 };
  }

  double(at) {
    const { line } = this;
    let text = "";
    for (let i = at; i < line.length; ) {
      if (line[i] === '"') return { text, next: i + 1 };
      if (line[i] === "\\" && /["\\$`\n]/.test(line[i + 1] ?? "")) {
        text += line[i + 1];
        i += 2;
      } else if (this.runsSomething(i)) i = this.substitution(i);
      else text += line[i++];
    }
    throw new Unclear();
  }

  /** `<<EOF` or `<<-'EOF'`: notes the body to skip. Returns where the operator ends. */
  heredoc(at) {
    const m = /^<<-?[ \t]*(["'\\]?)([\w.-]+)["']?/.exec(this.line.slice(at, at + 80));
    if (!m) throw new Unclear();
    this.bodies.push({ end: m[2], runs: m[1] === "" });
    return at + m[0].length;
  }

  /** Skips the bodies that start at `at`; what an unquoted one runs still counts. */
  skipBodies(at) {
    const { line } = this;
    let i = at;
    for (const { end, runs } of this.bodies.splice(0)) {
      for (;;) {
        if (i >= line.length) throw new Unclear();
        const stop = line.indexOf("\n", i);
        const row = line.slice(i, stop === -1 ? line.length : stop);
        i += row.length + 1;
        if (row.trim() === end) break;
        const inner = runs ? /\$\(|`/.exec(row) : null;
        if (inner) this.commands.push(...simpleCommands(row.slice(inner.index + 1)));
      }
    }
    return i;
  }

  /** Text that joins the word it is in, and where it ends; undefined for anything else. */
  text(at, word) {
    const { line } = this;
    const c = line[at];
    const after = line[at + 1] ?? "";
    if (c === "'") return this.single(at + 1);
    if (c === '"') return this.double(at + 1);
    if (this.runsSomething(at)) return { text: " ", next: this.substitution(at) };
    if (c === "\\" && /[\s"'$`\\;&|()]/.test(after)) return { text: after, next: at + 2 };
    // Part of a redirection: `2>&1`, `&>file`.
    if (c === "&" && (/[<>]$/.test(word ?? "") || after === ">"))
      return { text: c, next: at + 1 };
    return undefined;
  }

  /** What says nothing by itself: a comment, a heredoc's start, a line that goes on. */
  skipped(at, word) {
    const { line } = this;
    if (line[at] === "#" && word === undefined) {
      const end = line.indexOf("\n", at);
      return end === -1 ? line.length : end;
    }
    // The command goes on with the next line: after a backslash, or PowerShell's backtick.
    if (/^[\\`]\r?\n/.test(line.slice(at, at + 3))) return line.indexOf("\n", at) + 1;
    if (line.startsWith("<<<", at)) return at + 3;
    return line.startsWith("<<", at) ? this.heredoc(at) : undefined;
  }

  /** Commands from `from` up to `until`, or to the end. Returns where it stopped. */
  read(from, until) {
    const { line } = this;
    let words = [];
    let word;
    const endWord = () => {
      if (word !== undefined) words.push(word);
      word = undefined;
    };
    const endCommand = () => {
      endWord();
      if (words.length > 0) this.commands.push(words);
      words = [];
    };
    for (let i = from; i < line.length; ) {
      const c = line[i];
      if (c === until) {
        endCommand();
        return i + 1;
      }
      const past = this.skipped(i, word);
      const said = past === undefined ? this.text(i, word) : undefined;
      if (past !== undefined) {
        if (c === "<") endWord();
        i = past;
      } else if (said) {
        word = (word ?? "") + said.text;
        i = said.next;
      } else if (c === "\n" || c === "(" || endsCommand(c, word)) {
        endCommand();
        if (c === "\n") i = this.skipBodies(i + 1);
        else i = c === "(" ? this.read(i + 1, ")") : i + 1;
      } else {
        if (/\s/.test(c)) endWord();
        else word = (word ?? "") + c;
        i += 1;
      }
    }
    if (until) throw new Unclear();
    endCommand();
    return line.length;
  }
}

/** Each simple command a line runs itself, as its words; throws `Unclear`. */
export function readLine(line) {
  const reader = new Reader(line);
  reader.read(0);
  if (reader.bodies.length > 0) throw new Unclear();
  return reader.commands;
}

/** What a shell with no command of its own runs: whatever is fed to it. */
const FED = Symbol("fed");

/**
 * Drops leading env assignments and wrappers. Returns the words of the command that runs,
 * the text a shell is told to run (`bash -c "..."`), or `FED`.
 */
function unwrap(words) {
  let rest = words;
  for (;;) {
    while (rest.length && /^\w+=/.test(rest[0])) rest = rest.slice(1);
    if (!rest.length) return rest;
    const head = program(rest[0]);
    if (EVALUATORS.has(head)) return rest.length > 1 ? rest.slice(1).join(" ") : FED;
    if (WRAPPERS.has(head)) {
      rest = rest.slice(1);
      continue;
    }
    if (!SHELLS.has(head)) return rest;
    const flag = rest.findIndex(
      (w, i) => i > 0 && /^(-\w*c|-command|\/c|-encodedcommand)$/i.test(w),
    );
    if (flag > 0) return rest.slice(flag + 1).join(" ");
    const at = rest.findIndex((w, i) => i > 0 && !w.startsWith("-"));
    if (at < 0) return FED;
    rest = rest.slice(at);
  }
}

/** Every command in a line that can't be followed, quoted text included. */
const anyCommand = (line) =>
  simpleCommands(line).flatMap((words) => {
    const run = unwrap(words);
    if (run === FED) return [];
    if (typeof run === "string") return anyCommand(run);
    return run.length > 0 ? [run] : [];
  });

/** What a command's own words come to when they are fed to a shell: `echo "..." | bash`. */
const said = ([, ...args]) =>
  [...args, args.filter((a) => !a.startsWith("-")).join(" ")].flatMap(anyCommand);

const LANGUAGES = /^(?:node|deno|bun|python\d*|py|perl|ruby|php)$/;
/** What code given on the line may run: `node -e "...execSync('...')"`. */
const inCode = ([head, ...args]) => {
  const at = args.findIndex((a) => /^(?:-\w*[cepr]|--eval|--print|eval)$/.test(a));
  return LANGUAGES.test(program(head)) && at >= 0 ? anyCommand(args.slice(at + 1).join(" ")) : [];
};

/** Every command a line runs, as words, with what a shell inside it is told to run. */
export function commandsOf(line) {
  let read;
  try {
    read = readLine(line);
  } catch (e) {
    if (!(e instanceof Unclear)) throw e;
    return anyCommand(line);
  }
  const all = [];
  for (const words of read) {
    const run = unwrap(words);
    if (run === FED) return [...anyCommand(line), ...read.flatMap(said)];
    if (typeof run === "string") all.push(...commandsOf(run));
    else if (run.length > 0) all.push(run);
  }
  return all;
}

function currentBranch(dir) {
  try {
    return execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], {
      cwd: dir,
      encoding: "utf8",
      timeout: 5000,
      windowsHide: true,
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    }).trim();
  } catch {
    return "";
  }
}

/** Branch name a refspec writes to; `HEAD` means the branch checked out in `dir`. */
function destination(refspec, dir) {
  const spec = refspec.replace(/^\+/, "");
  const dst = spec.includes(":") ? spec.slice(spec.indexOf(":") + 1) : spec;
  const name = dst.replace(/^refs\/heads\//, "");
  return name === "HEAD" || name === "@" ? currentBranch(dir) : name;
}

/** Why a `git ...` command is denied, or "" if it is allowed. */
function checkGit(args, cwd) {
  let dir = cwd;
  let i = 0;
  while (i < args.length && args[i].startsWith("-")) {
    if (args[i] === "-C") dir = args[i + 1] ?? dir;
    i += GIT_VALUE_OPTS.has(args[i]) ? 2 : 1;
  }
  if (args[i] !== "push") return "";
  const positional = [];
  for (let j = i + 1; j < args.length; j++) {
    const arg = args[j];
    if (arg === "--all" || arg === "--mirror" || arg === "--branches") {
      return `git push ${arg} would push main and staging`;
    }
    if (PUSH_VALUE_OPTS.has(arg)) j++;
    else if (!arg.startsWith("-")) positional.push(arg);
  }
  const refspecs = positional.slice(1);
  if (refspecs.length === 0) {
    const branch = currentBranch(dir);
    return PROTECTED.has(branch)
      ? `git push with no refspec from branch ${branch}`
      : "";
  }
  const hit = refspecs.map((r) => destination(r, dir)).find((b) => PROTECTED.has(b));
  return hit ? `git push to ${hit}` : "";
}

/** Why a command line is denied, or "" if it is allowed. */
export function verdict(line, cwd = process.cwd()) {
  const commands = commandsOf(line);
  for (const [head, ...args] of [...commands, ...commands.flatMap(inCode)]) {
    const name = program(head);
    if (name === "gh" && args[0] === "pr") {
      if (args[1] === "merge") return "gh pr merge";
      if (args[1] === "ready") return "gh pr ready";
    }
    if (name === "git") {
      const why = checkGit(args, cwd);
      if (why) return why;
    }
  }
  return "";
}

const SEARCHERS = new Set(["grep", "egrep", "fgrep", "rg", "select-string", "sls", "findstr"]);
const RUNNERS = new Set(["pnpm", "npm", "npx", "yarn", "bunx", "bun", "corepack"]);
// `{m,n}`, `{n,}` or `{n}` with a bound of three digits or more.
const HUGE_REPEAT = /\{\s*\d*\s*,\s*\d{3,}\s*\}|\{\s*\d{3,}\s*(?:,\s*\d*\s*)?\}/;

/** A `grep` that walks a tree: -r, -R, a bundle holding either, or --recursive. */
function recursiveGrep(name, args) {
  if (name === "rgrep") return true;
  if (!["grep", "egrep", "fgrep"].includes(name)) return false;
  return args.some(
    (a) => a === "--recursive" || a === "--dereference-recursive" || /^-[a-zA-Z]*[rR]/.test(a),
  );
}

/** A command that starts vitest: vitest itself, or a package runner given `test` or `vitest`. */
export function startsVitest(name, args) {
  if (name === "vitest") return true;
  if (!RUNNERS.has(name)) return false;
  return args.some((a) => a === "vitest" || a === "test");
}

/** Node options that take a separate value. */
const NODE_VALUE_OPTS = new Set(["-r", "--require", "--import", "--loader", "-C", "--conditions"]);

/** A process that is vitest, by the program it runs: a shell or an agent may only name it. */
export function isVitest(commandLine) {
  if (/^node \(vitest\b/.test(commandLine)) return true;
  const words = (commandLine.match(/"[^"]*"|\S+/g) ?? []).map((w) => w.replace(/^"|"$/g, ""));
  if (words.length === 0) return false;
  if (program(words[0]) === "vitest") return true;
  if (program(words[0]) !== "node") return false;
  let i = 1;
  while (words[i]?.startsWith("-")) i += NODE_VALUE_OPTS.has(words[i]) ? 2 : 1;
  return /[\\/]vitest(?:\.m?js)?$|[\\/]vitest[\\/]/.test(words[i] ?? "");
}

/** Whether a vitest process is running now (any session, any worktree). */
export function vitestRunning() {
  try {
    const out =
      process.platform === "win32"
        ? execFileSync(
            "powershell",
            [
              "-NoProfile",
              "-Command",
              "Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Select-Object -ExpandProperty CommandLine",
            ],
            { encoding: "utf8", timeout: 8000, windowsHide: true, stdio: ["ignore", "pipe", "ignore"] },
          )
        : execFileSync("ps", ["-eo", "args"], { encoding: "utf8", timeout: 5000, stdio: ["ignore", "pipe", "ignore"] });
    return out.split(/\r?\n/).some((l) => isVitest(l.trim()));
  } catch {
    return false;
  }
}

/**
 * Which machine rule a command line breaks, or "" if none (.claude/rules/). `probe`
 * answers whether vitest is running; tests pass their own.
 */
export function ruleVerdict(line, probe = vitestRunning) {
  const commands = commandsOf(line);
  for (const [head, ...args] of commands) {
    const name = program(head);
    if (recursiveGrep(name, args)) {
      return "a recursive grep: search with the Grep tool or rg, scoped to a folder, and never over node_modules, worktrees or session transcripts";
    }
    if (SEARCHERS.has(name) && args.some((a) => HUGE_REPEAT.test(a))) {
      return "a regex with a repeat count of 100 or more: keep {m,n} to two digits, or search for a plain substring";
    }
  }
  const testRun = commands.some(([head, ...args]) => startsVitest(program(head), args));
  return testRun && probe()
    ? "a second test run while vitest is already running: finish other work first, then run tests once the other run ends; never kill another session's run"
    : "";
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, "utf8"));
  } catch {
    return;
  }
  const command = input?.tool_input?.command;
  if (typeof command !== "string") return;
  const owner = verdict(command, input.cwd || process.cwd());
  const rule = owner ? "" : ruleVerdict(command);
  if (!owner && !rule) return;
  const reason = owner
    ? `guard-commands hook: ${owner} is the owner's step. Open a draft PR into develop and leave merging, marking ready and pushes to main or staging to the owner.`
    : `guard-commands hook: refused ${rule}.`;
  process.stdout.write(
    JSON.stringify({
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason: reason,
      },
    }),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
