// @vitest-environment happy-dom
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { afterEach, expect, test, vi } from "vitest";
import { clients } from "@/data/schema";
import { loadSettings, saveSettings } from "@/data/settings";
import type { Native } from "@/native/native";
import { chosenLook, wear } from "@/ui/look";
import { SettingsScreen } from "./settings-screen";

afterEach(cleanup);

async function show(own: Partial<Native> = {}, secondFolder = "") {
  const native = await openForTest(own);
  await native.store.write((tx) => saveSettings(tx, { secondFolder }));
  render(<SettingsScreen />);
  const part = within(await screen.findByRole("region", { name: "Your data" }));
  const ask = async () => {
    await userEvent.click(part.getByRole("button", { name: "Erase everything" }));
    return within(await screen.findByRole("dialog", { name: "Erase everything?" }));
  };
  return { native, part, ask };
}

const confirm = async () => {
  const dialog = within(screen.getByRole("dialog"));
  await userEvent.type(dialog.getByLabelText("Type “erase” to confirm"), "erase");
  await userEvent.click(dialog.getByRole("button", { name: "Erase everything" }));
};

test("everything is saved as one zip in Downloads", async () => {
  const { native, part } = await show();
  await userEvent.click(part.getByRole("button", { name: "Save the zip" }));
  expect(await part.findByText("Saved as /Downloads/Trackitari 2026-12-09.zip")).toBeTruthy();
  const [, bytes] = vi.mocked(native.saveFile).mock.calls[0]!;
  expect(new TextDecoder().decode(bytes.subarray(0, 2))).toBe("PK");
});

test("erasing waits for the word, then leaves nothing and forgets the look", async () => {
  wear("dark");
  const { native, ask } = await show();
  const dialog = await ask();
  expect(dialog.getByRole("button", { name: "Erase everything" })).toHaveProperty("disabled", true);
  await confirm();
  await vi.waitFor(() => expect(native.erase).toHaveBeenCalledWith(false));
  await vi.waitFor(() => expect(window.location.hash).toBe("#/today"));
  expect(await native.store.read((tx) => tx.$count(clients))).toBe(0);
  expect((await native.store.read(loadSettings)).started).toBe(false);
  expect(chosenLook()).toBe("device");
});

test("copies in a second place go too when that is ticked", async () => {
  const { native, ask } = await show({ secondCopyAt: vi.fn(async () => 1) }, "E:\\Backups");
  const dialog = await ask();
  await userEvent.click(await dialog.findByLabelText("Remove this computer’s copies in E:\\Backups too"));
  await confirm();
  await vi.waitFor(() => expect(native.erase).toHaveBeenCalledWith(true));
});

test("a second place that can't be reached is said, and not offered", async () => {
  const { ask } = await show({ secondCopyAt: vi.fn().mockRejectedValue("gone") }, "E:\\Backups");
  const dialog = await ask();
  expect(await dialog.findByText(/E:\\Backups, can’t be reached now, so the copies there stay/)).toBeTruthy();
  expect(dialog.queryByRole("checkbox")).toBeNull();
});

test("when nothing was erased it says why, and when copies are left it says where", async () => {
  const erase = vi.fn<Native["erase"]>().mockRejectedValueOnce("Something is still being saved.");
  const { ask } = await show({ erase });
  const dialog = await ask();
  await confirm();
  expect((await dialog.findByRole("alert")).textContent).toBe("Something is still being saved.");
  erase.mockResolvedValueOnce("Some copies are still in /data/backups: denied.");
  await userEvent.click(dialog.getByRole("button", { name: "Erase everything" }));
  const after = within(await screen.findByRole("dialog", { name: "Not all of it is gone" }));
  expect(after.getByRole("alert").textContent).toBe(
    "Your data is erased. Some copies are still in /data/backups: denied.",
  );
  expect(after.getByRole("button", { name: "Go to the first page" })).toBeTruthy();
});
