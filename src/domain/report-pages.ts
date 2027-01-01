/** The reports there are, in the order they are offered. */
export const REPORT_PAGES = [
  { href: "/reports", label: "Earned", about: "Earned, billed and paid, and left after expenses" },
  { href: "/reports/unbilled", label: "Not billed", about: "Work and expenses that aren't billed, by age" },
  { href: "/reports/owed", label: "Owed", about: "What is owed, and how long clients take to pay" },
  { href: "/reports/payments", label: "Payments", about: "Money that arrived" },
  { href: "/reports/client", label: "For a client", about: "What was done for one client" },
  { href: "/reports/days", label: "Days worked", about: "Days worked and hours a week" },
  { href: "/reports/accounts", label: "For your accountant", about: "Invoices, payments and expenses in one file" },
] as const;

export type ReportPage = (typeof REPORT_PAGES)[number]["href"];
