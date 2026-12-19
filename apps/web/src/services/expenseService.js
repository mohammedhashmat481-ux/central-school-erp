import api from './api';

export const getExpenseDashboard = async () => {
  const res = await api.get('/expenses/dashboard');
  return res.data;
};

export const getExpenses = async (params = {}) => {
  const res = await api.get('/expenses', { params });
  return res.data;
};

export const getExpense = async (id) => {
  const res = await api.get(`/expenses/${id}`);
  return res.data;
};

export const createExpense = async (formData) => {
  const isMultipart = formData instanceof FormData;
  const res = await api.post('/expenses', formData, {
    headers: isMultipart ? { 'Content-Type': 'multipart/form-data' } : {}
  });
  return res.data;
};

export const updateExpense = async (id, formData) => {
  const isMultipart = formData instanceof FormData;
  const res = await api.put(`/expenses/${id}`, formData, {
    headers: isMultipart ? { 'Content-Type': 'multipart/form-data' } : {}
  });
  return res.data;
};

export const deleteExpense = async (id, reason = '') => {
  const res = await api.delete(`/expenses/${id}`, { data: { reason } });
  return res.data;
};

export const getExpenseCategories = async (includeInactive = false) => {
  const res = await api.get('/expenses/categories', {
    params: { includeInactive }
  });
  return res.data;
};

export const createExpenseCategory = async (data) => {
  const res = await api.post('/expenses/categories', data);
  return res.data;
};

export const updateExpenseCategory = async (id, data) => {
  const res = await api.put(`/expenses/categories/${id}`, data);
  return res.data;
};

export const deleteExpenseCategory = async (id) => {
  const res = await api.delete(`/expenses/categories/${id}`);
  return res.data;
};

export const getDailyExpenseReport = async (date) => {
  const res = await api.get('/expenses/reports/daily', { params: { date } });
  return res.data;
};

export const getWeeklyExpenseReport = async (startDate, endDate) => {
  const res = await api.get('/expenses/reports/weekly', { params: { startDate, endDate } });
  return res.data;
};

export const getMonthlyExpenseReport = async (month, year) => {
  const res = await api.get('/expenses/reports/monthly', { params: { month, year } });
  return res.data;
};

export const getCustomExpenseReport = async (params) => {
  const res = await api.get('/expenses/reports/custom', { params });
  return res.data;
};

async function downloadExpenseReportFile(endpoint, params = {}, fallbackFilename, mimeType) {
  try {
    const cleanParams = Object.fromEntries(
      Object.entries(params || {}).filter(([, v]) => v !== undefined && v !== null && v !== '')
    );
    const response = await api.get(endpoint, {
      params: cleanParams,
      responseType: 'blob'
    });

    const disposition = response.headers?.['content-disposition'] || '';
    const match = disposition.match(/filename\*?=(?:UTF-8'')?"?([^";]+)"?/i);
    const filename = match?.[1] ? decodeURIComponent(match[1]) : fallbackFilename;

    const blob = new Blob([response.data], { type: mimeType });
    const objectUrl = window.URL.createObjectURL(blob);
    try {
      const link = document.createElement('a');
      link.href = objectUrl;
      link.setAttribute('download', filename);
      document.body.appendChild(link);
      link.click();
      link.remove();
    } finally {
      window.URL.revokeObjectURL(objectUrl);
    }
    return true;
  } catch (err) {
    if (err?.response?.data instanceof Blob) {
      try {
        const text = await err.response.data.text();
        const parsed = JSON.parse(text);
        if (parsed?.message) throw new Error(parsed.message);
      } catch (inner) {
        if (inner instanceof Error && inner.message && !inner.message.includes('JSON')) {
          throw inner;
        }
      }
    }
    throw err;
  }
}

export const downloadExpenseExcel = async (params = {}) => {
  return downloadExpenseReportFile(
    '/expenses/export/excel',
    params,
    `Expense_Report_${Date.now()}.xlsx`,
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  );
};

export const downloadExpensePdf = async (params = {}) => {
  return downloadExpenseReportFile(
    '/expenses/export/pdf',
    params,
    `Expense_Report_${Date.now()}.pdf`,
    'application/pdf'
  );
};
