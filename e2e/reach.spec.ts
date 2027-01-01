import type { Page } from "@playwright/test";
import { expect, headline, test } from "./helpers";

const SCREENS = [
  ..."today time time/month time/log clients money money/expenses money/repeating money/estimates".split(" "),
  ..."money/estimates/new reports reports/unbilled reports/owed reports/payments reports/client".split(" "),
  ..."reports/days reports/accounts settings settings/tools settings/backups import".split(" "),
];

async function onEach(page: Page, look: (screen: string) => Promise<void>) {
  for (const screen of SCREENS) {
    await page.goto(`/#/${screen}`);
    await expect(headline(page)).not.toBeEmpty();
    await look(screen);
  }
}

/** Words whose colour is too close to what is behind them: under 4.5 to 1, or 3 to 1 when they are large. */
function faintWords(): string[] {
  const brush = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  const rgba = (color: string) => {
    brush.clearRect(0, 0, 1, 1);
    brush.fillStyle = color;
    brush.fillRect(0, 0, 1, 1);
    return [...brush.getImageData(0, 0, 1, 1).data];
  };
  const light = (rgb: number[]) => {
    const [r = 0, g = 0, b = 0] = rgb.map((c) =>
      c / 255 <= 0.04045 ? c / 3294.6 : ((c / 255 + 0.055) / 1.055) ** 2.4,
    );
    return 0.2126 * r + 0.7152 * g + 0.0722 * b;
  };
  /** Words can stand outside the box they are in, such as a number above its bar. */
  const under = (box: Element, { top, height }: DOMRect) => {
    const edge = box.getBoundingClientRect();
    return top + height / 2 >= edge.top && top + height / 2 <= edge.bottom;
  };
  const standsOut = (inside: Element, at: DOMRect) => {
    let shown = 1;
    let behind: number[] | undefined;
    for (let box: Element | null = inside; box; box = box.parentElement) {
      const look = getComputedStyle(box);
      shown *= Number(look.opacity);
      const paint = rgba(look.backgroundColor);
      if (paint[3] === 255 && under(box, at)) behind ??= paint;
    }
    const paper = (behind ?? [255, 255, 255]).slice(0, 3);
    const ink = rgba(getComputedStyle(inside).color);
    const mixed = paper.map((under, i) => (ink[i] ?? 0) * shown + under * (1 - shown));
    const [more = 0, less = 0] = [light(mixed), light(paper)].sort((a, b) => b - a);
    return (more + 0.05) / (less + 0.05);
  };
  /** Only for a screen reader: in a box of one pixel. */
  const unseen = (box: Element | null): boolean =>
    box !== null && (box.getBoundingClientRect().width <= 1 || unseen(box.parentElement));
  const needed = (inside: Element) => {
    const { fontSize, fontWeight } = getComputedStyle(inside);
    return parseFloat(fontSize) >= (Number(fontWeight) >= 700 ? 18.66 : 24) ? 3 : 4.5;
  };
  const faint: string[] = [];
  const words = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (words.nextNode()) {
    const inside = words.currentNode.parentElement!;
    const said = words.currentNode.textContent!.trim();
    if (
      !said ||
      !inside.checkVisibility({ visibilityProperty: true, opacityProperty: true }) ||
      inside.closest("option, :disabled, [aria-disabled]")
    )
      continue;
    if (unseen(inside)) continue;
    const range = document.createRange();
    range.selectNodeContents(words.currentNode);
    const ratio = standsOut(inside, range.getBoundingClientRect());
    if (ratio < needed(inside)) faint.push(`${said.slice(0, 40)} (${ratio.toFixed(1)})`);
  }
  return faint;
}

for (const colorScheme of ["light", "dark"] as const) {
  test(`every word stands out from what is behind it when the computer is ${colorScheme} @phone`, async ({ page }) => {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    await onEach(page, async (screen) => expect(await page.evaluate(faintWords), screen).toEqual([]));
  });
}

test("everything that can be pressed or filled in has a name for a screen reader @phone", async ({ page }) => {
  await onEach(page, async (screen) => {
    const read = await page.locator("body").ariaSnapshot();
    const nameless = read.match(/^\s*- (button|link|textbox|combobox|checkbox|radio|spinbutton|img)(?= \[|:|$).*/gm);
    expect(nameless ?? [], screen).toEqual([]);
  });
});

test("nothing is cut off or off to the side with everything twice as large", async ({ page }) => {
  // What a window of 1366 by 820 has room for at 200%.
  await page.setViewportSize({ width: 683, height: 410 });
  await onEach(page, async (screen) => {
    const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(over, screen).toBeLessThanOrEqual(0);
  });
});

test("time can be added with the keyboard alone", async ({ page }) => {
  await page.goto("/#/money");
  const start = page.getByRole("button", { name: "New", exact: true });
  await start.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Time", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  const window = page.getByRole("dialog", { name: "Add time" });
  await expect(window.getByLabel("Client and project")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(window).toBeHidden();
  await expect(start).toBeFocused();
});

test("what has the focus is never under something else on Today @phone", async ({ page }) => {
  await page.goto("/");
  const stop = page.getByRole("button", { name: "Stop at 1:21" });
  await expect(stop).toBeVisible();
  for (let tabs = 0; tabs < 40 && !(await stop.evaluate((it) => it === document.activeElement)); tabs += 1) {
    await page.keyboard.press("Tab");
  }
  await expect(stop).toBeFocused();
  // On a phone the box for adding time is always at the bottom, over the page.
  const onTop = await stop.evaluate((it) => {
    const { x, y, width, height } = it.getBoundingClientRect();
    return it.contains(document.elementFromPoint(x + width / 2, y + height / 2));
  });
  expect(onTop).toBe(true);
});
