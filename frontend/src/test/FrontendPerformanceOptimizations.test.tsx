import React, { useRef } from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import apiClient, { clearAuthSession, setAuthSession } from '../api/client';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { NotificationProvider, useNotification } from '../context/NotificationContext';
import { Dashboard } from '../pages/Dashboard';
import { ApplyLeave } from '../pages/ApplyLeave';
import { LeaveApprovals } from '../pages/LeaveApprovals';
import { EmployeeManagement } from '../pages/EmployeeManagement';
import {
  createMockDepartment,
  createMockEmployee,
  createMockLeaveBalance,
  createMockLeaveRequest,
  createMockLeaveType,
  createMockUser,
  getFutureWeekdayPairSameYear,
  getNextYearWeekdayRange,
} from './testUtils';

describe('Phase 14 Day 6 Frontend Performance Optimizations', () => {
  beforeEach(() => {
    clearAuthSession();
    sessionStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    clearAuthSession();
    sessionStorage.clear();
  });

  it('memoizes NotificationContext and AuthContext values so toast open/close does not cascade re-renders or duplicate Dashboard fetches', async () => {
    const empUser = createMockUser(['EMPLOYEE'], { id: 101, email: 'emp@company.com' });
    const emp = createMockEmployee({ id: 101, email: 'emp@company.com', firstName: 'Jordan' });
    setAuthSession('mem-access-token', empUser);

    let dashboardMountChildRenderCount = 0;
    const capturedAuthRefs: Array<ReturnType<typeof useAuth>> = [];
    const capturedShowSuccessRefs: Array<ReturnType<typeof useNotification>['showSuccess']> = [];

    const ContextObserver: React.FC = () => {
      const auth = useAuth();
      const notify = useNotification();
      const rendersRef = useRef(0);
      rendersRef.current += 1;
      dashboardMountChildRenderCount = rendersRef.current;
      capturedAuthRefs.push(auth);
      capturedShowSuccessRefs.push(notify.showSuccess);
      return (
        <div>
          <span data-testid="observer-renders">{rendersRef.current}</span>
          <button type="button" onClick={() => notify.showSuccess('Test Toast')}>
            Trigger Toast
          </button>
        </div>
      );
    };

    const getSpy = vi.spyOn(apiClient, 'get').mockImplementation((async (url: string) => {
      if (url === '/api/employees/me') return { data: emp };
      if (url.startsWith('/api/leave-balances/me')) return { data: [] };
      if (url.startsWith('/api/leave-requests/me')) {
        return { data: { content: [], totalElements: 0, totalPages: 0, number: 0, size: 50 } };
      }
      if (url.startsWith('/api/leave-types')) return { data: [] };
      return { data: [] };
    }) as typeof apiClient.get);

    const ue = userEvent.setup();
    render(
      <MemoryRouter>
        <NotificationProvider>
          <AuthProvider>
            <ContextObserver />
            <Dashboard />
          </AuthProvider>
        </NotificationProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Welcome back, Jordan/i })).toBeInTheDocument();
    });

    const rendersBeforeToast = dashboardMountChildRenderCount;
    const authRefsBeforeToast = capturedAuthRefs.length;
    const callsBeforeToast = getSpy.mock.calls.length;

    // Triggering toast and closing it must keep showSuccess & auth context references stable cleanly
    await ue.click(screen.getByRole('button', { name: 'Trigger Toast' }));
    expect(await screen.findByText('Test Toast')).toBeInTheDocument();

    const closeBtn = screen.getByRole('button', { name: /close/i });
    await ue.click(closeBtn);
    await waitFor(() => {
      expect(screen.queryByText('Test Toast')).not.toBeInTheDocument();
    });

    expect(dashboardMountChildRenderCount).toBe(rendersBeforeToast);
    expect(capturedAuthRefs.length).toBe(authRefsBeforeToast);
    expect(getSpy.mock.calls.length).toBe(callsBeforeToast);
    expect(new Set(capturedShowSuccessRefs).size).toBe(1);
  });

  it('caches leave types across ApplyLeave year switches and avoids re-fetching cached years', async () => {
    const empUser = createMockUser(['EMPLOYEE'], { id: 101, email: 'emp@company.com' });
    const emp = createMockEmployee({ id: 101, email: 'emp@company.com' });
    const annual = createMockLeaveType({ id: 1, name: 'Annual Leave', defaultDays: 20 });
    setAuthSession('mem-access-token', empUser);

    const leaveTypeUrls: string[] = [];
    const balanceYearsFetched: number[] = [];

    vi.spyOn(apiClient, 'get').mockImplementation((async (url: string, config?: unknown) => {
      const params = (config as { params?: Record<string, unknown> } | undefined)?.params;
      if (url === '/api/employees/me') return { data: emp };
      if (url.startsWith('/api/leave-types')) {
        leaveTypeUrls.push(url);
        return { data: [annual] };
      }
      if (url.startsWith('/api/leave-balances/me')) {
        const year = Number(params?.year ?? new Date().getFullYear());
        balanceYearsFetched.push(year);
        return {
          data: [createMockLeaveBalance({ leaveType: annual, year, available: year > new Date().getFullYear() ? 5 : 16 })],
        };
      }
      if (url.startsWith('/api/leave-requests/check-overlap')) {
        return { data: { overlapping: false } };
      }
      return { data: [] };
    }) as typeof apiClient.get);

    render(
      <MemoryRouter>
        <NotificationProvider>
          <AuthProvider>
            <ApplyLeave />
          </AuthProvider>
        </NotificationProvider>
      </MemoryRouter>
    );

    await waitFor(() => {
      expect(screen.getByLabelText(/Start Date/i)).toBeInTheDocument();
    });

    const currentRange = getFutureWeekdayPairSameYear();
    const nextRange = getNextYearWeekdayRange();

    // Switch to next year -> fetches ONLY 2027 balances, NOT leave-types again
    fireEvent.change(screen.getByLabelText(/Start Date/i), { target: { value: nextRange.startDate } });
    fireEvent.change(screen.getByLabelText(/End Date/i), { target: { value: nextRange.endDate } });

    await waitFor(() => {
      expect(balanceYearsFetched).toContain(nextRange.year);
    });

    // Switch back to current year -> uses cached balances without additional balance/type API calls
    fireEvent.change(screen.getByLabelText(/Start Date/i), { target: { value: currentRange.startDate } });
    fireEvent.change(screen.getByLabelText(/End Date/i), { target: { value: currentRange.endDate } });

    await waitFor(() => {
      expect(screen.getByRole('heading', { level: 3, name: '16' })).toBeInTheDocument();
    });

    expect(leaveTypeUrls).toHaveLength(1);
    expect(balanceYearsFetched.filter((y) => y === currentRange.year)).toHaveLength(1);
    expect(balanceYearsFetched.filter((y) => y === nextRange.year)).toHaveLength(1);
  });

  it('eliminates redundant backend requests on LeaveApprovals tab switches for Manager and HR queues', async () => {
    const managerUser = createMockUser(['MANAGER'], { id: 10, email: 'mgr@company.com' });
    const managerEmp = createMockEmployee({ id: 10, email: 'mgr@company.com', firstName: 'Morgan' });
    const req1 = createMockLeaveRequest('PENDING', { id: 701, reason: 'Mgr pending tab test' });
    const req2 = createMockLeaveRequest('APPROVED', { id: 702, reason: 'Mgr approved tab test' });

    setAuthSession('mem-access-token', managerUser);

    let managerQueueCalls = 0;
    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/api/employees/me') return { data: managerEmp };
      if (url === '/api/managers/me/leave-requests') {
        managerQueueCalls += 1;
        return { data: [req1, req2] };
      }
      return { data: [] };
    });

    const ue = userEvent.setup();
    const { unmount } = render(
      <MemoryRouter>
        <NotificationProvider>
          <AuthProvider>
            <LeaveApprovals />
          </AuthProvider>
        </NotificationProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Mgr pending tab test')).toBeInTheDocument());
    await ue.click(screen.getByRole('tab', { name: /^Approved$/i }));
    await waitFor(() => expect(screen.getByText('Mgr approved tab test')).toBeInTheDocument());
    await ue.click(screen.getByRole('tab', { name: /^All Requests/i }));
    await ue.click(screen.getByRole('tab', { name: /^Pending Review/i }));

    expect(managerQueueCalls).toBe(1);
    unmount();

    // Verify HR global queue switches without repeating initial 3-way PENDING/PARTIALLY_APPROVED storm
    const hrUser = createMockUser(['HR'], { id: 20, email: 'hr@company.com' });
    const hrEmp = createMockEmployee({ id: 20, email: 'hr@company.com', firstName: 'Harper' });
    setAuthSession('mem-access-token-hr', hrUser);

    const hrRequestParams: Array<Record<string, unknown>> = [];
    vi.spyOn(apiClient, 'get').mockImplementation((async (url: string, config?: unknown) => {
      const params = (config as { params?: Record<string, unknown> } | undefined)?.params;
      if (url === '/api/employees/me') return { data: hrEmp };
      if (url === '/api/leave-requests') {
        hrRequestParams.push(params || {});
        return { data: { content: [req1, req2], totalElements: 2 } };
      }
      return { data: [] };
    }) as typeof apiClient.get);

    render(
      <MemoryRouter>
        <NotificationProvider>
          <AuthProvider>
            <LeaveApprovals />
          </AuthProvider>
        </NotificationProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(hrRequestParams).toHaveLength(3));
    await ue.click(screen.getByRole('tab', { name: /^Partially Approved/i }));
    await ue.click(screen.getByRole('tab', { name: /^All Requests/i }));
    await ue.click(screen.getByRole('tab', { name: /^Pending Review/i }));
    expect(hrRequestParams).toHaveLength(3);

    // Clicking Approved once fetches only status=APPROVED (1 call), and revisiting stays cached
    await ue.click(screen.getByRole('tab', { name: /^Approved$/i }));
    await waitFor(() => expect(hrRequestParams).toHaveLength(4));
    expect(hrRequestParams[3].status).toBe('APPROVED');

    await ue.click(screen.getByRole('tab', { name: /^All Requests/i }));
    await ue.click(screen.getByRole('tab', { name: /^Approved$/i }));
    expect(hrRequestParams).toHaveLength(4);
  });

  it('reuses full loaded employee directory on EmployeeManagement Status filter changes without duplicate size=200 fetch', async () => {
    const adminUser = createMockUser(['ADMIN'], { id: 1, email: 'admin@company.com' });
    const adminEmp = createMockEmployee({ id: 1, email: 'admin@company.com', firstName: 'Admin' });
    const activeEmp = createMockEmployee({ id: 11, firstName: 'Active', lastName: 'Person', status: 'ACTIVE' });
    const inactiveEmp = createMockEmployee({ id: 12, firstName: 'Former', lastName: 'Person', status: 'INACTIVE' });

    setAuthSession('mem-access-token', adminUser);

    let fullDirectoryCalls = 0;
    vi.spyOn(apiClient, 'get').mockImplementation((async (url: string, config?: unknown) => {
      const params = (config as { params?: Record<string, unknown> } | undefined)?.params;
      if (url === '/api/employees/me') return { data: adminEmp };
      if (url === '/api/departments') return { data: [createMockDepartment()] };
      if (url === '/api/employees') {
        const size = Number(params?.size ?? 10);
        if (size === 200) {
          fullDirectoryCalls += 1;
          return {
            data: { content: [activeEmp, inactiveEmp], totalElements: 2, totalPages: 1, number: 0, size: 200 },
          };
        }
        return {
          data: { content: [activeEmp], totalElements: 2, totalPages: 1, number: 0, size: 10 },
        };
      }
      return { data: [] };
    }) as typeof apiClient.get);

    const ue = userEvent.setup();
    render(
      <MemoryRouter>
        <NotificationProvider>
          <AuthProvider>
            <EmployeeManagement />
          </AuthProvider>
        </NotificationProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByText('Active Person')).toBeInTheDocument());
    expect(fullDirectoryCalls).toBe(1);

    await ue.click(screen.getByLabelText(/^Status$/i));
    const listbox = await screen.findByRole('listbox');
    await ue.click(within(listbox).getByRole('option', { name: 'INACTIVE' }));

    await waitFor(() => expect(screen.getByText('Former Person')).toBeInTheDocument());
    expect(fullDirectoryCalls).toBe(1);
  });
});
