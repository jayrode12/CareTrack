import React, { useEffect, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api.js';
import { StatusBadge } from '../components/StatusBadge.jsx';

export default function OutcomesPage() {
  const [data, setData] = useState(() => api.getCached('outcomes'));
  const [loading, setLoading] = useState(() => !api.getCached('outcomes'));
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .getOutcomes()
      .then(setData)
      .catch((err) => {
        if (!api.getCached('outcomes')) setError(err.message);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p className="text-muted">Loading outcomes &amp; mortality analytics...</p>;
  if (error) return <p className="text-danger">{error}</p>;
  if (!data) return null;

  const { summary, benchmark, records } = data;

  const chartData = [
    {
      metric: 'Recovery %',
      Actual: Number(summary.recovery_pct || 0),
      Benchmark: benchmark.recovery_pct,
    },
    {
      metric: 'Mortality %',
      Actual: Number(summary.mortality_pct || 0),
      Benchmark: benchmark.mortality_pct,
    },
  ];

  return (
    <div>
      <h2 style={{ margin: '0 0 14px', color: 'var(--navy)' }}>Outcomes &amp; Mortality Analytics</h2>

      {summary.alert_level === 'critical' && (
        <div className="banner banner-red">
          <strong>
            CRITICAL ALERT: Mortality is {summary.mortality_pct}% ({summary.deaths} deaths of{' '}
            {summary.total_outcomes} outcomes, n &ge; 20), exceeding the 15% benchmark.
          </strong>
        </div>
      )}

      {summary.alert_level === 'warning' && (
        <div className="banner banner-amber">
          <strong>
            Unstable Sample Warning: Mortality is {summary.mortality_pct}% ({summary.deaths} deaths of{' '}
            {summary.total_outcomes} outcomes). Sample size is below n = 20.
          </strong>
        </div>
      )}

      {summary.alert_level === 'normal' && (
        <div className="banner banner-green">
          <strong>
            Within Benchmark: Mortality is {summary.mortality_pct}% ({summary.deaths} deaths of{' '}
            {summary.total_outcomes} outcomes), at or below the 15% benchmark.
          </strong>
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Completed Outcomes (n)</div>
          <div className="kpi-value">{summary.total_outcomes}</div>
          <div className="kpi-sub">Confirmed outcomes only (each patient counted once)</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Recovery Rate</div>
          <div className="kpi-value" style={{ color: 'var(--green)' }}>{summary.recovery_pct}%</div>
          <div className="kpi-sub">{summary.recoveries} recovered (Benchmark: 85%)</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Mortality Rate</div>
          <div
            className="kpi-value"
            style={{ color: summary.mortality_pct > 15 ? 'var(--red)' : 'var(--navy)' }}
          >
            {summary.mortality_pct}%
          </div>
          <div className="kpi-sub">
            {summary.deaths} deaths of {summary.total_outcomes} outcomes (Benchmark: 15%)
          </div>
        </div>
      </div>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 10 }}>
          Actual vs Benchmark (Recovery + Mortality = 100%)
        </h3>
        <div style={{ width: '100%', height: 260 }}>
          <ResponsiveContainer>
            <BarChart data={chartData}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis dataKey="metric" />
              <YAxis domain={[0, 100]} unit="%" />
              <Tooltip formatter={(val) => `${val}%`} />
              <Legend />
              <Bar dataKey="Actual" fill="#0f2942" />
              <Bar dataKey="Benchmark" fill="#0d9488" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 10 }}>Confirmed Outcomes Log</h3>
        {records.length === 0 ? (
          <p className="text-muted">No confirmed outcomes yet.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Patient</th>
                  <th>Outcome</th>
                  <th>Date</th>
                  <th>Confirmed By</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {records.map((r) => (
                  <tr key={r.id}>
                    <td>{r.patient_code} · {r.patient_name}</td>
                    <td>
                      <StatusBadge type={r.outcome === 'recovered' ? 'green' : 'red'}>
                        {r.outcome.toUpperCase()}
                      </StatusBadge>
                    </td>
                    <td>{r.outcome_date}</td>
                    <td>{r.confirmed_by_name}</td>
                    <td>{r.death_cause || '-'}</td>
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
