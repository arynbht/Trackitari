import "server-only";
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from "@react-pdf/renderer";
import path from "node:path";
import { formatMoney } from "@/domain/money";
import { formatDate, formatMinutes } from "@/domain/time";
import type { InvoiceDocument } from "./document";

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
const s = StyleSheet.create({
  page: { padding: 48, paddingBottom: 60, fontFamily: "Schibsted", fontSize: 9.5, lineHeight: 1.4, color: INK },
  head: { flexDirection: "row", gap: 24, marginBottom: 28 },
  party: { flex: 1.2, color: SUB },
  name: { fontSize: 12, fontWeight: 700, color: INK, marginBottom: 2 },
  facts: { flex: 1 },
  between: { flexDirection: "row", justifyContent: "space-between", gap: 10 },
  sub: { color: SUB },
  bold: { fontWeight: 700 },
  heading: { borderTopWidth: 1.5, borderTopColor: INK, paddingTop: 7, paddingBottom: 3, fontWeight: 700 },
  line: { flexDirection: "row", gap: 10, paddingVertical: 3 },
  day: { width: 42, color: SUB },
  what: { flex: 1 },
  hours: { width: 96, textAlign: "right", color: SUB },
  amount: { width: 66, textAlign: "right" },
  totals: { width: 220, marginLeft: "auto", marginTop: 16, gap: 3 },
  last: { borderTopWidth: 1.5, borderTopColor: INK, paddingTop: 6, marginTop: 4, alignItems: "flex-end" },
  big: { fontSize: 18, fontWeight: 700, lineHeight: 1.1 },
  words: { marginTop: 18, color: SUB, maxWidth: 380 },
  foot: { position: "absolute", bottom: 28, left: 48, right: 48, color: SUB, fontSize: 8 },
});

const Row = ({ name, value }: { name: string; value: string }) => (
  <View style={s.between}>
    <Text style={s.sub}>{name}</Text>
    <Text style={s.bold}>{value}</Text>
  </View>
);

/** A client's own copy of a sent invoice. */
export function invoicePdf(invoice: InvoiceDocument): Promise<Buffer> {
  return renderToBuffer(<Pdf invoice={invoice} />);
}

export const pdfResponse = async (invoice: InvoiceDocument): Promise<Response> =>
  new Response(new Uint8Array(await invoicePdf(invoice)), {
    headers: {
      "content-type": "application/pdf",
      "content-disposition": `inline; filename="${(invoice.number ?? "draft").replace(/[^\w.-]/g, "-")}.pdf"`,
      "cache-control": "private, no-store",
    },
  });

function Pdf({ invoice }: { invoice: InvoiceDocument }) {
  const money = (cents: number) => formatMoney(cents, invoice.currency);
  const headings = [...new Set(invoice.lines.map((l) => l.heading))];
  const credit = invoice.kind === "credit";
  const title = credit ? "Credit" : "Invoice";
  return (
    <Document title={`${title} ${invoice.number}`} author={invoice.from.name}>
      <Page size="LETTER" style={s.page}>
        <View style={s.head}>
          <View style={s.party}>
            <Text style={s.name}>{invoice.from.name}</Text>
            <Text>{invoice.from.address}</Text>
          </View>
          <View style={s.party}>
            <Text style={s.name}>For {invoice.to.name}</Text>
            <Text>{invoice.to.address}</Text>
          </View>
          <View style={s.facts}>
            <Row name={title} value={invoice.number ?? "Draft"} />
            <Row name="Dated" value={formatDate(invoice.issueDate, "full")} />
            {credit ? (
              <Row name="For invoice" value={invoice.creditFor?.number ?? ""} />
            ) : (
              <Row name="Due" value={formatDate(invoice.dueDate, "full")} />
            )}
            {invoice.status === "void" ? <Row name="Status" value="Void" /> : null}
          </View>
        </View>
        {headings.map((heading) => {
          const lines = invoice.lines.filter((l) => l.heading === heading);
          return (
            <View key={heading} style={{ marginBottom: 10 }}>
              <View style={[s.between, s.heading]} minPresenceAhead={30}>
                <Text>{heading || (credit ? "Taken off" : "Also")}</Text>
                <Text>{money(lines.reduce((sum, l) => sum + l.amountCents, 0))}</Text>
              </View>
              {lines.map((line) => (
                <View key={line.id} style={s.line} wrap={false}>
                  <Text style={s.day}>{line.workDate ? formatDate(line.workDate) : ""}</Text>
                  <Text style={s.what}>{line.description || "Work"}</Text>
                  <Text style={s.hours}>
                    {line.minutes ? `${formatMinutes(line.minutes)} at ${money(line.rateCents ?? 0)}` : ""}
                  </Text>
                  <Text style={s.amount}>{money(line.amountCents)}</Text>
                </View>
              ))}
            </View>
          );
        })}
        <Totals invoice={invoice} money={money} />
        {invoice.note ? <Text style={s.words}>{invoice.note}</Text> : null}
        {invoice.footer ? <Text style={s.words}>{invoice.footer}</Text> : null}
        <Text
          style={s.foot}
          fixed
          render={({ pageNumber, totalPages }) =>
            `${invoice.from.name}, ${invoice.number}. Page ${pageNumber} of ${totalPages}`
          }
        />
      </Page>
    </Document>
  );
}

function Totals({ invoice, money }: { invoice: InvoiceDocument; money: (cents: number) => string }) {
  const moved = invoice.payments.length + invoice.credits.length > 0;
  const left = invoice.balanceCents < 0 ? "Overpaid" : "Left to pay";
  return (
    <View style={s.totals} wrap={false}>
      {invoice.discountCents || invoice.taxCents ? <Row name="Subtotal" value={money(invoice.subtotalCents)} /> : null}
      {invoice.discountCents ? <Row name="Discount" value={money(-invoice.discountCents)} /> : null}
      {invoice.taxCents ? <Row name={`Tax, ${invoice.taxBasisPoints / 100}%`} value={money(invoice.taxCents)} /> : null}
      {moved ? <Row name="Total" value={money(invoice.totalCents)} /> : null}
      {invoice.credits.map((credit) => (
        <Row key={credit.id} name={`Credit ${credit.number}`} value={money(-credit.totalCents)} />
      ))}
      {invoice.payments.map((p) => (
        <Row
          key={p.id}
          name={`${p.amountCents < 0 ? "Refunded" : "Paid"} ${formatDate(p.receivedOn)}`}
          value={money(-p.amountCents)}
        />
      ))}
      <View style={[s.between, s.last]}>
        <Text style={s.bold}>{moved ? left : invoice.kind === "credit" ? "Total credit" : "Total"}</Text>
        <Text style={s.big}>{money(moved ? Math.abs(invoice.balanceCents) : invoice.totalCents)}</Text>
      </View>
    </View>
  );
}
