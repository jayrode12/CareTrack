import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { z } from 'zod';
import { api } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

const schema = z.object({
  name: z.string().trim().min(2, 'Name must be at least 2 characters'),
  age: z.coerce.number().int().min(0).max(130),
  gender: z.enum(['Male', 'Female', 'Other']),
  contact: z.string().trim().min(5, 'Contact number is required'),
  emergency_contact: z.string().trim().min(5, 'Emergency contact is required'),
  address: z.string().trim().min(3, 'Address is required'),
  symptoms: z.string().trim().min(2, 'Initial symptoms are required'),
  admission_date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  waitlist_priority: z.boolean().optional(),
});

export default function AddPatientPage() {
  const { facilityTime, role } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();

  const today = facilityTime?.today || new Date().toISOString().slice(0, 10);

  const [form, setForm] = useState({
    name: '',
    age: '',
    gender: 'Male',
    contact: '',
    emergency_contact: '',
    address: '',
    symptoms: '',
    admission_date: today,
    waitlist_priority: false,
  });
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  function updateField(key, val) {
    setForm((prev) => ({ ...prev, [key]: val }));
  }

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    const parsed = schema.safeParse(form);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || 'Please check form fields');
      return;
    }
    if (parsed.data.admission_date > today) {
      setError('Admission date cannot be in the future.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await api.admitPatient(parsed.data);
      if (res.was_waitlisted) {
        showToast(
          `Facility is at full capacity (74/74). ${res.patient.patient_code} added to waitlist.`,
          'info'
        );
      } else {
        showToast(
          `${res.patient.patient_code} admitted to ${res.bed.room} / Bed ${res.bed.bed_number}.`,
          'success'
        );
      }
      navigate(role === 'admin' ? '/beds' : '/nurse');
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="card" style={{ maxWidth: 760 }}>
      <h2 className="card-title" style={{ marginBottom: 16 }}>
        Register &amp; Admit Patient
      </h2>

      <form onSubmit={handleSubmit}>
        <div className="form-grid">
          <div className="form-field">
            <label htmlFor="p-name">Full Name</label>
            <input
              id="p-name"
              className="input"
              value={form.name}
              onChange={(e) => updateField('name', e.target.value)}
              required
            />
          </div>
          <div className="form-field">
            <label htmlFor="p-age">Age</label>
            <input
              id="p-age"
              type="number"
              min="0"
              max="130"
              className="input"
              value={form.age}
              onChange={(e) => updateField('age', e.target.value)}
              required
            />
          </div>
          <div className="form-field">
            <label htmlFor="p-gender">Gender</label>
            <select
              id="p-gender"
              className="select"
              value={form.gender}
              onChange={(e) => updateField('gender', e.target.value)}
            >
              <option value="Male">Male</option>
              <option value="Female">Female</option>
              <option value="Other">Other</option>
            </select>
          </div>
          <div className="form-field">
            <label htmlFor="p-date">Admission Date</label>
            <input
              id="p-date"
              type="date"
              max={today}
              className="input"
              value={form.admission_date}
              onChange={(e) => updateField('admission_date', e.target.value)}
              required
            />
          </div>
          <div className="form-field">
            <label htmlFor="p-contact">Contact Number</label>
            <input
              id="p-contact"
              className="input"
              value={form.contact}
              onChange={(e) => updateField('contact', e.target.value)}
              required
            />
          </div>
          <div className="form-field">
            <label htmlFor="p-emg">Emergency Contact</label>
            <input
              id="p-emg"
              className="input"
              value={form.emergency_contact}
              onChange={(e) => updateField('emergency_contact', e.target.value)}
              required
            />
          </div>
        </div>

        <div className="form-field">
          <label htmlFor="p-address">Address</label>
          <input
            id="p-address"
            className="input"
            value={form.address}
            onChange={(e) => updateField('address', e.target.value)}
            required
          />
        </div>

        <div className="form-field">
          <label htmlFor="p-symptoms">Initial Symptoms</label>
          <textarea
            id="p-symptoms"
            rows="3"
            className="textarea"
            value={form.symptoms}
            onChange={(e) => updateField('symptoms', e.target.value)}
            required
          />
        </div>

        <label className="flex-row" style={{ marginBottom: 14, fontSize: '0.9rem' }}>
          <input
            type="checkbox"
            checked={form.waitlist_priority}
            onChange={(e) => updateField('waitlist_priority', e.target.checked)}
          />
          High fever / urgent priority (if placed on waitlist)
        </label>

        {error && <p className="text-danger">{error}</p>}

        <div className="flex-row">
          <button type="submit" className="btn btn-teal" disabled={submitting}>
            {submitting ? 'Submitting...' : 'Admit Patient'}
          </button>
          <button type="button" className="btn btn-outline" onClick={() => navigate(-1)}>
            Cancel
          </button>
        </div>
      </form>
    </div>
  );
}
