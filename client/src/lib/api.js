import { supabase } from './supabase.js';

const API_BASE = import.meta.env.VITE_API_URL || '';

let cachedAccessToken = '';

export function setApiToken(token) {
  cachedAccessToken = token || '';
}

async function getAccessToken() {
  if (cachedAccessToken) return cachedAccessToken;
  if (!supabase) return '';
  const { data } = await supabase.auth.getSession();
  cachedAccessToken = data?.session?.access_token || '';
  return cachedAccessToken;
}

export async function apiRequest(path, options = {}) {
  const token = await getAccessToken();
  const headers = {
    'Content-Type': 'application/json',
    ...(options.headers || {}),
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const res = await fetch(`${API_BASE}${path}`, {
    ...options,
    headers,
  });

  const payload = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(payload.error || `Request failed (${res.status})`);
  }
  return payload;
}

export const api = {
  getMe: () => apiRequest('/api/auth/me'),
  getPatients: (status = 'admitted', search = '') =>
    apiRequest(`/api/patients?status=${encodeURIComponent(status)}&search=${encodeURIComponent(search)}`),
  getPatientDetail: (id) => apiRequest(`/api/patients/${id}`),
  admitPatient: (body) => apiRequest('/api/patients', { method: 'POST', body: JSON.stringify(body) }),
  moveBed: (patientId, targetBedId) =>
    apiRequest(`/api/patients/${patientId}/move-bed`, {
      method: 'POST',
      body: JSON.stringify({ target_bed_id: targetBedId }),
    }),
  recordTemperature: (body) =>
    apiRequest('/api/temperatures', { method: 'POST', body: JSON.stringify(body) }),
  requestCorrection: (recordId, body) =>
    apiRequest(`/api/temperatures/${recordId}/corrections`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  getCorrections: () => apiRequest('/api/temperatures/corrections'),
  reviewCorrection: (id, decision) =>
    apiRequest(`/api/temperatures/corrections/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    }),
  getRounds: () => apiRequest('/api/visits/rounds'),
  completeVisit: (body) =>
    apiRequest('/api/visits', { method: 'POST', body: JSON.stringify(body) }),
  declareDeath: (body) =>
    apiRequest('/api/visits/declare-death', { method: 'POST', body: JSON.stringify(body) }),
  getAdminDashboard: () => apiRequest('/api/admin/dashboard'),
  getBeds: () => apiRequest('/api/admin/beds'),
  getDischarges: () => apiRequest('/api/admin/discharges'),
  confirmDischarge: (patientId) =>
    apiRequest(`/api/admin/discharges/${patientId}/confirm`, { method: 'POST' }),
  getDeaths: () => apiRequest('/api/admin/deaths'),
  confirmDeath: (patientId) =>
    apiRequest(`/api/admin/deaths/${patientId}/confirm`, { method: 'POST' }),
  getOutcomes: () => apiRequest('/api/admin/outcomes'),
  getAuditLogs: () => apiRequest('/api/admin/audit-logs'),
  getNotifications: () => apiRequest('/api/notifications'),
  markNotificationRead: (id) =>
    apiRequest(`/api/notifications/${id}/read`, { method: 'POST' }),
  markAllNotificationsRead: () =>
    apiRequest('/api/notifications/read-all', { method: 'POST' }),
};
