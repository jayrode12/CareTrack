import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, Search, UserPlus } from 'lucide-react';
import { api } from '../lib/api.js';
import { useToast } from '../context/ToastContext.jsx';
import { StatusBadge, TemperatureBadge } from '../components/StatusBadge.jsx';

export default function NurseDashboard() {
  const { showToast } = useToast();
  const initialCache = api.getCached('patients:admitted:');
  const [patients, setPatients] = useState(() => initialCache?.patients || []);
  const [summary, setSummary] = useState(() => initialCache?.summary || null);
  const [facilityTime, setFacilityTime] = useState(() => initialCache?.facilityTime || null);
  const [filter, setFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(() => !initialCache);
  const [error, setError] = useState('');
  const [tempInputs, setTempInputs] = useState({});
  const [savingId, setSavingId] = useState(null);

  const [notMeasuredTarget, setNotMeasuredTarget] = useState(null);
  const [nmReason, setNmReason] = useState('Patient refused');

  async function loadWorklist(showSpinner = true) {
    if (showSpinner) setLoading(true);
    setError('');
    try {
      const data = await api.getPatients('admitted', search);
      setPatients(data.patients || []);
      setSummary(data.summary);
      setFacilityTime(data.facilityTime);
    } catch (err) {
      setError(err.message);
    } finally {
      if (showSpinner) setLoading(false);
    }
  }

  useEffect(() => {
    loadWorklist(patients.length === 0);
  }, [search]);

  function applyLocalTemperature(patientId, record, isFever) {
    const isRecorded = record?.status === 'recorded';
    setPatients((prev) => {
      const nextPatients = prev.map((p) =>
        p.id === patientId
          ? {
              ...p,
              today_temperature: record,
              is_fever_today: isFever,
              eligibility: isFever && p.eligibility
                ? { ...p.eligibility, streak_days: 0, is_eligible: false, has_fever_today: true }
                : p.eligibility,
            }
          : p
      );
      setSummary((prevSum) => {
        const nextSum =
          prevSum && isRecorded
            ? {
                ...prevSum,
                readingsDoneToday: prevSum.readingsDoneToday + 1,
                readingsPendingToday: Math.max(0, prevSum.readingsPendingToday - 1),
                feverNowCount: prevSum.feverNowCount + (isFever ? 1 : 0),
              }
            : prevSum;
        if (!search) {
          api.setCached('patients:admitted:', {
            patients: nextPatients,
            summary: nextSum,
            facilityTime,
          });
        }
        return nextSum;
      });
      return nextPatients;
    });
  }

  async function handleSaveInline(patient) {
    const raw = (tempInputs[patient.id] || '').trim();
    const val = Number(raw);
    if (!raw || Number.isNaN(val) || val < 30 || val > 45) {
      showToast('Enter a valid temperature between 30.0 and 45.0 °C', 'error');
      return;
    }

    setSavingId(patient.id);
    try {
      const res = await api.recordTemperature({
        patient_id: patient.id,
        recorded_date: facilityTime?.today,
        temperature: val,
        status: 'recorded',
      });
      applyLocalTemperature(patient.id, res.record, Boolean(res.is_fever));
      showToast(
        res.is_fever
          ? `Fever alert: ${patient.patient_code} recorded ${val.toFixed(1)}°C`
          : `Saved ${val.toFixed(1)}°C for ${patient.patient_code}`,
        res.is_fever ? 'error' : 'success'
      );
      setTempInputs((prev) => ({ ...prev, [patient.id]: '' }));
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSavingId(null);
    }
  }

  async function handleSaveNotMeasured(e) {
    e.preventDefault();
    if (!notMeasuredTarget) return;
    setSavingId(notMeasuredTarget.id);
    try {
      const res = await api.recordTemperature({
        patient_id: notMeasuredTarget.id,
        recorded_date: facilityTime?.today,
        status: 'not_measured',
        not_measured_reason: nmReason,
      });
      applyLocalTemperature(notMeasuredTarget.id, res.record, false);
      showToast(`Marked ${notMeasuredTarget.patient_code} as Not measured`, 'info');
      setNotMeasuredTarget(null);
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSavingId(null);
    }
  }

  const filtered = patients.filter((p) => {
    if (filter === 'pending') return !p.today_temperature;
    if (filter === 'done') return Boolean(p.today_temperature);
    if (filter === 'fever') return p.is_fever_today;
    if (filter === 'eligible') return Boolean(p.eligibility?.is_eligible);
    return true;
  });

  const showCutoffAlert =
    facilityTime?.isPastCutoff && (summary?.readingsPendingToday || 0) > 0;

  return (
    <div>
      <div className="space-between" style={{ marginBottom: 14 }}>
        <h2 style={{ margin: 0, color: 'var(--navy)' }}>Nurse Daily Temperature Worklist</h2>
        <Link to="/nurse/admit" className="btn btn-teal">
          <UserPlus size={16} />
          Add Patient
        </Link>
      </div>

      {showCutoffAlert && (
        <div className="banner banner-amber">
          <div className="flex-row">
            <AlertTriangle size={18} />
            <span>
              <strong>Past {facilityTime.cutoffHour}:00 cutoff:</strong>{' '}
              {summary.readingsPendingToday} admitted patient(s) still missing today&apos;s temperature reading.
            </span>
          </div>
          <button type="button" className="btn btn-outline btn-sm" onClick={() => setFilter('pending')}>
            Show Pending
          </button>
        </div>
      )}

      {summary && (
        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="kpi-label">Admitted</div>
            <div className="kpi-value">{summary.admittedCount}</div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Readings Done Today</div>
            <div className="kpi-value" style={{ color: 'var(--green)' }}>
              {summary.readingsDoneToday}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Readings Pending</div>
            <div className="kpi-value" style={{ color: 'var(--amber)' }}>
              {summary.readingsPendingToday}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Fever Now (&ge; 38.0°C)</div>
            <div className="kpi-value" style={{ color: 'var(--red)' }}>
              {summary.feverNowCount}
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Discharge-Eligible</div>
            <div className="kpi-value" style={{ color: 'var(--teal)' }}>
              {summary.eligibleCount}
            </div>
          </div>
        </div>
      )}

      <div className="card">
        <div className="toolbar">
          <div style={{ position: 'relative', flex: '1 1 220px', maxWidth: 320 }}>
            <Search
              size={15}
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--text-muted)' }}
            />
            <input
              type="text"
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder="Search name, P-code, or room..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="filter-tabs">
            {[
              { id: 'all', label: 'All' },
              { id: 'pending', label: 'Pending' },
              { id: 'done', label: 'Done' },
              { id: 'fever', label: 'Fever' },
              { id: 'eligible', label: 'Eligible' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                className={`tab-btn ${filter === t.id ? 'active' : ''}`}
                onClick={() => setFilter(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {loading && <p className="text-muted">Loading worklist...</p>}
        {error && <p className="text-danger">{error}</p>}

        {!loading && !error && filtered.length === 0 && (
          <p className="text-muted">No patients match the selected filter.</p>
        )}

        {!loading && !error && filtered.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Room / Bed</th>
                  <th>Patient</th>
                  <th>Streak</th>
                  <th>Today&apos;s Reading</th>
                  <th>Quick Entry (Enter to save)</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => {
                  const previewTemp = Number(tempInputs[p.id]);
                  const showInstantFever =
                    tempInputs[p.id] && !Number.isNaN(previewTemp) && previewTemp >= 38.0;

                  return (
                    <tr key={p.id}>
                      <td>
                        <strong>{p.bed ? `${p.bed.room} / ${p.bed.bed_number}` : '-'}</strong>
                      </td>
                      <td>
                        <Link to={`/patients/${p.id}`} style={{ color: 'var(--navy)', fontWeight: 600 }}>
                          {p.patient_code} · {p.name}
                        </Link>
                        <div className="text-muted">
                          {p.age}y {p.gender} · Admitted {p.admission_date}
                        </div>
                      </td>
                      <td>
                        {p.eligibility?.is_eligible ? (
                          <StatusBadge type="green">3 of 3 days (Eligible)</StatusBadge>
                        ) : (
                          <StatusBadge type="blue">
                            {p.eligibility?.streak_days ?? 0} of 3 days
                          </StatusBadge>
                        )}
                      </td>
                      <td>
                        <TemperatureBadge record={p.today_temperature} />
                        {p.today_temperature?.not_measured_reason && (
                          <div className="text-muted">{p.today_temperature.not_measured_reason}</div>
                        )}
                      </td>
                      <td>
                        {p.today_temperature ? (
                          <span className="text-muted">Recorded today</span>
                        ) : (
                          <div className="flex-row">
                            <input
                              type="number"
                              step="0.1"
                              min="30"
                              max="45"
                              placeholder="36.8"
                              className="inline-temp-input"
                              value={tempInputs[p.id] || ''}
                              onChange={(e) =>
                                setTempInputs((prev) => ({ ...prev, [p.id]: e.target.value }))
                              }
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  handleSaveInline(p);
                                }
                              }}
                            />
                            {showInstantFever && <StatusBadge type="red">Fever</StatusBadge>}
                            <button
                              type="button"
                              className="btn btn-teal btn-sm"
                              disabled={savingId === p.id}
                              onClick={() => handleSaveInline(p)}
                            >
                              Save
                            </button>
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              disabled={savingId === p.id}
                              onClick={() => {
                                setNotMeasuredTarget(p);
                                setNmReason('Patient refused');
                              }}
                            >
                              Not measured
                            </button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {notMeasuredTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h3 className="card-title">
              Mark Not Measured: {notMeasuredTarget.patient_code} ({notMeasuredTarget.name})
            </h3>
            <p className="text-muted">
              Note: Marking &ldquo;Not measured&rdquo; breaks the 3-day discharge streak.
            </p>
            <form onSubmit={handleSaveNotMeasured}>
              <div className="form-field">
                <label htmlFor="nm-reason">Reason</label>
                <select
                  id="nm-reason"
                  className="select"
                  value={nmReason}
                  onChange={(e) => setNmReason(e.target.value)}
                >
                  <option value="Patient refused">Patient refused</option>
                  <option value="Patient unavailable / off-unit">Patient unavailable / off-unit</option>
                  <option value="Patient sleeping">Patient sleeping</option>
                  <option value="Equipment issue">Equipment issue</option>
                </select>
              </div>
              <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setNotMeasuredTarget(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-teal" disabled={savingId === notMeasuredTarget.id}>
                  Confirm
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
