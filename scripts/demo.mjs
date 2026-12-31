// Starts the app on the sample workspace. Setting a variable in a script line only works on some systems.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";

const next = createRequire(import.meta.url).resolve("next/dist/bin/next");
const app = spawn(process.execPath, [next, "dev", ...process.argv.slice(2)], {
  stdio: "inherit",
  env: { ...process.env, TRACKITARI_DEMO: "1" },
});
app.on("exit", (code) => process.exit(code ?? 1));
