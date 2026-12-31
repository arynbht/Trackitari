import { z } from "zod";
import { parseMoney } from "@/domain/money";

/** What was typed for an hourly rate, as cents. Empty means there is none of its own. */
export const typedRate = z
  .string()
  .trim()
  .transform((text, context) => {
    if (!text) return null;
    const cents = parseMoney(text);
    if (cents !== null) return cents;
    context.addIssue({ code: "custom", message: "Enter the hourly rate as an amount, such as 120 or 95.50." });
    return z.NEVER;
  });
