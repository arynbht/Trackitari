"use client";

import type { Route } from "next";
import Link from "next/link";
import { useId, useRef, useState } from "react";
import { EntryDialog, type Editing } from "../_time/entry-dialog";
import styles from "./find.module.css";

const PAGES = [
  ["Client", "/clients?new=client"],
  ["Project", "/clients?new=project"],
  ["Invoice", "/money?new=invoice"],
  ["Estimate", "/money/estimates/new"],
  ["Expense", "/money/expenses?new=expense"],
] as const;

/** Starts anything from any page. A member logs time, and nothing else. */
export function NewMenu({ today, canManage }: { today: string; canManage: boolean }) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [editing, setEditing] = useState<Editing | null>(null);
  const start = (what: Editing) => {
    menu.current?.hidePopover();
    setEditing(what);
  };
  /** The browser puts an open menu above the page, so it has to be told where its button is. */
  const place = () => {
    const at = button.current?.getBoundingClientRect();
    if (!at || !menu.current) return;
    menu.current.style.top = `${at.bottom + 6}px`;
    menu.current.style.right = `${document.documentElement.clientWidth - at.right}px`;
  };
  return (
    <>
      <button ref={button} type="button" className={styles.new} popoverTarget={id}>
        New
      </button>
      <div ref={menu} id={id} popover="auto" className={styles.menu} onBeforeToggle={place}>
        <button type="button" onClick={() => start({ kind: "new", date: today })}>
          Time
        </button>
        <button type="button" onClick={() => start({ kind: "timer" })}>
          Timer
        </button>
        {canManage
          ? PAGES.map(([label, href]) => (
              <Link key={href} href={href as Route} onClick={() => menu.current?.hidePopover()}>
                {label}
              </Link>
            ))
          : null}
      </div>
      <EntryDialog editing={editing} onClose={() => setEditing(null)} />
    </>
  );
}
