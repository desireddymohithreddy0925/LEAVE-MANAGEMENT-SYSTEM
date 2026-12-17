import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axios, { AxiosError, AxiosHeaders, InternalAxiosRequestConfig } from 'axios';
import {
  apiClient,
  clearAuthSession,
  getStoredAccessToken,
  getStoredRefreshToken,
} from '../api/client';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { createMockEmployee, createMockUser } from './testUtils';

const Harness: React.FC<{ loginEmail?: string }> = ({ loginEmail = '  manager@company.com  ' }) => {
  const {
    user,
    employee,
    roles,
    isAuthenticated,
    isLoading,
    isAdmin,
    isHR,
    isManager,
    isEmployee,
    hasRole,
    hasAnyRole,
    hasAllRoles,
    login,
    logout,
  } = useAuth();

  return (
    <div>
      <span data-testid="loading">{String(isLoading)}</span>
      <span data-testid="authenticated">{String(isAuthenticated)}</span>
      <span data-testid="email">{user?.email || 'none'}</span>
      <span data-testid="roles">{roles.join(',') || 'none'}</span>
      <span data-testid="employee-name">
        {employee ? `${employee.firstName} ${employee.lastName}` : 'none'}
      </span>
      <span data-testid="flags">
        {JSON.stringify({
          isAdmin,
          isHR,
          isManager,
          isEmployee,
          hasPrefixedManager: hasRole('ROLE_MANAGER'),
          hasAnyAdminOrMgr: hasAnyRole(['ADMIN', 'MANAGER']),
          hasAllMgrEmp: hasAllRoles(['MANAGER', 'EMPLOYEE']),
        })}
      </span>
      <button onClick={() => void login(loginEmail, 'Password123!')}>
        Trigger Login
      </button>
      <button onClick={() => void logout()}>Trigger Logout</button>
    </div>
  );
};

describe('AuthContext & Session Bootstrap Lifecycle', () => {
  beforeEach(() => {
    clearAuthSession();
    sessionStorage.clear();
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearAuthSession();
  });

  it('starts unauthenticated with no API calls when no tokens exist in memory or sessionStorage', async () => {
    const getSpy = vi.spyOn(apiClient, 'get');
    const refreshSpy = vi.spyOn(axios, 'post');

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });

    expect(screen.getByTestId('authenticated')).toHaveTextContent('false');
    expect(screen.getByTestId('email')).toHaveTextContent('none');
    expect(getSpy).not.toHaveBeenCalled();
    expect(refreshSpy).not.toHaveBeenCalled();
  });

  it('trims email on login, normalizes ROLE_-prefixed roles, stores tokens securely, and loads employee profile', async () => {
    const user = createMockUser(['ROLE_MANAGER', 'ROLE_EMPLOYEE'], {
      id: 10,
      email: 'manager@company.com',
    });
    const emp = createMockEmployee({
      id: 10,
      firstName: 'Morgan',
      lastName: 'Manager',
      email: 'manager@company.com',
    });

    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        accessToken: 'fresh-access-token',
        refreshToken: 'fresh-refresh-token',
        user,
      },
    });
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: emp });

    const ue = userEvent.setup();
    render(
      <AuthProvider>
        <Harness loginEmail="  manager@company.com  " />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    await ue.click(screen.getByRole('button', { name: 'Trigger Login' }));

    await waitFor(() => {
      expect(screen.getByTestId('authenticated')).toHaveTextContent('true');
    });

    expect(postSpy).toHaveBeenCalledWith('/api/auth/login', {
      email: 'manager@company.com',
      password: 'Password123!',
    });
    expect(getSpy).toHaveBeenCalledWith('/api/employees/me');
    expect(getStoredAccessToken()).toBe('fresh-access-token');
    expect(getStoredRefreshToken()).toBeNull();
    expect(sessionStorage.getItem('lms_session_refresh_token')).toBeNull();

    expect(screen.getByTestId('email')).toHaveTextContent('manager@company.com');
    expect(screen.getByTestId('roles')).toHaveTextContent('MANAGER,EMPLOYEE');
    expect(screen.getByTestId('employee-name')).toHaveTextContent('Morgan Manager');
    expect(JSON.parse(screen.getByTestId('flags').textContent || '{}')).toEqual({
      isAdmin: false,
      isHR: false,
      isManager: true,
      isEmployee: true,
      hasPrefixedManager: true,
      hasAnyAdminOrMgr: true,
      hasAllMgrEmp: true,
    });
  });

  it('keeps security/system account authenticated even when /api/employees/me returns 404', async () => {
    const secUser = createMockUser(['SECURITY_OFFICER'], {
      id: 50,
      email: 'security@company.com',
    });

    vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: {
        accessToken: 'sec-access',
        refreshToken: 'sec-refresh',
        user: secUser,
      },
    });

    const err404 = new AxiosError(
      'Not Found',
      '404',
      undefined,
      undefined,
      {
        data: { message: 'No employee profile for system account' },
        status: 404,
        statusText: 'Not Found',
        headers: new AxiosHeaders(),
        config: {} as InternalAxiosRequestConfig,
      }
    );
    vi.spyOn(apiClient, 'get').mockRejectedValueOnce(err404);

    const ue = userEvent.setup();
    render(
      <AuthProvider>
        <Harness loginEmail="security@company.com" />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    await ue.click(screen.getByRole('button', { name: 'Trigger Login' }));

    await waitFor(() => {
      expect(screen.getByTestId('authenticated')).toHaveTextContent('true');
    });

    expect(screen.getByTestId('roles')).toHaveTextContent('SECURITY_OFFICER');
    expect(screen.getByTestId('employee-name')).toHaveTextContent('none');
  });

  it('restores session on hard reload using HttpOnly cookie refresh and non-secret user metadata', async () => {
    const user = createMockUser(['HR'], { id: 20, email: 'hr@company.com' });
    const emp = createMockEmployee({
      id: 20,
      firstName: 'Harper',
      lastName: 'Lead',
      email: 'hr@company.com',
    });

    // Simulate page reload: in-memory access token is empty, only non-secret user metadata remains
    sessionStorage.setItem('lms_session_user_data', JSON.stringify(user));

    const refreshSpy = vi.spyOn(axios, 'post').mockResolvedValueOnce({
      data: {
        accessToken: 'restored-access-token',
        refreshToken: null,
        user,
      },
    });
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: emp });

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });

    expect(refreshSpy).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/auth\/refresh$/),
      {},
      expect.objectContaining({
        withCredentials: true,
        headers: expect.objectContaining({ 'X-Auth-Transport': 'cookie' }),
      })
    );
    expect(getSpy).toHaveBeenCalledWith('/api/employees/me');
    expect(screen.getByTestId('authenticated')).toHaveTextContent('true');
    expect(screen.getByTestId('employee-name')).toHaveTextContent('Harper Lead');
    expect(getStoredAccessToken()).toBe('restored-access-token');
    expect(getStoredRefreshToken()).toBeNull();
  });

  it('clears persisted session cleanly when HttpOnly cookie session is expired or revoked on bootstrap', async () => {
    const user = createMockUser(['EMPLOYEE']);
    sessionStorage.setItem('lms_session_user_data', JSON.stringify(user));

    const err401 = new AxiosError(
      'Unauthorized',
      '401',
      undefined,
      undefined,
      {
        data: { message: 'Refresh token revoked' },
        status: 401,
        statusText: 'Unauthorized',
        headers: new AxiosHeaders(),
        config: {} as InternalAxiosRequestConfig,
      }
    );
    vi.spyOn(axios, 'post').mockRejectedValueOnce(err401);

    render(
      <AuthProvider>
        <Harness />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(screen.getByTestId('loading')).toHaveTextContent('false');
    });

    expect(screen.getByTestId('authenticated')).toHaveTextContent('false');
    expect(screen.getByTestId('email')).toHaveTextContent('none');
    expect(getStoredRefreshToken()).toBeNull();
    expect(getStoredAccessToken()).toBeNull();
    expect(sessionStorage.getItem('lms_session_user_data')).toBeNull();
  });

  it('calls backend /api/auth/logout with cookie transport and purges client session state', async () => {
    const user = createMockUser(['ADMIN'], { id: 1, email: 'admin@company.com' });
    const emp = createMockEmployee({ id: 1, firstName: 'Alex', lastName: 'Admin', email: 'admin@company.com' });

    const postSpy = vi
      .spyOn(apiClient, 'post')
      .mockResolvedValueOnce({
        data: {
          accessToken: 'admin-access',
          refreshToken: null,
          user,
        },
      })
      .mockRejectedValueOnce(new Error('Network hiccup during logout'));
    vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: emp });

    const ue = userEvent.setup();
    render(
      <AuthProvider>
        <Harness loginEmail="admin@company.com" />
      </AuthProvider>
    );

    await waitFor(() => expect(screen.getByTestId('loading')).toHaveTextContent('false'));
    await ue.click(screen.getByRole('button', { name: 'Trigger Login' }));
    await waitFor(() => expect(screen.getByTestId('authenticated')).toHaveTextContent('true'));

    await ue.click(screen.getByRole('button', { name: 'Trigger Logout' }));

    await waitFor(() => {
      expect(screen.getByTestId('authenticated')).toHaveTextContent('false');
    });

    expect(postSpy).toHaveBeenNthCalledWith(2, '/api/auth/logout', {});
    expect(getStoredAccessToken()).toBeNull();
    expect(getStoredRefreshToken()).toBeNull();
    expect(sessionStorage.getItem('lms_session_user_data')).toBeNull();
    expect(screen.getByTestId('email')).toHaveTextContent('none');
    expect(screen.getByTestId('employee-name')).toHaveTextContent('none');
  });
});
