import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { StatusBadge, TemperatureBadge } from '../components/StatusBadge.jsx';

export default function DoctorRoundsPage() {
  const [data, setData] = useState(() => api.getCached('rounds'));
  const [loading, setLoading] = useState(() => !api.getCached('rounds'));
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .getRounds()
      .then(setData)
      .catch((err) => {
        if (!api.getCached('rounds')) setError(err.message);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p className="text-muted">Loading doctor rounds queue...</p>;
  if (error) return <p className="text-danger">{error}</p>;
  if (!data) return null;

  const { readyQueue, awaitingNurse, completedToday } = data;

  return (
    <div>
      <h2 style={{ margin: '0 0 14px', color: 'var(--navy)' }}>Doctor Rounds Queue</h2>

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Ready for Visit</div>
          <div className="kpi-value" style={{ color: 'var(--teal)' }}>{readyQueue.length}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Awaiting Nurse Reading</div>
          <div className="kpi-value" style={{ color: 'var(--amber)' }}>{awaitingNurse.length}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Visits Completed Today</div>
          <div className="kpi-value" style={{ color: 'var(--green)' }}>{completedToday.length}</div>
        </div>
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Ready for Rounds (Priority: Fever &rarr; Rising Trend &rarr; Longest Stay)</h3>
        </div>
        {readyQueue.length === 0 ? (
          <p className="text-muted">No patients waiting for a visit with today&apos;s temperature recorded.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Room / Bed</th>
                  <th>Patient</th>
                  <th>Today&apos;s Temp</th>
                  <th>Priority Flags</th>
                  <th>Admitted</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {readyQueue.map((p) => (
                  <tr key={p.id}>
                    <td><strong>{p.bed ? `${p.bed.room} / ${p.bed.bed_number}` : '-'}</strong></td>
                    <td>
                      <strong>{p.patient_code} · {p.name}</strong>
                      <div className="text-muted">{p.age}y {p.gender} · {p.symptoms}</div>
                    </td>
                    <td><TemperatureBadge record={p.today_temperature} /></td>
                    <td>
                      <div className="flex-row">
                        {p.is_fever_today && <StatusBadge type="red">Fever Today</StatusBadge>}
                        {p.is_rising_trend && <StatusBadge type="amber">Rising Trend</StatusBadge>}
                        {!p.is_fever_today && !p.is_rising_trend && (
                          <StatusBadge type="blue">Routine</StatusBadge>
                        )}
                      </div>
                    </td>
                    <td>{p.admission_date}</td>
                    <td>
                      <Link to={`/doctor/review/${p.id}`} className="btn btn-teal btn-sm">
                        Review &amp; Visit
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <div className="card-header">
          <h3 className="card-title">Awaiting Nurse Temperature Reading</h3>
        </div>
        {awaitingNurse.length === 0 ? (
          <p className="text-muted">All admitted patients have a recorded temperature today.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Room / Bed</th>
                  <th>Patient</th>
                  <th>Today&apos;s Reading</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {awaitingNurse.map((p) => (
                  <tr key={p.id}>
                    <td>{p.bed ? `${p.bed.room} / ${p.bed.bed_number}` : '-'}</td>
                    <td>
                      <Link to={`/doctor/review/${p.id}`} style={{ fontWeight: 600 }}>
                        {p.patient_code} · {p.name}
                      </Link>
                    </td>
                    <td><TemperatureBadge record={p.today_temperature} /></td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        disabled
                        title="Temperature must be recorded by a nurse before the doctor visit can be completed."
                      >
                        Complete Visit (Awaiting Nurse)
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
        <div className="card-header">
          <h3 className="card-title">Completed Visits Today</h3>
        </div>
        {completedToday.length === 0 ? (
          <p className="text-muted">No visits completed yet today.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Room / Bed</th>
                  <th>Patient</th>
                  <th>Today&apos;s Temp</th>
                  <th>Diagnosis</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {completedToday.map((p) => (
                  <tr key={p.id}>
                    <td>{p.bed ? `${p.bed.room} / ${p.bed.bed_number}` : '-'}</td>
                    <td>{p.patient_code} · {p.name}</td>
                    <td><TemperatureBadge record={p.today_temperature} /></td>
                    <td>{p.today_visit?.diagnosis}</td>
                    <td>
                      <Link to={`/doctor/review/${p.id}`} className="btn btn-outline btn-sm">
                        View Chart
                      </Link>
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
