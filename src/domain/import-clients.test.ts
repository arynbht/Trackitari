import { expect, it } from "vitest";
import { guessClientColumns, readClients } from "./import-clients";

const HEADER = ["Client Name", "Email", "Address", "Rate"];
const read = (...rows: string[][]) => readClients([HEADER, ...rows], guessClientColumns(HEADER));

it("reads a rate written the European way", () => {
  const cells = [
    ["Name", "Rate"],
    ["Marsh Bakery", "1.080,50"],
    ["Harbor", "80,00"],
  ];
  expect(readClients(cells, guessClientColumns(cells[0]!))).toMatchObject([{ rateCents: 108050 }, { rateCents: 8000 }]);
});

it("reads a client's name, email, address and rate", () => {
  expect(read(["Marsh Bakery", "hello@marsh.example", "1 Mill Lane", "95.50"])).toEqual([
    { line: 2, name: "Marsh Bakery", email: "hello@marsh.example", address: "1 Mill Lane", rateCents: 9550 },
  ]);
});

it("says everything that is wrong with a row at once", () => {
  expect(read(["", "marsh", "", "a lot"])).toEqual([
    { line: 2, problems: ["There's no name", "“marsh” isn't an email address", "“a lot” isn't an hourly rate"] },
  ]);
});

it("takes a client that is there twice once, and passes over empty rows", () => {
  expect(read(["Marsh Bakery"], [""], ["marsh bakery"])).toEqual([
    { line: 2, name: "Marsh Bakery", email: "", address: "", rateCents: null },
    { line: 4, problems: ["marsh bakery is in the file already"] },
  ]);
});
