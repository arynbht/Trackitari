#!/usr/bin/env node
// Tells Trackitari when you are working in Claude Code, so the time can be suggested on your day.
// It sends the name of the repository and the time. It never sends what you type, what Claude
// answers, or anything from your files.
//
//   node ~/.trackitari-claude.mjs connect <address> <key>
//   node ~/.trackitari-claude.mjs disconnect
import { execFileSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const SAVED = join(homedir(), ".trackitari.json");
const SETTINGS = join(process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude"), "settings.json");
const EVENTS = ["UserPromptSubmit", "Stop"];
const ME = fileURLToPath(import.meta.url);
const MOST_KEPT = 50;

const [command, address, key] = process.argv.slice(2);
if (command === "connect") connect();
else if (command === "disconnect") disconnect();
else if (command === "sign") await sign();
else console.log("Use: connect <address> <key>, or disconnect");

function connect() {
  if (!/^https?:\/\//.test(address ?? "") || !key) {
    console.error("Copy the whole command from Trackitari's Connections page.");
    process.exit(1);
  }
  save({ address: address.replace(/\/+$/, ""), key, waiting: [] });
  const settings = readSettings();
  settings.hooks ??= {};
  for (const event of EVENTS) {
    const others = (settings.hooks[event] ?? []).filter((group) => !isMine(group));
    const hook = { type: "command", command: `node "${ME}" sign`, timeout: 10 };
    settings.hooks[event] = [...others, { hooks: [hook] }];
  }
  writeSettings(settings);
  console.log("Connected. Open a new Claude Code session, and your work will show up in Trackitari.");
}

function disconnect() {
  rmSync(SAVED, { force: true });
  const settings = readSettings();
  for (const event of EVENTS) {
    if (!settings.hooks?.[event]) continue;
    settings.hooks[event] = settings.hooks[event].filter((group) => !isMine(group));
    if (!settings.hooks[event].length) delete settings.hooks[event];
  }
  writeSettings(settings);
  console.log("Disconnected. Nothing more is sent.");
}

/** Runs inside Claude Code. It stays quiet and never fails, so it can't get in the way of the work. */
async function sign() {
  try {
    const { cwd } = JSON.parse(readFileSync(0, "utf8"));
    const repo = repoAt(cwd);
    if (!repo || !existsSync(SAVED)) return;
    const saved = JSON.parse(readFileSync(SAVED, "utf8"));
    // Signs that couldn't be sent, such as on a plane, go along with the next one.
    const signs = [...saved.waiting, { repo, at: new Date().toISOString() }].slice(-MOST_KEPT);
    save({ ...saved, waiting: signs });
    const response = await fetch(`${saved.address}/api/activity`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${saved.key}` },
      body: JSON.stringify({ signs }),
      signal: AbortSignal.timeout(5000),
    });
    if (response.ok) save({ ...saved, waiting: [] });
  } catch {
    // Nothing to do here: the next sign tries again.
  }
}

/** "owner/name" of the GitHub repository a folder belongs to, or null. */
function repoAt(folder) {
  const url = execFileSync("git", ["-C", folder, "remote", "get-url", "origin"], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return /github\.com[/:]([\w.-]+\/[\w.-]+?)(?:\.git)?\/?$/.exec(url.trim())?.[1] ?? null;
}

function isMine(group) {
  return (group.hooks ?? []).some((hook) => String(hook.command ?? "").includes("trackitari-claude.mjs"));
}

function readSettings() {
  if (!existsSync(SETTINGS)) return {};
  try {
    return JSON.parse(readFileSync(SETTINGS, "utf8"));
  } catch {
    console.error(`${SETTINGS} isn't valid JSON, so it was left alone. Fix it and run this again.`);
    process.exit(1);
  }
}

function writeSettings(settings) {
  mkdirSync(dirname(SETTINGS), { recursive: true });
  replace(SETTINGS, `${JSON.stringify(settings, null, 2)}\n`);
}

/** The key is in this file, so only its owner may read it. */
function save(value) {
  replace(SAVED, JSON.stringify(value), 0o600);
}

/** Writes beside the file and swaps it in, so a crash can't leave half of one. */
function replace(path, text, mode) {
  const beside = `${path}.${process.pid}.tmp`;
  writeFileSync(beside, text, mode ? { mode } : {});
  if (mode) chmodSync(beside, mode);
  renameSync(beside, path);
}
