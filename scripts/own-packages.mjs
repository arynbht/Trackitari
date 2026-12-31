// Operatari links a card folder's node_modules to the main checkout. Next won't build through a link
// that leaves the folder, so this puts real packages there instead. Everywhere else it does nothing.
import { execFileSync } from "node:child_process";
import { lstatSync, unlinkSync } from "node:fs";

if (lstatSync("node_modules", { throwIfNoEntry: false })?.isSymbolicLink()) {
  unlinkSync("node_modules");
  execFileSync("pnpm", ["install", "--frozen-lockfile", "--prefer-offline"], { stdio: "inherit" });
}
