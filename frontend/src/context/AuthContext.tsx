import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useMemo,
  useCallback,
  ReactNode,
} from 'react';
import { AxiosError } from 'axios';
import apiClient, {
  setAuthSession,
  clearAuthSession,
  getStoredAccessToken,
  getStoredUser,
  hasActiveCookieSession,
  refreshAccessToken,
  subscribeToAuthSession,
} from '../api/client';
import { User, Employee, AuthResponse, RoleType } from '../types';

export interface AuthContextType {
  user: User | null;
  employee: Employee | null;
  roles: RoleType[];
  isAuthenticated: boolean;
  isLoading: boolean;
  hasAccessToken: boolean;
  isAdmin: boolean;
  isHR: boolean;
  isManager: boolean;
  isEmployee: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  suppressRedirectFrom?: boolean;
  clearSuppressRedirectFrom?: () => void;
  refreshProfile: () => Promise<void>;
  hasRole: (role: RoleType | string) => boolean;
  hasAnyRole: (roles: (RoleType | string)[]) => boolean;
  hasAllRoles: (roles: (RoleType | string)[]) => boolean;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<User | null>(() => getStoredUser());
  const [hasAccessToken, setHasAccessToken] = useState<boolean>(() => Boolean(getStoredAccessToken()));
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [isLoading, setIsLoading] = useState<boolean>(true);
  const [suppressRedirectFrom, setSuppressRedirectFrom] = useState<boolean>(false);

  useEffect(() => {
    return subscribeToAuthSession(() => {
      setHasAccessToken(Boolean(getStoredAccessToken()));
      setUser(getStoredUser());
      if (!hasActiveCookieSession()) {
        setEmployee(null);
      }
    });
  }, []);

  // Normalize user roles into uppercase standard names without 'ROLE_' prefix
  const roles = useMemo<RoleType[]>(() => {
    if (!user || !user.roles) return [];
    return user.roles.map((r) => r.name.replace(/^ROLE_/, '').toUpperCase() as RoleType);
  }, [user]);

  const hasRole = useCallback(
    (roleName: RoleType | string): boolean => {
      if (!user || !user.roles) return false;
      const target = roleName.replace(/^ROLE_/, '').toUpperCase();
      return roles.includes(target as RoleType);
    },
    [user, roles]
  );

  const hasAnyRole = useCallback(
    (targetRoles: (RoleType | string)[]): boolean => {
      if (!user || !user.roles || targetRoles.length === 0) return false;
      return targetRoles.some((r) => hasRole(r));
    },
    [user, hasRole]
  );

  const hasAllRoles = useCallback(
    (targetRoles: (RoleType | string)[]): boolean => {
      if (!user || !user.roles || targetRoles.length === 0) return false;
      return targetRoles.every((r) => hasRole(r));
    },
    [user, hasRole]
  );

  const isAdmin = useMemo(() => hasRole('ADMIN'), [hasRole]);
  const isHR = useMemo(() => hasRole('HR'), [hasRole]);
  const isManager = useMemo(() => hasRole('MANAGER'), [hasRole]);
  const isEmployee = useMemo(() => hasRole('EMPLOYEE'), [hasRole]);

  const fetchProfile = useCallback(async () => {
    try {
      const response = await apiClient.get<Employee>('/api/employees/me');
      setEmployee(response.data);
    } catch {
      // System accounts without an Employee row cleanly keep employee = null
      setEmployee(null);
    }
  }, []);

  // Hydrate in-memory access token cleanly via refresh token on hard reload without localStorage
  useEffect(() => {
    let cancelled = false;

    const bootstrapSession = async () => {
      try {
        if (getStoredAccessToken()) {
          await fetchProfile();
          return;
        }

        if (getStoredUser()) {
          await refreshAccessToken();
          if (!cancelled) {
            setUser(getStoredUser());
            setHasAccessToken(Boolean(getStoredAccessToken()));
            await fetchProfile();
          }
        } else {
          clearAuthSession();
          if (!cancelled) {
            setUser(null);
            setEmployee(null);
          }
        }
      } catch (err) {
        const status = (err as AxiosError)?.response?.status;
        // Purge session on rejected/expired refresh tokens or unrecoverable startup state
        if (status === 400 || status === 401 || status === 403 || status === 404 || !getStoredAccessToken()) {
          clearAuthSession();
          if (!cancelled) {
            setUser(null);
            setEmployee(null);
          }
        }
      } finally {
        if (!cancelled) {
          setIsLoading(false);
        }
      }
    };

    bootstrapSession();
    return () => {
      cancelled = true;
    };
  }, [fetchProfile]);

  const login = useCallback(
    async (email: string, password: string): Promise<void> => {
      setSuppressRedirectFrom(false);
      const response = await apiClient.post<AuthResponse>('/api/auth/login', {
        email: email.trim(),
        password,
      });

      const { accessToken, user: userData } = response.data;
      setAuthSession(accessToken, userData);
      await fetchProfile();
      // Sync state only if sessionStorage fallback didn't already populate user via subscription
      setUser((prev) => prev ?? userData);
    },
    [fetchProfile]
  );

  const logout = useCallback(async (): Promise<void> => {
    const hadSession = hasActiveCookieSession();
    try {
      if (hadSession) {
        await apiClient.post('/api/auth/logout', {});
      }
    } catch {
      // Always purge local session credentials even if backend is unreachable
    } finally {
      setSuppressRedirectFrom(true);
      clearAuthSession();
      setUser(null);
      setEmployee(null);
      setHasAccessToken(false);
    }
  }, []);

  const clearSuppressRedirectFrom = useCallback(() => {
    setSuppressRedirectFrom(false);
  }, []);

  const refreshProfile = useCallback(async (): Promise<void> => {
    await fetchProfile();
  }, [fetchProfile]);

  const authContextValue = useMemo<AuthContextType>(
    () => ({
      user,
      employee,
      roles,
      isAuthenticated: Boolean(user && hasAccessToken),
      isLoading,
      hasAccessToken,
      isAdmin,
      isHR,
      isManager,
      isEmployee,
      login,
      logout,
      suppressRedirectFrom,
      clearSuppressRedirectFrom,
      refreshProfile,
      hasRole,
      hasAnyRole,
      hasAllRoles,
    }),
    [
      user,
      employee,
      roles,
      hasAccessToken,
      isLoading,
      isAdmin,
      isHR,
      isManager,
      isEmployee,
      login,
      logout,
      suppressRedirectFrom,
      clearSuppressRedirectFrom,
      refreshProfile,
      hasRole,
      hasAnyRole,
      hasAllRoles,
    ]
  );

  return <AuthContext.Provider value={authContextValue}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
