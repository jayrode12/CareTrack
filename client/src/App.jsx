import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext.jsx';
import { ToastProvider } from './context/ToastContext.jsx';
import Layout from './components/Layout.jsx';
import LoginPage from './pages/LoginPage.jsx';
import NurseDashboard from './pages/NurseDashboard.jsx';
import AddPatientPage from './pages/AddPatientPage.jsx';
import PatientDetailPage from './pages/PatientDetailPage.jsx';
import DoctorRoundsPage from './pages/DoctorRoundsPage.jsx';
import DoctorEligiblePage from './pages/DoctorEligiblePage.jsx';
import DoctorReviewPage from './pages/DoctorReviewPage.jsx';
import AdminDashboardPage from './pages/AdminDashboardPage.jsx';
import DischargeManagementPage from './pages/DischargeManagementPage.jsx';
import DeathConfirmationsPage from './pages/DeathConfirmationsPage.jsx';
import BedOccupancyPage from './pages/BedOccupancyPage.jsx';
import OutcomesPage from './pages/OutcomesPage.jsx';
import CorrectionsAndAuditPage from './pages/CorrectionsAndAuditPage.jsx';
import NotificationsPage from './pages/NotificationsPage.jsx';

function homeRouteForRole(role) {
  if (role === 'nurse') return '/nurse';
  if (role === 'doctor') return '/doctor';
  if (role === 'admin') return '/admin';
  return '/login';
}

function RequireRole({ allowed, children }) {
  const { session, role, loading } = useAuth();
  if (loading) return <div style={{ padding: 24 }}>Loading session...</div>;
  if (!session) return <Navigate to="/login" replace />;
  if (!allowed.includes(role)) {
    return (
      <div className="card" style={{ margin: 24 }}>
        <h3 className="card-title">Access Denied</h3>
        <p className="text-muted">
          Your role ({role}) does not have permission to access this screen.
        </p>
      </div>
    );
  }
  return children;
}

function AppRoutes() {
  const { session, role, loading, configError } = useAuth();

  if (configError) {
    return (
      <div className="card" style={{ margin: 24, maxWidth: 640 }}>
        <h3 className="card-title">Frontend Configuration Missing</h3>
        <p className="text-danger">{configError}</p>
        <p className="text-muted">
          Add <code>VITE_SUPABASE_URL</code> and <code>VITE_SUPABASE_ANON_KEY</code> in Vercel
          Project Settings &rarr; Environment Variables, then trigger a fresh Redeploy.
        </p>
      </div>
    );
  }

  if (loading) {
    return <div style={{ padding: 24 }}>Loading CareTrack...</div>;
  }

  return (
    <Routes>
      <Route
        path="/login"
        element={session && role ? <Navigate to={homeRouteForRole(role)} replace /> : <LoginPage />}
      />

      <Route
        element={
          session && role ? <Layout /> : <Navigate to="/login" replace />
        }
      >
        <Route
          path="/nurse"
          element={
            <RequireRole allowed={['nurse']}>
              <NurseDashboard />
            </RequireRole>
          }
        />
        <Route
          path="/nurse/admit"
          element={
            <RequireRole allowed={['nurse']}>
              <AddPatientPage />
            </RequireRole>
          }
        />

        <Route
          path="/doctor"
          element={
            <RequireRole allowed={['doctor']}>
              <DoctorRoundsPage />
            </RequireRole>
          }
        />
        <Route
          path="/doctor/eligible"
          element={
            <RequireRole allowed={['doctor']}>
              <DoctorEligiblePage />
            </RequireRole>
          }
        />
        <Route
          path="/doctor/review/:id"
          element={
            <RequireRole allowed={['doctor']}>
              <DoctorReviewPage />
            </RequireRole>
          }
        />

        <Route
          path="/admin"
          element={
            <RequireRole allowed={['admin']}>
              <AdminDashboardPage />
            </RequireRole>
          }
        />
        <Route
          path="/admin/discharges"
          element={
            <RequireRole allowed={['admin']}>
              <DischargeManagementPage />
            </RequireRole>
          }
        />
        <Route
          path="/admin/deaths"
          element={
            <RequireRole allowed={['admin']}>
              <DeathConfirmationsPage />
            </RequireRole>
          }
        />
        <Route
          path="/admin/outcomes"
          element={
            <RequireRole allowed={['admin']}>
              <OutcomesPage />
            </RequireRole>
          }
        />
        <Route
          path="/admin/corrections"
          element={
            <RequireRole allowed={['admin']}>
              <CorrectionsAndAuditPage />
            </RequireRole>
          }
        />
        <Route
          path="/admin/admit"
          element={
            <RequireRole allowed={['admin']}>
              <AddPatientPage />
            </RequireRole>
          }
        />

        <Route
          path="/patients/:id"
          element={
            <RequireRole allowed={['nurse', 'doctor', 'admin']}>
              <PatientDetailPage />
            </RequireRole>
          }
        />
        <Route
          path="/beds"
          element={
            <RequireRole allowed={['nurse', 'doctor', 'admin']}>
              <BedOccupancyPage />
            </RequireRole>
          }
        />
        <Route
          path="/notifications"
          element={
            <RequireRole allowed={['nurse', 'doctor', 'admin']}>
              <NotificationsPage />
            </RequireRole>
          }
        />

        <Route path="*" element={<Navigate to={homeRouteForRole(role)} replace />} />
      </Route>
    </Routes>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <AppRoutes />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
