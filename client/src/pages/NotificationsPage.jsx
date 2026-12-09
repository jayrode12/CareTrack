import React, { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';

const BADGE_MAP = {
  success: 'green',
  warning: 'amber',
  critical: 'red',
  info: 'blue',
};

export default function NotificationsPage() {
  const { showToast } = useToast();
  const [data, setData] = useState(() => api.getCached('notifications'));
  const [loading, setLoading] = useState(() => !api.getCached('notifications'));
  const [error, setError] = useState('');

  async function loadNotifications(showSpinner = true) {
    if (showSpinner) setLoading(true);
    setError('');
    try {
      const res = await api.getNotifications();
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      if (showSpinner) setLoading(false);
    }
  }

  useEffect(() => {
    loadNotifications(!api.getCached('notifications'));
  }, []);

  async function markOne(id) {
    try {
      await api.markNotificationRead(id);
      setData((prev) => {
        const next = prev
          ? {
              ...prev,
              notifications: prev.notifications.map((n) =>
                n.id === id ? { ...n, is_read: true } : n
              ),
              unreadCount: Math.max(0, (prev.unreadCount || 0) - 1),
            }
          : prev;
        if (next) api.setCached('notifications', next);
        return next;
      });
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  async function markAll() {
    try {
      await api.markAllNotificationsRead();
      setData((prev) => {
        const next = prev
          ? {
              ...prev,
              notifications: prev.notifications.map((n) => ({ ...n, is_read: true })),
              unreadCount: 0,
            }
          : prev;
        if (next) api.setCached('notifications', next);
        return next;
      });
      showToast('All notifications marked read.', 'success');
    } catch (err) {
      showToast(err.message, 'error');
    }
  }

  if (loading) return <p className="text-muted">Loading notifications...</p>;
  if (error) return <p className="text-danger">{error}</p>;

  const notifications = data?.notifications || [];

  return (
    <div>
      <div className="space-between" style={{ marginBottom: 14 }}>
        <h2 style={{ margin: 0, color: 'var(--navy)' }}>Notifications</h2>
        {data?.unreadCount > 0 && (
          <button type="button" className="btn btn-outline btn-sm" onClick={markAll}>
            Mark All Read ({data.unreadCount})
          </button>
        )}
      </div>

      {data?.facilityTime?.isPastCutoff && data?.pendingReadingsCount > 0 && (
        <div className="banner banner-amber">
          <strong>
            Past {data.facilityTime.cutoffHour}:00 cutoff: {data.pendingReadingsCount} admitted patient(s) pending today&apos;s temperature reading.
          </strong>
        </div>
      )}

      <div className="card">
        {notifications.length === 0 ? (
          <p className="text-muted">No notifications yet.</p>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            {notifications.map((n) => (
              <div
                key={n.id}
                className="space-between"
                style={{
                  padding: '12px 14px',
                  border: '1px solid var(--border)',
                  borderRadius: 'var(--radius)',
                  background: n.is_read ? '#ffffff' : '#f8fafc',
                }}
              >
                <div>
                  <div className="flex-row" style={{ marginBottom: 4 }}>
                    <StatusBadge type={BADGE_MAP[n.type] || 'blue'}>
                      {n.type.toUpperCase()}
                    </StatusBadge>
                    <strong>{n.title}</strong>
                    {!n.is_read && <StatusBadge type="blue">NEW</StatusBadge>}
                  </div>
                  <div>{n.message}</div>
                  <div className="text-muted" style={{ marginTop: 4 }}>
                    {new Date(n.created_at).toLocaleString()}
                  </div>
                </div>

                {!n.is_read && (
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => markOne(n.id)}>
                    Mark Read
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
