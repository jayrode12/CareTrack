import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export default function DoctorEligiblePage() {
  const [data, setData] = useState(() => api.getCached('discharges'));
  const [loading, setLoading] = useState(() => !api.getCached('discharges'));
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .getDischarges()
      .then(setData)
      .catch((err) => {
        if (!api.getCached('discharges')) setError(err.message);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p className="text-muted">Loading discharge-eligible patients...</p>;
  if (error) return <p className="text-danger">{error}</p>;

  const eligible = data?.eligible || [];

  return (
    <div>
      <div className="banner banner-blue">
        <span>
          <strong>Read-only view:</strong> Admin confirms every discharge. Nothing is ever auto-discharged.
        </span>
      </div>

      <div className="card">
        <div className="card-header">
          <h2 className="card-title">Discharge-Eligible Patients (3 Consecutive Fever-Free Days)</h2>
        </div>

        {eligible.length === 0 ? (
          <p className="text-muted">No patients currently meet the 3-day discharge criteria.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Room / Bed</th>
                  <th>Streak</th>
                  <th>3 Qualifying Readings</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {eligible.map((p) => (
                  <tr key={p.patient_id}>
                    <td>
                      <Link to={`/doctor/review/${p.patient_id}`} style={{ fontWeight: 600 }}>
                        {p.patient_code} · {p.name}
                      </Link>
                    </td>
                    <td>{p.bed ? `${p.bed.room} / ${p.bed.bed_number}` : '-'}</td>
                    <td><StatusBadge type="green">3 of 3 days</StatusBadge></td>
                    <td>
                      {p.d3_temp}°C, {p.d2_temp}°C, {p.d1_temp}°C
                      <div className="text-muted">{(p.qualifying_dates || []).join(' · ')}</div>
                    </td>
                    <td><StatusBadge type="amber">Awaiting Admin Confirmation</StatusBadge></td>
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
