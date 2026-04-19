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
    Active: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
    Archived: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
    Invoiced: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
    Uninvoiced: 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/30 dark:text-yellow-400',
    Paid: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
    Draft: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400',
    Sent: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
    Overdue: 'bg-amber-100 text-amber-800 dark:bg-amber-900/30 dark:text-amber-400',
  };
  return map[status] || 'bg-gray-100 text-gray-600';
}

export function contractTypeColor(type) {
  const map = {
    Hourly: 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-400',
    Fixed: 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-400',
    Retainer: 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-400',
    'Project-based': 'bg-orange-100 text-orange-800 dark:bg-orange-900/30 dark:text-orange-400',
  };
  return map[type] || 'bg-gray-100 text-gray-600';
}

export function calcHours(start, end) {
  if (!start || !end) return 0;
  const [sh, sm] = start.split(':').map(Number);
  const [eh, em] = end.split(':').map(Number);
  const diff = (eh * 60 + em) - (sh * 60 + sm);
  return Math.max(0, parseFloat((diff / 60).toFixed(2)));
}
