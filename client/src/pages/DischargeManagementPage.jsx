import React, { useEffect, useState } from 'react';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';
import ConfirmDialog from '../components/ConfirmDialog.jsx';

export default function DischargeManagementPage() {
  const { profile } = useAuth();
  const { showToast } = useToast();
  const [data, setData] = useState(() => api.getCached('discharges'));
  const [loading, setLoading] = useState(() => !api.getCached('discharges'));
  const [error, setError] = useState('');
  const [confirmTarget, setConfirmTarget] = useState(null);
  const [processing, setProcessing] = useState(false);

  async function loadDischarges(showSpinner = true) {
    if (showSpinner) setLoading(true);
    setError('');
    try {
      const res = await api.getDischarges();
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      if (showSpinner) setLoading(false);
    }
  }

  useEffect(() => {
    loadDischarges(!api.getCached('discharges'));
  }, []);

  async function handleConfirm() {
    if (!confirmTarget) return;
    setProcessing(true);
    try {
      const res = await api.confirmDischarge(confirmTarget.patient_id);
      const promoMsg = res.promoted_patient
        ? ` Waitlisted patient ${res.promoted_patient.patient_code} promoted to ${res.promoted_patient.room} / ${res.promoted_patient.bed_number}.`
        : '';
      setData((prev) => {
        const next = prev
          ? {
              eligible: prev.eligible.filter((e) => e.patient_id !== confirmTarget.patient_id),
              history: [
                {
                  ...res.outcome,
                  patient_code: confirmTarget.patient_code,
                  patient_name: confirmTarget.name,
                  confirmed_by_name: profile?.full_name || 'Admin',
                },
                ...prev.history,
              ],
            }
          : prev;
        if (next) api.setCached('discharges', next);
        return next;
      });
      showToast(`Confirmed discharge for ${confirmTarget.patient_code}.${promoMsg}`, 'success');
      setConfirmTarget(null);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setProcessing(false);
    }
  }

  if (loading) return <p className="text-muted">Loading discharge management...</p>;
  if (error) return <p className="text-danger">{error}</p>;

  const eligible = data?.eligible || [];
  const history = data?.history || [];

  return (
    <div>
      <h2 style={{ margin: '0 0 14px', color: 'var(--navy)' }}>Discharge Management</h2>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 10 }}>
          Eligible for Discharge ({eligible.length})
        </h3>
        {eligible.length === 0 ? (
          <p className="text-muted">No patients currently meet the 3 consecutive fever-free days criteria.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Room / Bed</th>
                  <th>3 Qualifying Readings (&lt; 38.0°C)</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {eligible.map((p) => (
                  <tr key={p.patient_id}>
                    <td>
                      <strong>{p.patient_code} · {p.name}</strong>
                      <div className="text-muted">Admitted {p.admission_date}</div>
                    </td>
                    <td>{p.bed ? `${p.bed.room} / Bed ${p.bed.bed_number}` : '-'}</td>
                    <td>
                      <StatusBadge type="green">
                        {p.d3_temp}°C · {p.d2_temp}°C · {p.d1_temp}°C
                      </StatusBadge>
                      <div className="text-muted">{(p.qualifying_dates || []).join(' | ')}</div>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-teal btn-sm"
                        onClick={() => setConfirmTarget(p)}
                      >
                        Confirm Discharge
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
        <h3 className="card-title" style={{ marginBottom: 10 }}>Confirmed Discharge History</h3>
        {history.length === 0 ? (
          <p className="text-muted">No confirmed discharges yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Outcome Date</th>
                  <th>Confirmed By</th>
                </tr>
              </thead>
              <tbody>
                {history.map((h) => (
                  <tr key={h.id}>
                    <td>{h.patient_code} · {h.patient_name}</td>
                    <td>{h.outcome_date}</td>
                    <td>{h.confirmed_by_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmTarget)}
        title="Confirm Patient Discharge"
        message={
          confirmTarget
            ? `Confirm discharge for ${confirmTarget.patient_code} (${confirmTarget.name})? This will mark the patient as recovered, free their bed, and automatically promote the next waitlisted patient if any.`
            : ''
        }
        confirmLabel="Confirm Discharge"
        loading={processing}
        onConfirm={handleConfirm}
        onCancel={() => setConfirmTarget(null)}
      />
    </div>
  );
}
