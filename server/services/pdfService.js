const PDFDocument = require('pdfkit');
const fs = require('fs');

function cents(n) { return (n / 100).toFixed(2); }

async function generateInvoicePDF({ invoice, items, settings }, outputPath) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'LETTER' });
    const stream = fs.createWriteStream(outputPath);
    doc.pipe(stream);

    const currency = settings.currency_symbol || '$';
    const gray = '#6b7280';
    const dark = '#111827';
    const blue = '#3b82f6';
    const lineGray = '#e5e7eb';

    // ─── Header ───────────────────────────────────────────────────────────────
    doc.font('Helvetica-Bold').fontSize(20).fillColor(dark)
      .text(settings.business_name || 'Your Business', 50, 50);

    doc.font('Helvetica').fontSize(9).fillColor(gray);
    if (settings.address) doc.text(settings.address, 50, 76);
    if (settings.email) doc.text(settings.email);
    if (settings.phone) doc.text(settings.phone);

    // Invoice title + meta (right side)
    doc.font('Helvetica-Bold').fontSize(28).fillColor(blue)
      .text('INVOICE', 400, 50, { align: 'right', width: 145 });

    doc.font('Helvetica').fontSize(9).fillColor(gray);
    const metaY = 90;
    doc.text(`Invoice #:`, 400, metaY, { continued: false });
    doc.font('Helvetica-Bold').fillColor(dark).text(invoice.invoice_number, 455, metaY);
    doc.font('Helvetica').fillColor(gray).text(`Date:`, 400, metaY + 14);
    doc.font('Helvetica-Bold').fillColor(dark).text(invoice.date_sent || '—', 455, metaY + 14);
    doc.font('Helvetica').fillColor(gray).text(`Due:`, 400, metaY + 28);
    doc.font('Helvetica-Bold').fillColor(dark).text(invoice.due_date || '—', 455, metaY + 28);

    // ─── Bill To ──────────────────────────────────────────────────────────────
    const billY = 160;
    doc.font('Helvetica-Bold').fontSize(9).fillColor(gray).text('BILL TO', 50, billY);
    doc.font('Helvetica-Bold').fontSize(11).fillColor(dark).text(invoice.client_name || '—', 50, billY + 14);
    if (invoice.client_address) {
      doc.font('Helvetica').fontSize(9).fillColor(gray).text(invoice.client_address, 50, billY + 28);
    }

    // ─── Divider ──────────────────────────────────────────────────────────────
    const tableY = 230;
    doc.moveTo(50, tableY).lineTo(562, tableY).strokeColor(lineGray).lineWidth(1).stroke();

    // ─── Table Header ─────────────────────────────────────────────────────────
    const hY = tableY + 10;
    doc.font('Helvetica-Bold').fontSize(8).fillColor(gray);
    doc.text('DESCRIPTION', 50, hY);
    doc.text('HRS', 350, hY, { width: 60, align: 'right' });
    doc.text('RATE', 420, hY, { width: 60, align: 'right' });
    doc.text('AMOUNT', 490, hY, { width: 72, align: 'right' });

    doc.moveTo(50, hY + 16).lineTo(562, hY + 16).strokeColor(lineGray).lineWidth(0.5).stroke();

    // ─── Line Items ───────────────────────────────────────────────────────────
    let y = hY + 24;
    doc.font('Helvetica').fontSize(9).fillColor(dark);

    (items || []).forEach((item, i) => {
      if (y > 680) {
        doc.addPage();
        y = 50;
      }
      doc.text(item.description || '—', 50, y, { width: 290 });
      doc.text(parseFloat(item.hours || 0).toFixed(2), 350, y, { width: 60, align: 'right' });
      doc.text(`${currency}${cents(item.rate)}`, 420, y, { width: 60, align: 'right' });
      doc.text(`${currency}${cents(item.amount)}`, 490, y, { width: 72, align: 'right' });
      y += 20;

      if (i < items.length - 1) {
        doc.moveTo(50, y - 6).lineTo(562, y - 6).strokeColor(lineGray).lineWidth(0.3).stroke();
      }
    });

    // ─── Totals ───────────────────────────────────────────────────────────────
    y += 10;
    doc.moveTo(50, y).lineTo(562, y).strokeColor(lineGray).lineWidth(1).stroke();
    y += 14;

    const totalsX = 390;
    const amtX = 490;
    const amtW = 72;

    function totalRow(label, value, bold = false) {
      doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9)
        .fillColor(bold ? dark : gray)
        .text(label, totalsX, y, { width: 90, align: 'right' })
        .text(value, amtX, y, { width: amtW, align: 'right' });
      y += 16;
    }

    totalRow('Subtotal', `${currency}${cents(invoice.subtotal)}`);
    totalRow(`Tax (${invoice.tax_rate || 0}%)`, `${currency}${cents(invoice.tax_amount)}`);

    doc.moveTo(390, y).lineTo(562, y).strokeColor(dark).lineWidth(0.5).stroke();
    y += 8;
    totalRow('TOTAL', `${currency}${cents(invoice.total)}`, true);

    // ─── Notes ────────────────────────────────────────────────────────────────
    if (invoice.notes) {
      y += 20;
      doc.moveTo(50, y).lineTo(562, y).strokeColor(lineGray).lineWidth(0.5).stroke();
      y += 12;
      doc.font('Helvetica-Bold').fontSize(8).fillColor(gray).text('NOTES / PAYMENT TERMS', 50, y);
      y += 14;
      doc.font('Helvetica').fontSize(9).fillColor(dark).text(invoice.notes, 50, y, { width: 462 });
    }

    doc.end();
    stream.on('finish', resolve);
    stream.on('error', reject);
  });
}

module.exports = { generateInvoicePDF };
