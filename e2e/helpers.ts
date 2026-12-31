import { test as base, expect, type Page } from "@playwright/test";

/** Every test opens its own fresh sample, and fails on any error in the browser's console. */
export const test = base.extend<{ quiet: void }>({
  quiet: [
    async ({ page }, use) => {
      const errors: string[] = [];
      page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
      page.on("pageerror", (error) => errors.push(String(error)));
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

export const headline = (page: Page) => page.getByRole("heading", { level: 1 });

export { expect };
