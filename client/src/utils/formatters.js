export function formatCurrency(cents, symbol = '$') {
  if (cents === null || cents === undefined) return `${symbol}0.00`;
  return `${symbol}${(cents / 100).toFixed(2)}`;
}

export function formatHours(hours) {
  if (!hours) return '0.00';
  return parseFloat(hours).toFixed(2);
}

export function formatDate(dateStr) {
  if (!dateStr) return '—';
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatDateInput(dateStr) {
  if (!dateStr) return '';
  return dateStr.substring(0, 10);
}

export function todayISO() {
  return new Date().toISOString().split('T')[0];
}

export function statusColor(status) {
  const map = {
    Active:     'badge-active',
    Archived:   'badge-inactive',
    Invoiced:   'badge-sent',
    Uninvoiced: 'badge-pending',
    Paid:       'badge-paid',
    Draft:      'badge-draft',
    Sent:       'badge-sent',
    Overdue:    'badge-overdue',
  };
  return map[status] || 'badge-draft';
}

export function contractTypeColor(type) {
  const map = {
    Hourly:          'badge-accent',
    Fixed:           'badge-sent',
    Retainer:        'badge-active',
    'Project-based': 'badge-pending',
  };
  return map[type] || 'badge-draft';
}

export function calcHours(start, end) {
  if (!start || !end) return 0;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const diff = (eh * 60 + em) - (sh * 60 + sm);
  return Math.max(0, parseFloat((diff / 60).toFixed(2)));
}
