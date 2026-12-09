import React, { useEffect, useState } from 'react';
import { NavLink, Outlet } from 'react-router-dom';
import {
  Activity,
  BedDouble,
  Bell,
  CheckCircle2,
  ClipboardList,
  FileCheck2,
  HeartPulse,
  History,
  LogOut,
  Menu,
  ShieldAlert,
  Stethoscope,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../lib/api.js';

const NAV_BY_ROLE = {
  nurse: [
    { to: '/nurse', label: 'Worklist', icon: ClipboardList },
    { to: '/nurse/admit', label: 'Add Patient', icon: UserPlus },
    { to: '/beds', label: 'Bed Occupancy', icon: BedDouble },
    { to: '/notifications', label: 'Notifications', icon: Bell },
  ],
  doctor: [
    { to: '/doctor', label: 'Rounds Queue', icon: Stethoscope },
    { to: '/doctor/eligible', label: 'Discharge Eligible', icon: CheckCircle2 },
    { to: '/beds', label: 'Bed Occupancy', icon: BedDouble },
    { to: '/notifications', label: 'Notifications', icon: Bell },
  ],
  admin: [
    { to: '/admin', label: 'Dashboard', icon: Activity },
    { to: '/admin/discharges', label: 'Discharges', icon: CheckCircle2 },
    { to: '/admin/deaths', label: 'Death Queue', icon: ShieldAlert },
    { to: '/beds', label: 'Bed Occupancy', icon: BedDouble },
    { to: '/admin/outcomes', label: 'Outcomes & Mortality', icon: HeartPulse },
    { to: '/admin/corrections', label: 'Corrections & Audit', icon: FileCheck2 },
    { to: '/admin/admit', label: 'Add Patient', icon: UserPlus },
    { to: '/notifications', label: 'Notifications', icon: Bell },
  ],
};

export default function Layout() {
  const { profile, role, facilityTime, signOut } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [unreadCount, setUnreadCount] = useState(
    () => api.getCached('notifications')?.unreadCount || 0
  );

  useEffect(() => {
    let active = true;
    async function loadNotifs() {
      try {
        const res = await api.getNotifications();
        if (active) setUnreadCount(res.unreadCount || 0);
      } catch {
        // ignore transient polling failure
      }
    }
    loadNotifs();
    const timer = setInterval(loadNotifs, 20000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  const navItems = NAV_BY_ROLE[role] || [];

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarOpen ? 'open' : ''}`}>
        <div className="sidebar-brand">
          <HeartPulse size={22} />
          <span>CareTrack</span>
        </div>
        <nav className="sidebar-nav">
          {navItems.map((item) => {
            const Icon = item.icon;
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.to === '/nurse' || item.to === '/doctor' || item.to === '/admin'}
                className={({ isActive }) => `nav-link ${isActive ? 'active' : ''}`}
                onClick={() => setSidebarOpen(false)}
              >
                <Icon size={17} />
                <span>{item.label}</span>
              </NavLink>
            );
          })}
        </nav>
        <div className="sidebar-footer">
          <div>{profile?.full_name}</div>
          <div style={{ textTransform: 'uppercase', marginTop: 2, opacity: 0.8 }}>
            Role: {role}
          </div>
          {facilityTime && (
            <div style={{ marginTop: 4, opacity: 0.75 }}>
              Facility Date: {facilityTime.today}
            </div>
          )}
        </div>
      </aside>

      <div className="main-area">
        <header className="topbar">
          <div className="topbar-left">
            <button
              type="button"
              className="mobile-menu-btn"
              aria-label="Toggle Menu"
              onClick={() => setSidebarOpen((v) => !v)}
            >
              <Menu size={18} />
            </button>
            <strong style={{ color: 'var(--navy)' }}>
              Quarantine &amp; Treatment Facility Manager
            </strong>
          </div>

          <div className="topbar-right">
            <span className="badge badge-blue" style={{ textTransform: 'uppercase' }}>
              {profile?.full_name} · {role}
            </span>
            <NavLink to="/notifications" className="bell-btn" aria-label="Notifications">
              <Bell size={18} />
              {unreadCount > 0 && <span className="bell-count">{unreadCount}</span>}
            </NavLink>
            <button type="button" className="btn btn-outline btn-sm" onClick={signOut}>
              <LogOut size={15} />
              Logout
            </button>
          </div>
        </header>

        <main className="page-content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
