import type { Metadata } from "next";
import { PageTop } from "@/ui/page-top";
import { MoneyLinks } from "../money-links";

export const metadata: Metadata = { title: "Repeating" };

export default function RepeatingPage() {
  return <PageTop here="/money" title="Repeating" action={<MoneyLinks here="/money/repeating" />} />;
}
