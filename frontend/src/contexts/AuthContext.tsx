import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  clearStoredSession,
  getStoredToken,
  getStoredUserJson,
  setStoredSession,
  setUnauthorizedHandler,
} from '../api/client';
import { authService } from '../api/services/auth';
import type { SafeUserRecord } from '../types/api';

interface AuthContextValue {
  user: SafeUserRecord | null;
  token: string | null;
  isAuthenticated: boolean;
  isBootstrapping: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (email: string, displayName: string, password: string) => Promise<void>;
  logout: () => void;
  refreshUser: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [token, setToken] = useState<string | null>(() => getStoredToken());
  const [user, setUser] = useState<SafeUserRecord | null>(() => {
    const raw = getStoredUserJson();
    if (!raw) return null;
    try {
      return JSON.parse(raw) as SafeUserRecord;
    } catch {
      return null;
    }
  });
  const [isBootstrapping, setIsBootstrapping] = useState<boolean>(() => Boolean(getStoredToken()));

  const logout = useCallback(() => {
    clearStoredSession();
    setToken(null);
    setUser(null);
  }, []);

  const refreshUser = useCallback(async () => {
    const stored = getStoredToken();
    if (!stored) {
      setIsBootstrapping(false);
      return;
    }
    try {
      const me = await authService.getMe();
      setStoredSession(stored, JSON.stringify(me));
      setUser(me);
      setToken(stored);
    } catch {
      logout();
    } finally {
      setIsBootstrapping(false);
    }
  }, [logout]);

  useEffect(() => {
    setUnauthorizedHandler(logout);
    return () => setUnauthorizedHandler(null);
  }, [logout]);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  const login = useCallback(async (email: string, password: string) => {
    const data = await authService.login({ email, password });
    setStoredSession(data.token, JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
  }, []);

  const register = useCallback(async (email: string, displayName: string, password: string) => {
    const data = await authService.register({ email, displayName, password });
    setStoredSession(data.token, JSON.stringify(data.user));
    setToken(data.token);
    setUser(data.user);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated: Boolean(token && user),
        isBootstrapping,
        login,
        register,
        logout,
        refreshUser,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
