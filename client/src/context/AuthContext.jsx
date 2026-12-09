import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { supabase, supabaseConfigError } from '../lib/supabase.js';
import { api, setApiToken } from '../lib/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null);
  const [profile, setProfile] = useState(null);
  const [facilityTime, setFacilityTime] = useState(null);
  const [loading, setLoading] = useState(true);
  const syncedUserIdRef = useRef(null);

  async function syncProfile(activeSession, force = false) {
    if (!activeSession) {
      setApiToken('');
      syncedUserIdRef.current = null;
      setProfile(null);
      setLoading(false);
      return;
    }

    setApiToken(activeSession.access_token);
    if (!force && syncedUserIdRef.current === activeSession.user?.id && profile) {
      setLoading(false);
      return;
    }

    try {
      const me = await api.getMe();
      syncedUserIdRef.current = activeSession.user?.id || me.profile?.id || null;
      setProfile(me.profile);
      setFacilityTime(me.facilityTime);
    } catch {
      syncedUserIdRef.current = null;
      setProfile(null);
    } finally {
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
      syncProfile(nextSession, event === 'SIGNED_IN');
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
    setApiToken('');
    syncedUserIdRef.current = null;
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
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
