import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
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

export default function DoctorReviewPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { profile } = useAuth();
  const { showToast } = useToast();

  const [data, setData] = useState(() => api.getCached(`patient:${id}`));
  const [loading, setLoading] = useState(() => !api.getCached(`patient:${id}`));
  const [error, setError] = useState('');

  const [diagnosis, setDiagnosis] = useState('');
  const [treatmentPlan, setTreatmentPlan] = useState('');
  const [medication, setMedication] = useState('');
  const [notes, setNotes] = useState('');
  const [followUp, setFollowUp] = useState('');
  const [submittingVisit, setSubmittingVisit] = useState(false);

  const [deathOpen, setDeathOpen] = useState(false);
  const [deathTime, setDeathTime] = useState(() => {
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    return local.toISOString().slice(0, 16);
  });
  const [deathCause, setDeathCause] = useState('');
  const [deathConfirmedCheck, setDeathConfirmedCheck] = useState(false);
  const [submittingDeath, setSubmittingDeath] = useState(false);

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

  if (loading) return <p className="text-muted">Loading clinical review...</p>;
  if (error) return <p className="text-danger">{error}</p>;
  if (!data) return null;

  const { patient, eligibility, temperatures, visits, outcome, facilityTime } = data;
  const today = facilityTime?.today;
  const todayTemp = temperatures.find((t) => t.recorded_date === today);
  const hasRecordedToday = todayTemp?.status === 'recorded';
  const todayVisit = visits.find((v) => v.visit_date === today);

  const chartPoints = [...temperatures]
    .reverse()
    .map((t) => ({
      date: t.recorded_date.slice(5),
      temperature: t.status === 'recorded' ? Number(t.temperature) : null,
    }));

  async function handleCompleteVisit(e) {
    e.preventDefault();
    setSubmittingVisit(true);
    try {
      const visit = await api.completeVisit({
        patient_id: patient.id,
        visit_date: today,
        diagnosis,
        treatment_plan: treatmentPlan,
        medication,
        notes,
        follow_up: followUp,
      });
      setData((prev) => {
        const next = prev
          ? {
              ...prev,
              visits: [{ ...visit, doctor_name: profile?.full_name || 'Doctor' }, ...prev.visits],
            }
          : prev;
        if (next) api.setCached(`patient:${id}`, next);
        return next;
      });
      showToast('Doctor visit recorded.', 'success');
      navigate('/doctor');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmittingVisit(false);
    }
  }

  async function handleDeclareDeath(e) {
    e.preventDefault();
    if (!deathConfirmedCheck) {
      showToast('Please check the confirmation box first.', 'error');
      return;
    }
    setSubmittingDeath(true);
    try {
      const outcomeRow = await api.declareDeath({
        patient_id: patient.id,
        death_time: new Date(deathTime).toISOString(),
        death_cause: deathCause,
      });
      setData((prev) => {
        const next = prev ? { ...prev, outcome: outcomeRow } : prev;
        if (next) api.setCached(`patient:${id}`, next);
        return next;
      });
      showToast('Death declared and sent to admin for confirmation.', 'info');
      setDeathOpen(false);
      navigate('/doctor');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setSubmittingDeath(false);
    }
  }

  return (
    <div>
      <div className="card">
        <div className="space-between">
          <div>
            <h2 style={{ margin: 0, color: 'var(--navy)' }}>
              Clinical Review: {patient.patient_code} · {patient.name}
            </h2>
            <div className="text-muted">
              {patient.age}y {patient.gender} ·{' '}
              {patient.bed ? `${patient.bed.room} / Bed ${patient.bed.bed_number}` : patient.status} ·
              Admitted {patient.admission_date}
            </div>
          </div>
          <div className="flex-row">
            <TemperatureBadge record={todayTemp} />
            {eligibility && (
              <StatusBadge type={eligibility.is_eligible ? 'green' : 'blue'}>
                {eligibility.streak_days} of 3 days
              </StatusBadge>
            )}
            {patient.status === 'admitted' && !outcome && (
              <button type="button" className="btn btn-danger btn-sm" onClick={() => setDeathOpen(true)}>
                Declare Death
              </button>
            )}
          </div>
        </div>
        <p style={{ margin: '10px 0 0' }}>
          <strong>Symptoms:</strong> {patient.symptoms}
        </p>
        {outcome && outcome.outcome === 'deceased' && !outcome.confirmed_by && (
          <div className="banner banner-red" style={{ marginTop: 12, marginBottom: 0 }}>
            Death declared on {outcome.outcome_date} ({outcome.death_cause}) — pending admin confirmation.
          </div>
        )}
      </div>

      <div className="two-col">
        <div className="card">
          <h3 className="card-title" style={{ marginBottom: 10 }}>Temperature Trend</h3>
          <div style={{ width: '100%', height: 220 }}>
            <ResponsiveContainer>
              <LineChart data={chartPoints}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" />
                <YAxis domain={[35, 41]} unit="°C" />
                <Tooltip />
                <ReferenceLine y={38.0} stroke="#dc2626" strokeDasharray="4 4" />
                <Line type="monotone" dataKey="temperature" stroke="#0f2942" strokeWidth={2} connectNulls={false} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <h3 className="card-title" style={{ marginBottom: 10 }}>Today&apos;s Doctor Visit</h3>

          {todayVisit ? (
            <div>
              <StatusBadge type="green">Visit Completed Today</StatusBadge>
              <p style={{ marginTop: 10 }}><strong>Diagnosis:</strong> {todayVisit.diagnosis}</p>
              <p><strong>Treatment Plan:</strong> {todayVisit.treatment_plan}</p>
              {todayVisit.medication && <p><strong>Medication:</strong> {todayVisit.medication}</p>}
              {todayVisit.notes && <p><strong>Notes:</strong> {todayVisit.notes}</p>}
            </div>
          ) : (
            <form onSubmit={handleCompleteVisit}>
              {!hasRecordedToday && (
                <div className="banner banner-amber">
                  Temperature must be recorded by a nurse before the doctor visit can be completed.
                </div>
              )}

              <div className="form-field">
                <label htmlFor="v-diag">Diagnosis</label>
                <input
                  id="v-diag"
                  className="input"
                  value={diagnosis}
                  onChange={(e) => setDiagnosis(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label htmlFor="v-treat">Treatment Plan</label>
                <textarea
                  id="v-treat"
                  rows="2"
                  className="textarea"
                  value={treatmentPlan}
                  onChange={(e) => setTreatmentPlan(e.target.value)}
                  required
                />
              </div>
              <div className="form-grid">
                <div className="form-field">
                  <label htmlFor="v-med">Medication</label>
                  <input
                    id="v-med"
                    className="input"
                    value={medication}
                    onChange={(e) => setMedication(e.target.value)}
                  />
                </div>
                <div className="form-field">
                  <label htmlFor="v-follow">Follow-up</label>
                  <input
                    id="v-follow"
                    className="input"
                    value={followUp}
                    onChange={(e) => setFollowUp(e.target.value)}
                  />
                </div>
              </div>
              <div className="form-field">
                <label htmlFor="v-notes">Clinical Notes</label>
                <textarea
                  id="v-notes"
                  rows="2"
                  className="textarea"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                />
              </div>
              <div className="flex-row">
                <button
                  type="submit"
                  className="btn btn-teal"
                  disabled={!hasRecordedToday || submittingVisit || patient.status !== 'admitted'}
                >
                  {submittingVisit ? 'Saving...' : 'Complete Visit'}
                </button>
                <button type="button" className="btn btn-outline" onClick={() => navigate('/doctor')}>
                  Back to Rounds
                </button>
              </div>
            </form>
          )}
        </div>
      </div>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 10 }}>Past Diagnoses &amp; Treatments</h3>
        {visits.length === 0 ? (
          <p className="text-muted">No previous visits.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Diagnosis</th>
                  <th>Treatment Plan</th>
                  <th>Medication</th>
                  <th>Doctor</th>
                </tr>
              </thead>
              <tbody>
                {visits.map((v) => (
                  <tr key={v.id}>
                    <td>{v.visit_date}</td>
                    <td>{v.diagnosis}</td>
                    <td>{v.treatment_plan}</td>
                    <td>{v.medication || '-'}</td>
                    <td>{v.doctor_name}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {deathOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h3 className="card-title">Declare Patient Death</h3>
            <p className="text-muted">
              This sends the declaration to Admin for confirmation. Mortality stats and bed occupancy do not change until Admin confirms.
            </p>
            <form onSubmit={handleDeclareDeath}>
              <div className="form-field">
                <label htmlFor="d-time">Time of Death</label>
                <input
                  id="d-time"
                  type="datetime-local"
                  className="input"
                  value={deathTime}
                  onChange={(e) => setDeathTime(e.target.value)}
                  required
                />
              </div>
              <div className="form-field">
                <label htmlFor="d-cause">Cause of Death</label>
                <textarea
                  id="d-cause"
                  rows="2"
                  className="textarea"
                  value={deathCause}
                  onChange={(e) => setDeathCause(e.target.value)}
                  required
                />
              </div>
              <label className="flex-row" style={{ marginBottom: 14, fontSize: '0.88rem' }}>
                <input
                  type="checkbox"
                  checked={deathConfirmedCheck}
                  onChange={(e) => setDeathConfirmedCheck(e.target.checked)}
                />
                I confirm this clinical death declaration for {patient.patient_code}
              </label>
              <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-outline" onClick={() => setDeathOpen(false)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-danger" disabled={submittingDeath}>
                  {submittingDeath ? 'Submitting...' : 'Submit Declaration'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
