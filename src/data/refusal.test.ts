import { afterEach, expect, test, vi } from "vitest";
import { report } from "./refusal";

afterEach(() => vi.restoreAllMocks());

test("what couldn't be saved isn't quoted in the console", () => {
  const said = vi.spyOn(console, "error").mockImplementation(() => undefined);
  const cause = new Error("disk I/O error");
  report(new Error("Failed query: insert into bank\nparams: 12345678", { cause }));
  const plain = new Error("Something else");
  report(plain);
  expect(said.mock.calls).toEqual([[cause], [plain]]);
});
