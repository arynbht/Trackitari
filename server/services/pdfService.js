const PDFDocument = require('pdfkit');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { promisify } = require('util');

const execFileAsync = promisify(execFile);

function cents(n) { return (n / 100).toFixed(2); }

// ─── LaTeX helpers ────────────────────────────────────────────────────────────

function escapeTeX(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/\\/g, '\\textbackslash{}')
    .replace(/&/g, '\\&')
    .replace(/%/g, '\\%')
    .replace(/\$/g, '\\$')
    .replace(/#/g, '\\#')
    .replace(/_/g, '\\_')
    .replace(/\{/g, '\\{')
    .replace(/\}/g, '\\}')
    .replace(/~/g, '\\textasciitilde{}')
    .replace(/\^/g, '\\textasciicircum{}')
    .replace(/—/g, '---')
    .replace(/–/g, '--');
}

function buildInvoiceTeX({ invoice, items, settings }) {
  const rawCurr = settings.currency_symbol || '$';
  const curr = rawCurr === '$' ? '\\$' : escapeTeX(rawCurr);
  const money = (c) => `${curr}${cents(c)}`;

  // ── Business info block ──
  const displayName = escapeTeX(settings.your_name || settings.business_name || 'Your Business');
  const infoLines = [`{\\Large \\textbf{${displayName}}}`];
  if (settings.address) infoLines.push(`\\faMapMarker* ~ ${escapeTeX(settings.address)}`);
  if (settings.phone)   infoLines.push(`\\faPhone ~ ${escapeTeX(settings.phone)}`);
  if (settings.email)   infoLines.push(`\\faEnvelope ~ ${escapeTeX(settings.email)}`);

  // ── Invoice meta ──
  const invNum    = escapeTeX(invoice.invoice_number);
  const dateSent  = escapeTeX(invoice.date_sent  || 'Draft');
  const dueDate   = escapeTeX(invoice.due_date   || 'Draft');
  const status    = escapeTeX(invoice.status     || 'Draft');

  // ── Bill-to / project block ──
  const clientName = escapeTeX(invoice.client_name    || '');
  const clientAddr = escapeTeX(invoice.client_address || '');

  const entryDates    = items.filter(i => i.entry_date).map(i => i.entry_date).sort();
  const entryProjects = [...new Set(items.filter(i => i.entry_project).map(i => i.entry_project))];
  const period = entryDates.length > 1
    ? `${entryDates[0]} -- ${entryDates[entryDates.length - 1]}`
    : entryDates[0] || '';

  const billLines = [];
  if (clientName)            billLines.push(`\\textbf{Bill To:} ${clientName}`);
  if (clientAddr)            billLines.push(clientAddr);
  if (entryProjects.length)  billLines.push(`\\textbf{Project:} ${escapeTeX(entryProjects.join(', '))}`);
  if (period)                billLines.push(`\\textbf{Period:} ${escapeTeX(period)}`);

  const billBlock = billLines.length ? `\\hfill
\\begin{minipage}{0.45\\textwidth}
    \\raggedleft
    ${billLines.join(' \\\\\n    ')}
\\end{minipage}

\\vspace{0.8cm}` : '\\vspace{0.8cm}';

  // ── Line item rows ──
  const rows = (items || []).map(item => {
    const d    = escapeTeX(item.entry_date    || '');
    const p    = escapeTeX(item.entry_project || '');
    const desc = escapeTeX(item.description  || '---');
    const hrs  = parseFloat(item.hours || 0).toFixed(2);
    return `    ${d} & ${p} & ${desc} & ${hrs} & ${money(item.rate)} & ${money(item.amount)} \\\\`;
  }).join('\n');

  // ── Totals ──
  const hasTax = invoice.tax_rate > 0;
  const subtotalRow = `\\textbf{Subtotal:} & ${money(invoice.subtotal)} \\\\`;
  const taxRow      = hasTax ? `\\textbf{Tax (${invoice.tax_rate}\\%):} & ${money(invoice.tax_amount)} \\\\` : '';
  const totalRow    = `\\textbf{Total Due:} & \\textbf{${money(invoice.total)}} \\\\`;

  // ── Notes / payment terms ──
  const notesBlock = invoice.notes ? `
\\vspace{0.8cm}
\\noindent\\rule{\\textwidth}{0.4pt}
\\vspace{0.2cm}

\\noindent
${escapeTeX(invoice.notes)}
` : '';

  return `\\documentclass[11pt]{article}
\\usepackage[utf8]{inputenc}
\\usepackage[T1]{fontenc}
\\usepackage{geometry}
\\usepackage{array}
\\usepackage{booktabs}
\\usepackage{xcolor}
\\usepackage{fontawesome5}
\\usepackage{lastpage}
\\usepackage{fancyhdr}
\\usepackage{longtable}

\\geometry{a4paper, margin=1in}

\\pagestyle{fancy}
\\fancyhf{}
\\fancyhead[L]{\\small \\textbf{INVOICE}}
\\fancyhead[R]{\\small \\# ${invNum}}
\\fancyfoot[C]{\\small Page \\thepage\\ of \\pageref{LastPage}}
\\renewcommand{\\headrulewidth}{0.4pt}
\\renewcommand{\\footrulewidth}{0pt}

\\begin{document}

\\begin{minipage}{0.6\\textwidth}
    ${infoLines.join(' \\\\\n    ')}
\\end{minipage}
\\hfill
\\begin{minipage}{0.35\\textwidth}
    \\raggedleft
    \\textbf{INVOICE} \\\\
    \\# ${invNum} \\\\
    \\textbf{Date:} ${dateSent} \\\\
    \\textbf{Due Date:} ${dueDate} \\\\
    \\textbf{Status:} ${status}
\\end{minipage}

\\vspace{1cm}

${billBlock}

\\section*{Services Rendered}
\\renewcommand{\\arraystretch}{1.3}
\\begin{longtable}{@{} l l p{5.5cm} r r r @{}}
    \\toprule
    \\textbf{Date} & \\textbf{Project} & \\textbf{Description} & \\textbf{Hrs} & \\textbf{Rate} & \\textbf{Amount} \\\\
    \\midrule
    \\endhead
${rows}
    \\bottomrule
\\end{longtable}

\\vspace{0.3cm}

\\begin{flushright}
    \\begin{tabular}{r l}
        ${subtotalRow}
        ${taxRow}
        \\midrule
        ${totalRow}
    \\end{tabular}
\\end{flushright}
${notesBlock}

\\end{document}
`;
}

const PDFLATEX_FALLBACKS = [
  'pdflatex',
  'C:\\Users\\acear\\AppData\\Local\\Programs\\MiKTeX\\miktex\\bin\\x64\\pdflatex.exe',
];

async function findPdflatex() {
  for (const bin of PDFLATEX_FALLBACKS) {
    try {
      await execFileAsync(bin, ['--version']);
      return bin;
    } catch { /* try next */ }
  }
  throw new Error('pdflatex not found. Ensure MiKTeX is installed and in PATH.');
}

async function compileTex(texContent, outputPath) {
  const pdflatex = await findPdflatex();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-'));
  const texFile = path.join(tmpDir, 'invoice.tex');

  try {
    fs.writeFileSync(texFile, texContent, 'utf8');

    const args = ['-interaction=nonstopmode', '-output-directory', tmpDir, texFile];
    const opts = { cwd: tmpDir };

    const runOnce = () => execFileAsync(pdflatex, args, opts).catch(err => {
      const pdfOut = path.join(tmpDir, 'invoice.pdf');
      if (!fs.existsSync(pdfOut)) {
        const logPath = path.join(tmpDir, 'invoice.log');
        let hint = '';
        if (fs.existsSync(logPath)) {
          hint = fs.readFileSync(logPath, 'utf8').split('\n').filter(l => l.startsWith('!')).slice(0, 6).join('\n');
        }
        throw new Error(`pdflatex failed:\n${hint || err.message}`);
      }
    });

    // Two passes so \pageref{LastPage} resolves correctly
    await runOnce();
    await runOnce();

    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.copyFileSync(path.join(tmpDir, 'invoice.pdf'), outputPath);
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

async function generateInvoicePDF({ invoice, items, settings }, outputPath) {
  const tex = buildInvoiceTeX({ invoice, items, settings });
  await compileTex(tex, outputPath);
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

    // ─── Header ───────────────────────────────────────────────────────────────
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

    // ─── Summary bar ──────────────────────────────────────────────────────────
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

    // ─── Table Header ─────────────────────────────────────────────────────────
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

    // ─── Rows ─────────────────────────────────────────────────────────────────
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

      // Status badge (colored text)
      const statusColor = entry.status === 'Paid' ? '#10b981' : entry.status === 'Invoiced' ? '#3b82f6' : '#6b7280';
      doc.fillColor(statusColor).text(entry.status || '—', 522, y, { width: 52 });

      y += 18;
      if (i < entries.length - 1) {
        doc.moveTo(50, y - 4).lineTo(562, y - 4).strokeColor(lineGray).lineWidth(0.3).stroke();
      }
    });

    // ─── Totals ───────────────────────────────────────────────────────────────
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

module.exports = { generateInvoicePDF, generateTimeLogPDF };
