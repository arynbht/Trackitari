/** What an estimate says over its optional lines, on the screen and on paper. */
export const aboutOptional = ({ taxBasisPoints }: { taxBasisPoints: number }): string =>
  taxBasisPoints
    ? `Not in the total, and before the tax of ${taxBasisPoints / 100}%. Say which of these you would like.`
    : "Not in the total. Say which of these you would like.";
