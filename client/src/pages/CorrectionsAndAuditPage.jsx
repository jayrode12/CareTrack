import React, { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';

export default function CorrectionsAndAuditPage() {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [corrections, setCorrections] = useState(
    () => api.getCached('corrections')?.corrections || []
  );
  const [logs, setLogs] = useState(
    () => api.getCached('admin-audit')?.logs || []
  );
  const [loading, setLoading] = useState(
    () => !(api.getCached('corrections') && api.getCached('admin-audit'))
  );
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  async function loadAll(showSpinner = true) {
    if (showSpinner) setLoading(true);
    setError('');
    try {
      const [corrRes, auditRes] = await Promise.all([
        api.getCorrections(),
        api.getAuditLogs(),
      ]);
      setCorrections(corrRes.corrections || []);
      setLogs(auditRes.logs || []);
    } catch (err) {
      setError(err.message);
    } finally {
      if (showSpinner) setLoading(false);
    }
  }

  useEffect(() => {
    loadAll(!(api.getCached('corrections') && api.getCached('admin-audit')));
  }, []);

  async function handleReview(id, decision) {
    setBusyId(id);
    try {
      await api.reviewCorrection(id, decision);
      setCorrections((prev) => {
        const next = prev.map((c) =>
          c.id === id
            ? { ...c, status: decision, approved_by_name: profile?.full_name || 'Admin' }
            : c
        );
        api.setCached('corrections', { corrections: next });
        return next;
      });
      showToast(`Correction ${decision}.`, decision === 'approved' ? 'success' : 'info');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setBusyId(null);
    }
  }

  if (loading) return <p className="text-muted">Loading corrections &amp; audit logs...</p>;
  if (error) return <p className="text-danger">{error}</p>;

  return (
    <div>
      <h2 style={{ margin: '0 0 14px', color: 'var(--navy)' }}>
        Temperature Correction Approvals &amp; Audit Logs
      </h2>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 10 }}>Temperature Correction Requests</h3>
        {corrections.length === 0 ? (
          <p className="text-muted">No temperature correction requests.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Date</th>
                  <th>Change</th>
                  <th>Reason</th>
                  <th>Requested By</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {corrections.map((c) => (
                  <tr key={c.id}>
                    <td>{c.patient_code} · {c.patient_name}</td>
                    <td>{c.recorded_date}</td>
                    <td>
                      {c.old_value ? `${c.old_value}°C` : 'Not measured'} &rarr;{' '}
                      <strong>{c.new_value}°C</strong>
                    </td>
                    <td>{c.reason}</td>
                    <td>{c.requested_by_name}</td>
                    <td>
                      <StatusBadge
                        type={
                          c.status === 'approved'
                            ? 'green'
                            : c.status === 'rejected'
                            ? 'red'
                            : 'amber'
                        }
                      >
                        {c.status}
                      </StatusBadge>
                    </td>
                    <td>
                      {c.status === 'pending' ? (
                        <div className="flex-row">
                          <button
                            type="button"
                            className="btn btn-teal btn-sm"
                            disabled={busyId === c.id}
                            onClick={() => handleReview(c.id, 'approved')}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            disabled={busyId === c.id}
                            onClick={() => handleReview(c.id, 'rejected')}
                          >
                            Reject
                          </button>
                        </div>
                      ) : (
                        <span className="text-muted">{c.approved_by_name || '-'}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 10 }}>Audit Logs</h3>
        {logs.length === 0 ? (
          <p className="text-muted">No audit logs recorded.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Time</th>
                  <th>Actor</th>
                  <th>Action</th>
                  <th>Entity</th>
                  <th>Details</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((l) => (
                  <tr key={l.id}>
                    <td>{new Date(l.created_at).toLocaleString()}</td>
                    <td>{l.actor_name} ({l.actor_role})</td>
                    <td><code>{l.action}</code></td>
                    <td>{l.entity}</td>
                    <td style={{ maxWidth: 320, fontSize: '0.8rem', color: 'var(--text-muted)' }}>
                      {JSON.stringify(l.new_value || {})}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
