import { z } from "zod";
import { saveSettings } from "@/data/settings";
import { action } from "@/ui/app";
import { Button } from "@/ui/button";

const begin = action(z.null(), (tx) => saveSettings(tx, { started: true }));

/** What someone sees before anything else, once. */
export function StartScreen() {
  return (
    <main className="field">
      <h1>Every hour becomes a block.</h1>
      <Button look="main" onClick={() => void begin(null)}>
        Start my day
      </Button>
    </main>
  );
}
