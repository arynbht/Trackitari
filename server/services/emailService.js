const { Resend } = require('resend');

function getClient() {
  if (!process.env.RESEND_API_KEY) return null;
  return new Resend(process.env.RESEND_API_KEY);
}

const FROM = process.env.RESEND_FROM_EMAIL || 'InvoiceOS <noreply@invoiceos.app>';

async function sendOverdueReminder({ to, invoiceNumber, clientName, amount, dueDate, invoiceUrl }) {
  const resend = getClient();
  if (!resend) {
    console.log('[email] RESEND_API_KEY not set — skipping overdue reminder for', invoiceNumber);
    return;
  }
  await resend.emails.send({
    from: FROM,
    to,
    subject: `Reminder: Invoice ${invoiceNumber} is overdue`,
    html: `
      <p>Hi,</p>
      <p>This is a reminder that invoice <strong>${invoiceNumber}</strong> for <strong>${clientName}</strong>
      in the amount of <strong>${amount}</strong> was due on <strong>${dueDate}</strong> and remains unpaid.</p>
      ${invoiceUrl ? `<p><a href="${invoiceUrl}">View invoice</a></p>` : ''}
      <p>Please arrange payment at your earliest convenience.</p>
    `,
  });
}

async function sendRecurringGenerated({ to, invoiceNumber, clientName, total }) {
  const resend = getClient();
  if (!resend) return;
  await resend.emails.send({
    from: FROM,
    to,
    subject: `Recurring invoice ${invoiceNumber} generated`,
    html: `<p>Recurring invoice <strong>${invoiceNumber}</strong> for <strong>${clientName}</strong> (${total}) has been generated and is ready to send.</p>`,
  });
}

module.exports = { sendOverdueReminder, sendRecurringGenerated };
