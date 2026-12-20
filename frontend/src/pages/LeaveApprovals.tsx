import React, { useEffect, useState, useMemo, useCallback, useRef } from 'react';
import {
  Box,
  Card,
  Typography,
  Button,
  Chip,
  Tabs,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  TablePagination,
  Paper,
  TextField,
  InputAdornment,
  MenuItem,
  IconButton,
  Alert,
  Stack,
  Tooltip,
  CircularProgress,
  Avatar,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import ClearIcon from '@mui/icons-material/Clear';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import CancelOutlinedIcon from '@mui/icons-material/CancelOutlined';
import PersonSearchOutlinedIcon from '@mui/icons-material/PersonSearchOutlined';
import PendingActionsOutlinedIcon from '@mui/icons-material/PendingActionsOutlined';
import ErrorOutlineOutlinedIcon from '@mui/icons-material/ErrorOutlineOutlined';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import apiClient from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';
import { Employee, LeaveBalance, LeaveRequest, Page } from '../types';
import LoadingSpinner from '../components/common/LoadingSpinner';
import PageHeader from '../components/common/PageHeader';
import LeaveStatusChip from '../components/common/LeaveStatusChip';
import EmployeeLeaveDrawer from '../components/manager/EmployeeLeaveDrawer';
import TeamLeaveDetailModal from '../components/manager/TeamLeaveDetailModal';
import {
  ApproveLeaveDialog,
  RejectLeaveDialog,
  ApprovalOutcome,
} from '../components/manager/LeaveApprovalDecisionDialogs';
import { getDualApprovalActionState, parseApiError } from '../utils/organizationUtils';

type ApprovalTabFilter =
  | 'PENDING_QUEUE'
  | 'PARTIALLY_APPROVED'
  | 'ALL'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED';

interface RecentBalanceUpdateBanner {
  employeeName: string;
  leaveTypeName: string;
  requestId: number;
  status: string;
  previousAvailable: number | null;
  updatedBalance: LeaveBalance | null;
}

export const LeaveApprovals: React.FC = () => {
  const { employee: currentEmployee, isAdmin, isHR, isManager } = useAuth();
  const { showSuccess, showError } = useNotification();

  // Team leave requests data
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Loading & cache refs to avoid redundant backend fetches across client-side tab switches
  const hasLoadedRef = useRef(false);
  const loadedScopeKeyRef = useRef<string | null>(null);
  const loadedExtraStatusesRef = useRef<Set<string>>(new Set());

  // Filters & Pagination
  const [activeTab, setActiveTab] = useState<ApprovalTabFilter>('PENDING_QUEUE');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedYear, setSelectedYear] = useState<number | 'ALL'>('ALL');
  const [selectedLeaveType, setSelectedLeaveType] = useState<string>('ALL');
  const [page, setPage] = useState<number>(0);
  const [rowsPerPage, setRowsPerPage] = useState<number>(10);

  // Detail modal, employee balance drawer & decision dialogs
  const [detailTarget, setDetailTarget] = useState<LeaveRequest | null>(null);
  const [inspectedEmployee, setInspectedEmployee] = useState<Employee | null>(null);
  const [approveTarget, setApproveTarget] = useState<LeaveRequest | null>(null);
  const [rejectTarget, setRejectTarget] = useState<LeaveRequest | null>(null);

  // Contextual banner displaying verified balance update immediately after approval
  const [balanceUpdateBanner, setBalanceUpdateBanner] = useState<RecentBalanceUpdateBanner | null>(null);

  // Organization approvers (HR / ADMIN) query organization-wide leaves (LEAVE_VIEW_ALL);
  // scoped team managers without global view query their direct team endpoint.
  const useOrganizationQueue = isHR || isAdmin || !isManager;

  const fetchTeamRequests = useCallback(
    async (isRefresh = false, incrementalTabSwitch = false) => {
      const scopeKey = useOrganizationQueue ? `ORG:${selectedYear}` : 'MANAGER';
      const isHistoryTab =
        activeTab === 'APPROVED' || activeTab === 'REJECTED' || activeTab === 'CANCELLED';

      if (incrementalTabSwitch && !isRefresh && loadedScopeKeyRef.current === scopeKey) {
        // Scoped managers receive their entire team history in one request (filtered client-side)
        if (!useOrganizationQueue) {
          return;
        }
        // Global HR/Admin approvers already hold PENDING/PARTIALLY_APPROVED + recent unfiltered rows
        if (!isHistoryTab || loadedExtraStatusesRef.current.has(activeTab)) {
          return;
        }
      }

      if (isRefresh) setRefreshing(true);
      else if (!hasLoadedRef.current) setLoading(true);
      setErrorMsg(null);

      try {
        if (!useOrganizationQueue) {
          const res = await apiClient.get<LeaveRequest[]>('/api/managers/me/leave-requests');
          const sorted = [...(res.data || [])].sort((a, b) =>
            (b.appliedAt || b.startDate || '').localeCompare(a.appliedAt || a.startDate || '')
          );
          loadedScopeKeyRef.current = scopeKey;
          loadedExtraStatusesRef.current = new Set();
          hasLoadedRef.current = true;
          setRequests(sorted);
        } else {
          // Global approvers (HR / ADMIN) fetch organization-wide queue via LEAVE_VIEW_ALL
          const yearParams =
            selectedYear !== 'ALL'
              ? { startDate: `${selectedYear}-01-01`, endDate: `${selectedYear}-12-31` }
              : {};

          const needFullScopeReload = isRefresh || loadedScopeKeyRef.current !== scopeKey;
          if (needFullScopeReload) {
            const requestsToRun = [
              apiClient.get<Page<LeaveRequest>>('/api/leave-requests', {
                params: { status: 'PENDING', page: 0, size: 100, sort: 'appliedAt,desc', ...yearParams },
              }),
              apiClient.get<Page<LeaveRequest>>('/api/leave-requests', {
                params: { status: 'PARTIALLY_APPROVED', page: 0, size: 100, sort: 'appliedAt,desc', ...yearParams },
              }),
              apiClient.get<Page<LeaveRequest>>('/api/leave-requests', {
                params: { page: 0, size: 100, sort: 'appliedAt,desc', ...yearParams },
              }),
            ];
            const nextStatuses = new Set<string>();
            if (isHistoryTab) {
              nextStatuses.add(activeTab);
              requestsToRun.push(
                apiClient.get<Page<LeaveRequest>>('/api/leave-requests', {
                  params: { status: activeTab, page: 0, size: 100, sort: 'appliedAt,desc', ...yearParams },
                })
              );
            }
            const responses = await Promise.all(requestsToRun);
            const mergedMap = new Map<number, LeaveRequest>();
            responses.forEach((resp) => {
              (resp.data?.content || []).forEach((item) => mergedMap.set(item.id, item));
            });
            const sorted = Array.from(mergedMap.values()).sort((a, b) =>
              (b.appliedAt || b.startDate || '').localeCompare(a.appliedAt || a.startDate || '')
            );
            loadedScopeKeyRef.current = scopeKey;
            loadedExtraStatusesRef.current = nextStatuses;
            hasLoadedRef.current = true;
            setRequests(sorted);
          } else if (isHistoryTab && !loadedExtraStatusesRef.current.has(activeTab)) {
            // Incremental load for a previously unvisited history tab without re-fetching PENDING queues
            const res = await apiClient.get<Page<LeaveRequest>>('/api/leave-requests', {
              params: { status: activeTab, page: 0, size: 100, sort: 'appliedAt,desc', ...yearParams },
            });
            loadedExtraStatusesRef.current.add(activeTab);
            setRequests((prev) => {
              const mergedMap = new Map<number, LeaveRequest>();
              prev.forEach((item) => mergedMap.set(item.id, item));
              (res.data?.content || []).forEach((item) => mergedMap.set(item.id, item));
              return Array.from(mergedMap.values()).sort((a, b) =>
                (b.appliedAt || b.startDate || '').localeCompare(a.appliedAt || a.startDate || '')
              );
            });
          }
        }

        if (isRefresh) showSuccess('Approval queue synchronized with backend.');
      } catch (err: unknown) {
        const parsed = parseApiError(err, 'Unable to load team leave requests. Please retry.');
        const rawMsg = (err as { response?: { data?: { message?: string } } })?.response?.data?.message;
        if (parsed.status === 403 && !rawMsg) {
          setErrorMsg('You do not have permission to view team leave requests.');
        } else {
          setErrorMsg(parsed.message);
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [useOrganizationQueue, activeTab, selectedYear, showSuccess]
  );

  useEffect(() => {
    fetchTeamRequests(false, true);
  }, [fetchTeamRequests]);

  const currentYear = new Date().getFullYear();
  const yearOptions = useMemo(() => [currentYear + 1, currentYear, currentYear - 1], [currentYear]);

  const leaveTypeOptions = useMemo(() => {
    const names = new Set<string>();
    requests.forEach((r) => {
      if (r.leaveType?.name) names.add(r.leaveType.name);
    });
    return Array.from(names).sort();
  }, [requests]);

  const pendingCount = useMemo(
    () => requests.filter((r) => r.status === 'PENDING' || r.status === 'PARTIALLY_APPROVED').length,
    [requests]
  );

  const partiallyApprovedCount = useMemo(
    () => requests.filter((r) => r.status === 'PARTIALLY_APPROVED').length,
    [requests]
  );

  const filteredRequests = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return requests.filter((req) => {
      if (activeTab === 'PENDING_QUEUE') {
        if (req.status !== 'PENDING' && req.status !== 'PARTIALLY_APPROVED') return false;
      } else if (activeTab !== 'ALL' && req.status !== activeTab) {
        return false;
      }

      if (selectedYear !== 'ALL' && !req.startDate?.startsWith(String(selectedYear))) {
        return false;
      }

      if (selectedLeaveType !== 'ALL' && req.leaveType?.name !== selectedLeaveType) {
        return false;
      }

      if (!q) return true;
      const empName = `${req.employee?.firstName || ''} ${req.employee?.lastName || ''}`.toLowerCase();
      const empCode = req.employee?.employeeCode?.toLowerCase() || '';
      const dept = req.employee?.department?.name?.toLowerCase() || '';
      const type = req.leaveType?.name?.toLowerCase() || '';
      const reason = req.reason?.toLowerCase() || '';
      const idStr = String(req.id);
      return (
        empName.includes(q) ||
        empCode.includes(q) ||
        dept.includes(q) ||
        type.includes(q) ||
        reason.includes(q) ||
        idStr.includes(q) ||
        req.startDate.includes(q)
      );
    });
  }, [requests, activeTab, selectedYear, selectedLeaveType, searchQuery]);

  const paginatedRequests = useMemo(() => {
    const start = page * rowsPerPage;
    return filteredRequests.slice(start, start + rowsPerPage);
  }, [filteredRequests, page, rowsPerPage]);

  const handleApproveSuccess = async (outcome: ApprovalOutcome) => {
    const { updatedRequest, updatedBalance, previousAvailable } = outcome;
    const empName = updatedRequest.employee
      ? `${updatedRequest.employee.firstName} ${updatedRequest.employee.lastName}`
      : 'Employee';
    const typeName = updatedRequest.leaveType?.name || 'Leave';

    setApproveTarget(null);
    if (detailTarget?.id === updatedRequest.id) {
      setDetailTarget(updatedRequest);
    }

    const newAvailable = updatedBalance
      ? updatedBalance.available ?? updatedBalance.availableDays ?? null
      : null;

    if (updatedRequest.status === 'APPROVED' && newAvailable !== null) {
      showSuccess(`Approved ${empName}'s ${typeName}. Balance updated to ${newAvailable} day(s) available.`);
    } else if (updatedRequest.status === 'PARTIALLY_APPROVED') {
      const awaitingLabel =
        getDualApprovalActionState(updatedRequest, {
          isAdmin,
          isHR,
          isManager,
          currentEmployeeId: currentEmployee?.id,
        }).awaitingCounterpartLabel || 'counterpart sign-off';
      showSuccess(`Sign-off recorded for ${empName}'s request #${updatedRequest.id}. ${awaitingLabel}.`);
    } else {
      showSuccess(`Leave request #${updatedRequest.id} approved successfully.`);
    }

    setBalanceUpdateBanner({
      employeeName: empName,
      leaveTypeName: typeName,
      requestId: updatedRequest.id,
      status: updatedRequest.status,
      previousAvailable,
      updatedBalance,
    });

    await fetchTeamRequests(false);
  };

  const handleRejectSuccess = async (updatedRequest: LeaveRequest) => {
    const empName = updatedRequest.employee
      ? `${updatedRequest.employee.firstName} ${updatedRequest.employee.lastName}`
      : 'Employee';

    setRejectTarget(null);
    if (detailTarget?.id === updatedRequest.id) {
      setDetailTarget(updatedRequest);
    }
    showSuccess(`Rejected ${empName}'s leave request #${updatedRequest.id}.`);
    await fetchTeamRequests(false);
  };

  const handleResetFilters = () => {
    setSearchQuery('');
    setSelectedYear('ALL');
    setSelectedLeaveType('ALL');
    setPage(0);
  };

  if (loading) {
    return <LoadingSpinner message="Loading team leave approval queue..." minHeight="55vh" />;
  }

  const hasFilters = searchQuery.trim() !== '' || selectedYear !== 'ALL' || selectedLeaveType !== 'ALL';

  return (
    <Box sx={{ pb: 4 }}>
      <PageHeader
        category="APPROVAL WORKFLOW"
        title="Team Leave Approvals"
        subtitle="Inspect team leave requests, verify live quota balances, and execute approve or reject decisions."
        action={
          <Stack direction="row" spacing={1.5} alignItems="center">
            <Chip
              icon={<PendingActionsOutlinedIcon style={{ fontSize: 16 }} />}
              label={`${pendingCount} Pending Review`}
              sx={{
                backgroundColor: pendingCount > 0 ? '#FDF8EB' : '#EBF5EE',
                color: pendingCount > 0 ? '#8C6B1C' : '#235A36',
                border: `1px solid ${pendingCount > 0 ? '#F4E3B8' : '#D1E8D7'}`,
                fontWeight: 600,
              }}
            />
            <Tooltip title="Sync approval queue">
              <span>
                <IconButton
                  onClick={() => fetchTeamRequests(true)}
                  disabled={refreshing}
                  size="small"
                  aria-label="Sync approval queue"
                  sx={{
                    border: '1px solid #EAE6DF',
                    backgroundColor: '#FFFFFF',
                    color: '#16181B',
                    '&:hover': { backgroundColor: '#FAF9F6', borderColor: '#B8976C' },
                  }}
                >
                  <RefreshOutlinedIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          </Stack>
        }
      />

      {/* Verified Balance Update Confirmation Banner */}
      {balanceUpdateBanner && (
        <Alert
          severity="success"
          icon={<AccountBalanceWalletOutlinedIcon fontSize="small" />}
          onClose={() => setBalanceUpdateBanner(null)}
          sx={{
            mb: 3,
            backgroundColor: '#EBF5EE',
            color: '#235A36',
            border: '1px solid #D1E8D7',
          }}
        >
          <strong>Decision Applied (Request #{balanceUpdateBanner.requestId}):</strong>{' '}
          {balanceUpdateBanner.employeeName}&apos;s {balanceUpdateBanner.leaveTypeName} status is now{' '}
          <strong>{balanceUpdateBanner.status}</strong>.
          {balanceUpdateBanner.status === 'APPROVED' && balanceUpdateBanner.updatedBalance && (
            <>
              {' '}
              Updated Quota:{' '}
              <strong>
                {balanceUpdateBanner.updatedBalance.available ??
                  balanceUpdateBanner.updatedBalance.availableDays ??
                  0}{' '}
                available
              </strong>{' '}
              /{' '}
              {balanceUpdateBanner.updatedBalance.used ?? balanceUpdateBanner.updatedBalance.usedDays ?? 0}{' '}
              used (
              {balanceUpdateBanner.previousAvailable !== null
                ? `was ${balanceUpdateBanner.previousAvailable} available`
                : 'deducted'}
              ).
            </>
          )}
        </Alert>
      )}

      {/* Backend Error Banner */}
      {errorMsg && (
        <Alert
          severity="error"
          icon={<ErrorOutlineOutlinedIcon fontSize="small" />}
          action={
            <Button color="inherit" size="small" onClick={() => fetchTeamRequests(false)}>
              Retry
            </Button>
          }
          sx={{
            mb: 3,
            backgroundColor: '#FAF0F0',
            color: '#8C2D2D',
            border: '1px solid #ECCACA',
          }}
        >
          {errorMsg}
        </Alert>
      )}

      <Card sx={{ border: '1px solid #EAE6DF', backgroundColor: '#FFFFFF', boxShadow: '0 2px 8px rgba(17, 19, 21, 0.04)' }}>
        {/* Status Filter Tabs */}
        <Box sx={{ borderBottom: '1px solid #EAE6DF', px: { xs: 1, sm: 2 } }}>
          <Tabs
            value={activeTab}
            onChange={(_, val) => {
              setActiveTab(val);
              setPage(0);
            }}
            variant="scrollable"
            scrollButtons="auto"
            sx={{
              '& .MuiTabs-indicator': {
                backgroundColor: '#B8976C',
                height: 2.5,
              },
              '& .MuiTab-root': {
                textTransform: 'none',
                fontWeight: 500,
                fontSize: '0.885rem',
                color: '#6B7280',
                '&.Mui-selected': {
                  color: '#16181B',
                  fontWeight: 600,
                },
              },
            }}
          >
            <Tab label={`Pending Review (${pendingCount})`} value="PENDING_QUEUE" />
            <Tab label={`Partially Approved (${partiallyApprovedCount})`} value="PARTIALLY_APPROVED" />
            <Tab label={`All Requests (${requests.length})`} value="ALL" />
            <Tab label="Approved" value="APPROVED" />
            <Tab label="Rejected" value="REJECTED" />
            <Tab label="Cancelled" value="CANCELLED" />
          </Tabs>
        </Box>

        {/* Search & Filters Bar */}
        <Box
          sx={{
            p: 2.5,
            backgroundColor: '#FAF9F6',
            borderBottom: '1px solid #EAE6DF',
            display: 'flex',
            flexDirection: { xs: 'column', md: 'row' },
            gap: 2,
            alignItems: { xs: 'stretch', md: 'center' },
            justifyContent: 'space-between',
          }}
        >
          <TextField
            size="small"
            placeholder="Search by employee name, code, department, or reason..."
            value={searchQuery}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setPage(0);
            }}
            sx={{ flexGrow: 1, maxWidth: { md: 420 }, backgroundColor: '#FFFFFF' }}
            InputProps={{
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon fontSize="small" sx={{ color: '#6B7280' }} />
                </InputAdornment>
              ),
              endAdornment: searchQuery ? (
                <InputAdornment position="end">
                  <IconButton size="small" onClick={() => setSearchQuery('')} aria-label="clear search">
                    <ClearIcon fontSize="small" />
                  </IconButton>
                </InputAdornment>
              ) : null,
            }}
          />

          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.5} alignItems={{ sm: 'center' }}>
            <TextField
              select
              size="small"
              label="Leave Type"
              value={selectedLeaveType}
              onChange={(e) => {
                setSelectedLeaveType(e.target.value);
                setPage(0);
              }}
              sx={{ minWidth: 160, backgroundColor: '#FFFFFF' }}
            >
              <MenuItem value="ALL">All Types</MenuItem>
              {leaveTypeOptions.map((type) => (
                <MenuItem key={type} value={type}>
                  {type}
                </MenuItem>
              ))}
            </TextField>

            <TextField
              select
              size="small"
              label="Year"
              value={selectedYear}
              onChange={(e) => {
                const v = e.target.value;
                setSelectedYear(v === 'ALL' ? 'ALL' : Number(v));
                setPage(0);
              }}
              sx={{ minWidth: 120, backgroundColor: '#FFFFFF' }}
            >
              <MenuItem value="ALL">All Years</MenuItem>
              {yearOptions.map((yr) => (
                <MenuItem key={yr} value={yr}>
                  {yr}
                </MenuItem>
              ))}
            </TextField>

            {hasFilters && (
              <Button
                size="small"
                onClick={handleResetFilters}
                sx={{ color: '#8C6E45', fontWeight: 600, textTransform: 'none' }}
              >
                Reset
              </Button>
            )}
          </Stack>
        </Box>

        {/* Table Content */}
        <Box sx={{ position: 'relative' }}>
          {refreshing && (
            <Box
              sx={{
                position: 'absolute',
                inset: 0,
                backgroundColor: 'rgba(255, 255, 255, 0.65)',
                zIndex: 2,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <CircularProgress size={28} sx={{ color: '#B8976C' }} />
            </Box>
          )}

          <TableContainer component={Paper} elevation={0}>
            <Table sx={{ minWidth: 820 }}>
              <TableHead sx={{ backgroundColor: '#F7F5F0' }}>
                <TableRow>
                  <TableCell sx={{ fontWeight: 600, fontSize: '0.775rem', color: '#16181B' }}>EMPLOYEE</TableCell>
                  <TableCell sx={{ fontWeight: 600, fontSize: '0.775rem', color: '#16181B' }}>LEAVE TYPE</TableCell>
                  <TableCell sx={{ fontWeight: 600, fontSize: '0.775rem', color: '#16181B' }}>SCHEDULE</TableCell>
                  <TableCell sx={{ fontWeight: 600, fontSize: '0.775rem', color: '#16181B' }}>DAYS</TableCell>
                  <TableCell sx={{ fontWeight: 600, fontSize: '0.775rem', color: '#16181B' }}>REASON</TableCell>
                  <TableCell sx={{ fontWeight: 600, fontSize: '0.775rem', color: '#16181B' }}>STATUS</TableCell>
                  <TableCell align="right" sx={{ fontWeight: 600, fontSize: '0.775rem', color: '#16181B' }}>
                    ACTIONS
                  </TableCell>
                </TableRow>
              </TableHead>
              <TableBody>
                {paginatedRequests.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={7} align="center" sx={{ py: 7, color: '#6B7280' }}>
                      <EventAvailableOutlinedIcon
                        sx={{ fontSize: 40, color: '#B8976C', mb: 1.5, display: 'block', mx: 'auto' }}
                      />
                      <Typography variant="subtitle1" sx={{ fontWeight: 600, color: '#16181B', mb: 0.5 }}>
                        {activeTab === 'PENDING_QUEUE' && !hasFilters
                          ? 'Pending Approval Queue Clear'
                          : 'No Leave Requests Match Criteria'}
                      </Typography>
                      <Typography variant="body2" sx={{ color: '#6B7280', mb: hasFilters ? 2 : 0 }}>
                        {activeTab === 'PENDING_QUEUE' && !hasFilters
                          ? 'There are currently no team leave applications awaiting your approval.'
                          : 'Adjust the status filter or search criteria to inspect other records.'}
                      </Typography>
                      {hasFilters && (
                        <Button
                          size="small"
                          variant="outlined"
                          onClick={handleResetFilters}
                          sx={{ borderColor: '#D4CEBE', color: '#16181B' }}
                        >
                          Clear Filters
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ) : (
                  paginatedRequests.map((req) => {
                    const days = req.requestedDays ?? req.days ?? 1;
                    const dualState = getDualApprovalActionState(req, {
                      isAdmin,
                      isHR,
                      isManager,
                      currentEmployeeId: currentEmployee?.id,
                    });
                    const isActionable = dualState.isPendingOrPartial;
                    const isSelf = dualState.isSelf;

                    return (
                      <TableRow
                        key={req.id}
                        hover
                        onClick={() => setDetailTarget(req)}
                        sx={{ cursor: 'pointer', '&:last-child td': { border: 0 } }}
                      >
                        <TableCell>
                          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25 }}>
                            <Avatar
                              sx={{
                                width: 32,
                                height: 32,
                                bgcolor: 'rgba(184, 151, 108, 0.14)',
                                color: '#8C6E45',
                                fontSize: '0.8rem',
                                fontWeight: 700,
                              }}
                            >
                              {req.employee?.firstName?.charAt(0).toUpperCase() || 'E'}
                            </Avatar>
                            <Box>
                              <Typography variant="body2" sx={{ fontWeight: 600, color: '#16181B' }}>
                                {req.employee
                                  ? `${req.employee.firstName} ${req.employee.lastName}`
                                  : 'Team Member'}
                              </Typography>
                              <Typography variant="caption" sx={{ color: '#6B7280' }}>
                                {req.employee?.employeeCode}
                                {req.employee?.department?.name ? ` · ${req.employee.department.name}` : ''}
                              </Typography>
                            </Box>
                          </Box>
                        </TableCell>

                        <TableCell>
                          <Typography variant="body2" sx={{ fontWeight: 500, color: '#16181B' }}>
                            {req.leaveType?.name || 'Leave'}
                          </Typography>
                          {req.requiresDualApproval && (
                            <Chip
                              label="Dual Approval"
                              size="small"
                              sx={{
                                mt: 0.25,
                                height: 18,
                                fontSize: '0.65rem',
                                bgcolor: 'rgba(184, 151, 108, 0.14)',
                                color: '#8C6E45',
                                fontWeight: 600,
                              }}
                            />
                          )}
                        </TableCell>

                        <TableCell sx={{ color: '#4B5563', fontSize: '0.85rem' }}>
                          {req.startDate} to {req.endDate}
                        </TableCell>

                        <TableCell sx={{ fontWeight: 600 }}>
                          {days} {days === 1 ? 'day' : 'days'}
                        </TableCell>

                        <TableCell
                          sx={{
                            color: '#6B7280',
                            maxWidth: 210,
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {req.reason || '—'}
                        </TableCell>

                        <TableCell>
                          <LeaveStatusChip status={req.status} />
                        </TableCell>

                        <TableCell align="right" onClick={(e) => e.stopPropagation()}>
                          <Stack direction="row" spacing={0.75} justifyContent="flex-end" alignItems="center">
                            <Tooltip title="View request details & audit trail">
                              <IconButton
                                size="small"
                                onClick={() => setDetailTarget(req)}
                                aria-label={`View details for ${
                                  req.employee
                                    ? `${req.employee.firstName} ${req.employee.lastName}`
                                    : `request ${req.id}`
                                }`}
                                sx={{
                                  border: '1px solid #EAE6DF',
                                  color: '#4B5563',
                                  '&:hover': { borderColor: '#B8976C', color: '#16181B' },
                                }}
                              >
                                <VisibilityOutlinedIcon fontSize="small" />
                              </IconButton>
                            </Tooltip>

                            {req.employee && (
                              <Tooltip title="Inspect employee leave balances">
                                <IconButton
                                  size="small"
                                  onClick={() => setInspectedEmployee(req.employee!)}
                                  aria-label={`Inspect leave balances for ${req.employee.firstName} ${req.employee.lastName}`}
                                  sx={{
                                    border: '1px solid #EAE6DF',
                                    color: '#4B5563',
                                    '&:hover': { borderColor: '#B8976C', color: '#16181B' },
                                  }}
                                >
                                  <PersonSearchOutlinedIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>
                            )}

                            {isActionable && (
                              dualState.alreadySignedByCurrentRole && !isSelf ? (
                                <Tooltip
                                  title={
                                    dualState.awaitingCounterpartLabel ||
                                    'Signed off by your role stage'
                                  }
                                >
                                  <Chip
                                    size="small"
                                    label={dualState.awaitingCounterpartLabel || 'Stage Signed Off'}
                                    sx={{
                                      height: 24,
                                      fontSize: '0.7rem',
                                      fontWeight: 600,
                                      backgroundColor: '#FAF9F6',
                                      color: '#8C6E45',
                                      border: '1px solid #EAE6DF',
                                    }}
                                  />
                                </Tooltip>
                              ) : (
                                <>
                                  <Tooltip
                                    title={
                                      isSelf
                                        ? 'Segregation of duties: Cannot approve own leave request'
                                        : 'Approve request'
                                    }
                                  >
                                    <span>
                                      <Button
                                        size="small"
                                        variant="contained"
                                        disabled={isSelf}
                                        startIcon={<CheckCircleOutlineIcon style={{ fontSize: 15 }} />}
                                        onClick={() => setApproveTarget(req)}
                                        sx={{
                                          fontSize: '0.725rem',
                                          py: 0.35,
                                          px: 1.25,
                                          backgroundColor: '#235A36',
                                          color: '#FFFFFF',
                                          '&:hover': { backgroundColor: '#1B462A' },
                                        }}
                                      >
                                        Approve
                                      </Button>
                                    </span>
                                  </Tooltip>

                                  <Tooltip
                                    title={
                                      isSelf
                                        ? 'Segregation of duties: Cannot reject own leave request'
                                        : 'Reject request with mandatory reason'
                                    }
                                  >
                                    <span>
                                      <Button
                                        size="small"
                                        variant="outlined"
                                        disabled={isSelf}
                                        startIcon={<CancelOutlinedIcon style={{ fontSize: 15 }} />}
                                        onClick={() => setRejectTarget(req)}
                                        sx={{
                                          fontSize: '0.725rem',
                                          py: 0.35,
                                          px: 1.25,
                                          borderColor: '#ECCACA',
                                          color: '#8C2D2D',
                                          '&:hover': { backgroundColor: '#FAF0F0', borderColor: '#8C2D2D' },
                                        }}
                                      >
                                        Reject
                                      </Button>
                                    </span>
                                  </Tooltip>
                                </>
                              )
                            )}
                          </Stack>
                        </TableCell>
                      </TableRow>
                    );
                  })
                )}
              </TableBody>
            </Table>
          </TableContainer>

          <TablePagination
            component="div"
            count={filteredRequests.length}
            page={page}
            onPageChange={(_, newPage) => setPage(newPage)}
            rowsPerPage={rowsPerPage}
            onRowsPerPageChange={(e) => {
              setRowsPerPage(parseInt(e.target.value, 10));
              setPage(0);
            }}
            rowsPerPageOptions={[5, 10, 25]}
            sx={{ borderTop: '1px solid #EAE6DF', backgroundColor: '#FAF9F6' }}
          />
        </Box>
      </Card>

      {/* Request Details Modal with Live Balance & Audit Trail */}
      <TeamLeaveDetailModal
        request={detailTarget}
        currentEmployeeId={currentEmployee?.id}
        onClose={() => setDetailTarget(null)}
        onApproveClick={(req) => setApproveTarget(req)}
        onRejectClick={(req) => setRejectTarget(req)}
      />

      {/* Employee Leave Balances & History Drawer */}
      <EmployeeLeaveDrawer employee={inspectedEmployee} onClose={() => setInspectedEmployee(null)} />

      {/* Confirmation Dialogs with Real-Time Balance Preview & Updates */}
      <ApproveLeaveDialog
        request={approveTarget}
        onClose={() => setApproveTarget(null)}
        onSuccess={handleApproveSuccess}
        onError={showError}
      />

      <RejectLeaveDialog
        request={rejectTarget}
        onClose={() => setRejectTarget(null)}
        onSuccess={handleRejectSuccess}
        onError={showError}
      />
    </Box>
  );
};

export default LeaveApprovals;
