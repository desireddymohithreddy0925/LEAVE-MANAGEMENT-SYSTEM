import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Box,
  Typography,
  IconButton,
  Button,
  Chip,
  Stack,
  Divider,
  LinearProgress,
  CircularProgress,
  Alert,
  Grid,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import DateRangeOutlinedIcon from '@mui/icons-material/DateRangeOutlined';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import CancelOutlinedIcon from '@mui/icons-material/CancelOutlined';
import VerifiedUserOutlinedIcon from '@mui/icons-material/VerifiedUserOutlined';
import apiClient from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { getDualApprovalActionState } from '../../utils/organizationUtils';
import { LeaveBalance, LeaveRequest, LeaveSignoff } from '../../types';
import LeaveStatusChip from '../common/LeaveStatusChip';
import { findMatchingLeaveBalance } from './LeaveApprovalDecisionDialogs';

interface TeamLeaveDetailModalProps {
  request: LeaveRequest | null;
  currentEmployeeId?: number | null;
  onClose: () => void;
  onApproveClick?: (request: LeaveRequest) => void;
  onRejectClick?: (request: LeaveRequest) => void;
}

const formatDateTime = (isoStr?: string): string => {
  if (!isoStr) return '—';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return isoStr;
  return d.toLocaleString(undefined, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const TeamLeaveDetailModal: React.FC<TeamLeaveDetailModalProps> = ({
  request,
  currentEmployeeId,
  onClose,
  onApproveClick,
  onRejectClick,
}) => {
  const { isAdmin, isHR, isManager, employee: authEmployee } = useAuth();
  const [detailedRequest, setDetailedRequest] = useState<LeaveRequest | null>(request);
  const [signoffs, setSignoffs] = useState<LeaveSignoff[]>([]);
  const [matchingBalance, setMatchingBalance] = useState<LeaveBalance | null>(null);
  const [loadingExtras, setLoadingExtras] = useState(false);

  useEffect(() => {
    setDetailedRequest(request);
    if (!request) {
      setSignoffs([]);
      setMatchingBalance(null);
      return;
    }

    let cancelled = false;
    const loadFullContext = async () => {
      setLoadingExtras(true);
      const leaveYear = request.startDate ? Number(request.startDate.slice(0, 4)) : new Date().getFullYear();

      try {
        const [reqRes, signoffRes, balRes] = await Promise.all([
          apiClient.get<LeaveRequest>(`/api/leave-requests/${request.id}`).catch(() => ({ data: request })),
          apiClient.get<LeaveSignoff[]>(`/api/leave-requests/${request.id}/signoffs`).catch(() => ({ data: [] })),
          request.employee?.id
            ? apiClient
                .get<LeaveBalance[]>(`/api/leave-balances/employee/${request.employee.id}`, {
                  params: { year: leaveYear },
                })
                .catch(() => ({ data: [] as LeaveBalance[] }))
            : Promise.resolve({ data: [] as LeaveBalance[] }),
        ]);

        if (!cancelled) {
          const freshReq = reqRes.data || request;
          setDetailedRequest(freshReq);
          setSignoffs(
            (signoffRes.data && signoffRes.data.length > 0 ? signoffRes.data : freshReq.signoffs) || []
          );
          setMatchingBalance(findMatchingLeaveBalance(balRes.data || [], freshReq));
        }
      } finally {
        if (!cancelled) setLoadingExtras(false);
      }
    };

    loadFullContext();
    return () => {
      cancelled = true;
    };
  }, [request]);

  const activeReq = detailedRequest || request;
  const effectiveEmployeeId = currentEmployeeId ?? authEmployee?.id;
  const decisionState = activeReq
    ? getDualApprovalActionState(activeReq, {
        isAdmin,
        isHR,
        isManager,
        currentEmployeeId: effectiveEmployeeId,
      })
    : null;
  const isActionable = Boolean(decisionState?.isPendingOrPartial);
  const isSelfRequest = Boolean(decisionState?.isSelf);
  const alreadySignedStage = Boolean(decisionState?.alreadySignedByCurrentRole);

  const requestedDays = activeReq ? activeReq.requestedDays ?? activeReq.days ?? 1 : 0;
  const avail = matchingBalance ? matchingBalance.available ?? matchingBalance.availableDays ?? 0 : null;
  const used = matchingBalance ? matchingBalance.used ?? matchingBalance.usedDays ?? 0 : null;
  const total = matchingBalance
    ? matchingBalance.total ?? matchingBalance.totalDays ?? (avail !== null && used !== null ? avail + used : 0)
    : null;
  const utilizationPct =
    total && total > 0 && used !== null ? Math.min(100, Math.round((used / total) * 100)) : 0;

  return (
    <Dialog
      open={Boolean(request)}
      onClose={onClose}
      maxWidth="md"
      fullWidth
      aria-labelledby="team-leave-detail-dialog-title"
      PaperProps={{
        sx: {
          borderRadius: 2,
          border: '1px solid #EAE6DF',
        },
      }}
    >
      <DialogTitle
        component="div"
        id="team-leave-detail-dialog-header"
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 1.5,
          borderBottom: '1px solid #EAE6DF',
          backgroundColor: '#FAF9F6',
          pb: 2,
        }}
      >
        <Box>
          <Typography
            variant="caption"
            sx={{ color: '#B8976C', fontWeight: 700, letterSpacing: '0.12em', display: 'block' }}
          >
            LEAVE REQUEST #{activeReq?.id} · APPROVAL INSPECTION
          </Typography>
          <Typography
            id="team-leave-detail-dialog-title"
            component="h2"
            variant="h6"
            sx={{ fontFamily: '"Playfair Display", Georgia, serif', fontWeight: 600, color: '#16181B' }}
          >
            {activeReq?.employee
              ? `${activeReq.employee.firstName} ${activeReq.employee.lastName}`
              : 'Team Member'}{' '}
            — {activeReq?.leaveType?.name || 'Leave'}
          </Typography>
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          {activeReq && <LeaveStatusChip status={activeReq.status} />}
          <IconButton size="small" onClick={onClose} aria-label="close details">
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>
      </DialogTitle>

      <DialogContent sx={{ pt: 3 }}>
        {loadingExtras && (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2, color: '#6B7280' }}>
            <CircularProgress size={16} sx={{ color: '#B8976C' }} />
            <Typography variant="caption">Loading live employee quota and approval trail...</Typography>
          </Box>
        )}

        {activeReq && (
          <Stack spacing={2.5}>
            {/* Employee Metadata & Schedule Card */}
            <Box
              sx={{
                p: 2,
                backgroundColor: '#FAF9F6',
                border: '1px solid #EAE6DF',
                borderRadius: 1.5,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 2,
              }}
            >
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                <DateRangeOutlinedIcon sx={{ color: '#B8976C' }} />
                <Box>
                  <Typography variant="caption" sx={{ color: '#6B7280', display: 'block' }}>
                    {activeReq.employee?.employeeCode ? `${activeReq.employee.employeeCode} · ` : ''}
                    {activeReq.employee?.department?.name || 'Department'}
                  </Typography>
                  <Typography variant="body2" sx={{ fontWeight: 600, color: '#16181B' }}>
                    {activeReq.startDate} to {activeReq.endDate}
                  </Typography>
                </Box>
              </Box>
              <Stack direction="row" spacing={1} alignItems="center">
                {activeReq.requiresDualApproval && (
                  <Chip
                    size="small"
                    label="Dual Approval Required"
                    sx={{
                      backgroundColor: 'rgba(184, 151, 108, 0.14)',
                      color: '#8C6E45',
                      fontWeight: 600,
                      fontSize: '0.7rem',
                    }}
                  />
                )}
                <Chip
                  label={`${requestedDays} Working Day${requestedDays === 1 ? '' : 's'}`}
                  size="small"
                  sx={{ backgroundColor: '#111315', color: '#FAF9F6', fontWeight: 600 }}
                />
              </Stack>
            </Box>

            {/* Business Reason */}
            <Box>
              <Typography variant="caption" sx={{ color: '#6B7280', fontWeight: 600, display: 'block', mb: 0.5 }}>
                BUSINESS REASON & HANDOVER NOTES
              </Typography>
              <Typography
                variant="body2"
                sx={{
                  color: '#16181B',
                  p: 1.5,
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #EAE6DF',
                  borderRadius: 1,
                  whiteSpace: 'pre-wrap',
                }}
              >
                {activeReq.reason || 'No reason provided.'}
              </Typography>
            </Box>

            {/* Rejection Reason Alert if rejected */}
            {activeReq.status === 'REJECTED' && activeReq.rejectionReason && (
              <Alert
                severity="error"
                sx={{
                  backgroundColor: '#FAF0F0',
                  color: '#8C2D2D',
                  border: '1px solid #ECCACA',
                }}
              >
                <strong>Rejection Reason:</strong> {activeReq.rejectionReason}
              </Alert>
            )}

            {/* Live Employee Balance Card */}
            <Box
              sx={{
                p: 2,
                backgroundColor: '#FFFFFF',
                border: '1px solid #EAE6DF',
                borderRadius: 1.5,
              }}
            >
              <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', mb: 1.25 }}>
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                  <AccountBalanceWalletOutlinedIcon sx={{ fontSize: 18, color: '#B8976C' }} />
                  <Typography
                    variant="caption"
                    sx={{ color: '#B8976C', fontWeight: 700, letterSpacing: '0.1em' }}
                  >
                    EMPLOYEE QUOTA BALANCE ({matchingBalance?.year || activeReq.startDate?.slice(0, 4)})
                  </Typography>
                </Box>
                {avail !== null && total !== null && (
                  <Chip
                    size="small"
                    label={`${avail} available of ${total} total`}
                    sx={{
                      height: 20,
                      fontSize: '0.7rem',
                      fontWeight: 600,
                      backgroundColor: avail >= requestedDays ? '#EBF5EE' : '#FAF0F0',
                      color: avail >= requestedDays ? '#235A36' : '#8C2D2D',
                    }}
                  />
                )}
              </Box>

              {matchingBalance && used !== null && total !== null ? (
                <>
                  <LinearProgress
                    variant="determinate"
                    value={utilizationPct}
                    sx={{
                      height: 6,
                      borderRadius: 3,
                      backgroundColor: '#F3EFEA',
                      '& .MuiLinearProgress-bar': {
                        backgroundColor: utilizationPct > 80 ? '#8C2D2D' : '#B8976C',
                        borderRadius: 3,
                      },
                    }}
                  />
                  <Typography variant="caption" sx={{ color: '#6B7280', display: 'block', mt: 0.75 }}>
                    Used: <strong>{used} days</strong> ({utilizationPct}% of {total}-day allocation)
                    {activeReq.status === 'APPROVED' && ' · Deduction already applied'}
                  </Typography>
                </>
              ) : (
                <Typography variant="caption" sx={{ color: '#6B7280' }}>
                  No balance record retrieved for this leave category and year.
                </Typography>
              )}
            </Box>

            {/* Approval Sign-off Trail */}
            <Box>
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, mb: 1 }}>
                <VerifiedUserOutlinedIcon sx={{ fontSize: 16, color: '#B8976C' }} />
                <Typography variant="caption" sx={{ color: '#6B7280', fontWeight: 700 }}>
                  APPROVAL AUDIT & SIGN-OFF TRAIL
                </Typography>
              </Box>

              <Grid container spacing={1.5}>
                <Grid item xs={12} sm={4}>
                  <Box sx={{ p: 1.5, border: '1px solid #EAE6DF', borderRadius: 1 }}>
                    <Typography variant="caption" sx={{ color: '#6B7280', display: 'block' }}>
                      Submitted On
                    </Typography>
                    <Typography variant="body2" sx={{ fontWeight: 500, color: '#16181B' }}>
                      {formatDateTime(activeReq.appliedAt || activeReq.createdAt)}
                    </Typography>
                  </Box>
                </Grid>
                <Grid item xs={12} sm={4}>
                  <Box sx={{ p: 1.5, border: '1px solid #EAE6DF', borderRadius: 1 }}>
                    <Typography variant="caption" sx={{ color: '#6B7280', display: 'block' }}>
                      Manager Sign-Off
                    </Typography>
                    <Typography variant="body2" sx={{ fontWeight: 500, color: '#16181B' }}>
                      {activeReq.managerApprovalStatus || activeReq.status}
                      {activeReq.managerApprovedByEmail ? ` (${activeReq.managerApprovedByEmail})` : ''}
                    </Typography>
                  </Box>
                </Grid>
                <Grid item xs={12} sm={4}>
                  <Box sx={{ p: 1.5, border: '1px solid #EAE6DF', borderRadius: 1 }}>
                    <Typography variant="caption" sx={{ color: '#6B7280', display: 'block' }}>
                      HR Dual Sign-Off
                    </Typography>
                    <Typography variant="body2" sx={{ fontWeight: 500, color: '#16181B' }}>
                      {activeReq.requiresDualApproval
                        ? `${activeReq.hrApprovalStatus || 'PENDING'}${
                            activeReq.hrApprovedByEmail ? ` (${activeReq.hrApprovedByEmail})` : ''
                          }`
                        : 'Not Required'}
                    </Typography>
                  </Box>
                </Grid>
              </Grid>

              {signoffs.length > 0 && (
                <Stack spacing={1} sx={{ mt: 1.5 }}>
                  {signoffs.map((s) => (
                    <Box
                      key={s.id}
                      sx={{
                        px: 1.5,
                        py: 1,
                        borderRadius: 1,
                        backgroundColor: '#FAF9F6',
                        border: '1px solid #EAE6DF',
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        flexWrap: 'wrap',
                        gap: 1,
                      }}
                    >
                      <Typography variant="caption" sx={{ color: '#16181B' }}>
                        <strong>{s.approverRole}</strong> ({s.approverEmail || 'Approver'}) — {s.comments || s.status}
                      </Typography>
                      <Typography variant="caption" sx={{ color: '#6B7280' }}>
                        {formatDateTime(s.signedAt)}
                      </Typography>
                    </Box>
                  ))}
                </Stack>
              )}
            </Box>

            {isSelfRequest && isActionable && (
              <Alert
                severity="warning"
                sx={{
                  backgroundColor: '#FDF8EB',
                  color: '#8C6B1C',
                  border: '1px solid #F4E3B8',
                  fontSize: '0.825rem',
                }}
              >
                Segregation of duties policy prevents approving or rejecting your own leave application.
              </Alert>
            )}

            {!isSelfRequest && alreadySignedStage && isActionable && (
              <Alert
                severity="info"
                sx={{
                  backgroundColor: '#FAF9F6',
                  color: '#334155',
                  border: '1px solid #EAE6DF',
                  fontSize: '0.825rem',
                }}
              >
                Your role stage approval has already been recorded.{' '}
                {decisionState?.awaitingCounterpartLabel
                  ? `${decisionState.awaitingCounterpartLabel}.`
                  : 'Awaiting counterpart dual approval.'}
              </Alert>
            )}
          </Stack>
        )}
      </DialogContent>

      <Divider sx={{ borderColor: '#EAE6DF' }} />
      <DialogActions sx={{ px: 3, py: 2, justifyContent: 'space-between' }}>
        <Stack direction="row" spacing={1.5}>
          {isActionable && activeReq && onApproveClick && (
            <Button
              variant="contained"
              size="small"
              disabled={isSelfRequest || alreadySignedStage}
              startIcon={<CheckCircleOutlineIcon fontSize="small" />}
              onClick={() => onApproveClick(activeReq)}
              sx={{
                backgroundColor: '#235A36',
                color: '#FFFFFF',
                '&:hover': { backgroundColor: '#1B462A' },
              }}
            >
              Approve
            </Button>
          )}
          {isActionable && activeReq && onRejectClick && (
            <Button
              variant="outlined"
              size="small"
              color="error"
              disabled={isSelfRequest || alreadySignedStage}
              startIcon={<CancelOutlinedIcon fontSize="small" />}
              onClick={() => onRejectClick(activeReq)}
              sx={{
                borderColor: '#ECCACA',
                color: '#8C2D2D',
                '&:hover': { backgroundColor: '#FAF0F0', borderColor: '#8C2D2D' },
              }}
            >
              Reject
            </Button>
          )}
        </Stack>
        <Button onClick={onClose} sx={{ color: '#16181B', fontWeight: 600 }}>
          Close
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default TeamLeaveDetailModal;
