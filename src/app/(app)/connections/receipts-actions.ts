"use server";

import { z } from "zod";
import { memberAction } from "@/server/action";
import { newReceiptAddress } from "@/server/receipts";

export const changeReceiptAddress = memberAction(z.null(), (tx, member) => newReceiptAddress(tx, member));
