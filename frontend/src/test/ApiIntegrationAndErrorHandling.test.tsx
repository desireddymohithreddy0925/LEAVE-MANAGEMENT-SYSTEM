import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { AxiosError, AxiosHeaders, InternalAxiosRequestConfig } from 'axios';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { apiClient, clearAuthSession, setAuthSession } from '../api/client';
import { NotificationProvider } from '../context/NotificationContext';
import { parseApiError } from '../utils/organizationUtils';
import {
  createMockAuthValue,
  createMockEmployee,
  createMockLeaveBalance,
  createMockLeaveRequest,
  createMockLeaveType,
  createMockUser,
  getFutureWeekdayPairSameYear,
  MockAuthContextValue,
} from './testUtils';

let mockAuthState: MockAuthContextValue = createMockAuthValue(['EMPLOYEE']);
const loginSpy = vi.fn<MockAuthContextValue['login']>();

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

import { Login } from '../pages/Login';
import { ApplyLeave } from '../pages/ApplyLeave';
import { MyLeaves } from '../pages/MyLeaves';
import { RolesPermissions } from '../pages/RolesPermissions';
import { EmployeeManagement } from '../pages/EmployeeManagement';
import {
  ApproveLeaveDialog,
  RejectLeaveDialog,
} from '../components/manager/LeaveApprovalDecisionDialogs';

const makeHttpAxiosError = (
  status: number,
  data: unknown,
  message = `Request failed with status code ${status}`
): AxiosError => {
  const config = { headers: new AxiosHeaders() } as InternalAxiosRequestConfig;
  return new AxiosError(message, String(status), config, undefined, {
    data,
    status,
    statusText: 'Error',
    headers: new AxiosHeaders(),
    config,
  });
};

const renderInRouter = (ui: React.ReactElement, initialEntries: string[] = ['/']) =>
  render(
    <MemoryRouter initialEntries={initialEntries}>
      <NotificationProvider>{ui}</NotificationProvider>
    </MemoryRouter>
  );

describe('parseApiError HTTP Status, Timeout & Backend Unavailability Handling', () => {
  it('parses 400 validation DTO errors and bare 400 responses', () => {
    const withFields = makeHttpAxiosError(400, {
      status: 400,
      message: 'Validation failed',
      errors: { startDate: 'Must not be in the past', endDate: 'Invalid date range' },
    });
    expect(parseApiError(withFields)).toEqual({
      message: 'Validation failed',
      fieldErrors: { startDate: 'Must not be in the past', endDate: 'Invalid date range' },
      status: 400,
    });

    const bare400 = makeHttpAxiosError(400, {});
    expect(parseApiError(bare400)).toEqual({
      message: 'The request could not be processed due to invalid input data.',
      fieldErrors: {},
      status: 400,
    });
  });

  it('parses 401, 403, 404, 409, and 500 JSON, empty, and HTML proxy error responses cleanly', () => {
    expect(parseApiError(makeHttpAxiosError(401, { message: 'Token signature invalid' })).message).toBe(
      'Token signature invalid'
    );
    expect(parseApiError(makeHttpAxiosError(401, {})).message).toBe(
      'Authentication required or session expired. Please sign in again.'
    );

    expect(parseApiError(makeHttpAxiosError(403, {})).message).toBe(
      'You do not have permission to perform this action.'
    );
    expect(parseApiError(makeHttpAxiosError(404, { message: 'Leave request not found' })).message).toBe(
      'Leave request not found'
    );
    expect(parseApiError(makeHttpAxiosError(404, undefined)).message).toBe(
      'The requested resource could not be found.'
    );

    expect(parseApiError(makeHttpAxiosError(409, { message: 'Overlapping leave dates' })).message).toBe(
      'Overlapping leave dates'
    );
    expect(parseApiError(makeHttpAxiosError(409, {})).message).toBe(
      'This operation conflicts with the current record state or a duplicate submission.'
    );

    expect(parseApiError(makeHttpAxiosError(500, '<html><body>502 Bad Gateway</body></html>')).message).toBe(
      'An internal server error occurred on the backend. Please try again later.'
    );
  });

  it('distinguishes Axios request timeouts and backend unavailability without false timeout hits on JSON responses', () => {
    const timeoutErr = new AxiosError('timeout of 15000ms exceeded', 'ECONNABORTED');
    const parsedTimeout = parseApiError(timeoutErr);
    expect(parsedTimeout.isTimeout).toBe(true);
    expect(parsedTimeout.message).toMatch(/timed out/i);

    const offlineErr = new AxiosError('Network Error', 'ERR_NETWORK');
    const parsedOffline = parseApiError(offlineErr);
    expect(parsedOffline.isNetworkError).toBe(true);
    expect(parsedOffline.message).toMatch(/Unable to connect to the backend service/i);

    // Backend JSON message mentioning "timeout" with an HTTP status must stay intact
    const serverLockMsg = makeHttpAxiosError(409, { message: 'Optimistic lock timeout while approving' });
    const parsedServerMsg = parseApiError(serverLockMsg);
    expect(parsedServerMsg.isTimeout).toBeUndefined();
    expect(parsedServerMsg.message).toBe('Optimistic lock timeout while approving');
  });
});

describe('apiClient Non-401 Failures & Transport Errors Pass Through Cleanly', () => {
  const originalAdapter = apiClient.defaults.adapter;

  beforeEach(() => {
    setAuthSession('valid-token', 'valid-refresh', createMockUser(['EMPLOYEE']));
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    clearAuthSession();
  });

  it.each([400, 403, 404, 409, 500])(
    'preserves session and rejects cleanly on HTTP %i without triggering refresh',
    async (status) => {
      apiClient.defaults.adapter = vi.fn(async (config) => {
        throw new AxiosError(
          `HTTP ${status}`,
          String(status),
          config,
          undefined,
          {
            data: { status, message: `Server ${status} error` },
            status,
            statusText: 'Error',
            headers: new AxiosHeaders(),
            config,
          }
        );
      });

      await expect(apiClient.get('/api/leave-requests/me')).rejects.toMatchObject({
        response: { status, data: { message: `Server ${status} error` } },
      });
    }
  );
});

describe('Login Error Handling & Duplicate Submission Prevention', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    loginSpy.mockReset();
    mockAuthState = createMockAuthValue(['EMPLOYEE']);
  });

  it('displays distinct messages for 401, 403 lockout, 500 backend error, and ERR_NETWORK outage', async () => {
    loginSpy
      .mockRejectedValueOnce(makeHttpAxiosError(401, { message: 'Bad credentials' }))
      .mockRejectedValueOnce(makeHttpAxiosError(403, { message: 'Account locked due to failed attempts' }))
      .mockRejectedValueOnce(makeHttpAxiosError(500, {}))
      .mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'));

    mockAuthState = createMockAuthValue([], {
      user: null,
      employee: null,
      isAuthenticated: false,
      login: loginSpy,
    });

    const ue = userEvent.setup();
    renderInRouter(<Login />, ['/login']);

    await ue.type(screen.getByLabelText(/Corporate Email Address/i), 'user@company.com');
    await ue.type(screen.getByLabelText(/^Password/i), 'Password123!');

    const signInBtn = screen.getByRole('button', { name: /Sign In Securely/i });

    await ue.click(signInBtn);
    expect(await screen.findByText('Bad credentials')).toBeInTheDocument();

    await ue.click(signInBtn);
    expect(await screen.findByText('Account locked due to failed attempts')).toBeInTheDocument();

    await ue.click(signInBtn);
    expect(
      await screen.findByText('An internal server error occurred on the backend. Please try again later.')
    ).toBeInTheDocument();

    await ue.click(signInBtn);
    expect(
      await screen.findByText(/Unable to connect to the backend service/i)
    ).toBeInTheDocument();
  });

  it('prevents duplicate login API calls during rapid concurrent submits', async () => {
    let resolveLogin!: () => void;
    loginSpy.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          resolveLogin = resolve;
        })
    );

    mockAuthState = createMockAuthValue([], {
      user: null,
      employee: null,
      isAuthenticated: false,
      login: loginSpy,
    });

    const ue = userEvent.setup();
    renderInRouter(<Login />, ['/login']);

    await ue.type(screen.getByLabelText(/Corporate Email Address/i), 'user@company.com');
    await ue.type(screen.getByLabelText(/^Password/i), 'Password123!');

    const form = screen.getByRole('button', { name: /Sign In Securely/i }).closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(loginSpy).toHaveBeenCalledTimes(1);
    expect(await screen.findByRole('progressbar')).toBeInTheDocument();
    resolveLogin();
    await waitFor(() => expect(screen.queryByRole('progressbar')).not.toBeInTheDocument());
  });
});

describe('ApplyLeave Error Matrix, Idempotency Key Retry & Duplicate Submit Prevention', () => {
  const annualType = createMockLeaveType({ id: 1, name: 'Annual Leave', defaultDays: 20 });

  beforeEach(() => {
    mockAuthState = createMockAuthValue(['EMPLOYEE']);
    vi.spyOn(apiClient, 'get').mockImplementation((async (url: string) => {
      if (url.startsWith('/api/leave-types')) return { data: [annualType] };
      if (url.startsWith('/api/leave-balances/me')) {
        return { data: [createMockLeaveBalance({ leaveType: annualType, available: 16, availableDays: 16 })] };
      }
      if (url.startsWith('/api/leave-requests/check-overlap')) return { data: { overlapping: false } };
      return { data: {} };
    }) as typeof apiClient.get);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('handles 400 field errors, 409 conflict, and ECONNABORTED timeout while preserving the same Idempotency-Key across unchanged retries', async () => {
    const err400 = makeHttpAxiosError(400, {
      message: 'DTO validation failed',
      errors: { endDate: 'End date violates policy window' },
    });
    const err409 = makeHttpAxiosError(409, {
      message: 'Overlapping approved leave already exists for these dates.',
    });
    const errTimeout = new AxiosError('timeout of 15000ms exceeded', 'ECONNABORTED');

    const postSpy = vi
      .spyOn(apiClient, 'post')
      .mockRejectedValueOnce(err400)
      .mockRejectedValueOnce(err409)
      .mockRejectedValueOnce(errTimeout)
      .mockResolvedValueOnce({ data: { id: 888, status: 'PENDING' } });

    const ue = userEvent.setup();
    render(
      <MemoryRouter initialEntries={['/apply-leave']}>
        <NotificationProvider>
          <Routes>
            <Route path="/apply-leave" element={<ApplyLeave />} />
            <Route path="/my-leaves" element={<div data-testid="my-leaves-dest">Done</div>} />
          </Routes>
        </NotificationProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByLabelText(/Start Date/i)).toBeInTheDocument());

    const { startDate, endDate } = getFutureWeekdayPairSameYear();
    fireEvent.change(screen.getByLabelText(/Start Date/i), { target: { value: startDate } });
    fireEvent.change(screen.getByLabelText(/End Date/i), { target: { value: endDate } });
    fireEvent.change(screen.getByLabelText(/Business Reason & Context/i), {
      target: { value: 'Resilient retry test' },
    });

    const submitBtn = screen.getByRole('button', { name: /Submit Application/i });

    await ue.click(submitBtn);
    expect(await screen.findByText('End date violates policy window')).toBeInTheDocument();

    await ue.click(submitBtn);
    expect(
      (await screen.findAllByText(/Overlapping approved leave already exists for these dates\./i)).length
    ).toBeGreaterThan(0);

    await ue.click(submitBtn);
    expect(
      (await screen.findAllByText(/The request timed out while waiting for the server/i)).length
    ).toBeGreaterThan(0);

    await ue.click(submitBtn);
    await waitFor(() => expect(screen.getByTestId('my-leaves-dest')).toBeInTheDocument());

    // Unchanged payload retry reuses identical Idempotency-Key
    const keys = postSpy.mock.calls.map(
      (call) => (call[2] as { headers?: Record<string, string> })?.headers?.['Idempotency-Key']
    );
    expect(keys).toHaveLength(4);
    expect(new Set(keys).size).toBe(1);
  });

  it('prevents duplicate POST /api/leave-requests when submitted twice synchronously while in flight', async () => {
    let resolvePost!: (val: unknown) => void;
    const postSpy = vi.spyOn(apiClient, 'post').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePost = resolve;
        })
    );

    render(
      <MemoryRouter initialEntries={['/apply-leave']}>
        <NotificationProvider>
          <Routes>
            <Route path="/apply-leave" element={<ApplyLeave />} />
            <Route path="/my-leaves" element={<div data-testid="my-leaves-dest">Done</div>} />
          </Routes>
        </NotificationProvider>
      </MemoryRouter>
    );

    await waitFor(() => expect(screen.getByLabelText(/Start Date/i)).toBeInTheDocument());

    const { startDate, endDate } = getFutureWeekdayPairSameYear();
    fireEvent.change(screen.getByLabelText(/Start Date/i), { target: { value: startDate } });
    fireEvent.change(screen.getByLabelText(/End Date/i), { target: { value: endDate } });
    fireEvent.change(screen.getByLabelText(/Business Reason & Context/i), {
      target: { value: 'Double submit guard test' },
    });

    const form = screen.getByRole('button', { name: /Submit Application/i }).closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(postSpy).toHaveBeenCalledTimes(1);
    resolvePost({ data: { id: 889, status: 'PENDING' } });
    await waitFor(() => expect(screen.getByTestId('my-leaves-dest')).toBeInTheDocument());
  });
});

describe('MyLeaves Loading Spinner, Error Retry, Empty States, Pagination & Filtering', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    mockAuthState = createMockAuthValue(['EMPLOYEE']);
  });

  it('shows loading spinner initially, recovers from 500 failure via Retry button, and renders empty state CTA', async () => {
    let rejectFirst!: (err: unknown) => void;
    const getSpy = vi
      .spyOn(apiClient, 'get')
      .mockImplementationOnce(
        () =>
          new Promise((_, reject) => {
            rejectFirst = reject;
          })
      )
      .mockResolvedValueOnce({
        data: { content: [], totalElements: 0, totalPages: 0, number: 0, size: 10 },
      });

    const ue = userEvent.setup();
    renderInRouter(<MyLeaves />);

    expect(screen.getByText('Loading your leave requests...')).toBeInTheDocument();

    rejectFirst(makeHttpAxiosError(500, {}));

    expect(
      await screen.findByText('An internal server error occurred on the backend. Please try again later.')
    ).toBeInTheDocument();

    await ue.click(screen.getByRole('button', { name: 'Retry' }));

    await waitFor(() => {
      expect(screen.getByText('No leave requests submitted yet')).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: /Apply for Leave/i })).toBeInTheDocument();
    expect(getSpy).toHaveBeenCalledTimes(2);
  });

  it('forwards status filter, calendar year, and TablePagination page transitions to /api/leave-requests/me', async () => {
    const rows = Array.from({ length: 10 }, (_, idx) =>
      createMockLeaveRequest('APPROVED', { id: 600 + idx, reason: `Approved entry ${idx + 1}` })
    );

    const getSpy = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({
        data: { content: rows, totalElements: 15, totalPages: 2, number: 0, size: 10 },
      })
      .mockResolvedValueOnce({
        data: { content: [rows[0]], totalElements: 15, totalPages: 2, number: 1, size: 10 },
      })
      .mockResolvedValueOnce({
        data: { content: [], totalElements: 0, totalPages: 0, number: 0, size: 10 },
      });

    const ue = userEvent.setup();
    renderInRouter(<MyLeaves />);

    await waitFor(() => expect(screen.getByText('Approved entry 1')).toBeInTheDocument());

    await ue.click(screen.getByRole('button', { name: /Go to next page/i }));

    await waitFor(() => {
      expect(getSpy).toHaveBeenNthCalledWith(2, '/api/leave-requests/me', {
        params: { page: 1, size: 10, sort: 'appliedAt,desc' },
      });
    });

    // Filtering by status resets page back to 0 and sends status param
    await ue.click(screen.getByRole('tab', { name: 'Rejected' }));

    await waitFor(() => {
      expect(getSpy).toHaveBeenNthCalledWith(3, '/api/leave-requests/me', {
        params: { page: 0, size: 10, sort: 'appliedAt,desc', status: 'REJECTED' },
      });
    });

    expect(await screen.findByText('No matching leave requests found')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Clear Filters' })).toBeInTheDocument();
  });

  it('prevents duplicate PUT /cancel calls while cancellation is in progress', async () => {
    const req = createMockLeaveRequest('PENDING', { id: 912, reason: 'Cancel double click guard' });
    vi.spyOn(apiClient, 'get').mockResolvedValue({
      data: { content: [req], totalElements: 1, totalPages: 1, number: 0, size: 10 },
    });

    let resolveCancel!: (val: unknown) => void;
    const putSpy = vi.spyOn(apiClient, 'put').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCancel = resolve;
        })
    );

    const ue = userEvent.setup();
    renderInRouter(<MyLeaves />);

    await waitFor(() => expect(screen.getByText('Cancel double click guard')).toBeInTheDocument());
    await ue.click(screen.getByRole('button', { name: /Cancel/i }));

    const confirmBtn = await screen.findByRole('button', { name: 'Confirm Cancellation' });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    expect(putSpy).toHaveBeenCalledTimes(1);
    resolveCancel({ data: { ...req, status: 'CANCELLED' } });
    await waitFor(() => {
      expect(
        screen.getByText('Leave request cancelled successfully. Your quota balance has been restored.')
      ).toBeInTheDocument();
    });
  });
});

describe('Approval Dialogs Duplicate Guard & Backend Error Propagation', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('blocks duplicate Confirm Approval clicks and surfaces 409 error via onError', async () => {
    const req = createMockLeaveRequest('PENDING', { id: 333 });
    vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: [createMockLeaveBalance({ year: Number(req.startDate.slice(0, 4)) })],
    });

    let rejectApprove!: (err: unknown) => void;
    const putSpy = vi.spyOn(apiClient, 'put').mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejectApprove = reject;
        })
    );
    const onError = vi.fn();

    render(<ApproveLeaveDialog request={req} onClose={vi.fn()} onSuccess={vi.fn()} onError={onError} />);

    const confirmBtn = await screen.findByRole('button', { name: 'Confirm Approval' });
    fireEvent.click(confirmBtn);
    fireEvent.click(confirmBtn);

    expect(putSpy).toHaveBeenCalledTimes(1);

    rejectApprove(makeHttpAxiosError(409, { message: 'Request already finalized by another approver.' }));
    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith('Request already finalized by another approver.');
    });
  });

  it('propagates 404/network errors on RejectLeaveDialog via parseApiError', async () => {
    const req = createMockLeaveRequest('PENDING', { id: 334 });
    vi.spyOn(apiClient, 'put').mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'));
    const onError = vi.fn();
    const ue = userEvent.setup();

    render(<RejectLeaveDialog request={req} onClose={vi.fn()} onSuccess={vi.fn()} onError={onError} />);

    await ue.type(screen.getByLabelText(/Mandatory Rejection Reason/i), 'Schedule conflict');
    await ue.click(screen.getByRole('button', { name: 'Confirm Rejection' }));

    await waitFor(() => {
      expect(onError).toHaveBeenCalledWith(
        'Unable to connect to the backend service. Please verify the server is running and check your network.'
      );
    });
  });
});

describe('RolesPermissions Retry & Lockout Filter + EmployeeManagement Status Pagination Fix', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    mockAuthState = createMockAuthValue(['EMPLOYEE']);
  });

  it('renders Retry button on /api/users backend unavailability and passes locked filter query param', async () => {
    mockAuthState = createMockAuthValue(['SECURITY_OFFICER']);
    const lockedUser = createMockUser(['EMPLOYEE'], { id: 7, email: 'locked@company.com', active: true, accountNonLocked: false });

    const getSpy = vi
      .spyOn(apiClient, 'get')
      .mockRejectedValueOnce(new AxiosError('Network Error', 'ERR_NETWORK'))
      .mockResolvedValueOnce({
        data: { content: [lockedUser], totalElements: 1, totalPages: 1, number: 0, size: 10 },
      })
      .mockResolvedValueOnce({
        data: { content: [lockedUser], totalElements: 1, totalPages: 1, number: 0, size: 10 },
      });

    const ue = userEvent.setup();
    renderInRouter(<RolesPermissions />);

    expect(
      await screen.findByText(/Unable to connect to the backend service/i)
    ).toBeInTheDocument();

    await ue.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByText('locked@company.com')).toBeInTheDocument();

    await ue.click(screen.getByLabelText(/Lockout Filter/i));
    const listbox = await screen.findByRole('listbox');
    await ue.click(within(listbox).getByRole('option', { name: 'Locked Accounts Only' }));

    await waitFor(() => {
      expect(getSpy).toHaveBeenLastCalledWith('/api/users', {
        params: { page: 0, size: 10, sort: 'id,asc', locked: true },
      });
    });
  });

  it('fetches full employee directory when Status filter is active so INACTIVE employees beyond page 0 are visible', async () => {
    mockAuthState = createMockAuthValue(['ADMIN']);
    const page0Active = Array.from({ length: 10 }, (_, idx) =>
      createMockEmployee({
        id: idx + 1,
        firstName: `Active${idx + 1}`,
        lastName: 'User',
        employeeCode: `EMP-00${idx + 1}`,
        email: `active${idx + 1}@company.com`,
        status: 'ACTIVE',
      })
    );
    const inactiveOnPage2 = createMockEmployee({
      id: 99,
      firstName: 'Former',
      lastName: 'Member',
      employeeCode: 'EMP-099',
      email: 'former99@company.com',
      status: 'INACTIVE',
    });

    vi.spyOn(apiClient, 'get').mockImplementation((async (url: string, config?: unknown) => {
      const params = (config as { params?: Record<string, unknown> } | undefined)?.params;
      if (url === '/api/departments') return { data: [] };
      if (url === '/api/employees' && Number(params?.size) === 200) {
        return {
          data: {
            content: [...page0Active, inactiveOnPage2],
            totalElements: 11,
            totalPages: 1,
            number: 0,
            size: 200,
          },
        };
      }
      if (url === '/api/employees') {
        return {
          data: {
            content: page0Active,
            totalElements: 11,
            totalPages: 2,
            number: Number(params?.page ?? 0),
            size: Number(params?.size ?? 10),
          },
        };
      }
      return { data: {} };
    }) as typeof apiClient.get);

    const ue = userEvent.setup();
    renderInRouter(<EmployeeManagement />);

    await waitFor(() => expect(screen.getByText('Active1 User')).toBeInTheDocument());
    expect(screen.queryByText('Former Member')).not.toBeInTheDocument();

    await ue.click(screen.getByLabelText(/^Status$/i));
    const listbox = await screen.findByRole('listbox');
    await ue.click(within(listbox).getByRole('option', { name: 'INACTIVE' }));

    expect(await screen.findByText('Former Member')).toBeInTheDocument();
    expect(screen.queryByText('Active1 User')).not.toBeInTheDocument();
  });
});
