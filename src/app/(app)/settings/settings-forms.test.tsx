// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";
import type { Settings } from "@/server/settings";
import { saveBusiness, saveInvoices, saveTime, saveYou } from "./actions";
import { SettingsForms } from "./settings-forms";

vi.mock("./actions", () => ({
  saveYou: vi.fn(async () => ({ ok: true })),
  saveBusiness: vi.fn(async () => ({ ok: true })),
  saveInvoices: vi.fn(async () => ({ ok: true })),
  saveTime: vi.fn(async () => ({ ok: true })),
}));

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const profile = { name: "Jordan Pike", timezone: "America/New_York", githubLogin: "jordanpike" };
const business: NonNullable<Settings["business"]> = {
  name: "Pike Software",
  address: "118 Wharf Street",
  currency: "USD",
  timezone: "UTC",
  defaultRateCents: 9550,
  paymentTermsDays: 30,
  invoicePrefix: "INV-",
  invoiceFooter: "Thank you.",
  nextInvoiceNumber: 41,
  roundMinutes: 15,
  mileRateTenths: 725,
  claudeNotes: false,
};

const show = (settings: Settings = { profile, business }) =>
  render(
    <SettingsForms
      {...settings}
      timeZones={["UTC", "America/New_York", "Europe/Lisbon"]}
      currencies={[
        { code: "EUR", name: "Euro" },
        { code: "USD", name: "US Dollar" },
      ]}
    />,
  );

const part = (name: string) => within(screen.getByRole("region", { name }));
const box = (in_: string, label: string) => part(in_).getByLabelText(label) as HTMLInputElement;
const type = (in_: string, label: string, value: string) => fireEvent.change(box(in_, label), { target: { value } });
const press = (in_: string, button: string) => fireEvent.click(part(in_).getByRole("button", { name: button }));

describe("the settings page", () => {
  test("an owner sees You, Business and Invoices, filled in with what is saved", () => {
    show();
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "You",
      "Business",
      "Time and travel",
      "Invoices",
    ]);
    expect(box("You", "Your name").value).toBe("Jordan Pike");
    expect(box("You", "Your time zone").value).toBe("America/New_York");
    expect(box("Business", "Usual hourly rate").value).toBe("95.5");
    expect(box("Invoices", "Days to pay").value).toBe("30");
    expect(box("Time and travel", "Round what is charged").value).toBe("15");
    expect(box("Time and travel", "What a mile pays").value).toBe("0.725");
  });

  test("someone who isn't an owner sees only You", () => {
    show({ profile, business: null });
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual(["You"]);
    expect(screen.getAllByRole("button")).toHaveLength(1);
  });

  test("a time zone the list doesn't have stays chosen", () => {
    show({ profile: { ...profile, timezone: "Asia/Calcutta" }, business: null });
    expect(box("You", "Your time zone").value).toBe("Asia/Calcutta");
  });

  test("each part saves only its own fields, and says Saved", async () => {
    show();
    type("You", "GitHub username", "jp");
    press("You", "Save your details");
    expect((await part("You").findByRole("status")).textContent).toBe("Saved");
    expect(saveYou).toHaveBeenCalledWith({ ...profile, githubLogin: "jp" });
    expect(part("Business").getByRole("status").textContent).toBe("");

    type("Business", "Usual hourly rate", "120");
    press("Business", "Save business");
    await vi.waitFor(() => expect(part("Business").getByRole("status").textContent).toBe("Saved"));
    expect(saveBusiness).toHaveBeenCalledWith({
      name: "Pike Software",
      address: "118 Wharf Street",
      currency: "USD",
      timezone: "UTC",
      rate: "120",
    });

    type("Time and travel", "Round what is charged", "1");
    press("Time and travel", "Save time and travel");
    await vi.waitFor(() => expect(part("Time and travel").getByRole("status").textContent).toBe("Saved"));
    expect(saveTime).toHaveBeenCalledWith({ round: "1", mileRate: "0.725" });

    press("Invoices", "Save invoices");
    await vi.waitFor(() => expect(part("Invoices").getByRole("status").textContent).toBe("Saved"));
    expect(saveInvoices).toHaveBeenCalledWith({
      paymentDays: "30",
      invoicePrefix: "INV-",
      invoiceFooter: "Thank you.",
    });
  });

  test("Saved goes away as soon as something is changed again", async () => {
    show();
    press("You", "Save your details");
    await part("You").findByText("Saved");
    type("You", "Your name", "J. Pike");
    expect(part("You").queryByText("Saved")).toBeNull();
  });

  test("a save that fails says why and keeps what was typed", async () => {
    vi.mocked(saveBusiness).mockResolvedValueOnce({ ok: false, error: "Enter the business name." });
    show();
    type("Business", "Business name", "");
    type("Business", "Address", "2 Quay");
    press("Business", "Save business");
    expect((await part("Business").findByRole("alert")).textContent).toBe("Enter the business name.");
    expect(box("Business", "Address").value).toBe("2 Quay");
    expect(part("Business").queryByText("Saved")).toBeNull();
  });

  test("Invoices shows the next number, and it follows the prefix as it is typed", () => {
    show();
    expect(part("Invoices").getByText("Your next invoice is INV-0041.")).toBeTruthy();
    type("Invoices", "Invoice number prefix", "PIKE/");
    expect(part("Invoices").getByText("Your next invoice is PIKE/0041.")).toBeTruthy();
    type("Invoices", "Invoice number prefix", "");
    expect(part("Invoices").getByText("Your next invoice is 0041.")).toBeTruthy();
  });
});
