"use client";

import type { Route } from "next";
import { useRouter } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import { Dialog } from "@/ui/dialog";
import { Problem } from "@/ui/notice";
import { useAction } from "@/ui/use-action";
import { addTime, look, type Answer } from "./actions";
import styles from "./find.module.css";

const NOTHING: Answer = { add: null, found: [] };
const PAUSE = 140;

/** One box that finds anything and adds time. Ctrl K opens it from every page. */
export function FindBox({ example }: { example: string }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "k" || !(event.ctrlKey || event.metaKey) || event.shiftKey) return;
      if (document.querySelector("dialog[open]")) return;
      event.preventDefault();
      setOpen(true);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <>
      <button
        type="button"
        className={styles.box}
        aria-label="Find anything, or add time"
        onClick={() => setOpen(true)}
      >
        <svg viewBox="0 0 16 16" aria-hidden="true">
          <circle cx="7" cy="7" r="4.6" />
          <path d="m10.6 10.6 3.4 3.4" />
        </svg>
        <span>Find anything, or add time</span>
        <kbd>Ctrl K</kbd>
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Find anything, or add time">
        <Finder example={example} onDone={() => setOpen(false)} />
      </Dialog>
    </>
  );
}

type Choice = { key: string; title: string; detail: string; pick: () => void };

function Finder({ example, onDone }: { example: string; onDone: () => void }) {
  const router = useRouter();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const { answer, looked, reached } = useAnswer(text);
  const [at, setAt] = useState(0);
  const { run, busy, error, setError } = useAction();

  const go = (href: string) => {
    onDone();
    router.push(href as Route);
  };
  const choices: Choice[] = [
    ...(answer.add ? [{ ...answer.add, key: "add", pick: () => run(() => addTime(text), onDone) }] : []),
    ...answer.found.map(({ href, ...row }) => ({ ...row, pick: () => go(href) })),
  ];
  const active = Math.min(at, choices.length - 1);
  const move = (by: number) => setAt((active + by + choices.length) % choices.length);

  useEffect(() => input.current?.focus(), []);

  return (
    <div className={styles.finder}>
      <input
        ref={input}
        role="combobox"
        aria-label="What to find or add"
        aria-expanded={choices.length > 0}
        aria-controls={`${id}-list`}
        aria-activedescendant={choices[active] ? `${id}-${active}` : undefined}
        autoComplete="off"
        placeholder={example}
        value={text}
        maxLength={300}
        onChange={(event) => {
          setText(event.target.value);
          setAt(0);
          setError(null);
        }}
        onKeyDown={(event) => {
          if (event.nativeEvent.isComposing || !choices.length) return;
          if (event.key === "ArrowDown") move(1);
          else if (event.key === "ArrowUp") move(-1);
          else if (event.key === "Enter" && looked === text && !busy) choices[active]?.pick();
          else return;
          event.preventDefault();
        }}
      />
      <Problem>{error}</Problem>
      <ul id={`${id}-list`} role="listbox" aria-label="What was found" className={styles.list}>
        {choices.map((choice, index) => (
          <li
            key={choice.key}
            id={`${id}-${index}`}
            role="option"
            aria-selected={index === active}
            onPointerMove={() => setAt(index)}
            onClick={() => (busy ? undefined : choice.pick())}
          >
            <b>{choice.title}</b>
            <small>{choice.detail}</small>
          </li>
        ))}
      </ul>
      {looked === text && !reached ? <Problem>Trackitari couldn’t be reached. Check your connection.</Problem> : null}
      {looked === text && reached && text.trim().length > 1 && !choices.length ? (
        <p className={styles.none}>
          Nothing is called that. To add time, give a length and a client, such as “{example}”.
        </p>
      ) : null}
    </div>
  );
}

/** Looks up what is typed after a short pause. An answer to older words never replaces a newer one. */
function useAnswer(text: string) {
  const [state, setState] = useState({ answer: NOTHING, looked: "", reached: true });
  useEffect(() => {
    let current = true;
    const wait = setTimeout(async () => {
      const answer = text.trim().length > 1 ? await look(text).catch(() => null) : NOTHING;
      if (current) setState({ answer: answer ?? NOTHING, looked: text, reached: answer !== null });
    }, PAUSE);
    return () => {
      current = false;
      clearTimeout(wait);
    };
  }, [text]);
  return state;
}
