import axios from 'axios';

const api = axios.create({ baseURL: '/api' });

api.interceptors.response.use(
  res => res.data,
  err => Promise.reject(err.response?.data || err)
);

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
  exportCSV: () => window.open('/api/time-entries/export/csv', '_blank'),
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
};

export const files = {
  list: () => api.get('/files'),
  upload: (formData, type) => api.post(`/files/upload?type=${type}`, formData, {
    headers: { 'Content-Type': 'multipart/form-data' },
  }),
  delete: (id) => api.delete(`/files/${id}`),
};

export const settings = {
  get: () => api.get('/settings'),
  update: (data) => api.put('/settings', data),
  export: () => window.open('/api/settings/export', '_blank'),
};

export default api;
