import type { Tx } from "@/data/db";
import { unbilledByClient } from "@/data/unbilled";
import { useLoad } from "@/ui/app";
import { PageTop } from "@/ui/page-top";
import { Part } from "@/ui/part";
import { Unread } from "@/ui/unread";
import { UnbilledList } from "../today/unbilled";

const load = async (tx: Tx, { currency }: { currency: string }) => ({ currency, rows: await unbilledByClient(tx) });

export function MoneyScreen() {
  const { data, problem } = useLoad(load);
  if (!data) return <Unread here="/money" problem={problem} />;
  return (
    <main>
      <PageTop here="/money" title="What you are owed." />
      <Part title="Ready to bill">
        <UnbilledList rows={data.rows} currency={data.currency} />
      </Part>
    </main>
  );
}
