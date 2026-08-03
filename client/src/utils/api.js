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

export default api;
