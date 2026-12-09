import React, { useState } from 'react';
import { Eye, EyeOff, HeartPulse } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { useToast } from '../context/ToastContext.jsx';

const DEMO_ACCOUNTS = [
  { role: 'Nurse', email: 'nurse@caretrack.local', password: 'CareTrack@2026' },
  { role: 'Doctor', email: 'doctor@caretrack.local', password: 'CareTrack@2026' },
  { role: 'Admin', email: 'admin@caretrack.local', password: 'CareTrack@2026' },
];

export default function LoginPage() {
  const { signIn, resetPassword } = useAuth();
  const { showToast } = useToast();

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [forgotMode, setForgotMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      if (forgotMode) {
        await resetPassword(email);
        showToast('Password reset link sent if account exists.', 'success');
        setForgotMode(false);
      } else {
        await signIn(email, password);
        showToast('Signed in successfully.', 'success');
      }
    } catch (err) {
      setError(err.message || 'Authentication failed');
    } finally {
      setSubmitting(false);
    }
  }

  async function loginDemo(acc) {
    setEmail(acc.email);
    setPassword(acc.password);
    setError('');
    setSubmitting(true);
    try {
      await signIn(acc.email, acc.password);
      showToast(`Signed in as ${acc.role}`, 'success');
    } catch (err) {
      setError(err.message || 'Demo login failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="login-page">
      <div className="login-card">
        <div className="flex-row" style={{ marginBottom: 16 }}>
          <HeartPulse size={28} color="var(--teal)" />
          <div>
            <h1 style={{ margin: 0, fontSize: '1.35rem', color: 'var(--navy)' }}>CareTrack</h1>
            <div className="text-muted">Virus Quarantine &amp; Treatment Facility</div>
          </div>
        </div>

        <form onSubmit={handleSubmit}>
          <div className="form-field">
            <label htmlFor="email">Email</label>
            <input
              id="email"
              type="email"
              className="input"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              placeholder="name@caretrack.local"
            />
          </div>

          {!forgotMode && (
            <div className="form-field">
              <label htmlFor="password">Password</label>
              <div style={{ position: 'relative' }}>
                <input
                  id="password"
                  type={showPassword ? 'text' : 'password'}
                  className="input"
                  style={{ paddingRight: 38 }}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                />
                <button
                  type="button"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                  style={{
                    position: 'absolute',
                    right: 8,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    background: 'none',
                    border: 'none',
                    cursor: 'pointer',
                    color: 'var(--text-muted)',
                  }}
                >
                  {showPassword ? <EyeOff size={17} /> : <Eye size={17} />}
                </button>
              </div>
            </div>
          )}

          {error && <p className="text-danger">{error}</p>}

          <button type="submit" className="btn btn-teal" style={{ width: '100%' }} disabled={submitting}>
            {submitting
              ? 'Please wait...'
              : forgotMode
              ? 'Send Reset Link'
              : 'Sign In'}
          </button>
        </form>

        <div style={{ marginTop: 10, textAlign: 'right' }}>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => {
              setForgotMode((v) => !v);
              setError('');
            }}
          >
            {forgotMode ? 'Back to Login' : 'Forgot password?'}
          </button>
        </div>

        <div className="demo-box">
          <strong style={{ fontSize: '0.86rem', color: 'var(--navy)' }}>
            Demo Accounts (Password: CareTrack@2026)
          </strong>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 8 }}>
            {DEMO_ACCOUNTS.map((acc) => (
              <div key={acc.role} className="space-between">
                <span style={{ fontSize: '0.82rem' }}>
                  <strong>{acc.role}:</strong> {acc.email}
                </span>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={submitting}
                  onClick={() => loginDemo(acc)}
                >
                  Login
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
