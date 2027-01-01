import { printedNumber } from "@/domain/printed-number";
import { SelectField, TextField } from "@/ui/field";
import { PartForm, wide } from "@/ui/part";

export type NumberValues = { nextInvoice: string; invoicePrefix: string; invoiceDigits: string };
type Held = { value: string; onChange: (event: { target: { value: string } }) => void };
type Props = { values: NumberValues; field: (name: keyof NumberValues) => Held };

/** How many digits a number is filled up to. 0 leaves it as it is. */
const DIGITS = [0, 3, 4, 5, 6];

/** The next number, and how it looks on paper. */
export function NumberInputs({ values: { nextInvoice, invoicePrefix }, field }: Props) {
  const printed = (digits: number) => printedNumber(Number(nextInvoice) || 1, { prefix: invoicePrefix, digits });
  return (
    <div style={{ marginTop: 16 }}>
      <PartForm>
        <TextField
          label="Next invoice number"
          inputMode="numeric"
          hint="Set it to follow on from the invoices you have already sent."
          {...field("nextInvoice")}
        />
        <TextField
          label="What goes before the number"
          maxLength={16}
          hint="Such as INV- or 2027/. Leave it empty for the number alone."
          {...field("invoicePrefix")}
        />
        <SelectField
          label="Zeros in front"
          className={wide}
          hint="An invoice that has its number keeps it as it is."
          {...field("invoiceDigits")}
        >
          {DIGITS.map((digits) => (
            <option key={digits} value={digits}>
              {digits ? `At least ${digits} digits, so ${printed(digits)}` : `None, so ${printed(0)}`}
            </option>
          ))}
        </SelectField>
      </PartForm>
    </div>
  );
}
