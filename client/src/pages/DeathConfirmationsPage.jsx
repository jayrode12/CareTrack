import React, { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';

export default function DeathConfirmationsPage() {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [data, setData] = useState(() => api.getCached('deaths'));
  const [loading, setLoading] = useState(() => !api.getCached('deaths'));
  const [error, setError] = useState('');
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [processing, setProcessing] = useState(false);

  async function loadDeaths(showSpinner = true) {
    if (showSpinner) setLoading(true);
    setError('');
    try {
      const res = await api.getDeaths();
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      if (showSpinner) setLoading(false);
    }
  }

  useEffect(() => {
    loadDeaths(!api.getCached('deaths'));
  }, []);

  async function handleConfirm() {
    if (!confirmTarget) return;
    setProcessing(true);
    try {
      const res = await api.confirmDeath(confirmTarget.patient_id);
      const promoMsg = res.promoted_patient
        ? ` Waitlisted patient ${res.promoted_patient.patient_code} assigned to freed bed.`
        : '';
      setData((prev) => {
        const next = prev
          ? {
              pending: prev.pending.filter((item) => item.patient_id !== confirmTarget.patient_id),
              confirmed: [
                {
                  ...confirmTarget,
                  confirmed_by: profile?.id || 'admin',
                  confirmed_by_name: profile?.full_name || 'Admin',
                },
                ...prev.confirmed,
              ],
            }
          : prev;
        if (next) api.setCached('deaths', next);
        return next;
      });
      showToast(`Death confirmed for ${confirmTarget.patient_code}.${promoMsg}`, 'info');
      setConfirmTarget(null);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setProcessing(false);
    }
  }

  if (loading) return <p className="text-muted">Loading death confirmations...</p>;
  if (error) return <p className="text-danger">{error}</p>;

  const pending = data?.pending || [];
  const confirmed = data?.confirmed || [];

  return (
    <div>
      <h2 style={{ margin: '0 0 14px', color: 'var(--navy)' }}>Death Confirmations Queue</h2>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 10 }}>
          Pending Admin Confirmation ({pending.length})
        </h3>
        {pending.length === 0 ? (
          <p className="text-muted">No pending death declarations.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Room / Bed</th>
                  <th>Declared By</th>
                  <th>Time &amp; Cause</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {pending.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <strong>{item.patient_code} · {item.patient_name}</strong>
                      <div className="text-muted">{item.age}y {item.gender}</div>
                    </td>
                    <td>{item.bed ? `${item.bed.room} / Bed ${item.bed.bed_number}` : '-'}</td>
                    <td>{item.declared_by_name}</td>
                    <td>
                      <div>{item.death_time ? new Date(item.death_time).toLocaleString() : item.outcome_date}</div>
                      <div className="text-muted">{item.death_cause}</div>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => setConfirmTarget(item)}
                      >
                        Confirm Death
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 10 }}>Confirmed Deaths</h3>
        {confirmed.length === 0 ? (
          <p className="text-muted">No confirmed deaths recorded.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Date</th>
                  <th>Cause</th>
                  <th>Confirmed By</th>
                </tr>
              </thead>
              <tbody>
                {confirmed.map((item) => (
                  <tr key={item.id}>
                    <td>{item.patient_code} · {item.patient_name}</td>
                    <td>{item.outcome_date}</td>
                    <td>{item.death_cause || '-'}</td>
                    <td><StatusBadge type="gray">{item.confirmed_by_name}</StatusBadge></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title="Confirm Patient Death"
        danger
        message={
          confirmTarget
            ? `Confirm death of ${confirmTarget.patient_code} (${confirmTarget.patient_name})? This updates mortality statistics, frees their bed, and promotes the next waitlisted patient.`
            : ''
        }
        confirmLabel="Confirm Death"
        loading={processing}
        onConfirm={handleConfirm}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
