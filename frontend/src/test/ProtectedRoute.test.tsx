import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { createMockAuthValue, MockAuthContextValue } from './testUtils';

let mockAuthState: MockAuthContextValue = createMockAuthValue(['EMPLOYEE']);

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

import { ProtectedRoute } from '../routes/ProtectedRoute';

const LoginRedirectProbe: React.FC = () => {
  const location = useLocation();
  const state = location.state as { from?: { pathname: string; search: string } } | null;
  return (
    <div>
      <h1>Login Screen</h1>
      <span data-testid="redirect-from">
        {state?.from ? `${state.from.pathname}${state.from.search}` : 'none'}
      </span>
    </div>
  );
};

const renderProtectedRouter = (initialEntry: string, allowedRoles?: string[]) =>
  render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <Routes>
        <Route path="/login" element={<LoginRedirectProbe />} />
        <Route
          path="/protected"
          element={
            <ProtectedRoute allowedRoles={allowedRoles}>
              <div data-testid="protected-content">Sensitive Module Content</div>
            </ProtectedRoute>
          }
        />
      </Routes>
    </MemoryRouter>
  );

describe('ProtectedRoute & Role-Based Guard Enforcement', () => {
  afterEach(() => {
    mockAuthState = createMockAuthValue(['EMPLOYEE']);
  });

  it('displays verification spinner and hides content while auth session is bootstrapping', () => {
    mockAuthState = createMockAuthValue([], {
      user: null,
      employee: null,
      isAuthenticated: false,
      isLoading: true,
    });

    renderProtectedRouter('/protected', ['EMPLOYEE']);

    expect(screen.getByText('Verifying authentication credentials and roles...')).toBeInTheDocument();
    expect(screen.queryByTestId('protected-content')).not.toBeInTheDocument();
    expect(screen.queryByText('Login Screen')).not.toBeInTheDocument();
  });

  it('redirects unauthenticated visitors to /login while preserving the requested destination and query string', () => {
    mockAuthState = createMockAuthValue([], {
      user: null,
      employee: null,
      isAuthenticated: false,
      isLoading: false,
    });

    renderProtectedRouter('/protected?year=2027', ['ADMIN']);

    expect(screen.getByText('Login Screen')).toBeInTheDocument();
    expect(screen.getByTestId('redirect-from')).toHaveTextContent('/protected?year=2027');
    expect(screen.queryByTestId('protected-content')).not.toBeInTheDocument();
  });

  it('blocks authenticated user lacking required role with HTTP 403 Unauthorized screen', async () => {
    mockAuthState = createMockAuthValue(['EMPLOYEE']);

    renderProtectedRouter('/protected', ['ADMIN', 'SECURITY_OFFICER']);

    expect(await screen.findByText('HTTP 403 Forbidden', {}, { timeout: 5000 })).toBeInTheDocument();
    expect(screen.getByText('Access Authorization Restricted')).toBeInTheDocument();
    expect(screen.getByText('EMPLOYEE')).toBeInTheDocument();
    expect(screen.queryByTestId('protected-content')).not.toBeInTheDocument();
  });

  it('allows access when authenticated user possesses any matching role', () => {
    mockAuthState = createMockAuthValue(['SECURITY_OFFICER']);

    renderProtectedRouter('/protected', ['ADMIN', 'SECURITY_OFFICER']);

    expect(screen.getByTestId('protected-content')).toBeInTheDocument();
    expect(screen.queryByText('HTTP 403 Forbidden')).not.toBeInTheDocument();
  });

  it('allows any authenticated role when no allowedRoles restriction is configured', () => {
    mockAuthState = createMockAuthValue(['SECURITY_OFFICER']);

    renderProtectedRouter('/protected');

    expect(screen.getByTestId('protected-content')).toBeInTheDocument();
  });

  it('redirects to /login without preserving prior route state after an explicit user logout', () => {
    mockAuthState = {
      ...createMockAuthValue([], {
        user: null,
        employee: null,
        isAuthenticated: false,
        isLoading: false,
      }),
      suppressRedirectFrom: true,
    };

    renderProtectedRouter('/protected?year=2027', ['EMPLOYEE']);

    expect(screen.getByText('Login Screen')).toBeInTheDocument();
    expect(screen.getByTestId('redirect-from')).toHaveTextContent('none');
  });
});
