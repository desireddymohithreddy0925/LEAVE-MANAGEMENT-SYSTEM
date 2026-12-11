import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Grid,
  IconButton,
  Paper,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined';
import CategoryOutlinedIcon from '@mui/icons-material/CategoryOutlined';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import SecurityOutlinedIcon from '@mui/icons-material/SecurityOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import BusinessOutlinedIcon from '@mui/icons-material/BusinessOutlined';
import PendingActionsOutlinedIcon from '@mui/icons-material/PendingActionsOutlined';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import CancelOutlinedIcon from '@mui/icons-material/CancelOutlined';
import SearchIcon from '@mui/icons-material/Search';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import { useNavigate } from 'react-router-dom';
import apiClient from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';
import {
  AuditLogEntry,
  AuthorizationAuditEntry,
  Department,
  Employee,
  LeaveBalance,
  LeaveRequest,
  LeaveType,
  LoginHistoryEntry,
  Page,
  SecurityEventEntry,
  SecurityEventSummary,
  UserAccount,
} from '../types';
import { parseApiError } from '../utils/organizationUtils';
import PageHeader from '../components/common/PageHeader';
import LoadingSpinner from '../components/common/LoadingSpinner';

type TelemetryTab = 'SECURITY_EVENTS' | 'AUDIT_LOGS' | 'AUTH_DECISIONS' | 'LOGIN_HISTORY';

const formatTimestamp = (iso?: string | null): string => {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const severityStyle = (severity: string) => {
  if (severity === 'CRITICAL' || severity === 'HIGH') {
    return { bg: '#FAF0F0', color: '#8C2D2D', border: '#ECCACA' };
  }
  if (severity === 'MEDIUM') {
    return { bg: '#FDF8EB', color: '#8C6B1C', border: '#F4E3B8' };
  }
  return { bg: '#F3F4F6', color: '#4B5563', border: '#E5E7EB' };
};

const statusStyle = (status: string) => {
  if (status === 'OPEN') return { bg: '#FAF0F0', color: '#8C2D2D' };
  if (status === 'INVESTIGATING') return { bg: '#FDF8EB', color: '#8C6B1C' };
  if (status === 'RESOLVED') return { bg: '#EBF5EE', color: '#235A36' };
  if (status === 'FALSE_POSITIVE') return { bg: '#EEF2FF', color: '#3730A3' };
  return { bg: '#F3F4F6', color: '#4B5563' };
};

export const AdminDashboard: React.FC = () => {
  const navigate = useNavigate();
  const { isAdmin, isHR } = useAuth();
  const { showSuccess, showError } = useNotification();

  const hasWorkforceAccess = isAdmin || isHR;

  const [telemetryTab, setTelemetryTab] = useState<TelemetryTab>('SECURITY_EVENTS');
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [telemetryWarnings, setTelemetryWarnings] = useState<string[]>([]);

  // Executive KPIs
  const [totalEmployees, setTotalEmployees] = useState<number>(0);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [balances, setBalances] = useState<LeaveBalance[]>([]);
  const [pendingLeaveCount, setPendingLeaveCount] = useState<number>(0);
  const [partialLeaveCount, setPartialLeaveCount] = useState<number>(0);
  const [approvedLeaveCount, setApprovedLeaveCount] = useState<number>(0);
  const [securitySummary, setSecuritySummary] = useState<SecurityEventSummary | null>(null);
  const [lockedUsers, setLockedUsers] = useState<UserAccount[]>([]);

  // Telemetry Feeds
  const [securityEvents, setSecurityEvents] = useState<SecurityEventEntry[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([]);
  const [authAudits, setAuthAudits] = useState<AuthorizationAuditEntry[]>([]);
  const [loginHistory, setLoginHistory] = useState<LoginHistoryEntry[]>([]);

  // Security Event Resolution Dialog
  const [resolveTarget, setResolveTarget] = useState<SecurityEventEntry | null>(null);
  const [resolveNotes, setResolveNotes] = useState<string>('Incident reviewed and mitigated');
  const [actionBusy, setActionBusy] = useState<boolean>(false);

  const loadDashboard = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setErrorMsg(null);
    setTelemetryWarnings([]);

    const warnings: string[] = [];
    const safeFetch = async <T,>(
      label: string,
      request: Promise<{ data: T }>,
      fallback: T
    ): Promise<T> => {
      try {
        const res = await request;
        return res.data;
      } catch (err) {
        const parsed = parseApiError(err, `Failed to load ${label}.`);
        warnings.push(`${label}: ${parsed.message}`);
        return fallback;
      }
    };

    try {
      const [
        empTotal,
        deptList,
        typeList,
        balList,
        pendingTotal,
        partialTotal,
        approvedTotal,
        secSummaryData,
        secEventsPage,
        auditPage,
        authPage,
        loginPage,
        lockedPage,
      ] = await Promise.all([
        hasWorkforceAccess
          ? safeFetch(
              'Employees KPI',
              apiClient.get<Page<Employee>>('/api/employees', { params: { page: 0, size: 1 } }),
              { content: [], totalElements: 0, totalPages: 0, number: 0, size: 1 }
            ).then((p) => p?.totalElements ?? 0)
          : Promise.resolve(0),
        hasWorkforceAccess
          ? safeFetch('Departments KPI', apiClient.get<Department[]>('/api/departments'), [])
          : Promise.resolve([] as Department[]),
        hasWorkforceAccess
          ? safeFetch('Leave Types KPI', apiClient.get<LeaveType[]>('/api/leave-types'), [])
          : Promise.resolve([] as LeaveType[]),
        hasWorkforceAccess
          ? safeFetch('Leave Balances KPI', apiClient.get<LeaveBalance[]>('/api/leave-balances'), [])
          : Promise.resolve([] as LeaveBalance[]),
        hasWorkforceAccess
          ? safeFetch(
              'Pending Leave Queue',
              apiClient.get<Page<LeaveRequest>>('/api/leave-requests', {
                params: { status: 'PENDING', page: 0, size: 1 },
              }),
              { content: [], totalElements: 0, totalPages: 0, number: 0, size: 1 }
            ).then((p) => p?.totalElements ?? 0)
          : Promise.resolve(0),
        hasWorkforceAccess
          ? safeFetch(
              'Partially Approved Queue',
              apiClient.get<Page<LeaveRequest>>('/api/leave-requests', {
                params: { status: 'PARTIALLY_APPROVED', page: 0, size: 1 },
              }),
              { content: [], totalElements: 0, totalPages: 0, number: 0, size: 1 }
            ).then((p) => p?.totalElements ?? 0)
          : Promise.resolve(0),
        hasWorkforceAccess
          ? safeFetch(
              'Approved Leave Count',
              apiClient.get<Page<LeaveRequest>>('/api/leave-requests', {
                params: { status: 'APPROVED', page: 0, size: 1 },
              }),
              { content: [], totalElements: 0, totalPages: 0, number: 0, size: 1 }
            ).then((p) => p?.totalElements ?? 0)
          : Promise.resolve(0),
        safeFetch<SecurityEventSummary | null>(
          'Security Event Summary',
          apiClient.get<SecurityEventSummary>('/api/security-events/summary'),
          null
        ),
        safeFetch<Page<SecurityEventEntry>>(
          'Security Incidents',
          apiClient.get<Page<SecurityEventEntry>>('/api/security-events', {
            params: { page: 0, size: 10, sort: 'createdAt,desc' },
          }),
          { content: [], totalElements: 0, totalPages: 0, number: 0, size: 10 }
        ),
        safeFetch<Page<AuditLogEntry>>(
          'System Audit Logs',
          apiClient.get<Page<AuditLogEntry>>('/api/audit-logs', {
            params: { page: 0, size: 12, sort: 'timestamp,desc' },
          }),
          { content: [], totalElements: 0, totalPages: 0, number: 0, size: 12 }
        ),
        safeFetch<Page<AuthorizationAuditEntry>>(
          'Authorization Decisions',
          apiClient.get<Page<AuthorizationAuditEntry>>('/api/audit-logs/authorization', {
            params: { page: 0, size: 12, sort: 'timestamp,desc' },
          }),
          { content: [], totalElements: 0, totalPages: 0, number: 0, size: 12 }
        ),
        safeFetch<Page<LoginHistoryEntry>>(
          'Login History',
          apiClient.get<Page<LoginHistoryEntry>>('/api/login-history', {
            params: { page: 0, size: 12, sort: 'loginTime,desc' },
          }),
          { content: [], totalElements: 0, totalPages: 0, number: 0, size: 12 }
        ),
        safeFetch<Page<UserAccount>>(
          'Locked User Accounts',
          apiClient.get<Page<UserAccount>>('/api/users', {
            params: { locked: true, page: 0, size: 10 },
          }),
          { content: [], totalElements: 0, totalPages: 0, number: 0, size: 10 }
        ),
      ]);

      setTotalEmployees(empTotal);
      setDepartments(deptList || []);
      setLeaveTypes(typeList || []);
      setBalances(balList || []);
      setPendingLeaveCount(pendingTotal);
      setPartialLeaveCount(partialTotal);
      setApprovedLeaveCount(approvedTotal);
      setSecuritySummary(secSummaryData);
      setSecurityEvents(secEventsPage?.content || []);
      setAuditLogs(auditPage?.content || []);
      setAuthAudits(authPage?.content || []);
      setLoginHistory(loginPage?.content || []);
      setLockedUsers(lockedPage?.content || []);
      setTelemetryWarnings(warnings);
    } catch (err) {
      const parsed = parseApiError(err, 'Failed to load administrative dashboard data.');
      setErrorMsg(parsed.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [hasWorkforceAccess]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  const activeLeaveTypesCount = useMemo(
    () => leaveTypes.filter((lt) => lt.active).length,
    [leaveTypes]
  );

  const currentYear = new Date().getFullYear();
  const balanceHealth = useMemo(() => {
    const currentYearBalances = balances.filter((b) => b.year === currentYear);
    const total = currentYearBalances.reduce((s, b) => s + (b.total ?? b.totalDays ?? 0), 0);
    const used = currentYearBalances.reduce((s, b) => s + (b.used ?? b.usedDays ?? 0), 0);
    return {
      records: currentYearBalances.length,
      total,
      used,
    };
  }, [balances, currentYear]);

  const handleInvestigateEvent = async (eventId: number) => {
    setActionBusy(true);
    try {
      await apiClient.post(`/api/security-events/${eventId}/investigate`, null, {
        params: { notes: 'Marked under investigation from Admin Dashboard' },
      });
      showSuccess(`Security incident #${eventId} marked as INVESTIGATING.`);
      loadDashboard(true);
    } catch (err) {
      const parsed = parseApiError(err, 'Unable to update security incident status.');
      showError(parsed.message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleResolveEvent = async () => {
    if (!resolveTarget) return;
    setActionBusy(true);
    try {
      await apiClient.post(`/api/security-events/${resolveTarget.id}/resolve`, null, {
        params: { notes: resolveNotes.trim() || 'Incident resolved and mitigated' },
      });
      showSuccess(`Security incident #${resolveTarget.id} resolved.`);
      setResolveTarget(null);
      loadDashboard(true);
    } catch (err) {
      const parsed = parseApiError(err, 'Unable to resolve security incident.');
      showError(parsed.message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleFalsePositiveEvent = async (eventId: number) => {
    setActionBusy(true);
    try {
      await apiClient.post(`/api/security-events/${eventId}/false-positive`, null, {
        params: { notes: 'Marked false positive from Admin Dashboard' },
      });
      showSuccess(`Security incident #${eventId} marked as FALSE_POSITIVE.`);
      loadDashboard(true);
    } catch (err) {
      const parsed = parseApiError(err, 'Unable to update security incident status.');
      showError(parsed.message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleQuickUnlock = async (user: UserAccount) => {
    setActionBusy(true);
    try {
      await apiClient.put(`/api/users/${user.id}/unlock`);
      showSuccess(`Unlocked account ${user.email}.`);
      loadDashboard(true);
    } catch (err) {
      const parsed = parseApiError(err, 'Failed to unlock user account.');
      showError(parsed.message);
    } finally {
      setActionBusy(false);
    }
  };

  const adminModules = [
    ...(hasWorkforceAccess
      ? [
          {
            title: 'Leave Types',
            description: `${activeLeaveTypesCount} active / ${leaveTypes.length} configured policies`,
            path: '/admin/leave-types',
            icon: <CategoryOutlinedIcon />,
            cta: 'Configure Policies',
          },
          {
            title: 'Balances & Initialization',
            description: `${balanceHealth.records} active ${currentYear} allocations (${balanceHealth.used}/${balanceHealth.total} days used)`,
            path: '/admin/leave-balances',
            icon: <AccountBalanceWalletOutlinedIcon />,
            cta: 'Manage Balances',
          },
        ]
      : []),
    {
      title: isAdmin ? 'Roles & Permissions' : 'Account Lockouts',
      description: isAdmin
        ? 'RBAC capability matrix & user account lockouts'
        : 'Inspect locked user accounts & perform security unlocks',
      path: '/admin/roles-permissions',
      icon: <AdminPanelSettingsOutlinedIcon />,
      cta: isAdmin ? 'Configure Access' : 'Manage Lockouts',
    },
    ...(hasWorkforceAccess
      ? [
          {
            title: 'Employees & Departments',
            description: `${totalEmployees} employees across ${departments.length} departments`,
            path: '/employees',
            icon: <GroupsOutlinedIcon />,
            cta: 'Open Directory',
          },
        ]
      : []),
  ];

  return (
    <Box>
      <PageHeader
        category="EXECUTIVE SYSTEM GOVERNANCE"
        title="Admin Control Center"
        subtitle="Centralized oversight for leave policies, entitlement coverage, access governance, and security telemetry."
        action={
          <Button
            variant="outlined"
            size="small"
            startIcon={refreshing ? <CircularProgress size={14} /> : <RefreshOutlinedIcon />}
            onClick={() => loadDashboard(true)}
            disabled={refreshing}
            sx={{ borderColor: '#D6CFC2', color: '#111315' }}
          >
            Refresh Telemetry
          </Button>
        }
      />

      {errorMsg && (
        <Alert
          severity="error"
          sx={{ mb: 2.5, borderRadius: '8px' }}
          action={
            <Button color="inherit" size="small" onClick={() => loadDashboard()}>
              Retry
            </Button>
          }
        >
          {errorMsg}
        </Alert>
      )}

      {telemetryWarnings.length > 0 && (
        <Alert severity="warning" sx={{ mb: 2.5, borderRadius: '8px' }}>
          <strong>Partial governance data loaded:</strong> {telemetryWarnings.join(' · ')}
        </Alert>
      )}

      {loading ? (
        <LoadingSpinner message="Loading executive governance telemetry..." />
      ) : (
        <Stack spacing={3}>
          {/* Top KPI Row */}
          <Grid container spacing={2.5}>
            {hasWorkforceAccess && (
              <>
                <Grid item xs={12} sm={6} md={3}>
              <Card
                elevation={0}
                sx={{ p: 2.5, border: '1px solid #EAE6DF', borderRadius: '10px', height: '100%' }}
              >
                <Stack direction="row" justifyContent="space-between" alignItems="center">
                  <Box>
                    <Typography variant="caption" sx={{ color: '#6B7280', fontWeight: 600 }}>
                      WORKFORCE & UNITS
                    </Typography>
                    <Typography
                      variant="h4"
                      sx={{ mt: 0.5, fontFamily: '"Playfair Display", Georgia, serif' }}
                    >
                      {totalEmployees}
                    </Typography>
                    <Typography variant="caption" sx={{ color: '#6B7280' }}>
                      Across {departments.length} department(s)
                    </Typography>
                  </Box>
                  <Box
                    sx={{
                      width: 40,
                      height: 40,
                      borderRadius: '10px',
                      backgroundColor: '#FAF9F6',
                      border: '1px solid #EAE6DF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#B8976C',
                    }}
                  >
                    <BusinessOutlinedIcon />
                  </Box>
                </Stack>
              </Card>
            </Grid>

            <Grid item xs={12} sm={6} md={3}>
              <Card
                elevation={0}
                sx={{ p: 2.5, border: '1px solid #EAE6DF', borderRadius: '10px', height: '100%' }}
              >
                <Stack direction="row" justifyContent="space-between" alignItems="center">
                  <Box>
                    <Typography variant="caption" sx={{ color: '#6B7280', fontWeight: 600 }}>
                      ORG APPROVAL QUEUE
                    </Typography>
                    <Typography
                      variant="h4"
                      sx={{
                        mt: 0.5,
                        fontFamily: '"Playfair Display", Georgia, serif',
                        color: pendingLeaveCount + partialLeaveCount > 0 ? '#8C6B1C' : '#235A36',
                      }}
                    >
                      {pendingLeaveCount + partialLeaveCount}
                    </Typography>
                    <Typography variant="caption" sx={{ color: '#6B7280' }}>
                      {pendingLeaveCount} pending · {partialLeaveCount} partial · {approvedLeaveCount}{' '}
                      approved
                    </Typography>
                  </Box>
                  <Box
                    sx={{
                      width: 40,
                      height: 40,
                      borderRadius: '10px',
                      backgroundColor: '#FDF8EB',
                      border: '1px solid #F4E3B8',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#8C6B1C',
                    }}
                  >
                    <PendingActionsOutlinedIcon />
                  </Box>
                </Stack>
              </Card>
            </Grid>
              </>
            )}

            <Grid item xs={12} sm={6} md={hasWorkforceAccess ? 3 : 6}>
              <Card
                elevation={0}
                sx={{ p: 2.5, border: '1px solid #EAE6DF', borderRadius: '10px', height: '100%' }}
              >
                <Stack direction="row" justifyContent="space-between" alignItems="center">
                  <Box>
                    <Typography variant="caption" sx={{ color: '#6B7280', fontWeight: 600 }}>
                      SECURITY POSTURE
                    </Typography>
                    <Typography
                      variant="h4"
                      sx={{
                        mt: 0.5,
                        fontFamily: '"Playfair Display", Georgia, serif',
                        color:
                          (securitySummary?.unresolvedHighRiskCount || 0) > 0
                            ? '#8C2D2D'
                            : '#235A36',
                      }}
                    >
                      {(securitySummary?.openCount ?? 0) + (securitySummary?.investigatingCount ?? 0)}
                    </Typography>
                    <Typography variant="caption" sx={{ color: '#6B7280' }}>
                      Active alerts ({securitySummary?.unresolvedHighRiskCount ?? 0} high/critical)
                    </Typography>
                  </Box>
                  <Box
                    sx={{
                      width: 40,
                      height: 40,
                      borderRadius: '10px',
                      backgroundColor:
                        (securitySummary?.unresolvedHighRiskCount || 0) > 0
                          ? '#FAF0F0'
                          : '#EBF5EE',
                      border:
                        (securitySummary?.unresolvedHighRiskCount || 0) > 0
                          ? '1px solid #ECCACA'
                          : '1px solid #D1E8D7',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color:
                        (securitySummary?.unresolvedHighRiskCount || 0) > 0
                          ? '#8C2D2D'
                          : '#235A36',
                    }}
                  >
                    <ShieldOutlinedIcon />
                  </Box>
                </Stack>
              </Card>
            </Grid>

            <Grid item xs={12} sm={6} md={hasWorkforceAccess ? 3 : 6}>
              <Card
                elevation={0}
                sx={{ p: 2.5, border: '1px solid #EAE6DF', borderRadius: '10px', height: '100%' }}
              >
                <Stack direction="row" justifyContent="space-between" alignItems="center">
                  <Box>
                    <Typography variant="caption" sx={{ color: '#6B7280', fontWeight: 600 }}>
                      LOCKED ACCOUNTS
                    </Typography>
                    <Typography
                      variant="h4"
                      sx={{
                        mt: 0.5,
                        fontFamily: '"Playfair Display", Georgia, serif',
                        color: lockedUsers.length > 0 ? '#8C2D2D' : '#111315',
                      }}
                    >
                      {lockedUsers.length}
                    </Typography>
                    <Typography variant="caption" sx={{ color: '#6B7280' }}>
                      {lockedUsers.length === 0
                        ? 'No locked user sessions'
                        : 'Immediate unlock review available'}
                    </Typography>
                  </Box>
                  <Box
                    sx={{
                      width: 40,
                      height: 40,
                      borderRadius: '10px',
                      backgroundColor: '#FAF9F6',
                      border: '1px solid #EAE6DF',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      color: '#8C6E45',
                    }}
                  >
                    <SecurityOutlinedIcon />
                  </Box>
                </Stack>
              </Card>
            </Grid>
          </Grid>

          {/* Locked Accounts Alert Strip (if any) */}
          {lockedUsers.length > 0 && (
            <Alert
              severity="warning"
              sx={{
                borderRadius: '10px',
                border: '1px solid #F4E3B8',
                backgroundColor: '#FDF8EB',
              }}
            >
              <Stack
                direction={{ xs: 'column', sm: 'row' }}
                justifyContent="space-between"
                alignItems={{ xs: 'flex-start', sm: 'center' }}
                spacing={1.5}
              >
                <Box>
                  <Typography variant="subtitle2" sx={{ fontWeight: 700, color: '#8C6B1C' }}>
                    {lockedUsers.length} User Account(s) Currently Locked
                  </Typography>
                  <Typography variant="caption" sx={{ color: '#4B5563' }}>
                    {lockedUsers.map((u) => u.email).join(', ')}
                  </Typography>
                </Box>
                <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                  {lockedUsers.slice(0, 3).map((u) => (
                    <Button
                      key={u.id}
                      size="small"
                      variant="outlined"
                      color="warning"
                      disabled={actionBusy}
                      startIcon={<LockOpenOutlinedIcon />}
                      onClick={() => handleQuickUnlock(u)}
                    >
                      Unlock {u.email.split('@')[0]}
                    </Button>
                  ))}
                </Stack>
              </Stack>
            </Alert>
          )}

          {/* Administrative Module Launchpad */}
          <Grid container spacing={2.5}>
            {adminModules.map((mod) => (
              <Grid item xs={12} sm={6} lg={3} key={mod.path}>
                <Card
                  elevation={0}
                  onClick={() => navigate(mod.path)}
                  sx={{
                    p: 2.5,
                    border: '1px solid #EAE6DF',
                    borderRadius: '12px',
                    height: '100%',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    cursor: 'pointer',
                    transition: 'all 0.18s ease',
                    '&:hover': {
                      borderColor: '#B8976C',
                      transform: 'translateY(-2px)',
                      boxShadow: '0 8px 20px rgba(17, 19, 21, 0.06)',
                    },
                  }}
                >
                  <Box>
                    <Box
                      sx={{
                        width: 40,
                        height: 40,
                        borderRadius: '8px',
                        backgroundColor: '#111315',
                        color: '#C8A882',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        mb: 1.75,
                      }}
                    >
                      {mod.icon}
                    </Box>
                    <Typography variant="subtitle1" sx={{ fontWeight: 700, color: '#181A1D' }}>
                      {mod.title}
                    </Typography>
                    <Typography variant="caption" sx={{ color: '#6B7280', display: 'block', mt: 0.5 }}>
                      {mod.description}
                    </Typography>
                  </Box>

                  <Stack
                    direction="row"
                    alignItems="center"
                    spacing={0.5}
                    sx={{ mt: 2, color: '#8C6E45', fontWeight: 600, fontSize: '0.8rem' }}
                  >
                    <span>{mod.cta}</span>
                    <ArrowForwardIcon sx={{ fontSize: 15 }} />
                  </Stack>
                </Card>
              </Grid>
            ))}
          </Grid>

          {/* Security & Audit Telemetry Tabs */}
          <Card
            elevation={0}
            sx={{
              border: '1px solid #EAE6DF',
              borderRadius: '12px',
              overflow: 'hidden',
              backgroundColor: '#FFFFFF',
            }}
          >
            <Box
              sx={{
                borderBottom: '1px solid #EAE6DF',
                px: 2.5,
                backgroundColor: '#FAF9F6',
                display: 'flex',
                flexDirection: { xs: 'column', md: 'row' },
                alignItems: { xs: 'stretch', md: 'center' },
                justifyContent: 'space-between',
              }}
            >
              <Tabs
                value={telemetryTab}
                onChange={(_e, val: TelemetryTab) => setTelemetryTab(val)}
                variant="scrollable"
                scrollButtons="auto"
                sx={{
                  '& .MuiTab-root': {
                    textTransform: 'none',
                    fontWeight: 600,
                    fontSize: '0.88rem',
                    color: '#6B7280',
                  },
                  '& .Mui-selected': { color: '#111315' },
                  '& .MuiTabs-indicator': { backgroundColor: '#B8976C', height: 2.5 },
                }}
              >
                <Tab
                  label={`Security Events (${securitySummary?.totalEvents ?? securityEvents.length})`}
                  value="SECURITY_EVENTS"
                />
                <Tab label="Audit Trail" value="AUDIT_LOGS" />
                <Tab label="Authorization Decisions" value="AUTH_DECISIONS" />
                <Tab label="Sign-In Activity" value="LOGIN_HISTORY" />
              </Tabs>

              <Button
                size="small"
                startIcon={<FactCheckOutlinedIcon />}
                onClick={() => navigate('/manager/approvals')}
                sx={{ color: '#8C6E45', my: { xs: 1, md: 0 }, alignSelf: 'flex-start' }}
              >
                Leave Approvals Queue
              </Button>
            </Box>

            <Box sx={{ p: 2.5 }}>
              {telemetryTab === 'SECURITY_EVENTS' && (
                <>
                  {securityEvents.length === 0 ? (
                    <Alert severity="success" sx={{ borderRadius: '8px' }}>
                      No security events recorded. Threat monitoring is active.
                    </Alert>
                  ) : (
                    <TableContainer
                      component={Paper}
                      elevation={0}
                      sx={{ border: '1px solid #EAE6DF', borderRadius: '10px' }}
                    >
                      <Table size="small">
                        <TableHead sx={{ backgroundColor: '#FAF9F6' }}>
                          <TableRow>
                            <TableCell sx={{ fontWeight: 600, color: '#4B5563', py: 1.5 }}>
                              Event Type
                            </TableCell>
                            <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                              Severity
                            </TableCell>
                            <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                              Status
                            </TableCell>
                            <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                              Actor / IP
                            </TableCell>
                            <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                              Timestamp
                            </TableCell>
                            <TableCell align="right" sx={{ fontWeight: 600, color: '#4B5563' }}>
                              Triage
                            </TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {securityEvents.map((ev) => {
                            const sev = severityStyle(ev.severity);
                            const st = statusStyle(ev.status);
                            const canTriage = ev.status === 'OPEN' || ev.status === 'INVESTIGATING';
                            return (
                              <TableRow key={ev.id} hover sx={{ '&:last-child td': { borderBottom: 0 } }}>
                                <TableCell sx={{ py: 1.4 }}>
                                  <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                    {ev.eventType}
                                  </Typography>
                                  {ev.threatReason && (
                                    <Typography variant="caption" sx={{ color: '#6B7280' }}>
                                      {ev.threatReason}
                                    </Typography>
                                  )}
                                </TableCell>
                                <TableCell>
                                  <Chip
                                    size="small"
                                    label={ev.severity}
                                    sx={{
                                      height: 21,
                                      fontSize: '0.7rem',
                                      fontWeight: 700,
                                      backgroundColor: sev.bg,
                                      color: sev.color,
                                      border: `1px solid ${sev.border}`,
                                    }}
                                  />
                                </TableCell>
                                <TableCell>
                                  <Chip
                                    size="small"
                                    label={ev.status}
                                    sx={{
                                      height: 21,
                                      fontSize: '0.7rem',
                                      fontWeight: 600,
                                      backgroundColor: st.bg,
                                      color: st.color,
                                    }}
                                  />
                                </TableCell>
                                <TableCell>
                                  <Typography variant="body2">
                                    {ev.userEmail || ev.email || 'System'}
                                  </Typography>
                                  <Typography variant="caption" sx={{ color: '#6B7280' }}>
                                    {ev.ipAddress || '—'}
                                  </Typography>
                                </TableCell>
                                <TableCell>{formatTimestamp(ev.createdAt)}</TableCell>
                                <TableCell align="right">
                                  {canTriage ? (
                                    <Stack direction="row" spacing={0.5} justifyContent="flex-end">
                                      {ev.status === 'OPEN' && (
                                        <Tooltip title="Mark Under Investigation">
                                          <IconButton
                                            size="small"
                                            color="warning"
                                            disabled={actionBusy}
                                            aria-label={`Mark incident ${ev.id} under investigation`}
                                            onClick={() => handleInvestigateEvent(ev.id)}
                                          >
                                            <SearchIcon fontSize="small" />
                                          </IconButton>
                                        </Tooltip>
                                      )}
                                      <Tooltip title="Resolve Incident">
                                        <IconButton
                                          size="small"
                                          color="success"
                                          disabled={actionBusy}
                                          aria-label={`Resolve incident ${ev.id}`}
                                          onClick={() => {
                                            setResolveTarget(ev);
                                            setResolveNotes('Incident reviewed and mitigated');
                                          }}
                                        >
                                          <CheckCircleOutlineIcon fontSize="small" />
                                        </IconButton>
                                      </Tooltip>
                                      <Tooltip title="Mark False Positive">
                                        <IconButton
                                          size="small"
                                          color="inherit"
                                          disabled={actionBusy}
                                          aria-label={`Mark incident ${ev.id} false positive`}
                                          onClick={() => handleFalsePositiveEvent(ev.id)}
                                        >
                                          <CancelOutlinedIcon fontSize="small" />
                                        </IconButton>
                                      </Tooltip>
                                    </Stack>
                                  ) : (
                                    <Typography variant="caption" sx={{ color: '#9CA3AF' }}>
                                      Closed
                                    </Typography>
                                  )}
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </TableContainer>
                  )}
                </>
              )}

              {telemetryTab === 'AUDIT_LOGS' && (
                <TableContainer
                  component={Paper}
                  elevation={0}
                  sx={{ border: '1px solid #EAE6DF', borderRadius: '10px' }}
                >
                  <Table size="small">
                    <TableHead sx={{ backgroundColor: '#FAF9F6' }}>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563', py: 1.5 }}>
                          Action
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>Entity</TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>Actor</TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>Details</TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>Timestamp</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {auditLogs.map((log) => (
                        <TableRow key={log.id} hover sx={{ '&:last-child td': { borderBottom: 0 } }}>
                          <TableCell sx={{ py: 1.4 }}>
                            <Chip
                              size="small"
                              label={log.action}
                              sx={{
                                height: 21,
                                fontSize: '0.7rem',
                                fontWeight: 600,
                                backgroundColor: '#FAF9F6',
                                border: '1px solid #EAE6DF',
                              }}
                            />
                          </TableCell>
                          <TableCell>
                            <Typography variant="body2">
                              {log.entityType}
                              {log.entityId ? ` #${log.entityId}` : ''}
                            </Typography>
                          </TableCell>
                          <TableCell>{log.userEmail || 'System'}</TableCell>
                          <TableCell sx={{ maxWidth: 320 }}>
                            <Typography variant="caption" sx={{ color: '#4B5563' }}>
                              {log.newValue || '—'}
                            </Typography>
                          </TableCell>
                          <TableCell>{formatTimestamp(log.timestamp)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}

              {telemetryTab === 'AUTH_DECISIONS' && (
                <TableContainer
                  component={Paper}
                  elevation={0}
                  sx={{ border: '1px solid #EAE6DF', borderRadius: '10px' }}
                >
                  <Table size="small">
                    <TableHead sx={{ backgroundColor: '#FAF9F6' }}>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563', py: 1.5 }}>
                          Decision
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>Action</TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                          Required Permission
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>User</TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>Timestamp</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {authAudits.map((a) => (
                        <TableRow key={a.id} hover sx={{ '&:last-child td': { borderBottom: 0 } }}>
                          <TableCell sx={{ py: 1.4 }}>
                            <Chip
                              size="small"
                              label={a.decision}
                              sx={{
                                height: 21,
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                backgroundColor:
                                  a.decision === 'GRANTED' ? '#EBF5EE' : '#FAF0F0',
                                color: a.decision === 'GRANTED' ? '#235A36' : '#8C2D2D',
                              }}
                            />
                          </TableCell>
                          <TableCell>{a.action}</TableCell>
                          <TableCell>
                            <Typography variant="caption" sx={{ fontWeight: 600 }}>
                              {a.permissionRequired || '—'}
                            </Typography>
                          </TableCell>
                          <TableCell>{a.email || '—'}</TableCell>
                          <TableCell>{formatTimestamp(a.timestamp)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}

              {telemetryTab === 'LOGIN_HISTORY' && (
                <TableContainer
                  component={Paper}
                  elevation={0}
                  sx={{ border: '1px solid #EAE6DF', borderRadius: '10px' }}
                >
                  <Table size="small">
                    <TableHead sx={{ backgroundColor: '#FAF9F6' }}>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563', py: 1.5 }}>
                          User Email
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>Status</TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                          IP Address
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>Details</TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>Time</TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {loginHistory.map((lh) => (
                        <TableRow key={lh.id} hover sx={{ '&:last-child td': { borderBottom: 0 } }}>
                          <TableCell sx={{ py: 1.4, fontWeight: 500 }}>
                            {lh.userEmail || '—'}
                          </TableCell>
                          <TableCell>
                            <Chip
                              size="small"
                              label={lh.status}
                              sx={{
                                height: 21,
                                fontSize: '0.7rem',
                                fontWeight: 700,
                                backgroundColor:
                                  lh.status === 'SUCCESS' ? '#EBF5EE' : '#FAF0F0',
                                color: lh.status === 'SUCCESS' ? '#235A36' : '#8C2D2D',
                              }}
                            />
                          </TableCell>
                          <TableCell>{lh.ipAddress || '—'}</TableCell>
                          <TableCell>
                            <Typography variant="caption" sx={{ color: '#6B7280' }}>
                              {lh.failureReason || 'Authenticated session'}
                            </Typography>
                          </TableCell>
                          <TableCell>{formatTimestamp(lh.loginTime)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </TableContainer>
              )}
            </Box>
          </Card>
        </Stack>
      )}

      {/* Resolve Security Incident Modal */}
      <Dialog
        open={Boolean(resolveTarget)}
        onClose={() => !actionBusy && setResolveTarget(null)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="resolve-security-event-title"
      >
        <DialogTitle
          id="resolve-security-event-title"
          sx={{ fontFamily: '"Playfair Display", Georgia, serif' }}
        >
          Resolve Security Event #{resolveTarget?.id}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <DialogContentText variant="body2">
              Document mitigation or verification summary for{' '}
              <strong>{resolveTarget?.eventType}</strong>.
            </DialogContentText>
            <TextField
              fullWidth
              size="small"
              multiline
              rows={2}
              label="Resolution Notes"
              value={resolveNotes}
              onChange={(e) => setResolveNotes(e.target.value)}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setResolveTarget(null)} disabled={actionBusy} color="inherit">
            Cancel
          </Button>
          <Button
            onClick={handleResolveEvent}
            variant="contained"
            color="success"
            disabled={actionBusy}
          >
            {actionBusy ? 'Saving...' : 'Mark Resolved'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default AdminDashboard;
