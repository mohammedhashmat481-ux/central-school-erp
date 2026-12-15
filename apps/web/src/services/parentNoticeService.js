import api, { clearApiCache } from './api';

export const getParentNoticeOverview = async (forceRefresh = false) => {
  if (forceRefresh) clearApiCache('parent-notices/overview');
  const response = await api.get('/parent-notices/overview');
  return response.data;
};

export const getParentsDirectory = async (params = {}, forceRefresh = false) => {
  if (forceRefresh) clearApiCache('parent-notices/parents');
  const response = await api.get('/parent-notices/parents', { params });
  return response.data;
};

export const getParentNotices = async (params = {}, forceRefresh = false) => {
  if (forceRefresh) clearApiCache('parent-notices');
  const response = await api.get('/parent-notices', { params });
  return response.data;
};

export const getParentNoticeRecipients = async (id) => {
  const response = await api.get(`/parent-notices/${id}/recipients`);
  return response.data;
};

export const sendParentNotice = async (payload) => {
  const response = await api.post('/parent-notices', payload);
  clearApiCache('parent-notices');
  return response.data;
};

export const updateParentNotice = async (id, payload) => {
  const response = await api.put(`/parent-notices/${id}`, payload);
  clearApiCache('parent-notices');
  return response.data;
};

export const deleteParentNotice = async (id) => {
  const response = await api.delete(`/parent-notices/${id}`);
  clearApiCache('parent-notices');
  return response.data;
};

export const getMyParentNotices = async (params = {}, forceRefresh = false) => {
  if (forceRefresh) clearApiCache('parent-notices/my');
  const response = await api.get('/parent-notices/my', { params });
  return response.data;
};

export const acknowledgeParentNotice = async (id, acknowledge = true) => {
  const response = await api.post(`/parent-notices/${id}/acknowledge`, { acknowledge });
  clearApiCache('parent-notices');
  return response.data;
};
