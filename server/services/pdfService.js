const PDFDocument = require('pdfkit');

function cents(n) { return (n / 100).toFixed(2); }

function generateInvoicePDFBuffer({ invoice, items, settings }) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    const doc = new PDFDocument({ margin: 50, size: 'LETTER' });
    doc.on('data', chunk => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const currency = settings.currency_symbol || '$';
    const money = (c) => `${currency}${cents(c)}`;
    const dark = '#111827';
    const gray = '#6b7280';
    const lineGray = '#e5e7eb';

    const displayName = settings.your_name || settings.business_name || 'Your Business';
    doc.font('Helvetica-Bold').fontSize(20).fillColor(dark).text(displayName, 50, 50);
    doc.font('Helvetica').fontSize(9).fillColor(gray);
    let headerY = 72;
    if (settings.address) { doc.text(settings.address, 50, headerY); headerY += 12; }
    if (settings.email)   { doc.text(settings.email,   50, headerY); headerY += 12; }
    if (settings.phone)   { doc.text(settings.phone,   50, headerY); }

    doc.font('Helvetica-Bold').fontSize(22).fillColor(dark).text('INVOICE', 350, 50, { align: 'right', width: 212 });
    doc.font('Helvetica').fontSize(9).fillColor(gray);
    doc.text(`# ${invoice.invoice_number}`, 350, 78, { align: 'right', width: 212 });
    doc.text(`Date: ${invoice.date_sent || 'Draft'}`, 350, 90, { align: 'right', width: 212 });
    doc.text(`Due: ${invoice.due_date || 'Draft'}`, 350, 102, { align: 'right', width: 212 });
    doc.text(`Status: ${invoice.status || 'Draft'}`, 350, 114, { align: 'right', width: 212 });

    if (invoice.client_name) {
      doc.font('Helvetica-Bold').fontSize(10).fillColor(dark).text('Bill To:', 50, 140);
      doc.font('Helvetica').fontSize(9).fillColor(gray).text(invoice.client_name, 50, 153);
      if (invoice.client_address) doc.text(invoice.client_address);
    }

    const tableY = 185;
    doc.moveTo(50, tableY).lineTo(562, tableY).strokeColor(lineGray).lineWidth(1).stroke();
    const hY = tableY + 8;
    doc.font('Helvetica-Bold').fontSize(8).fillColor(gray);
    doc.text('DATE',        50,  hY, { width: 60 });
    doc.text('PROJECT',    115,  hY, { width: 90 });
    doc.text('DESCRIPTION', 210, hY, { width: 165 });
    doc.text('HRS',         380, hY, { width: 40, align: 'right' });
    doc.text('RATE',        427, hY, { width: 50, align: 'right' });
    doc.text('AMOUNT',      485, hY, { width: 77, align: 'right' });
    doc.moveTo(50, hY + 16).lineTo(562, hY + 16).strokeColor(lineGray).lineWidth(0.5).stroke();

    let y = hY + 26;
    (items || []).forEach(item => {
      if (y > 680) { doc.addPage(); y = 50; }
      doc.font('Helvetica').fontSize(8).fillColor(dark);
      doc.text(item.entry_date    || '', 50,  y, { width: 60 });
      doc.text(item.entry_project || '', 115, y, { width: 90 });
      doc.text(item.description   || '', 210, y, { width: 165 });
      doc.text(parseFloat(item.hours || 0).toFixed(2), 380, y, { width: 40, align: 'right' });
      doc.text(money(item.rate),   427, y, { width: 50, align: 'right' });
      doc.text(money(item.amount), 485, y, { width: 77, align: 'right' });
      y += 18;
    });

    y += 10;
    doc.moveTo(350, y).lineTo(562, y).strokeColor(lineGray).lineWidth(0.5).stroke();
    y += 12;
    doc.font('Helvetica').fontSize(9).fillColor(gray).text('Subtotal:', 400, y, { width: 80, align: 'right' });
    doc.font('Helvetica').fillColor(dark).text(money(invoice.subtotal), 485, y, { width: 77, align: 'right' });
    if (invoice.tax_rate > 0) {
      y += 16;
      doc.font('Helvetica').fillColor(gray).text(`Tax (${invoice.tax_rate}%):`, 400, y, { width: 80, align: 'right' });
      doc.font('Helvetica').fillColor(dark).text(money(invoice.tax_amount), 485, y, { width: 77, align: 'right' });
    }
    y += 16;
    doc.moveTo(350, y).lineTo(562, y).strokeColor(lineGray).lineWidth(0.5).stroke();
    y += 12;
    doc.font('Helvetica-Bold').fontSize(10).fillColor(dark).text('Total Due:', 400, y, { width: 80, align: 'right' });
    doc.font('Helvetica-Bold').fillColor(dark).text(money(invoice.total), 485, y, { width: 77, align: 'right' });

    if (invoice.notes) {
      y += 40;
      doc.moveTo(50, y).lineTo(562, y).strokeColor(lineGray).lineWidth(0.5).stroke();
      y += 12;
      doc.font('Helvetica').fontSize(9).fillColor(gray).text(invoice.notes, 50, y, { width: 512 });
    }

    doc.end();
  });
}

function generateTimeLogPDF({ entries, settings }, outputStream) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 50, size: 'LETTER' });
    doc.pipe(outputStream);

    const currency = settings.currency_symbol || '$';
    const gray = '#6b7280';
    const dark = '#111827';
    const accent = '#10b981';
    const lineGray = '#e5e7eb';
    const lightBg = '#f9fafb';

    const today = new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' });

    doc.font('Helvetica-Bold').fontSize(18).fillColor(dark)
      .text(settings.business_name || 'Your Business', 50, 50);

    doc.font('Helvetica').fontSize(9).fillColor(gray);
    if (settings.address) doc.text(settings.address, 50, 73);
    if (settings.email) doc.text(settings.email);
    if (settings.phone) doc.text(settings.phone);

    doc.font('Helvetica-Bold').fontSize(22).fillColor(accent)
      .text('TIME REPORT', 350, 50, { align: 'right', width: 212 });
    doc.font('Helvetica').fontSize(9).fillColor(gray)
      .text(`Generated: ${today}`, 350, 78, { align: 'right', width: 212 });

    let metaY = 120;

    const clients = [...new Set(entries.map(e => e.client_name).filter(Boolean))];
    const dates = entries.map(e => e.date).sort();
    const dateRange = dates.length
      ? dates[0] === dates[dates.length - 1]
        ? dates[0]
        : `${dates[0]} – ${dates[dates.length - 1]}`
      : '—';

    doc.rect(50, metaY, 512, 28).fill(lightBg);
    doc.font('Helvetica').fontSize(9).fillColor(gray);
    doc.text(`Period: `, 58, metaY + 9, { continued: true });
    doc.font('Helvetica-Bold').fillColor(dark).text(dateRange, { continued: clients.length === 1 });
    if (clients.length === 1) {
      doc.font('Helvetica').fillColor(gray).text(`   Client: `, { continued: true });
      doc.font('Helvetica-Bold').fillColor(dark).text(clients[0]);
    }

    const tableY = metaY + 46;
    doc.moveTo(50, tableY).lineTo(562, tableY).strokeColor(lineGray).lineWidth(1).stroke();

    const hY = tableY + 10;
    doc.font('Helvetica-Bold').fontSize(8).fillColor(gray);
    doc.text('DATE',    50,  hY);
    doc.text('CLIENT',  115, hY);
    doc.text('PROJECT', 200, hY);
    doc.text('TASK',    295, hY);
    doc.text('HRS',     400, hY, { width: 45, align: 'right' });
    doc.text('AMOUNT',  453, hY, { width: 60, align: 'right' });
    doc.text('STATUS',  522, hY, { width: 52 });

    doc.moveTo(50, hY + 16).lineTo(562, hY + 16).strokeColor(lineGray).lineWidth(0.5).stroke();

    let y = hY + 24;
    let totalHours = 0;
    let totalAmount = 0;

    (entries || []).forEach((entry, i) => {
      if (y > 680) {
        doc.addPage();
        y = 50;
      }

      totalHours += parseFloat(entry.hours || 0);
      totalAmount += parseInt(entry.amount || 0);

      doc.font('Helvetica').fontSize(9).fillColor(dark);
      doc.text(entry.date || '—',             50,  y, { width: 60 });
      doc.text(entry.client_name || '—',      115, y, { width: 80 });
      doc.text(entry.project || '—',          200, y, { width: 90 });
      doc.text(entry.task || '—',             295, y, { width: 100 });
      doc.text(parseFloat(entry.hours || 0).toFixed(2), 400, y, { width: 45, align: 'right' });
      doc.text(`${currency}${cents(entry.amount)}`, 453, y, { width: 60, align: 'right' });

      const statusColor = entry.status === 'Paid' ? '#10b981' : entry.status === 'Invoiced' ? '#3b82f6' : '#6b7280';
      doc.fillColor(statusColor).text(entry.status || '—', 522, y, { width: 52 });

      y += 18;
      if (i < entries.length - 1) {
        doc.moveTo(50, y - 4).lineTo(562, y - 4).strokeColor(lineGray).lineWidth(0.3).stroke();
      }
    });

    y += 6;
    doc.moveTo(50, y).lineTo(562, y).strokeColor(lineGray).lineWidth(1).stroke();
    y += 12;

    doc.font('Helvetica').fontSize(9).fillColor(gray)
      .text('Total Hours', 350, y, { width: 95, align: 'right' });
    doc.font('Helvetica-Bold').fillColor(dark)
      .text(`${totalHours.toFixed(2)} hrs`, 453, y, { width: 60, align: 'right' });
    y += 16;

    doc.font('Helvetica').fontSize(9).fillColor(gray)
      .text('Total Amount', 350, y, { width: 95, align: 'right' });
    doc.font('Helvetica-Bold').fontSize(11).fillColor(dark)
      .text(`${currency}${cents(totalAmount)}`, 453, y, { width: 60, align: 'right' });

    doc.end();
    outputStream.on('finish', resolve);
    outputStream.on('error', reject);
  });
}

module.exports = { generateInvoicePDFBuffer, generateTimeLogPDF };
