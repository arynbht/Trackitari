import { Problem } from "./notice";
import { TopBar, type Place } from "./top-bar";

/** A page before its facts are in, which takes an instant, or when they can't be read. */
export function Unread({ here, problem }: { here: Place; problem: string | null }) {
  return (
    <main>
      <div className="field">
        <TopBar here={here} />
      </div>
      <Problem>{problem}</Problem>
    </main>
  );
}
