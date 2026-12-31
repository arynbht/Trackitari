import { asUser } from "@/db/client";
import { env } from "@/server/env";
import type { Member } from "@/server/member";
import { receiptAddress, waitingReceipts } from "@/server/receipts";
import { ReceiptsPart } from "./receipts-part";

/** Reads what the receipts part shows, so the page doesn't have to. */
export async function Receipts({ member }: { member: Member }) {
  const { address, waiting } = await asUser(member.userId, async (tx) => ({
    address: await receiptAddress(tx, member),
    waiting: await waitingReceipts(tx, member),
  }));
  return (
    <ReceiptsPart
      address={address}
      setUp={env.receipts !== null}
      waiting={waiting.filter((receipt) => receipt.from === null).length}
      canManage={member.canManage}
    />
  );
}
