import { describe, expect, test } from "vitest";
import { ruleOf, RULES, sayRule } from "./rules";

const automation = (trigger: string, field: string, value: number, action: string) => ({
  trigger,
  conditions: [{ field, is: "at_least", value }],
  action,
});

describe("what can be watched", () => {
  test("is four things, each with its one number and what may be done about it", () => {
    expect(RULES).toEqual({
      "invoice.overdue": { field: "days_late", actions: ["email_reminder", "notify_me"] },
      "project.budget": { field: "percent_used", actions: ["notify_me"] },
      "client.unbilled": { field: "cents", actions: ["draft_invoice", "notify_me"] },
      "timer.running": { field: "hours", actions: ["notify_me"] },
    });
  });
});

describe("a rule in words", () => {
  test.each([
    [
      "invoice.overdue",
      "days_late",
      7,
      "email_reminder",
      "When an invoice is 7 days late, email the client a reminder.",
    ],
    ["invoice.overdue", "days_late", 1, "notify_me", "When an invoice is 1 day late, tell me."],
    ["project.budget", "percent_used", 80, "notify_me", "When a project has used 80% of its budget, tell me."],
    [
      "client.unbilled",
      "cents",
      200000,
      "draft_invoice",
      "When a client has $2,000 or more not yet billed, draft their invoice.",
    ],
    ["client.unbilled", "cents", 9950, "notify_me", "When a client has $99.50 or more not yet billed, tell me."],
    ["timer.running", "hours", 10, "notify_me", "When a timer has run for 10 hours, tell me."],
    ["timer.running", "hours", 1, "notify_me", "When a timer has run for 1 hour, tell me."],
  ])("%s at %s %i with %s", (trigger, field, value, action, sentence) => {
    expect(sayRule(automation(trigger, field, value, action), "USD")).toBe(sentence);
  });

  test("says money in the workspace's currency", () => {
    expect(sayRule(automation("client.unbilled", "cents", 50000, "notify_me"), "EUR")).toContain("€500");
  });
});

describe("a rule that isn't one of these", () => {
  const good = automation("invoice.overdue", "days_late", 7, "notify_me");

  test.each([
    ["an unknown trigger", { ...good, trigger: "invoice.paid" }],
    ["a name every object has", { ...good, trigger: "toString" }],
    ["an action that trigger doesn't allow", { ...good, action: "draft_invoice" }],
    ["another trigger's number", automation("invoice.overdue", "hours", 7, "notify_me")],
    ["a number below one", automation("invoice.overdue", "days_late", 0, "notify_me")],
    ["a fraction", automation("invoice.overdue", "days_late", 1.5, "notify_me")],
    ["a number too big to count", automation("invoice.overdue", "days_late", 1e20, "notify_me")],
    ["text for a number", { ...good, conditions: [{ field: "days_late", is: "at_least", value: "7" }] }],
    ["another comparison", { ...good, conditions: [{ field: "days_late", is: "at_most", value: 7 }] }],
    ["no condition", { ...good, conditions: [] }],
    ["two conditions", { ...good, conditions: [good.conditions[0], good.conditions[0]] }],
    ["conditions that aren't a list", { ...good, conditions: {} }],
    ["an empty condition", { ...good, conditions: [null] }],
  ])("is not accepted: %s", (_, stored) => {
    expect(ruleOf(stored)).toBeNull();
    expect(() => sayRule(stored, "USD")).toThrow();
  });
});
