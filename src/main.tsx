import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./app";
import { messageFrom, report } from "./data/refusal";
import type { Native } from "./native/native";
import { openApp } from "./ui/app";
import { chosenLook, wear } from "./ui/look";
import { CantOpen } from "./ui/cant-open";
import "./ui/global.css";

/** Tauri puts this on the page of the installed app. Anywhere else, this is the sample. */
const INSTALLED = "__TAURI_INTERNALS__" in window;

async function native(): Promise<Native> {
  if (INSTALLED) return (await import("./native/installed")).openInstalled();
  return (await import("./native/sample")).openSample();
}

const place = document.getElementById("root");
if (!place) throw new Error("index.html has no #root.");
const root = createRoot(place);

wear(chosenLook());

try {
  openApp(await native());
  root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
} catch (error) {
  report(error);
  const rescue = INSTALLED ? (await import("./native/installed")).rescue : undefined;
  root.render(<CantOpen reason={messageFrom(error) ?? "Something in it couldn’t be read."} rescue={rescue} />);
}
