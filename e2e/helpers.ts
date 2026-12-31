import { test as base, expect } from "@playwright/test";

/** Every test starts on a fresh sample workspace, and fails on any error in the browser's console. */
export const test = base.extend<{ fresh: void }>({
  fresh: [
    async ({ page, request }, use) => {
      const errors: string[] = [];
      page.on("console", (message) => message.type() === "error" && errors.push(message.text()));
      page.on("pageerror", (error) => errors.push(String(error)));
      await request.post("/demo/reset");
      await use();
      expect(errors).toEqual([]);
    },
    { auto: true },
  ],
});

export { expect };
