
import React, { createContext, useContext, useState, useEffect } from 'react';
import { checkAuthStatus, loginUser, logoutUser } from '../services/api';

interface User {
  id: string;
  username: string;
  isGuest?: boolean;
}

interface AuthContextType {
  user: User | null;
  isLoading: boolean;
  login: (u: string, p: string) => Promise<void>;
  loginAsGuest: () => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const AUTH_CHECK_RETRIES = 5;
const AUTH_RETRY_DELAY_MS = 400;

const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Check session on mount. Retry transient failures (e.g. the API server still
  // starting up) instead of mistaking them for a logged-out session.
  useEffect(() => {
    let cancelled = false;

    const initAuth = async () => {
      for (let attempt = 0; attempt < AUTH_CHECK_RETRIES; attempt++) {
        try {
          const userData = await checkAuthStatus();
          if (!cancelled) setUser(userData);
          break;
        } catch (error: any) {
          if (error?.message === 'UNAUTHORIZED') {
            if (!cancelled) setUser(null);
            break;
          }
          if (attempt === AUTH_CHECK_RETRIES - 1) {
            if (!cancelled) setUser(null);
          } else {
            await wait(AUTH_RETRY_DELAY_MS * (attempt + 1));
          }
        }
      }
      if (!cancelled) setIsLoading(false);
    };

    initAuth();
    return () => {
      cancelled = true;
    };
  }, []);

  const login = async (username: string, password: string) => {
    const response = await loginUser(username, password);
    if (response.success && response.user) {
        setUser(response.user);
    }
  };

  const loginAsGuest = () => {
      setUser({ id: 'guest', username: 'Guest', isGuest: true });
  };

  const logout = async () => {
    try {
        if (!user?.isGuest) {
            await logoutUser();
        }
    } finally {
        setUser(null);
    }
  };

  return (
    <AuthContext.Provider value={{ user, isLoading, login, loginAsGuest, logout }}>
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within an AuthProvider');
  return context;
};
