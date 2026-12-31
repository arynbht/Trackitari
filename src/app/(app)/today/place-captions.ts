import type { CSSProperties } from "react";

export type Layout = {
  kind: "lines" | "list" | "down";
  styles: Record<string, CSSProperties>;
  paths: string[];
  height: number | undefined;
};

const GAP = 24;
const NARROW = 186;
const WIDE = 290;
/** Room for two buttons side by side. */
const TWO_BUTTONS = 330;
const LINE = 34;

/**
 * Puts each caption under its block, or as near as the ones beside it allow, and draws the line
 * back to the block. Reads the page, so it runs in the browser after the blocks are drawn.
 */
export function placeCaptions(area: HTMLElement, shapes: HTMLElement): Layout {
  const captions = [...area.querySelectorAll<HTMLElement>("[data-caption]")];
  const box = area.getBoundingClientRect();
  const seen = captions.map((caption) => ({
    caption,
    id: caption.dataset.caption ?? "",
    block: shapes.querySelector(`[data-block="${caption.dataset.caption}"]`)?.getBoundingClientRect() ?? null,
  }));
  if (window.matchMedia("(max-width: 760px)").matches) return placeDown(seen, box.top);

  let free = 0;
  const placed = seen.map(({ caption, id, block }, i) => {
    const left = Math.max(free, block ? block.left - box.left + 1 : 0);
    const next = seen[i + 1]?.block;
    const room = (next ? next.left - box.left : box.width) - left - 22;
    const two = caption.querySelectorAll("button").length > 1;
    const width = two ? TWO_BUTTONS : Math.min(WIDE, Math.max(NARROW, room));
    free = left + width + GAP;
    return { caption, id, block, left, width };
  });
  const needed = placed.reduce((sum, p) => sum + p.width + GAP, -GAP);
  if (needed > box.width) return { kind: "list", styles: {}, paths: [], height: undefined };

  let limit = box.width;
  for (const p of [...placed].reverse()) {
    p.left = Math.min(p.left, limit - p.width);
    limit = p.left - GAP;
  }
  const styles: Layout["styles"] = {};
  const paths: string[] = [];
  let tallest = 0;
  for (const { caption, id, block, left, width } of placed) {
    styles[id] = { left, width };
    caption.style.width = `${width}px`;
    tallest = Math.max(tallest, caption.offsetHeight);
    if (!block) continue;
    const [from, to, x] = [block.left - box.left, block.right - box.left, left + 1];
    paths.push(x >= from - 1 && x <= to ? `M${x} 0V28` : `M${(from + to) / 2} 0V13H${x}V28`);
  }
  return { kind: "lines", styles, paths, height: Math.max(160, tallest + LINE + 16) };
}

/** On a phone the day runs down the page, and a caption moves down when the one above is long. */
function placeDown(seen: { caption: HTMLElement; id: string; block: DOMRect | null }[], top: number): Layout {
  const styles: Layout["styles"] = {};
  let free = 0;
  for (const { caption, id, block } of seen) {
    caption.style.width = "";
    const at = Math.max(free, block ? block.top - top : 0);
    styles[id] = { top: at };
    free = at + caption.offsetHeight + 10;
  }
  return { kind: "down", styles, paths: [], height: free };
}
