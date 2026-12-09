import React, { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { StatusBadge, TemperatureBadge } from '../components/StatusBadge.jsx';

export default function PatientDetailPage() {
  const { id } = useParams();
  const { role } = useAuth();
  const { showToast } = useToast();

  const [data, setData] = useState(() => api.getCached(`patient:${id}`));
  const [loading, setLoading] = useState(() => !api.getCached(`patient:${id}`));
  const [error, setError] = useState('');
  const [rangeMode, setRangeMode] = useState('7');
  const [customStart, setCustomStart] = useState('');
  const [customEnd, setCustomEnd] = useState('');

  const [corrTarget, setCorrTarget] = useState(null);
  const [corrValue, setCorrValue] = useState('');
  const [corrReason, setCorrReason] = useState('');
  const [submittingCorr, setSubmittingCorr] = useState(false);

  async function loadDetail(showSpinner = true) {
    if (showSpinner) setLoading(true);
    setError('');
    try {
      const res = await api.getPatientDetail(id);
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      if (showSpinner) setLoading(false);
    }
  }

  useEffect(() => {
    const cached = api.getCached(`patient:${id}`);
    if (cached) setData(cached);
    loadDetail(!cached);
  }, [id]);

  const chartData = useMemo(() => {
    if (!data) return [];
    const todayIso = data.facilityTime?.today || new Date().toISOString().slice(0, 10);
    const byDate = new Map(data.temperatures.map((t) => [t.recorded_date, t]));

    let startIso;
    let endIso = todayIso;
    if (rangeMode === 'custom' && customStart && customEnd) {
      startIso = customStart;
      endIso = customEnd;
    } else {
      const days = Number(rangeMode) || 7;
      const d = new Date(`${todayIso}T00:00:00Z`);
      d.setUTCDate(d.getUTCDate() - (days - 1));
      startIso = d.toISOString().slice(0, 10);
    }

    const points = [];
    const cursor = new Date(`${startIso}T00:00:00Z`);
    const endDate = new Date(`${endIso}T00:00:00Z`);
    while (cursor <= endDate && points.length < 90) {
      const iso = cursor.toISOString().slice(0, 10);
      const rec = byDate.get(iso);
      points.push({
        date: iso.slice(5),
        fullDate: iso,
        temperature: rec?.status === 'recorded' ? Number(rec.temperature) : null,
        gapLabel: rec?.status === 'not_measured' ? 'Not measured' : !rec ? 'Missing' : null,
      });
      cursor.setUTCDate(cursor.getUTCDate() + 1);
    }
    return points;
  }, [data, rangeMode, customStart, customEnd]);

  async function submitCorrection(e) {
    e.preventDefault();
    if (!corrTarget) return;
    setSubmittingCorr(true);
    try {
      const created = await api.requestCorrection(corrTarget.id, {
        new_value: Number(corrValue),
        reason: corrReason,
      });
      setData((prev) => {
        const next = prev
          ? { ...prev, corrections: [created, ...(prev.corrections || [])] }
          : prev;
        if (next) api.setCached(`patient:${id}`, next);
        return next;
      });
      showToast('Temperature correction request submitted for admin approval.', 'success');
      setCorrTarget(null);
      setCorrValue('');
      setCorrReason('');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmittingCorr(false);
    }
  }

  if (loading) return <p className="text-muted">Loading patient details...</p>;
  if (error) return <p className="text-danger">{error}</p>;
  if (!data) return null;

  const { patient, eligibility, temperatures, visits } = data;
  const qualDates = eligibility?.qualifying_dates || [];

  return (
    <div>
      <div className="card">
        <div className="space-between">
          <div>
            <h2 style={{ margin: 0, color: 'var(--navy)' }}>
              {patient.patient_code} · {patient.name}
            </h2>
            <div className="text-muted" style={{ marginTop: 4 }}>
              {patient.age} yrs · {patient.gender} · Admitted {patient.admission_date} ·{' '}
              {patient.bed ? `${patient.bed.room} / Bed ${patient.bed.bed_number}` : patient.status}
            </div>
          </div>
          <div className="flex-row">
            <StatusBadge type={patient.status === 'admitted' ? 'blue' : 'gray'}>
              {patient.status.toUpperCase()}
            </StatusBadge>
            {eligibility && (
              <StatusBadge type={eligibility.is_eligible ? 'green' : 'amber'}>
                {eligibility.streak_days} of 3 days
                {eligibility.is_eligible ? ' · Discharge Eligible' : ''}
              </StatusBadge>
            )}
          </div>
        </div>

        <div className="form-grid" style={{ marginTop: 14 }}>
          <div><strong>Contact:</strong> {patient.contact}</div>
          <div><strong>Emergency Contact:</strong> {patient.emergency_contact}</div>
          <div><strong>Address:</strong> {patient.address}</div>
          <div><strong>Symptoms:</strong> {patient.symptoms}</div>
        </div>

        {qualDates.length > 0 && (
          <div style={{ marginTop: 10, fontSize: '0.86rem', color: 'var(--green)' }}>
            Qualifying fever-free complete days: {qualDates.join(', ')}
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Temperature Trend</h3>
          <div className="flex-row">
            {['7', '14', '30', 'custom'].map((m) => (
              <button
                key={m}
                type="button"
                className={`tab-btn ${rangeMode === m ? 'active' : ''}`}
                onClick={() => setRangeMode(m)}
              >
                {m === 'custom' ? 'Custom' : `${m} Days`}
              </button>
            ))}
            {rangeMode === 'custom' && (
              <>
                <input
                  type="date"
                  className="input"
                  style={{ width: 145 }}
                  value={customStart}
                  onChange={(e) => setCustomStart(e.target.value)}
                />
                <input
                  type="date"
                  className="input"
                  style={{ width: 145 }}
                  value={customEnd}
                  onChange={(e) => setCustomEnd(e.target.value)}
                />
              </>
            )}
          </div>
        </div>

        <div style={{ width: '100%', height: 260 }}>
          <ResponsiveContainer>
            <LineChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="date" />
              <YAxis domain={[35, 41]} unit="°C" />
              <Tooltip
                formatter={(val, _name, props) =>
                  val === null ? [props.payload.gapLabel || 'Missing', 'Status'] : [`${val}°C`, 'Temp']
                }
              />
              <ReferenceLine y={38.0} stroke="#dc2626" strokeDasharray="4 4" label="Fever 38.0°C" />
              <Line
                type="monotone"
                dataKey="temperature"
                stroke="#0f2942"
                strokeWidth={2}
                connectNulls={false}
                dot={(props) => {
                  const { cx, cy, payload } = props;
                  if (payload.temperature === null || cx == null || cy == null) return null;
                  const isFever = payload.temperature >= 38.0;
                  return (
                    <circle
                      key={payload.fullDate}
                      cx={cx}
                      cy={cy}
                      r={5}
                      fill={isFever ? '#dc2626' : '#0d9488'}
                      stroke="#ffffff"
                      strokeWidth={1.5}
                    />
                  );
                }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
        <div className="text-muted">
          Gaps in the line indicate Missing or Not measured days (streak breaks). Red points indicate fever (&ge; 38.0°C).
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <h3 className="card-title" style={{ marginBottom: 10 }}>Temperature History</h3>
          {temperatures.length === 0 ? (
            <p className="text-muted">No temperature readings recorded yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Reading</th>
                    <th>Recorded By</th>
                    {role === 'nurse' && <th>Action</th>}
                  </tr>
                </thead>
                <tbody>
                  {temperatures.map((t) => (
                    <tr key={t.id}>
                      <td>{t.recorded_date}</td>
                      <td>
                        <TemperatureBadge record={t} />
                        {t.not_measured_reason && (
                          <div className="text-muted">{t.not_measured_reason}</div>
                        )}
                      </td>
                      <td>{t.recorded_by_name}</td>
                      {role === 'nurse' && (
                        <td>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => {
                              setCorrTarget(t);
                              setCorrValue(t.temperature ? String(t.temperature) : '');
                            }}
                          >
                            Request Correction
                          </button>
                        </td>
                      )}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card">
          <h3 className="card-title" style={{ marginBottom: 10 }}>Doctor Visits</h3>
          {visits.length === 0 ? (
            <p className="text-muted">No doctor visits recorded yet.</p>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Diagnosis &amp; Treatment</th>
                    <th>Doctor</th>
                  </tr>
                </thead>
                <tbody>
                  {visits.map((v) => (
                    <tr key={v.id}>
                      <td>{v.visit_date}</td>
                      <td>
                        <strong>{v.diagnosis}</strong>
                        <div className="text-muted">{v.treatment_plan}</div>
                        {v.medication && <div className="text-muted">Rx: {v.medication}</div>}
                      </td>
                      <td>{v.doctor_name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>

      {corrTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h3 className="card-title">Request Temperature Correction ({corrTarget.recorded_date})</h3>
            <p className="text-muted">
              Current value: {corrTarget.temperature ? `${corrTarget.temperature}°C` : 'Not measured'}
            </p>
            <form onSubmit={submitCorrection}>
              <div className="form-field">
                <label htmlFor="corr-val">Corrected Temperature (°C)</label>
                <input
                  id="corr-val"
                  type="number"
                  step="0.1"
                  min="30"
                  max="45"
                  className="input"
                  value={corrValue}
                  onChange={(e) => setCorrValue(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label htmlFor="corr-reason">Reason</label>
                <textarea
                  id="corr-reason"
                  rows="2"
                  className="textarea"
                  value={corrReason}
                  onChange={(e) => setCorrReason(e.target.value)}
                  required
                />
              </div>
              <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-outline" onClick={() => setCorrTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-teal" disabled={submittingCorr}>
                  {submittingCorr ? 'Submitting...' : 'Submit Request'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
