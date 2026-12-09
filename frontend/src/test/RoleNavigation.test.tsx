import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router-dom';
import { apiClient } from '../api/client';
import { NotificationProvider } from '../context/NotificationContext';
import { RoleType } from '../types';
import { createMockAuthValue, MockAuthContextValue } from './testUtils';

let mockAuthState: MockAuthContextValue = createMockAuthValue(['EMPLOYEE']);

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

import { Sidebar } from '../components/layout/Sidebar';
import { AppRoutes } from '../routes/AppRoutes';

const LocationProbe: React.FC = () => {
  const location = useLocation();
  return <div data-testid="current-route">{location.pathname}</div>;
};

const renderSidebar = (roles: RoleType[]) => {
  mockAuthState = createMockAuthValue(roles);
  return render(
    <MemoryRouter initialEntries={['/dashboard']}>
      <NotificationProvider>
        <Sidebar mobileOpen={false} onClose={vi.fn()} />
        <LocationProbe />
      </NotificationProvider>
    </MemoryRouter>
  );
};

describe('Role-Based Navigation (Sidebar & Default Landing Redirects)', () => {
  beforeEach(() => {
    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url.includes('/api/leave-types')) return { data: [] };
      if (url.includes('/api/leave-balances')) return { data: [] };
      if (url.includes('/api/leave-requests/me')) return { data: { content: [], totalElements: 0 } };
      if (url.includes('/api/leave-requests')) return { data: { content: [], totalElements: 0 } };
      if (url.includes('/api/managers/me')) return { data: [] };
      if (url.includes('/api/employees')) return { data: [] };
      if (url.includes('/api/departments')) return { data: [] };
      if (url.includes('/api/audit-logs')) return { data: { content: [], totalElements: 0 } };
      if (url.includes('/api/users')) return { data: [] };
      return { data: {} };
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    mockAuthState = createMockAuthValue(['EMPLOYEE']);
  });

  it('shows self-service navigation only for EMPLOYEE role', () => {
    renderSidebar(['EMPLOYEE']);

    expect(screen.getAllByText('Overview').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Apply for Leave').length).toBeGreaterThan(0);
    expect(screen.getAllByText('My Leave History').length).toBeGreaterThan(0);
    expect(screen.getAllByText('My Profile').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Org Hierarchy').length).toBeGreaterThan(0);

    expect(screen.queryByText('Manager Dashboard')).not.toBeInTheDocument();
    expect(screen.queryByText('Leave Approvals')).not.toBeInTheDocument();
    expect(screen.queryByText('Employees')).not.toBeInTheDocument();
    expect(screen.queryByText('Admin Dashboard')).not.toBeInTheDocument();
    expect(screen.queryByText('Roles & Permissions')).not.toBeInTheDocument();
  });

  it('exposes Manager Dashboard, Leave Approvals, Employees, and Departments for MANAGER role without Admin governance', () => {
    renderSidebar(['MANAGER']);

    expect(screen.getAllByText('Manager Dashboard').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Leave Approvals').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Employees').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Departments').length).toBeGreaterThan(0);

    expect(screen.queryByText('Admin Dashboard')).not.toBeInTheDocument();
    expect(screen.queryByText('Leave Types')).not.toBeInTheDocument();
    expect(screen.queryByText('Roles & Permissions')).not.toBeInTheDocument();
  });

  it('exposes HR Leave Configuration & Leave Approvals without Manager Dashboard or Admin System Console for HR role', () => {
    renderSidebar(['HR']);

    expect(screen.getAllByText('Leave Approvals').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Employees').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Departments').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Leave Types').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Leave Balances').length).toBeGreaterThan(0);

    expect(screen.queryByText('Manager Dashboard')).not.toBeInTheDocument();
    expect(screen.queryByText('Admin Dashboard')).not.toBeInTheDocument();
    expect(screen.queryByText('Roles & Permissions')).not.toBeInTheDocument();
  });

  it('exposes complete System & Administration menu for ADMIN role', () => {
    renderSidebar(['ADMIN']);

    expect(screen.getAllByText('Manager Dashboard').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Leave Approvals').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Admin Dashboard').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Leave Types').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Leave Balances').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Roles & Permissions').length).toBeGreaterThan(0);
  });

  it('restricts SECURITY_OFFICER sidebar to My Profile, Admin Dashboard, and Account Lockouts (hiding leave/employee items)', () => {
    renderSidebar(['SECURITY_OFFICER']);

    expect(screen.getAllByText('My Profile').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Admin Dashboard').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Account Lockouts').length).toBeGreaterThan(0);

    expect(screen.queryByText('Overview')).not.toBeInTheDocument();
    expect(screen.queryByText('Apply for Leave')).not.toBeInTheDocument();
    expect(screen.queryByText('My Leave History')).not.toBeInTheDocument();
    expect(screen.queryByText('Employees')).not.toBeInTheDocument();
    expect(screen.queryByText('Leave Approvals')).not.toBeInTheDocument();
    expect(screen.queryByText('Leave Types')).not.toBeInTheDocument();
    expect(screen.queryByText('Roles & Permissions')).not.toBeInTheDocument();
  });

  it('navigates when clicking a sidebar menu item', async () => {
    const ue = userEvent.setup();
    renderSidebar(['EMPLOYEE']);

    await ue.click(screen.getAllByText('Apply for Leave')[0]);
    expect(screen.getByTestId('current-route')).toHaveTextContent('/apply-leave');
  });

  it.each<[RoleType[], string]>([
    [['EMPLOYEE'], '/dashboard'],
    [['MANAGER'], '/manager'],
    [['HR'], '/manager/approvals'],
    [['SECURITY_OFFICER'], '/admin'],
    [['ADMIN'], '/dashboard'],
  ])('redirects root path "/" for %j to default landing route %s', async (roles, expectedRoute) => {
    mockAuthState = createMockAuthValue(roles);

    render(
      <MemoryRouter initialEntries={['/']}>
        <NotificationProvider>
          <LocationProbe />
          <AppRoutes />
        </NotificationProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByTestId('current-route')).toHaveTextContent(expectedRoute);
    });
  });
});
