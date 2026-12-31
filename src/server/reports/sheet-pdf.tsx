import "server-only";
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import path from "node:path";
import { sayCell, type Cell, type Sheet } from "@/domain/sheet";

const font = (weight: 400 | 700) => path.join(process.cwd(), `src/server/fonts/schibsted-grotesk-${weight}.ttf`);
Font.register({
  family: "Schibsted",
  fonts: [
    { src: font(400), fontWeight: 400 },
    { src: font(700), fontWeight: 700 },
  ],
});
// Without this, long words are broken with a hyphen the person never typed.
Font.registerHyphenationCallback((word) => [word]);

const INK = "#0a2329";
const SUB = "#465e65";
const RULE = "#b9cfd1";
/** More columns than this stand on a page turned on its side. */
const UPRIGHT = 7;

const s = StyleSheet.create({
  page: { padding: 48, paddingBottom: 60, fontFamily: "Schibsted", fontSize: 9.5, lineHeight: 1.4, color: INK },
  side: { padding: 32, paddingBottom: 52, fontSize: 8 },
  from: { color: SUB, marginBottom: 14 },
  title: { fontSize: 18, fontWeight: 700, lineHeight: 1.15, marginBottom: 18 },
  row: { flexDirection: "row", gap: 10, paddingVertical: 4, borderBottomWidth: 0.5, borderBottomColor: RULE },
  names: { color: SUB, alignItems: "flex-end" },
  group: { flexDirection: "row", gap: 8, paddingTop: 14, paddingBottom: 3, fontWeight: 700 },
  quiet: { color: SUB, fontWeight: 400 },
  total: { fontWeight: 700, borderBottomWidth: 0 },
  whole: { borderTopWidth: 1.5, borderTopColor: INK, marginTop: 14, paddingTop: 6 },
  words: { flex: 1 },
  day: { width: 44 },
  figure: { flexShrink: 0, textAlign: "right" },
  about: { marginTop: 18, color: SUB, maxWidth: 440 },
  foot: { position: "absolute", bottom: 26, left: 48, right: 48, color: SUB, fontSize: 8 },
});

export type From = { name: string; address: string };

/** A report on paper, with one table for each sheet. */
export const sheetPdf = (sheets: Sheet[], from: From): Promise<Buffer> =>
  renderToBuffer(
    <Document title={sheets[0]?.title} author={from.name}>
      {sheets.map((sheet) => (
        <SheetPage key={sheet.title} sheet={sheet} from={from} />
      ))}
    </Document>,
  );

function SheetPage({ sheet, from }: { sheet: Sheet; from: From }) {
  const wide = sheet.columns.length > UPRIGHT;
  return (
    <Page size="LETTER" orientation={wide ? "landscape" : "portrait"} style={wide ? [s.page, s.side] : s.page}>
      <View style={s.from}>
        <Text style={{ fontWeight: 700, color: INK }}>{from.name}</Text>
        {from.address ? <Text>{from.address}</Text> : null}
      </View>
      <Text style={s.title}>{sheet.title}</Text>
      <Line sheet={sheet} cells={sheet.columns.map(({ name }) => name)} look={s.names} fixed />
      {sheet.sections.map((section, i) => (
        <View key={i}>
          {section.group.some(Boolean) ? (
            <View style={s.group} minPresenceAhead={30}>
              <Text>{section.group.filter(Boolean).join(", ")}</Text>
              {section.detail ? <Text style={s.quiet}>{section.detail}</Text> : null}
            </View>
          ) : null}
          {section.rows.map((row) => (
            <Line key={row.key} sheet={sheet} cells={row.cells} />
          ))}
          {section.total && section.rows.length > 1 ? (
            <Line sheet={sheet} cells={section.total} look={s.total} />
          ) : null}
        </View>
      ))}
      {sheet.total ? <Line sheet={sheet} cells={sheet.total} look={[s.total, s.whole]} /> : null}
      {sheet.about.length ? <Text style={s.about}>{sheet.about.join(" ")}</Text> : null}
      <Text
        style={s.foot}
        fixed
        render={({ pageNumber, totalPages }) => `${from.name}. Page ${pageNumber} of ${totalPages}`}
      />
    </Page>
  );
}

type Look = (typeof s)[keyof typeof s];

function Line({ sheet, cells, look, fixed }: { sheet: Sheet; cells: Cell[]; look?: Look | Look[]; fixed?: boolean }) {
  const { columns, currency } = sheet;
  const width = columns.length > UPRIGHT ? 42 : 62;
  return (
    <View style={[s.row, ...(Array.isArray(look) ? look : look ? [look] : [])]} wrap={false} fixed={fixed}>
      {columns.map(({ name, kind }, i) => {
        const place = kind === "text" ? s.words : kind === "date" ? s.day : [s.figure, { width }];
        return (
          <Text key={name} style={place}>
            {sayCell(cells[i], kind, currency)}
          </Text>
        );
      })}
    </View>
  );
}
