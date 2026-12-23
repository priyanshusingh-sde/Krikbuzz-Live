import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { loginUser, signupUser } from '../lib/api.js';

const STORAGE_KEY = 'krikbuzz:auth';
const AuthContext = createContext(null);

function readStoredAuth() {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage?.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function writeStoredAuth(value) {
  try {
    if (typeof window === 'undefined') return;
    if (!value) {
      window.localStorage?.removeItem(STORAGE_KEY);
    } else {
      window.localStorage?.setItem(STORAGE_KEY, JSON.stringify(value));
    }
  } catch {
    // Ignore storage errors
  }
}

export function AuthProvider({ children }) {
  const [auth, setAuth] = useState(readStoredAuth);

  const login = useCallback(async (credentials) => {
    const data = await loginUser(credentials);
    setAuth(data);
    writeStoredAuth(data);
    return data;
  }, []);

  const signup = useCallback(async (payload) => {
    const data = await signupUser(payload);
    setAuth(data);
    writeStoredAuth(data);
    return data;
  }, []);

  const logout = useCallback(() => {
    setAuth(null);
    writeStoredAuth(null);
  }, []);

  // Automatically clear stale tokens (e.g. after a dev in-memory DB restart)
  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const handleExpired = () => {
      setAuth(null);
      writeStoredAuth(null);
    };
    window.addEventListener('krikbuzz:auth-expired', handleExpired);
    return () => window.removeEventListener('krikbuzz:auth-expired', handleExpired);
  }, []);

  const value = useMemo(
    () => ({
      auth,
      user: auth?.user ?? null,
      token: auth?.token ?? null,
      isAuthenticated: Boolean(auth?.token),
      login,
      signup,
      logout,
    }),
    [auth, login, logout, signup]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

// eslint-disable-next-line react-refresh/only-export-components
export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
