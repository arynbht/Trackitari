export type NumberStyle = { prefix: string; digits: number };

/** A number as it is on paper: 42 is "INV-0042" with four digits. The database writes it the same way. */
export const printedNumber = (number: number, { prefix, digits }: NumberStyle): string =>
  prefix + String(number).padStart(digits, "0");
