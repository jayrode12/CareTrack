import { supabase } from './supabase.js';
import { getCached, invalidateCache, setCached } from './cache.js';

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

async function cachedGet(key, path) {
  const data = await apiRequest(path);
  setCached(key, data);
  return data;
}

export const api = {
  getCached,
  setCached,
  getMe: () => apiRequest('/api/auth/me'),

  getPatients: (status = 'admitted', search = '') =>
    cachedGet(
      `patients:${status}:${search}`,
      `/api/patients?status=${encodeURIComponent(status)}&search=${encodeURIComponent(search)}`
    ),
  getPatientDetail: (id) => cachedGet(`patient:${id}`, `/api/patients/${id}`),

  admitPatient: async (body) => {
    const res = await apiRequest('/api/patients', { method: 'POST', body: JSON.stringify(body) });
    invalidateCache('patients:', 'beds', 'admin-dashboard', 'notifications');
    return res;
  },
  moveBed: async (patientId, targetBedId) => {
    const res = await apiRequest(`/api/patients/${patientId}/move-bed`, {
      method: 'POST',
      body: JSON.stringify({ target_bed_id: targetBedId }),
    });
    invalidateCache('beds', 'patients:', `patient:${patientId}`, 'admin-audit');
    return res;
  },

  recordTemperature: async (body) => {
    const res = await apiRequest('/api/temperatures', { method: 'POST', body: JSON.stringify(body) });
    invalidateCache('patients:', `patient:${body.patient_id}`, 'rounds', 'admin-dashboard', 'discharges', 'notifications');
    return res;
  },
  requestCorrection: async (recordId, body) => {
    const res = await apiRequest(`/api/temperatures/${recordId}/corrections`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
    invalidateCache('patient:', 'corrections', 'admin-dashboard', 'notifications');
    return res;
  },
  getCorrections: () => cachedGet('corrections', '/api/temperatures/corrections'),
  reviewCorrection: async (id, decision) => {
    const res = await apiRequest(`/api/temperatures/corrections/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ decision }),
    });
    invalidateCache('corrections', 'patients:', 'patient:', 'discharges', 'admin-dashboard', 'admin-audit', 'notifications');
    return res;
  },

  getRounds: () => cachedGet('rounds', '/api/visits/rounds'),
  completeVisit: async (body) => {
    const res = await apiRequest('/api/visits', { method: 'POST', body: JSON.stringify(body) });
    invalidateCache('rounds', 'patients:', `patient:${body.patient_id}`, 'admin-dashboard');
    return res;
  },
  declareDeath: async (body) => {
    const res = await apiRequest('/api/visits/declare-death', { method: 'POST', body: JSON.stringify(body) });
    invalidateCache('rounds', 'patients:', `patient:${body.patient_id}`, 'deaths', 'admin-dashboard', 'notifications');
    return res;
  },

  getAdminDashboard: () => cachedGet('admin-dashboard', '/api/admin/dashboard'),
  getBeds: () => cachedGet('beds', '/api/admin/beds'),
  getDischarges: () => cachedGet('discharges', '/api/admin/discharges'),
  confirmDischarge: async (patientId) => {
    const res = await apiRequest(`/api/admin/discharges/${patientId}/confirm`, { method: 'POST' });
    invalidateCache('discharges', 'patients:', `patient:${patientId}`, 'beds', 'outcomes', 'admin-dashboard', 'rounds', 'notifications', 'admin-audit');
    return res;
  },
  getDeaths: () => cachedGet('deaths', '/api/admin/deaths'),
  confirmDeath: async (patientId) => {
    const res = await apiRequest(`/api/admin/deaths/${patientId}/confirm`, { method: 'POST' });
    invalidateCache('deaths', 'patients:', `patient:${patientId}`, 'beds', 'outcomes', 'admin-dashboard', 'rounds', 'notifications', 'admin-audit');
    return res;
  },
  getOutcomes: () => cachedGet('outcomes', '/api/admin/outcomes'),
  getAuditLogs: () => cachedGet('admin-audit', '/api/admin/audit-logs'),

  getNotifications: () => cachedGet('notifications', '/api/notifications'),
  markNotificationRead: async (id) => {
    const res = await apiRequest(`/api/notifications/${id}/read`, { method: 'POST' });
    invalidateCache('notifications');
    return res;
  },
  markAllNotificationsRead: async () => {
    const res = await apiRequest('/api/notifications/read-all', { method: 'POST' });
    invalidateCache('notifications');
    return res;
  },
};
