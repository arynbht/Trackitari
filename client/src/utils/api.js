import axios from 'axios';

const api = axios.create({ baseURL: '/api' });

function getToken() {
  return localStorage.getItem('invoiceos_token');
}

api.interceptors.request.use(config => {
  const token = getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

api.interceptors.response.use(
  res => res.data,
  err => {
    if (err.response?.status === 401) {
      localStorage.removeItem('invoiceos_token');
      localStorage.removeItem('invoiceos_role');
      window.location.reload();
    }
    return Promise.reject(err.response?.data || err);
  }
);

function tokenParam() {
  const token = getToken();
  return token ? `?token=${encodeURIComponent(token)}` : '';
}

export const dashboard = {
  get: () => api.get('/dashboard'),
};

export const searchApi = {
  query: (q) => api.get('/search', { params: { q } }),
};

export const clients = {
  list: () => api.get('/clients'),
  get: (id) => api.get(`/clients/${id}`),
  create: (data) => api.post('/clients', data),
  update: (id, data) => api.put(`/clients/${id}`, data),
  delete: (id) => api.delete(`/clients/${id}`),
};

export const timeEntries = {
  list: (params) => api.get('/time-entries', { params }),
  create: (data) => api.post('/time-entries', data),
  update: (id, data) => api.put(`/time-entries/${id}`, data),
  delete: (id) => api.delete(`/time-entries/${id}`),
  bulkStatus: (ids, status) => api.patch('/time-entries/bulk-status', { ids, status }),
  bulkApprove: (ids, approval_status) => api.patch('/time-entries/bulk-approve', { ids, approval_status }),
  exportCSV: () => window.open(`/api/time-entries/export/csv${tokenParam()}`, '_blank'),
  exportPDF: async (ids) => {
    const res = await fetch('/api/time-entries/export/pdf', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}),
      },
      body: JSON.stringify({ ids }),
    });
    if (!res.ok) throw new Error('PDF generation failed');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'time-report.pdf';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  },
};

export const dailyReports = {
  list: (params) => api.get('/daily-reports', { params }),
  get: (id) => api.get(`/daily-reports/${id}`),
  create: (data) => api.post('/daily-reports', data),
  update: (id, data) => api.put(`/daily-reports/${id}`, data),
  delete: (id) => api.delete(`/daily-reports/${id}`),
};

export const invoices = {
  list: () => api.get('/invoices'),
  get: (id) => api.get(`/invoices/${id}`),
  create: (data) => api.post('/invoices', data),
  update: (id, data) => api.put(`/invoices/${id}`, data),
  delete: (id) => api.delete(`/invoices/${id}`),
  nextNumber: () => api.get('/invoices/next-number'),
  generatePDF: (id) => api.post(`/invoices/${id}/generate-pdf`),
  generateShareLink: (id) => api.post(`/invoices/${id}/share-link`),
  revokeShareLink: (id) => api.delete(`/invoices/${id}/share-link`),
};

export const publicInvoice = {
  get: (token) => fetch(`/api/public/invoices/${token}`).then(async res => {
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Invoice not found');
    return data;
  }),
};

export const files = {
  list: () => api.get('/files'),
  upload: (formData, type) => api.post(`/files/upload?type=${type}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  delete: (id) => api.delete(`/files/${id}`),
};

export const account = {
  getViewerLink: () => api.get('/account/viewer-link'),
  generateViewerLink: () => api.post('/account/viewer-link'),
  revokeViewerLink: () => api.delete('/account/viewer-link'),
};

export const settings = {
  get: () => api.get('/settings'),
  update: (data) => api.put('/settings', data),
  export: () => window.open(`/api/settings/export${tokenParam()}`, '_blank'),
  import: (data) => api.post('/settings/import', data),
  changePassword: (new_password) => api.post('/auth/change-password', { new_password }),
};

export const viewerLinks = {
  list: () => api.get('/viewer-links'),
  create: (data) => api.post('/viewer-links', data),
  setPassword: (id, password) => api.patch(`/viewer-links/${id}/password`, { password: password || null }),
  delete: (id) => api.delete(`/viewer-links/${id}`),
};

export const meetings = {
  list: (params) => api.get('/meetings', { params }),
  create: (data) => api.post('/meetings', data),
  update: (id, data) => api.put(`/meetings/${id}`, data),
  delete: (id) => api.delete(`/meetings/${id}`),
  convertToEntry: (id) => api.post(`/meetings/${id}/convert`),
};

export const googleCalendar = {
  getAuthUrl: () => api.get('/google/auth-url'),
  status: () => api.get('/google/status'),
  disconnect: () => api.delete('/google/disconnect'),
  sync: (params) => api.post('/google/sync', params || {}),
};

export const projects = {
  list: (params) => api.get('/projects', { params }),
  get: (id) => api.get(`/projects/${id}`),
  create: (data) => api.post('/projects', data),
  update: (id, data) => api.put(`/projects/${id}`, data),
  delete: (id) => api.delete(`/projects/${id}`),
};

export const expenses = {
  list: (params) => api.get('/expenses', { params }),
  get: (id) => api.get(`/expenses/${id}`),
  create: (formData) => api.post('/expenses', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  update: (id, formData) => api.put(`/expenses/${id}`, formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  delete: (id) => api.delete(`/expenses/${id}`),
};

export const team = {
  list: () => api.get('/team'),
  invite: (data) => api.post('/team/invite', data),
  inviteBulk: (csv) => api.post('/team/invite/bulk', { csv }),
  deactivate: (id) => api.patch(`/team/${id}/deactivate`),
  reactivate: (id) => api.patch(`/team/${id}/reactivate`),
  update: (id, data) => api.put(`/team/${id}`, data),
};

export const payments = {
  list: (invoiceId) => api.get('/payments', { params: { invoice_id: invoiceId } }),
  create: (data) => api.post('/payments', data),
  delete: (id) => api.delete(`/payments/${id}`),
};

export const recurring = {
  list: () => api.get('/recurring'),
  create: (data) => api.post('/recurring', data),
  update: (id, data) => api.put(`/recurring/${id}`, data),
  delete: (id) => api.delete(`/recurring/${id}`),
};

export const stripe = {
  createCheckout: (invoiceId) => api.post(`/stripe/checkout/${invoiceId}`),
};

export const reports = {
  utilization: (params) => api.get('/reports/utilization', { params }),
  profitability: (params) => api.get('/reports/profitability', { params }),
  uninvoiced: () => api.get('/reports/uninvoiced'),
  byPerson: (params) => api.get('/reports/by-person', { params }),
  contractor: (params) => api.get('/reports/contractor', { params }),
  paymentsReceived: (params) => api.get('/reports/payments-received', { params }),
};

export const tasks = {
  list: (projectId) => api.get('/tasks', { params: { project_id: projectId } }),
  create: (data) => api.post('/tasks', data),
  update: (id, data) => api.put(`/tasks/${id}`, data),
  delete: (id) => api.delete(`/tasks/${id}`),
};

export const assignments = {
  list: (projectId) => api.get('/assignments', { params: { project_id: projectId } }),
  create: (data) => api.post('/assignments', data),
  delete: (id) => api.delete(`/assignments/${id}`),
};

export const estimates = {
  list: () => api.get('/estimates'),
  get: (id) => api.get(`/estimates/${id}`),
  create: (data) => api.post('/estimates', data),
  update: (id, data) => api.put(`/estimates/${id}`, data),
  delete: (id) => api.delete(`/estimates/${id}`),
  nextNumber: () => api.get('/estimates/next-number'),
  generateShareLink: (id) => api.post(`/estimates/${id}/share-link`),
  convert: (id) => api.post(`/estimates/${id}/convert`),
};

export const publicEstimate = {
  get: (token) => fetch(`/api/public/estimates/${token}`).then(async res => {
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Estimate not found');
    return data;
  }),
  approve: (token, signerName) => fetch(`/api/public/estimates/${token}/approve`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ signer_name: signerName }),
  }).then(r => r.json()),
  decline: (token) => fetch(`/api/public/estimates/${token}/decline`, { method: 'POST' }).then(r => r.json()),
};

export const integrations = {
  get: () => api.get('/integrations'),
  update: (data) => api.put('/integrations', data),
  testSlack: () => api.post('/integrations/test-slack'),
  exportCSV: (type) => window.open(`/api/integrations/export/csv?type=${type}${tokenParam().replace('?', '&')}`, '_blank'),
};

export const imports = {
  list: () => api.get('/imports'),
  importCSV: (formData) => api.post('/imports/csv', formData, { headers: { 'Content-Type': 'multipart/form-data' } }),
  revert: (id) => api.delete(`/imports/${id}`),
};

export default api;
