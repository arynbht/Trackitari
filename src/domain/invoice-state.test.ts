import { describe, expect, it } from "vitest";
import { stateOf } from "./invoice-state";

const sent = { issuedAt: new Date("2026-12-31T12:00:00Z"), voidedAt: null, dueDate: "2027-01-14", balanceCents: 5_000 };

describe("where an invoice stands", () => {
  it("is a draft until it has its number", () => {
    expect(stateOf({ ...sent, issuedAt: null, dueDate: null }, "2027-01-20")).toBe("draft");
  });

  it("is due up to and on its due day, and late only after it", () => {
    expect(stateOf(sent, "2027-01-13")).toBe("due");
    expect(stateOf(sent, "2027-01-14")).toBe("due");
    expect(stateOf(sent, "2027-01-15")).toBe("late");
  });

  it("is paid once nothing is left, however long it took", () => {
    expect(stateOf({ ...sent, balanceCents: 0 }, "2027-02-01")).toBe("paid");
    expect(stateOf({ ...sent, balanceCents: 1 }, "2027-02-01")).toBe("late");
  });

  it("is canceled once canceled, whatever is left or due", () => {
    expect(stateOf({ ...sent, voidedAt: new Date("2027-01-01T12:00:00Z") }, "2027-02-01")).toBe("canceled");
  });
});
