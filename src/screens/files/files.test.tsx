// @vitest-environment happy-dom
// @vitest-environment-options {"settings":{"fetch":{"virtualServers":[{"url":"http://localhost:3000/src","directory":"./src"}]}}}
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { openForTest } from "@test/open";
import { eq } from "drizzle-orm";
import { afterEach, expect, test, vi } from "vitest";
import { projects } from "@/data/schema";
import { MOST_BYTES } from "@/domain/file-kind";
import { ClientScreen } from "../clients/client-screen";
import { ProjectScreen } from "../projects/project-screen";

afterEach(cleanup);

async function show(page: "client" | "project") {
  const native = await openForTest();
  const [booking] = await native.store.read((tx) =>
    tx.select().from(projects).where(eq(projects.name, "Online booking")),
  );
  render(page === "client" ? <ClientScreen id={booking!.clientId} /> : <ProjectScreen id={booking!.id} />);
  await screen.findByRole("heading", { name: "Files" });
  return { native, user: userEvent.setup() };
}

const files = () => within(screen.getByRole("heading", { name: "Files" }).closest("section")!);
const add = (file: File) => userEvent.upload(files().getByLabelText("File to add"), file);

test.each(["client", "project"] as const)("a file is kept on a %s, opened again and deleted", async (page) => {
  const { native, user } = await show(page);
  expect(files().getByText("No files yet.")).toBeTruthy();
  expect(files().getByText(/^Up to 10 MB each\./)).toBeTruthy();
  await add(new File(["%PDF-1.7"], "Agreement.pdf"));
  await user.click(await files().findByRole("button", { name: "Open Agreement.pdf" }));
  expect(await files().findByText("Saved in Downloads as Agreement.pdf")).toBeTruthy();
  expect(native.saveFile).toHaveBeenCalledWith("Agreement.pdf", new TextEncoder().encode("%PDF-1.7"));
  await user.click(files().getByRole("button", { name: /^Delete/ }));
  await user.click(screen.getAllByRole("button", { name: /^Delete/ }).at(-1)!);
  await waitFor(() => expect(files().getByText("No files yet.")).toBeTruthy());
});

test("a file that is too large is refused before it is read", async () => {
  await show("client");
  const large = new File(["x"], "Film.mov");
  Object.defineProperty(large, "size", { value: MOST_BYTES + 1 });
  const read = vi.spyOn(large, "arrayBuffer");
  await add(large);
  expect((await files().findByRole("alert")).textContent).toMatch(/over 10 MB/);
  expect(read).not.toHaveBeenCalled();
});

test("a page that says it is a picture is saved as a copy, and never opened in the window", async () => {
  const { user } = await show("client");
  await add(new File(["<!doctype html><script>1</script>"], "Photo.png", { type: "image/png" }));
  await user.click(await files().findByRole("button", { name: "Open Photo.png" }));
  expect(await files().findByText("Saved in Downloads as Photo.png")).toBeTruthy();
  expect(screen.queryByRole("img", { name: "Photo.png" })).toBeNull();
});
