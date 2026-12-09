import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { supabase, supabaseConfigError } from '../lib/supabase.js';
import { api, setApiToken } from '../lib/api.js';
import { clearAllCache } from '../lib/cache.js';

const AuthContext = createContext(null);

function readCachedMe(uid) {
  if (!uid) return null;
  try {
    const raw = sessionStorage.getItem(`caretrack_me_${uid}`);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeCachedMe(uid, payload) {
  if (!uid) return;
  try {
    sessionStorage.setItem(`caretrack_me_${uid}`, JSON.stringify(payload));
  } catch {
    // ignore storage errors
  }
}

function clearCachedMe(uid) {
  try {
    if (uid) sessionStorage.removeItem(`caretrack_me_${uid}`);
  } catch {
    // ignore
  }
}

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [facilityTime, setFacilityTime] = useState(null);
  const [loading, setLoading] = useState(true);
  const syncedUserIdRef = useRef(null);
  const inFlightRef = useRef(false);

  async function syncProfile(activeSession, force = false) {
    if (!activeSession) {
      clearCachedMe(syncedUserIdRef.current);
      clearAllCache();
      setApiToken('');
      syncedUserIdRef.current = null;
      setProfile(null);
      setFacilityTime(null);
      setLoading(false);
      return;
    }

    const uid = activeSession.user?.id || null;
    if (syncedUserIdRef.current && uid && syncedUserIdRef.current !== uid) {
      clearAllCache();
    }
    setApiToken(activeSession.access_token);

    // Hydrate immediately from sessionStorage on refresh so role & footer never blink/disappear
    const cached = readCachedMe(uid);
    if (cached?.profile) {
      syncedUserIdRef.current = uid;
      setProfile(cached.profile);
      setFacilityTime(cached.facilityTime || null);
      setLoading(false);
      if (!force) return;
    }

    if (!force && syncedUserIdRef.current && syncedUserIdRef.current === uid) {
      setLoading(false);
      return;
    }
    if (inFlightRef.current) return;

    inFlightRef.current = true;
    try {
      const me = await api.getMe();
      const resolvedUid = uid || me.profile?.id || null;
      syncedUserIdRef.current = resolvedUid;
      setProfile(me.profile);
      setFacilityTime(me.facilityTime);
      writeCachedMe(resolvedUid, { profile: me.profile, facilityTime: me.facilityTime });
    } catch {
      if (!syncedUserIdRef.current) {
        setProfile(null);
      }
    } finally {
      inFlightRef.current = false;
      setLoading(false);
    }
  }

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return undefined;
    }

    const { data: listener } = supabase.auth.onAuthStateChange((event, nextSession) => {
      setSession(nextSession);
      if (event === 'TOKEN_REFRESHED' && nextSession) {
        setApiToken(nextSession.access_token);
        return;
      }
      syncProfile(nextSession, false);
    });

    return () => listener.subscription.unsubscribe();
  }, []);

  async function signIn(email, password) {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    setSession(data.session);
    await syncProfile(data.session, true);
  }

  async function signOut() {
    clearCachedMe(syncedUserIdRef.current);
    clearAllCache();
    setApiToken('');
    syncedUserIdRef.current = null;
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    setFacilityTime(null);
  }

  async function resetPassword(email) {
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/login`,
    });
    if (error) throw error;
  }

  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        role: profile?.role || null,
        facilityTime,
        loading,
        configError: supabaseConfigError,
        signIn,
        signOut,
        resetPassword,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
