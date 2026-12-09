import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { apiClient } from '../api/client';
import { NotificationProvider } from '../context/NotificationContext';
import {
  createMockAuthValue,
  createMockEmployee,
  createMockLeaveBalance,
  createMockLeaveRequest,
  createMockLeaveType,
  MockAuthContextValue,
} from './testUtils';

let mockAuthState: MockAuthContextValue = createMockAuthValue(['EMPLOYEE']);

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

import { MyLeaves } from '../pages/MyLeaves';
import {
  ApproveLeaveDialog,
  RejectLeaveDialog,
} from '../components/manager/LeaveApprovalDecisionDialogs';
import { LeaveApprovals } from '../pages/LeaveApprovals';

const renderInProviders = (ui: React.ReactElement) =>
  render(
    <MemoryRouter>
      <NotificationProvider>{ui}</NotificationProvider>
    </MemoryRouter>
  );

describe('Leave Cancellation Flow (MyLeaves)', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    mockAuthState = createMockAuthValue(['EMPLOYEE']);
  });

  it('shows Cancel button only for cancellable statuses (PENDING, PARTIALLY_APPROVED, APPROVED) and hides it for REJECTED/CANCELLED', async () => {
    const requests = [
      createMockLeaveRequest('PENDING', { id: 1, reason: 'Pending vacation' }),
      createMockLeaveRequest('PARTIALLY_APPROVED', {
        id: 2,
        reason: 'Dual approval partial',
        requiresDualApproval: true,
      }),
      createMockLeaveRequest('APPROVED', { id: 3, reason: 'Approved trip' }),
      createMockLeaveRequest('REJECTED', { id: 4, reason: 'Rejected item' }),
      createMockLeaveRequest('CANCELLED', { id: 5, reason: 'Cancelled item' }),
    ];

    vi.spyOn(apiClient, 'get').mockResolvedValueOnce({
      data: { content: requests, totalElements: 5, totalPages: 1, number: 0, size: 10 },
    });

    renderInProviders(<MyLeaves />);

    await waitFor(() => expect(screen.getByText('Pending vacation')).toBeInTheDocument());

    const pendingRow = screen.getByText('Pending vacation').closest('tr')!;
    const partialRow = screen.getByText('Dual approval partial').closest('tr')!;
    const approvedRow = screen.getByText('Approved trip').closest('tr')!;
    const rejectedRow = screen.getByText('Rejected item').closest('tr')!;
    const cancelledRow = screen.getByText('Cancelled item').closest('tr')!;

    expect(within(pendingRow).getByRole('button', { name: /Cancel/i })).toBeInTheDocument();
    expect(within(partialRow).getByRole('button', { name: /Cancel/i })).toBeInTheDocument();
    expect(within(approvedRow).getByRole('button', { name: /Cancel/i })).toBeInTheDocument();
    expect(within(rejectedRow).queryByRole('button', { name: /Cancel/i })).not.toBeInTheDocument();
    expect(within(cancelledRow).queryByRole('button', { name: /Cancel/i })).not.toBeInTheDocument();
  });

  it('executes PUT /api/leave-requests/{id}/cancel after confirmation, shows toast, and refreshes leave list', async () => {
    const pendingReq = createMockLeaveRequest('APPROVED', {
      id: 77,
      reason: 'Approved trip to cancel',
    });
    const cancelledReq = createMockLeaveRequest('CANCELLED', {
      id: 77,
      reason: 'Approved trip to cancel',
    });

    const getSpy = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({
        data: { content: [pendingReq], totalElements: 1, totalPages: 1, number: 0, size: 10 },
      })
      .mockResolvedValueOnce({
        data: { content: [cancelledReq], totalElements: 1, totalPages: 1, number: 0, size: 10 },
      });
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValueOnce({ data: cancelledReq });

    const ue = userEvent.setup();
    renderInProviders(<MyLeaves />);

    await waitFor(() => expect(screen.getByText('Approved trip to cancel')).toBeInTheDocument());
    await ue.click(screen.getByRole('button', { name: /Cancel/i }));

    expect(await screen.findByRole('button', { name: 'Confirm Cancellation' })).toBeInTheDocument();
    await ue.click(screen.getByRole('button', { name: 'Confirm Cancellation' }));

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/api/leave-requests/77/cancel');
    });

    await waitFor(() => {
      expect(
        screen.getByText('Leave request cancelled successfully. Your quota balance has been restored.')
      ).toBeInTheDocument();
    });
    expect(getSpy).toHaveBeenCalledTimes(2);
  });
});

describe('Leave Approval & Rejection Decision Dialogs', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('previews projected quota impact and approves request via PUT /api/leave-requests/{id}/approve', async () => {
    const req = createMockLeaveRequest('PENDING', {
      id: 301,
      days: 2,
      requestedDays: 2,
      employee: createMockEmployee({ id: 101, firstName: 'Jordan', lastName: 'Employee' }),
      leaveType: createMockLeaveType({ id: 1, name: 'Annual Leave' }),
    });
    const year = Number(req.startDate.slice(0, 4));
    const initialBal = createMockLeaveBalance({ year, available: 16, availableDays: 16 });
    const updatedBal = createMockLeaveBalance({ year, available: 14, availableDays: 14 });
    const approvedReq = { ...req, status: 'APPROVED' as const };

    const getSpy = vi
      .spyOn(apiClient, 'get')
      .mockResolvedValueOnce({ data: [initialBal] })
      .mockResolvedValueOnce({ data: [updatedBal] });
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValueOnce({ data: approvedReq });

    const onSuccess = vi.fn();
    const onError = vi.fn();
    const ue = userEvent.setup();

    render(
      <ApproveLeaveDialog request={req} onClose={vi.fn()} onSuccess={onSuccess} onError={onError} />
    );

    await waitFor(() => {
      expect(screen.getByText('Current: 16 d')).toBeInTheDocument();
      expect(screen.getByText('After Final Approval: 14 d')).toBeInTheDocument();
    });

    await ue.click(screen.getByRole('button', { name: 'Confirm Approval' }));

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/api/leave-requests/301/approve');
    });
    expect(onSuccess).toHaveBeenCalledWith({
      updatedRequest: approvedReq,
      updatedBalance: updatedBal,
      previousAvailable: 16,
    });
    expect(getSpy).toHaveBeenCalledTimes(2);
    expect(onError).not.toHaveBeenCalled();
  });

  it('enforces mandatory non-empty rejection reason and trims payload before PUT /api/leave-requests/{id}/reject', async () => {
    const req = createMockLeaveRequest('PENDING', { id: 302 });
    const rejectedReq = { ...req, status: 'REJECTED' as const, rejectionReason: 'Release freeze window' };
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValueOnce({ data: rejectedReq });
    const onSuccess = vi.fn();
    const onError = vi.fn();
    const ue = userEvent.setup();

    render(
      <RejectLeaveDialog request={req} onClose={vi.fn()} onSuccess={onSuccess} onError={onError} />
    );

    // Blank / whitespace reason fails validation without API call
    await ue.click(screen.getByRole('button', { name: 'Confirm Rejection' }));
    expect(screen.getByText('Rejection reason is mandatory.')).toBeInTheDocument();
    expect(putSpy).not.toHaveBeenCalled();

    // Valid reason succeeds with trimmed payload
    await ue.type(screen.getByLabelText(/Mandatory Rejection Reason/i), '  Release freeze window  ');
    await ue.click(screen.getByRole('button', { name: 'Confirm Rejection' }));

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/api/leave-requests/302/reject', {
        reason: 'Release freeze window',
      });
    });
    expect(onSuccess).toHaveBeenCalledWith(rejectedReq);
    expect(onError).not.toHaveBeenCalled();
  });
});

describe('LeaveApprovals Dual-Approval Stage Locking & Segregation of Duties', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    mockAuthState = createMockAuthValue(['EMPLOYEE']);
  });

  it('shows "Awaiting HR Sign-Off" for MANAGER on already manager-signed PARTIALLY_APPROVED request, while disabling self-requests', async () => {
    mockAuthState = createMockAuthValue(['MANAGER'], {
      employee: createMockEmployee({ id: 10, firstName: 'Morgan', lastName: 'Manager' }),
    });

    const partialSignedByManager = createMockLeaveRequest('PARTIALLY_APPROVED', {
      id: 401,
      requiresDualApproval: true,
      managerApprovalStatus: 'APPROVED',
      hrApprovalStatus: 'PENDING',
      reason: 'Dual approval waiting on HR',
      employee: createMockEmployee({ id: 101, firstName: 'Jordan', lastName: 'Employee' }),
    });
    const managerOwnRequest = createMockLeaveRequest('PENDING', {
      id: 402,
      reason: 'Managers own request',
      employee: createMockEmployee({ id: 10, firstName: 'Morgan', lastName: 'Manager' }),
    });

    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/api/managers/me/leave-requests') {
        return { data: [partialSignedByManager, managerOwnRequest] };
      }
      return { data: [] };
    });

    renderInProviders(<LeaveApprovals />);

    await waitFor(() => {
      expect(screen.getByText('Dual approval waiting on HR')).toBeInTheDocument();
    });

    const partialRow = screen.getByText('Dual approval waiting on HR').closest('tr')!;
    expect(within(partialRow).getByText('Awaiting HR Sign-Off')).toBeInTheDocument();
    expect(within(partialRow).queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument();

    const selfRow = screen.getByText('Managers own request').closest('tr')!;
    expect(within(selfRow).getByRole('button', { name: 'Approve' })).toBeDisabled();
    expect(within(selfRow).getByRole('button', { name: 'Reject' })).toBeDisabled();
  });

  it('allows HR to complete second-stage approval on manager-signed PARTIALLY_APPROVED dual-approval request', async () => {
    mockAuthState = createMockAuthValue(['HR'], {
      employee: createMockEmployee({ id: 20, firstName: 'Harper', lastName: 'HRLead' }),
    });

    const partialSignedByManager = createMockLeaveRequest('PARTIALLY_APPROVED', {
      id: 501,
      days: 2,
      requestedDays: 2,
      requiresDualApproval: true,
      managerApprovalStatus: 'APPROVED',
      hrApprovalStatus: 'PENDING',
      reason: 'HR second sign-off test',
      employee: createMockEmployee({ id: 101, firstName: 'Jordan', lastName: 'Employee' }),
      leaveType: createMockLeaveType({ id: 1, name: 'Annual Leave' }),
    });
    const completedReq = { ...partialSignedByManager, status: 'APPROVED' as const, hrApprovalStatus: 'APPROVED' };
    const year = Number(partialSignedByManager.startDate.slice(0, 4));
    const bal = createMockLeaveBalance({ year, available: 16, availableDays: 16 });
    const updatedBal = createMockLeaveBalance({ year, available: 14, availableDays: 14 });

    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/api/leave-requests') {
        return { data: { content: [partialSignedByManager], totalElements: 1 } };
      }
      if (url === '/api/leave-balances/employee/101') {
        return { data: [bal] };
      }
      return { data: [] };
    });
    const putSpy = vi.spyOn(apiClient, 'put').mockResolvedValueOnce({ data: completedReq });

    const ue = userEvent.setup();
    renderInProviders(<LeaveApprovals />);

    await waitFor(() => {
      expect(screen.getByText('HR second sign-off test')).toBeInTheDocument();
    });

    const row = screen.getByText('HR second sign-off test').closest('tr')!;
    const approveBtn = within(row).getByRole('button', { name: 'Approve' });
    expect(approveBtn).toBeEnabled();

    await ue.click(approveBtn);

    expect(await screen.findByText('Current: 16 d')).toBeInTheDocument();
    // Prepare post-approval balance response on re-fetch
    vi.spyOn(apiClient, 'get').mockResolvedValueOnce({ data: [updatedBal] });

    await ue.click(screen.getByRole('button', { name: 'Confirm Approval' }));

    await waitFor(() => {
      expect(putSpy).toHaveBeenCalledWith('/api/leave-requests/501/approve');
    });
  });
});
