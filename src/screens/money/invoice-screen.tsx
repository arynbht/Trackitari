import { PageTop } from "@/ui/page-top";

export function InvoiceScreen({ id }: { id: string }) {
  return (
    <main data-invoice={id}>
      <PageTop here="/money" title="Invoice" />
    </main>
  );
}
