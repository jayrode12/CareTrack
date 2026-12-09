import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';
import { StatusBadge } from '../components/StatusBadge.jsx';

export default function BedOccupancyPage() {
  const { role } = useAuth();
  const { showToast } = useToast();
  const [data, setData] = useState(() => api.getCached('beds'));
  const [loading, setLoading] = useState(() => !api.getCached('beds'));
  const [error, setError] = useState('');

  const [moveTarget, setMoveTarget] = useState(null);
  const [targetBedId, setTargetBedId] = useState('');
  const [moving, setMoving] = useState(false);

  async function loadBeds(showSpinner = true) {
    if (showSpinner) setLoading(true);
    setError('');
    try {
      const res = await api.getBeds();
      setData(res);
    } catch (err) {
      setError(err.message);
    } finally {
      if (showSpinner) setLoading(false);
    }
  }

  useEffect(() => {
    loadBeds(!api.getCached('beds'));
  }, []);

  if (loading) return <p className="text-muted">Loading 74-bed occupancy grid...</p>;
  if (error) return <p className="text-danger">{error}</p>;

  const beds = data?.beds || [];
  const waitlist = data?.waitlist || [];
  const availableBeds = beds.filter((b) => b.status === 'available');
  const occupiedCount = beds.filter((b) => b.status === 'occupied').length;

  async function handleMove(e) {
    e.preventDefault();
    if (!moveTarget || !targetBedId) return;
    setMoving(true);
    try {
      await api.moveBed(moveTarget.patient.id, targetBedId);
      const movedPatient = { ...moveTarget.patient, bed_id: targetBedId };
      setData((prev) => {
        const next = prev
          ? {
              ...prev,
              beds: prev.beds.map((b) => {
                if (b.id === moveTarget.id) return { ...b, status: 'available', patient: null };
                if (b.id === targetBedId) return { ...b, status: 'occupied', patient: movedPatient };
                return b;
              }),
            }
          : prev;
        if (next) api.setCached('beds', next);
        return next;
      });
      showToast(`Moved ${moveTarget.patient.patient_code} to new bed.`, 'success');
      setMoveTarget(null);
      setTargetBedId('');
    } catch (err) {
      showToast(err.message, 'error');
    } finally {
      setMoving(false);
    }
  }

  return (
    <div>
      <div className="space-between" style={{ marginBottom: 14 }}>
        <h2 style={{ margin: 0, color: 'var(--navy)' }}>
          Bed Occupancy ({occupiedCount}/{beds.length} Occupied)
        </h2>
        <StatusBadge type={availableBeds.length === 0 ? 'red' : 'green'}>
          {availableBeds.length} Available
        </StatusBadge>
      </div>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 10 }}>
          Waitlist Queue ({waitlist.length})
        </h3>
        {waitlist.length === 0 ? (
          <p className="text-muted">No patients currently on the waitlist.</p>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Patient</th>
                  <th>Priority</th>
                  <th>Admitted Date</th>
                  <th>Symptoms</th>
                </tr>
              </thead>
              <tbody>
                {waitlist.map((w) => (
                  <tr key={w.id}>
                    <td><strong>{w.patient_code}</strong></td>
                    <td>{w.name} ({w.age}y {w.gender})</td>
                    <td>
                      {w.waitlist_priority ? (
                        <StatusBadge type="red">Fever / Urgent</StatusBadge>
                      ) : (
                        <StatusBadge type="blue">Standard FIFO</StatusBadge>
                      )}
                    </td>
                    <td>{w.admission_date}</td>
                    <td>{w.symptoms}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <div className="card">
        <h3 className="card-title" style={{ marginBottom: 12 }}>Rooms &amp; Beds Grid</h3>
        <div className="bed-grid">
          {beds.map((b) => (
            <div key={b.id} className={`bed-tile ${b.status}`}>
              <div className="space-between" style={{ marginBottom: 6 }}>
                <strong>{b.room} · Bed {b.bed_number}</strong>
                <StatusBadge type={b.status === 'occupied' ? 'blue' : 'green'}>
                  {b.status === 'occupied' ? 'Occupied' : 'Free'}
                </StatusBadge>
              </div>
              {b.patient ? (
                <div>
                  <Link to={`/patients/${b.patient.id}`} style={{ fontWeight: 600, fontSize: '0.88rem' }}>
                    {b.patient.patient_code} · {b.patient.name}
                  </Link>
                  <div className="text-muted" style={{ fontSize: '0.78rem' }}>
                    {b.patient.age}y {b.patient.gender}
                  </div>
                  {role === 'admin' && availableBeds.length > 0 && (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      style={{ marginTop: 6 }}
                      onClick={() => {
                        setMoveTarget(b);
                        setTargetBedId(availableBeds[0]?.id || '');
                      }}
                    >
                      Move Bed
                    </button>
                  )}
                </div>
              ) : (
                <div className="text-muted" style={{ fontSize: '0.82rem' }}>Ready for admission</div>
              )}
            </div>
          ))}
        </div>
      </div>

      {moveTarget && (
        <div className="modal-backdrop" role="dialog" aria-modal="true">
          <div className="modal-card">
            <h3 className="card-title">
              Move {moveTarget.patient.patient_code} ({moveTarget.patient.name})
            </h3>
            <p className="text-muted">
              Current: {moveTarget.room} / Bed {moveTarget.bed_number}
            </p>
            <form onSubmit={handleMove}>
              <div className="form-field">
                <label htmlFor="target-bed">Select Available Bed</label>
                <select
                  id="target-bed"
                  className="select"
                  value={targetBedId}
                  onChange={(e) => setTargetBedId(e.target.value)}
                >
                  {availableBeds.map((ab) => (
                    <option key={ab.id} value={ab.id}>
                      {ab.room} / Bed {ab.bed_number}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex-row" style={{ justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-outline" onClick={() => setMoveTarget(null)}>
                  Cancel
                </button>
                <button type="submit" className="btn btn-teal" disabled={moving}>
                  {moving ? 'Moving...' : 'Confirm Move'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
