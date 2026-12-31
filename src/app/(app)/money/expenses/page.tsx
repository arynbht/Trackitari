import type { Metadata } from "next";
import { PageTop } from "@/ui/page-top";
import { MoneyLinks } from "../money-links";

export const metadata: Metadata = { title: "Expenses" };

export default function ExpensesPage() {
  return <PageTop here="/money" title="Expenses" action={<MoneyLinks here="/money/expenses" />} />;
}
