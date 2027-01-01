import { afterEach, expect, test, vi } from "vitest";
import { openInstalled } from "./installed";

const openUrl = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/plugin-opener", () => ({ openUrl }));
vi.mock("@tauri-apps/plugin-dialog", () => ({ open: vi.fn() }));
vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: vi.fn(async () => undefined) }));

afterEach(() => vi.clearAllMocks());

test("a link that doesn't open never repeats its address, which may hold a whole email", async () => {
  const address = "mailto:jo@harbor.example?subject=Invoice%201042&body=You%20owe%20%24500";
  openUrl.mockRejectedValue(`Not allowed to open url ${address}`);
  const { openLink } = await openInstalled();
  const error: unknown = await openLink(address).catch((reason: unknown) => reason);
  expect(openUrl).toHaveBeenCalledWith(address);
  expect(String(error)).toBe("Error: Nothing on this computer opened that link.");
  expect((error as Error).cause).toBeUndefined();
});
