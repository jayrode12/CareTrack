import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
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

export default function AdminDashboardPage() {
  const [data, setData] = useState(() => api.getCached('admin-dashboard'));
  const [loading, setLoading] = useState(() => !api.getCached('admin-dashboard'));
  const [error, setError] = useState('');

  useEffect(() => {
    api
      .getAdminDashboard()
      .then(setData)
      .catch((err) => {
        if (!api.getCached('admin-dashboard')) setError(err.message);
      })
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <p className="text-muted">Loading admin dashboard...</p>;
  if (error) return <p className="text-danger">{error}</p>;
  if (!data) return null;

  const { kpis, outcomesSummary, dailySeries } = data;
  const occPct = kpis.totalBeds ? Math.round((kpis.occupiedBeds / kpis.totalBeds) * 100) : 0;
  const visitPct = kpis.admittedCount
    ? Math.round((kpis.visitsDoneToday / kpis.admittedCount) * 100)
    : 0;

  const outcomeComparison = [
    {
      name: 'Recovery %',
      Actual: Number(outcomesSummary.recovery_pct || 0),
      Benchmark: 85,
    },
    {
      name: 'Mortality %',
      Actual: Number(outcomesSummary.mortality_pct || 0),
      Benchmark: 15,
    },
  ];

  return (
    <div>
      <h2 style={{ margin: '0 0 14px', color: 'var(--navy)' }}>Facility Operations Dashboard</h2>

      {outcomesSummary.alert_level === 'critical' && (
        <div className="banner banner-red">
          <strong>
            CRITICAL MORTALITY ALERT: {outcomesSummary.mortality_pct}% ({outcomesSummary.deaths} deaths of{' '}
            {outcomesSummary.total_outcomes} outcomes, n &ge; 20) exceeds the 15% benchmark.
          </strong>
          <Link to="/admin/outcomes" className="btn btn-danger btn-sm">View Outcomes</Link>
        </div>
      )}

      {outcomesSummary.alert_level === 'warning' && (
        <div className="banner banner-amber">
          <strong>
            Unstable Sample Warning: Mortality is {outcomesSummary.mortality_pct}% ({outcomesSummary.deaths} deaths of{' '}
            {outcomesSummary.total_outcomes} outcomes). Sample size n &lt; 20.
          </strong>
          <Link to="/admin/outcomes" className="btn btn-outline btn-sm">View Outcomes</Link>
        </div>
      )}

      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Bed Occupancy</div>
          <div className="kpi-value">
            {kpis.occupiedBeds}/{kpis.totalBeds}
          </div>
          <div className="progress-track">
            <div className="progress-fill" style={{ width: `${occPct}%` }} />
          </div>
          <div className="kpi-sub">{kpis.availableBeds} available · {kpis.waitlistCount} waitlisted</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Today&apos;s Readings / Visits</div>
          <div className="kpi-value">
            {kpis.readingsDoneToday} / {kpis.visitsDoneToday}
          </div>
          <div className="kpi-sub">{visitPct}% visits completed</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Eligible for Discharge</div>
          <div className="kpi-value" style={{ color: 'var(--teal)' }}>
            {kpis.eligibleForDischarge}
          </div>
          <div className="kpi-sub">3 clean days complete</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Recovered / Deceased</div>
          <div className="kpi-value">
            {outcomesSummary.recoveries} / {outcomesSummary.deaths}
          </div>
          <div className="kpi-sub">
            Mortality {outcomesSummary.mortality_pct}% ({outcomesSummary.deaths} of {outcomesSummary.total_outcomes} outcomes)
          </div>
        </div>
      </div>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 12 }}>Today&apos;s Operations</h3>
        <div className="form-grid">
          <div className="kpi-card">
            <div className="kpi-label">Pending Readings</div>
            <div className="space-between">
              <strong style={{ fontSize: '1.3rem' }}>{kpis.readingsPendingToday}</strong>
              <StatusBadge type={kpis.readingsPendingToday > 0 ? 'amber' : 'green'}>
                {kpis.readingsPendingToday > 0 ? 'Action Needed' : 'All Done'}
              </StatusBadge>
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Pending Doctor Visits</div>
            <div className="space-between">
              <strong style={{ fontSize: '1.3rem' }}>{kpis.visitsPendingToday}</strong>
              <StatusBadge type={kpis.visitsPendingToday > 0 ? 'amber' : 'green'}>
                {kpis.visitsPendingToday > 0 ? 'Awaiting Doctor' : 'Clear'}
              </StatusBadge>
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Discharges Awaiting Confirmation</div>
            <div className="space-between">
              <strong style={{ fontSize: '1.3rem' }}>{kpis.eligibleForDischarge}</strong>
              <Link to="/admin/discharges" className="btn btn-outline btn-sm">Review</Link>
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Deaths Awaiting Confirmation</div>
            <div className="space-between">
              <strong style={{ fontSize: '1.3rem', color: kpis.pendingDeathsCount > 0 ? 'var(--red)' : 'inherit' }}>
                {kpis.pendingDeathsCount}
              </strong>
              <Link to="/admin/deaths" className="btn btn-outline btn-sm">Review</Link>
            </div>
          </div>
          <div className="kpi-card">
            <div className="kpi-label">Fever Alerts Today (&ge; 38.0°C)</div>
            <div className="space-between">
              <strong style={{ fontSize: '1.3rem', color: kpis.feverAlertsCount > 0 ? 'var(--red)' : 'inherit' }}>
                {kpis.feverAlertsCount}
              </strong>
              <StatusBadge type={kpis.feverAlertsCount > 0 ? 'red' : 'green'}>
                {kpis.feverAlertsCount > 0 ? 'Active Fever' : 'None'}
              </StatusBadge>
            </div>
          </div>
        </div>
      </div>

      <div className="two-col">
        <div className="card">
          <h3 className="card-title" style={{ marginBottom: 10 }}>Admissions &amp; Discharges (Last 7 Days)</h3>
          <div style={{ width: '100%', height: 240 }}>
            <ResponsiveContainer>
              <BarChart data={dailySeries}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="date" tickFormatter={(v) => v.slice(5)} />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Legend />
                <Bar dataKey="admissions" name="Admissions" fill="#0f2942" />
                <Bar dataKey="discharges" name="Discharges" fill="#0d9488" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="card">
          <h3 className="card-title" style={{ marginBottom: 10 }}>Recovery vs Mortality (Actual vs Benchmark)</h3>
          <div style={{ width: '100%', height: 240 }}>
            <ResponsiveContainer>
              <BarChart data={outcomeComparison}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" />
                <YAxis domain={[0, 100]} unit="%" />
                <Tooltip formatter={(v) => `${v}%`} />
                <Legend />
                <Bar dataKey="Actual" fill="#0f2942" />
                <Bar dataKey="Benchmark" fill="#94a3b8" />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>
    </div>
  );
}
