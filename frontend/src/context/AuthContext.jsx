import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import client from '../api/client';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const beforeLogoutRef = useRef(new Set());

  const refreshUser = useCallback(async () => {
    try {
      const { data } = await client.get('/auth/me', { skipAuthRedirect: true });
      setUser(data.user || null);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshUser();
  }, [refreshUser]);

  const registerBeforeLogout = useCallback((fn) => {
    beforeLogoutRef.current.add(fn);
    return () => {
      beforeLogoutRef.current.delete(fn);
    };
  }, []);

  const logout = useCallback(async () => {
    for (const fn of beforeLogoutRef.current) {
      try {
        await fn();
      } catch {
        // 로그아웃 직전 훅(진도 저장 등) 실패가 로그아웃을 막지 않게 무시
      }
    }
    try {
      await client.post('/auth/logout', {}, { skipAuthRedirect: true });
    } finally {
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, setUser, loading, refreshUser, logout, registerBeforeLogout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth는 AuthProvider 내부에서 사용해야 합니다.');
  return ctx;
}