import { useState } from "react";
import { app } from "./app";
import { Problem } from "./notice";

/** A link that leaves the app: a web page, a new email or a call. */
export function Outside({ href, children }: { href: string; children: string }) {
  const [problem, setProblem] = useState<string | null>(null);
  const open = () =>
    app()
      .openLink(href)
      .then(
        () => setProblem(null),
        () => setProblem("Nothing on this computer opened that. Copy it instead."),
      );
  return (
    <>
      <a
        href={href}
        onClick={(event) => {
          event.preventDefault();
          void open();
        }}
      >
        {children}
      </a>
      <Problem>{problem}</Problem>
    </>
  );
}
