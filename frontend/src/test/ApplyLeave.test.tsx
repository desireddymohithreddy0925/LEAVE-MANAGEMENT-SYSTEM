import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { apiClient } from '../api/client';
import { NotificationProvider } from '../context/NotificationContext';
import {
  createMockAuthValue,
  createMockLeaveBalance,
  createMockLeaveType,
  getFutureWeekdayPairSameYear,
  getFutureWeekendSameYear,
  getNextYearWeekdayRange,
  MockAuthContextValue,
  toLocalIso,
} from './testUtils';

let mockAuthState: MockAuthContextValue = createMockAuthValue(['EMPLOYEE']);

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

import { ApplyLeave } from '../pages/ApplyLeave';

const renderApplyLeave = () =>
  render(
    <MemoryRouter initialEntries={['/apply-leave']}>
      <NotificationProvider>
        <Routes>
          <Route path="/apply-leave" element={<ApplyLeave />} />
          <Route path="/my-leaves" element={<div data-testid="my-leaves-page">My Leaves Destination</div>} />
        </Routes>
      </NotificationProvider>
    </MemoryRouter>
  );

describe('ApplyLeave Validation, Balance Forecasting & Idempotent Submission', () => {
  const annualType = createMockLeaveType({ id: 1, name: 'Annual Leave', defaultDays: 20 });
  const sickType = createMockLeaveType({ id: 2, name: 'Sick Leave', defaultDays: 10 });

  beforeEach(() => {
    mockAuthState = createMockAuthValue(['EMPLOYEE']);

    vi.spyOn(apiClient, 'get').mockImplementation((async (url: string, config?: unknown) => {
      if (url.startsWith('/api/leave-types')) {
        return { data: [annualType, sickType] };
      }
      if (url.startsWith('/api/leave-balances/me')) {
        const params = (config as { params?: Record<string, unknown> } | undefined)?.params;
        const yearParam = params?.year ?? new URLSearchParams(url.split('?')[1] || '').get('year');
        const year = Number(yearParam || new Date().getFullYear());
        const available = year > new Date().getFullYear() ? 2 : 16;
        return {
          data: [
            createMockLeaveBalance({
              leaveType: annualType,
              year,
              total: year > new Date().getFullYear() ? 2 : 20,
              used: year > new Date().getFullYear() ? 0 : 4,
              available,
              availableDays: available,
            }),
          ],
        };
      }
      if (url.startsWith('/api/leave-requests/check-overlap')) {
        return { data: { overlapping: false } };
      }
      return { data: {} };
    }) as typeof apiClient.get);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  const selectAnnualLeaveType = async (ue: ReturnType<typeof userEvent.setup>) => {
    const selectTrigger = screen.getByLabelText(/Leave Type Category/i);
    await ue.click(selectTrigger);
    const listbox = await screen.findByRole('listbox');
    await ue.click(within(listbox).getByRole('option', { name: /Annual Leave/i }));
  };

  it('prevents submission and renders required field errors when empty form is submitted', async () => {
    const postSpy = vi.spyOn(apiClient, 'post');
    const ue = userEvent.setup();
    renderApplyLeave();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Submit Application/i })).toBeInTheDocument();
    });

    await ue.click(screen.getByRole('button', { name: /Submit Application/i }));

    expect(screen.getByText('Start date is required.')).toBeInTheDocument();
    expect(screen.getByText('End date is required.')).toBeInTheDocument();
    expect(
      screen.getByText('Please provide a reason or handover context for your leave request.')
    ).toBeInTheDocument();
    expect(
      screen.getByText('Please resolve the highlighted validation errors before submitting.')
    ).toBeInTheDocument();
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('requires leave type selection when no active leave type is selected', async () => {
    vi.spyOn(apiClient, 'get').mockImplementation((async (url: string) => {
      if (url.startsWith('/api/leave-types')) return { data: [] };
      if (url.startsWith('/api/leave-balances/me')) return { data: [] };
      return { data: {} };
    }) as typeof apiClient.get);
    const postSpy = vi.spyOn(apiClient, 'post');
    const ue = userEvent.setup();
    renderApplyLeave();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Submit Application/i })).toBeInTheDocument();
    });

    await ue.click(screen.getByRole('button', { name: /Submit Application/i }));

    expect(screen.getByText('Please select a leave type category.')).toBeInTheDocument();
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('rejects past start dates and reversed date ranges (endDate < startDate)', async () => {
    const postSpy = vi.spyOn(apiClient, 'post');
    const ue = userEvent.setup();
    renderApplyLeave();

    await waitFor(() => expect(screen.getByLabelText(/Leave Type Category/i)).toBeInTheDocument());
    await selectAnnualLeaveType(ue);

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const dayBefore = new Date();
    dayBefore.setDate(dayBefore.getDate() - 3);

    fireEvent.change(screen.getByLabelText(/Start Date/i), { target: { value: toLocalIso(yesterday) } });
    fireEvent.change(screen.getByLabelText(/End Date/i), { target: { value: toLocalIso(dayBefore) } });
    fireEvent.change(screen.getByLabelText(/Business Reason & Context/i), {
      target: { value: 'Personal errands' },
    });

    await ue.click(screen.getByRole('button', { name: /Submit Application/i }));

    expect(screen.getByText('Start date cannot be in the past.')).toBeInTheDocument();
    expect(screen.getByText('End date must be on or after the start date.')).toBeInTheDocument();
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('blocks multi-calendar-year date spans and weekend-only date selections', async () => {
    const postSpy = vi.spyOn(apiClient, 'post');
    const ue = userEvent.setup();
    renderApplyLeave();

    await waitFor(() => expect(screen.getByLabelText(/Leave Type Category/i)).toBeInTheDocument());
    await selectAnnualLeaveType(ue);

    const { startDate } = getFutureWeekdayPairSameYear();
    const nextYear = new Date().getFullYear() + 1;

    fireEvent.change(screen.getByLabelText(/Start Date/i), { target: { value: startDate } });
    fireEvent.change(screen.getByLabelText(/End Date/i), { target: { value: `${nextYear}-01-05` } });
    fireEvent.change(screen.getByLabelText(/Business Reason & Context/i), {
      target: { value: 'Cross-year travel' },
    });

    await ue.click(screen.getByRole('button', { name: /Submit Application/i }));
    expect(
      screen.getByText('Leave request cannot span multiple calendar years. Submit separate requests per year.')
    ).toBeInTheDocument();

    // Now switch to weekend-only range
    const weekend = getFutureWeekendSameYear();
    fireEvent.change(screen.getByLabelText(/Start Date/i), { target: { value: weekend.startDate } });
    fireEvent.change(screen.getByLabelText(/End Date/i), { target: { value: weekend.endDate } });

    await ue.click(screen.getByRole('button', { name: /Submit Application/i }));
    expect(
      screen.getByText('Selected date range contains no business working days (weekends only).')
    ).toBeInTheDocument();
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('rejects leave reason exceeding 500 characters', async () => {
    const postSpy = vi.spyOn(apiClient, 'post');
    const ue = userEvent.setup();
    renderApplyLeave();

    await waitFor(() => expect(screen.getByLabelText(/Leave Type Category/i)).toBeInTheDocument());
    await selectAnnualLeaveType(ue);

    const { startDate, endDate } = getFutureWeekdayPairSameYear();
    fireEvent.change(screen.getByLabelText(/Start Date/i), { target: { value: startDate } });
    fireEvent.change(screen.getByLabelText(/End Date/i), { target: { value: endDate } });
    fireEvent.change(screen.getByLabelText(/Business Reason & Context/i), {
      target: { value: 'A'.repeat(501) },
    });

    await ue.click(screen.getByRole('button', { name: /Submit Application/i }));

    expect(screen.getByText(/500 characters/i)).toBeInTheDocument();
    expect(
      screen.getByText('Please resolve the highlighted validation errors before submitting.')
    ).toBeInTheDocument();
    expect(postSpy).not.toHaveBeenCalled();
  });

  it('displays conflict alert when backend overlap check detects existing leave dates', async () => {
    const { startDate, endDate } = getFutureWeekdayPairSameYear();

    vi.spyOn(apiClient, 'get').mockImplementation((async (url: string) => {
      if (url.startsWith('/api/leave-types')) return { data: [annualType] };
      if (url.startsWith('/api/leave-balances/me')) {
        return { data: [createMockLeaveBalance({ leaveType: annualType, available: 16, availableDays: 16 })] };
      }
      if (url.startsWith('/api/leave-requests/check-overlap')) {
        return {
          data: {
            overlapping: true,
            message: 'Dates overlap with existing Annual Leave request #902.',
          },
        };
      }
      return { data: {} };
    }) as typeof apiClient.get);

    renderApplyLeave();
    await waitFor(() => expect(screen.getByLabelText(/Start Date/i)).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText(/Start Date/i), { target: { value: startDate } });
    fireEvent.change(screen.getByLabelText(/End Date/i), { target: { value: endDate } });

    await waitFor(() => {
      expect(
        screen.getByText(/Dates overlap with existing Annual Leave request #902\./i)
      ).toBeInTheDocument();
    });
  });

  it('switches balance query to target startDate year and warns when requested working days exceed available quota', async () => {
    const ue = userEvent.setup();
    renderApplyLeave();

    await waitFor(() => expect(screen.getByLabelText(/Leave Type Category/i)).toBeInTheDocument());
    await selectAnnualLeaveType(ue);

    const nextRange = getNextYearWeekdayRange();
    fireEvent.change(screen.getByLabelText(/Start Date/i), { target: { value: nextRange.startDate } });
    fireEvent.change(screen.getByLabelText(/End Date/i), { target: { value: nextRange.endDate } });

    await waitFor(() => {
      expect(apiClient.get).toHaveBeenCalledWith('/api/leave-balances/me', {
        params: { year: nextRange.year },
      });
    });

    await waitFor(() => {
      const alerts = screen.getAllByRole('alert');
      expect(
        alerts.some((el) =>
          /Requested duration \(5 days\) exceeds your available Annual Leave balance \(2 days\)/i.test(
            el.textContent || ''
          )
        )
      ).toBe(true);
    });
  });

  it('submits valid leave request with Dual Sign-Off flag and Idempotency-Key header, then navigates to /my-leaves', async () => {
    const postSpy = vi.spyOn(apiClient, 'post').mockResolvedValueOnce({
      data: { id: 999, status: 'PENDING' },
    });

    const ue = userEvent.setup();
    renderApplyLeave();

    await waitFor(() => expect(screen.getByLabelText(/Leave Type Category/i)).toBeInTheDocument());
    await selectAnnualLeaveType(ue);

    const { startDate, endDate } = getFutureWeekdayPairSameYear();
    fireEvent.change(screen.getByLabelText(/Start Date/i), { target: { value: startDate } });
    fireEvent.change(screen.getByLabelText(/End Date/i), { target: { value: endDate } });
    fireEvent.change(screen.getByLabelText(/Business Reason & Context/i), {
      target: { value: 'Scheduled family trip with handover prepared' },
    });

    await ue.click(screen.getByRole('checkbox', { name: /Require Dual Sign-Off/i }));
    await ue.click(screen.getByRole('button', { name: /Submit Application/i }));

    await waitFor(() => {
      expect(screen.getByTestId('my-leaves-page')).toBeInTheDocument();
    });

    expect(postSpy).toHaveBeenCalledTimes(1);
    expect(postSpy).toHaveBeenCalledWith(
      '/api/leave-requests',
      {
        leaveTypeId: 1,
        startDate,
        endDate,
        reason: 'Scheduled family trip with handover prepared',
        requiresDualApproval: true,
      },
      {
        headers: {
          'Idempotency-Key': expect.any(String),
        },
      }
    );
  });
});
