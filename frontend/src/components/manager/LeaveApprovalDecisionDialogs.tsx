import React, { useEffect, useState, useRef } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Button,
  TextField,
  Box,
  Typography,
  Alert,
  CircularProgress,
  Stack,
  Chip,
} from '@mui/material';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import CancelOutlinedIcon from '@mui/icons-material/CancelOutlined';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import apiClient from '../../api/client';
import { LeaveBalance, LeaveRequest } from '../../types';
import { parseApiError } from '../../utils/organizationUtils';

export interface ApprovalOutcome {
  updatedRequest: LeaveRequest;
  updatedBalance: LeaveBalance | null;
  previousAvailable: number | null;
}

interface ApproveLeaveDialogProps {
  request: LeaveRequest | null;
  onClose: () => void;
  onSuccess: (outcome: ApprovalOutcome) => void;
  onError: (message: string) => void;
}

/**
 * Resolves the LeaveBalance matching a given LeaveRequest's category and calendar year.
 */
export const findMatchingLeaveBalance = (
  balances: LeaveBalance[],
  request: LeaveRequest
): LeaveBalance | null => {
  const leaveYear = request.startDate ? Number(request.startDate.slice(0, 4)) : new Date().getFullYear();
  const typeId = request.leaveType?.id;
  if (!typeId) return null;
  return (
    balances.find((b) => b.leaveType?.id === typeId && b.year === leaveYear) ||
    balances.find((b) => b.leaveType?.id === typeId) ||
    null
  );
};

export const ApproveLeaveDialog: React.FC<ApproveLeaveDialogProps> = ({
  request,
  onClose,
  onSuccess,
  onError,
}) => {
  const [submitting, setSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);
  const [loadingBalance, setLoadingBalance] = useState(false);
  const [currentBalance, setCurrentBalance] = useState<LeaveBalance | null>(null);

  useEffect(() => {
    if (!request?.employee?.id) {
      setCurrentBalance(null);
      return;
    }

    let cancelled = false;
    const leaveYear = request.startDate ? Number(request.startDate.slice(0, 4)) : new Date().getFullYear();
    setLoadingBalance(true);

    apiClient
      .get<LeaveBalance[]>(`/api/leave-balances/employee/${request.employee.id}`, {
        params: { year: leaveYear },
      })
      .then((res) => {
        if (!cancelled) {
          setCurrentBalance(findMatchingLeaveBalance(res.data || [], request));
        }
      })
      .catch(() => {
        if (!cancelled) setCurrentBalance(null);
      })
      .finally(() => {
        if (!cancelled) setLoadingBalance(false);
      });

    return () => {
      cancelled = true;
    };
  }, [request]);

  const requestedDays = request ? request.requestedDays ?? request.days ?? 1 : 0;
  const previousAvailable = currentBalance
    ? currentBalance.available ?? currentBalance.availableDays ?? 0
    : null;
  const projectedAvailable =
    previousAvailable !== null ? previousAvailable - requestedDays : null;
  const insufficientBalance = projectedAvailable !== null && projectedAvailable < 0;

  const handleConfirm = async () => {
    if (!request || isSubmittingRef.current || submitting) return;
    isSubmittingRef.current = true;
    setSubmitting(true);
    try {
      const approveRes = await apiClient.put<LeaveRequest>(`/api/leave-requests/${request.id}/approve`);
      const updatedRequest = approveRes.data;

      // Re-fetch real employee balance after approval so updated quota is immediately reflected
      let updatedBalance: LeaveBalance | null = null;
      if (request.employee?.id) {
        const leaveYear = request.startDate ? Number(request.startDate.slice(0, 4)) : new Date().getFullYear();
        try {
          const balRes = await apiClient.get<LeaveBalance[]>(
            `/api/leave-balances/employee/${request.employee.id}`,
            { params: { year: leaveYear } }
          );
          updatedBalance = findMatchingLeaveBalance(balRes.data || [], request);
        } catch {
          updatedBalance = null;
        }
      }

      onSuccess({
        updatedRequest,
        updatedBalance,
        previousAvailable,
      });
    } catch (err: unknown) {
      const parsed = parseApiError(err, 'Unable to approve leave request.');
      onError(parsed.message);
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={Boolean(request)}
      onClose={() => !submitting && onClose()}
      maxWidth="sm"
      fullWidth
      aria-labelledby="approve-leave-dialog-title"
      PaperProps={{
        sx: {
          borderRadius: 2,
          p: 1,
          border: '1px solid #EAE6DF',
        },
      }}
    >
      <DialogTitle
        id="approve-leave-dialog-title"
        sx={{ fontFamily: '"Playfair Display", Georgia, serif', fontWeight: 600, color: '#16181B' }}
      >
        Approve Leave Request
      </DialogTitle>

      <DialogContent>
        {request && (
          <Stack spacing={2}>
            <DialogContentText sx={{ color: '#4B5563', fontSize: '0.9rem' }}>
              Confirm approval for{' '}
              <strong>
                {request.employee
                  ? `${request.employee.firstName} ${request.employee.lastName}`
                  : 'this employee'}
              </strong>
              &apos;s <strong>{request.leaveType?.name || 'leave'}</strong> request from{' '}
              <strong>{request.startDate}</strong> to <strong>{request.endDate}</strong> (
              <strong>
                {requestedDays} working day{requestedDays === 1 ? '' : 's'}
              </strong>
              ).
            </DialogContentText>

            {request.requiresDualApproval && (
              <Alert
                severity="info"
                sx={{
                  backgroundColor: '#FAF9F6',
                  color: '#334155',
                  border: '1px solid #EAE6DF',
                  fontSize: '0.825rem',
                }}
              >
                This request requires <strong>Dual Approval</strong> (Manager &amp; HR). Final status transitions to{' '}
                <strong>Approved</strong> and quota deducts once all required sign-offs complete.
              </Alert>
            )}

            {/* Real-time Balance Impact Preview */}
            <Box
              sx={{
                p: 2,
                backgroundColor: '#FAF9F6',
                border: '1px solid #EAE6DF',
                borderRadius: 1.5,
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
                <AccountBalanceWalletOutlinedIcon sx={{ fontSize: 18, color: '#B8976C' }} />
                <Typography
                  variant="caption"
                  sx={{ color: '#B8976C', fontWeight: 700, letterSpacing: '0.1em' }}
                >
                  BALANCE IMPACT PREVIEW
                </Typography>
              </Box>

              {loadingBalance ? (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.5 }}>
                  <CircularProgress size={16} sx={{ color: '#B8976C' }} />
                  <Typography variant="caption" sx={{ color: '#6B7280' }}>
                    Checking employee&apos;s live quota balance...
                  </Typography>
                </Box>
              ) : currentBalance && previousAvailable !== null ? (
                <Stack direction="row" spacing={1.5} alignItems="center" flexWrap="wrap">
                  <Chip
                    size="small"
                    label={`Current: ${previousAvailable} d`}
                    sx={{ bgcolor: '#FFFFFF', border: '1px solid #EAE6DF', fontWeight: 600 }}
                  />
                  <Typography variant="caption" sx={{ color: '#6B7280' }}>
                    − {requestedDays} d =
                  </Typography>
                  <Chip
                    size="small"
                    label={`After Final Approval: ${projectedAvailable} d`}
                    sx={{
                      bgcolor: insufficientBalance ? '#FAF0F0' : '#EBF5EE',
                      color: insufficientBalance ? '#8C2D2D' : '#235A36',
                      border: `1px solid ${insufficientBalance ? '#ECCACA' : '#D1E8D7'}`,
                      fontWeight: 600,
                    }}
                  />
                </Stack>
              ) : (
                <Typography variant="caption" sx={{ color: '#6B7280' }}>
                  Employee leave balance record for {request.startDate?.slice(0, 4)} is unavailable.
                </Typography>
              )}
            </Box>

            {insufficientBalance && (
              <Alert
                severity="warning"
                sx={{
                  backgroundColor: '#FAF0F0',
                  color: '#8C2D2D',
                  border: '1px solid #ECCACA',
                  fontSize: '0.825rem',
                }}
              >
                Warning: Requested working days ({requestedDays}) exceed current available balance ({previousAvailable}
                ). Backend approval validation will reject quota overdraft.
              </Alert>
            )}
          </Stack>
        )}
      </DialogContent>

      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={submitting} color="inherit">
          Cancel
        </Button>
        <Button
          onClick={handleConfirm}
          variant="contained"
          disabled={submitting}
          startIcon={submitting ? <CircularProgress size={16} color="inherit" /> : <CheckCircleOutlineIcon fontSize="small" />}
          sx={{
            backgroundColor: '#235A36',
            color: '#FFFFFF',
            '&:hover': { backgroundColor: '#1B462A' },
          }}
        >
          {submitting ? 'Approving...' : 'Confirm Approval'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

interface RejectLeaveDialogProps {
  request: LeaveRequest | null;
  onClose: () => void;
  onSuccess: (updatedRequest: LeaveRequest) => void;
  onError: (message: string) => void;
}

export const RejectLeaveDialog: React.FC<RejectLeaveDialogProps> = ({
  request,
  onClose,
  onSuccess,
  onError,
}) => {
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    if (request) {
      setReason('');
      setReasonError(null);
    }
  }, [request]);

  const handleConfirm = async () => {
    if (!request || isSubmittingRef.current || submitting) return;
    const trimmed = reason.trim();
    if (!trimmed) {
      setReasonError('Rejection reason is mandatory.');
      return;
    }
    if (trimmed.length > 500) {
      setReasonError('Rejection reason must not exceed 500 characters.');
      return;
    }

    isSubmittingRef.current = true;
    setSubmitting(true);
    try {
      const res = await apiClient.put<LeaveRequest>(`/api/leave-requests/${request.id}/reject`, {
        reason: trimmed,
      });
      onSuccess(res.data);
    } catch (err: unknown) {
      const parsed = parseApiError(err, 'Unable to reject leave request.');
      onError(parsed.message);
    } finally {
      isSubmittingRef.current = false;
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={Boolean(request)}
      onClose={() => !submitting && onClose()}
      maxWidth="sm"
      fullWidth
      aria-labelledby="reject-leave-dialog-title"
      PaperProps={{
        sx: {
          borderRadius: 2,
          p: 1,
          border: '1px solid #EAE6DF',
        },
      }}
    >
      <DialogTitle
        id="reject-leave-dialog-title"
        sx={{ fontFamily: '"Playfair Display", Georgia, serif', fontWeight: 600, color: '#16181B' }}
      >
        Reject Leave Request
      </DialogTitle>

      <DialogContent>
        {request && (
          <>
            <DialogContentText sx={{ color: '#4B5563', fontSize: '0.9rem', mb: 2 }}>
              Provide a mandatory reason for rejecting{' '}
              <strong>
                {request.employee
                  ? `${request.employee.firstName} ${request.employee.lastName}`
                  : 'this employee'}
              </strong>
              &apos;s <strong>{request.leaveType?.name || 'leave'}</strong> request ({request.startDate} to{' '}
              {request.endDate}). This explanation will be visible to the employee.
            </DialogContentText>

            <TextField
              autoFocus
              required
              fullWidth
              multiline
              rows={3}
              label="Mandatory Rejection Reason"
              placeholder="e.g., Overlapping team coverage gap during release freeze window..."
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                if (reasonError) setReasonError(null);
              }}
              disabled={submitting}
              error={Boolean(reasonError)}
              helperText={reasonError || `${reason.length}/500 characters`}
              inputProps={{ maxLength: 500 }}
            />
          </>
        )}
      </DialogContent>

      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={submitting} color="inherit">
          Cancel
        </Button>
        <Button
          onClick={handleConfirm}
          variant="contained"
          color="error"
          disabled={submitting}
          startIcon={submitting ? <CircularProgress size={16} color="inherit" /> : <CancelOutlinedIcon fontSize="small" />}
          sx={{
            backgroundColor: '#8C2D2D',
            color: '#FFFFFF',
            '&:hover': { backgroundColor: '#702323' },
          }}
        >
          {submitting ? 'Rejecting...' : 'Confirm Rejection'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};
