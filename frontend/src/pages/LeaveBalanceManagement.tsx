import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Avatar,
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
  InputAdornment,
  MenuItem,
  Paper,
  Stack,
  Tab,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import ClearIcon from '@mui/icons-material/Clear';
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutline';
import AutoFixHighOutlinedIcon from '@mui/icons-material/AutoFixHighOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import PeopleOutlineOutlinedIcon from '@mui/icons-material/PeopleOutlineOutlined';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';
import apiClient from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';
import { Department, Employee, LeaveBalance, LeaveType } from '../types';
import {
  fetchAllEmployeesDirectory,
  formatEmployeeName,
  getEmployeeInitials,
  parseApiError,
} from '../utils/organizationUtils';
import PageHeader from '../components/common/PageHeader';
import LoadingSpinner from '../components/common/LoadingSpinner';
import BalanceUtilizationBar from '../components/admin/BalanceUtilizationBar';
import LeaveBalanceFormDialog from '../components/admin/LeaveBalanceFormDialog';
import InitializeBalancesDialog from '../components/admin/InitializeBalancesDialog';

type BalanceTab = 'EMPLOYEE_VIEW' | 'ALL_BALANCES';

const resolveDays = (b: LeaveBalance) => {
  const total = b.total ?? b.totalDays ?? 0;
  const used = b.used ?? b.usedDays ?? 0;
  const available = b.available ?? b.availableDays ?? 0;
  return { total, used, available };
};

export const LeaveBalanceManagement: React.FC = () => {
  const { employee: currentEmployee } = useAuth();
  const { showSuccess, showError } = useNotification();
  const currentYear = new Date().getFullYear();

  const [activeTab, setActiveTab] = useState<BalanceTab>('EMPLOYEE_VIEW');
  const [allBalances, setAllBalances] = useState<LeaveBalance[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Employee-Wise View State
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<number | ''>('');
  const [employeeYearFilter, setEmployeeYearFilter] = useState<number | 'ALL'>(currentYear);
  const [employeeBalances, setEmployeeBalances] = useState<LeaveBalance[]>([]);
  const [empBalLoading, setEmpBalLoading] = useState<boolean>(false);
  const [empBalError, setEmpBalError] = useState<string | null>(null);

  // Organization-Wide View Filters & Pagination
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [orgYearFilter, setOrgYearFilter] = useState<number | 'ALL'>(currentYear);
  const [orgDeptFilter, setOrgDeptFilter] = useState<number | 'ALL'>('ALL');
  const [orgTypeFilter, setOrgTypeFilter] = useState<number | 'ALL'>('ALL');
  const [page, setPage] = useState<number>(0);
  const [rowsPerPage, setRowsPerPage] = useState<number>(10);

  // Modals
  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [editingBalance, setEditingBalance] = useState<LeaveBalance | null>(null);
  const [initOpen, setInitOpen] = useState<boolean>(false);
  const [deleteTarget, setDeleteTarget] = useState<LeaveBalance | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  const loadBaseData = useCallback(
    async (isRefresh = false) => {
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setErrorMsg(null);

      try {
        const [balRes, empList, deptRes, typeRes] = await Promise.all([
          apiClient.get<LeaveBalance[]>('/api/leave-balances'),
          fetchAllEmployeesDirectory(),
          apiClient.get<Department[]>('/api/departments'),
          apiClient.get<LeaveType[]>('/api/leave-types'),
        ]);

        setAllBalances(balRes.data || []);
        setEmployees(empList);
        setDepartments(deptRes.data || []);
        setLeaveTypes(typeRes.data || []);

        setSelectedEmployeeId((prev) => {
          if (prev !== '') return prev;
          if (currentEmployee?.id) return currentEmployee.id;
          return empList[0]?.id ?? '';
        });
      } catch (err) {
        const parsed = parseApiError(err, 'Failed to load leave balance data.');
        setErrorMsg(parsed.message);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [currentEmployee?.id]
  );

  useEffect(() => {
    loadBaseData();
  }, [loadBaseData]);

  const fetchEmployeeBalances = useCallback(async () => {
    if (!selectedEmployeeId) {
      setEmployeeBalances([]);
      return;
    }

    setEmpBalLoading(true);
    setEmpBalError(null);
    try {
      const params = employeeYearFilter !== 'ALL' ? { year: employeeYearFilter } : {};
      const res = await apiClient.get<LeaveBalance[]>(
        `/api/leave-balances/employee/${selectedEmployeeId}`,
        { params }
      );
      const sorted = [...(res.data || [])].sort(
        (a, b) =>
          (b.year || 0) - (a.year || 0) ||
          (a.leaveType?.name || '').localeCompare(b.leaveType?.name || '')
      );
      setEmployeeBalances(sorted);
    } catch (err) {
      const parsed = parseApiError(err, 'Unable to load balances for this employee.');
      setEmpBalError(parsed.message);
      setEmployeeBalances([]);
    } finally {
      setEmpBalLoading(false);
    }
  }, [selectedEmployeeId, employeeYearFilter]);

  useEffect(() => {
    if (selectedEmployeeId) {
      fetchEmployeeBalances();
    }
  }, [selectedEmployeeId, employeeYearFilter, fetchEmployeeBalances]);

  const refreshAfterMutation = useCallback(() => {
    loadBaseData(true);
    if (selectedEmployeeId) {
      fetchEmployeeBalances();
    }
  }, [loadBaseData, fetchEmployeeBalances, selectedEmployeeId]);

  const availableYears = useMemo(() => {
    const years = new Set<number>([currentYear - 1, currentYear, currentYear + 1]);
    allBalances.forEach((b) => {
      if (b.year) years.add(b.year);
    });
    return Array.from(years).sort((a, b) => b - a);
  }, [allBalances, currentYear]);

  const sortedEmployees = useMemo(
    () =>
      [...employees].sort((a, b) => formatEmployeeName(a).localeCompare(formatEmployeeName(b))),
    [employees]
  );

  const selectedEmployeeObj = useMemo(
    () => employees.find((e) => e.id === selectedEmployeeId) || null,
    [employees, selectedEmployeeId]
  );

  const employeeStats = useMemo(() => {
    return employeeBalances.reduce(
      (acc, b) => {
        const d = resolveDays(b);
        return {
          total: acc.total + d.total,
          used: acc.used + d.used,
          available: acc.available + d.available,
        };
      },
      { total: 0, used: 0, available: 0 }
    );
  }, [employeeBalances]);

  const filteredOrgBalances = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allBalances.filter((b) => {
      if (orgYearFilter !== 'ALL' && b.year !== orgYearFilter) return false;
      if (orgDeptFilter !== 'ALL' && b.employee?.department?.id !== orgDeptFilter) return false;
      if (orgTypeFilter !== 'ALL' && b.leaveType?.id !== orgTypeFilter) return false;
      if (!q) return true;
      const empName = formatEmployeeName(b.employee).toLowerCase();
      const empCode = (b.employee?.employeeCode || '').toLowerCase();
      const empEmail = (b.employee?.email || '').toLowerCase();
      const ltName = (b.leaveType?.name || '').toLowerCase();
      return (
        empName.includes(q) ||
        empCode.includes(q) ||
        empEmail.includes(q) ||
        ltName.includes(q)
      );
    });
  }, [allBalances, searchQuery, orgYearFilter, orgDeptFilter, orgTypeFilter]);

  const paginatedOrgBalances = useMemo(() => {
    const start = page * rowsPerPage;
    return filteredOrgBalances.slice(start, start + rowsPerPage);
  }, [filteredOrgBalances, page, rowsPerPage]);

  const orgKpis = useMemo(() => {
    const coveredEmpIds = new Set<number>();
    let totalDays = 0;
    let usedDays = 0;
    let availableDays = 0;
    const targetList =
      orgYearFilter === 'ALL'
        ? allBalances
        : allBalances.filter((b) => b.year === orgYearFilter);

    targetList.forEach((b) => {
      if (b.employee?.id) coveredEmpIds.add(b.employee.id);
      const d = resolveDays(b);
      totalDays += d.total;
      usedDays += d.used;
      availableDays += d.available;
    });

    return {
      recordCount: targetList.length,
      coveredCount: coveredEmpIds.size,
      totalDays,
      usedDays,
      availableDays,
    };
  }, [allBalances, orgYearFilter]);

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiClient.delete(`/api/leave-balances/${deleteTarget.id}`);
      showSuccess(
        `Deleted ${deleteTarget.leaveType?.name || ''} balance (${deleteTarget.year}) for ${formatEmployeeName(
          deleteTarget.employee
        )}.`
      );
      setDeleteTarget(null);
      refreshAfterMutation();
    } catch (err) {
      const parsed = parseApiError(
        err,
        'Cannot delete leave balance while pending or approved requests exist.'
      );
      showError(parsed.message);
    } finally {
      setDeleting(false);
    }
  };

  const renderBalanceRowActions = (bal: LeaveBalance) => (
    <Stack direction="row" spacing={0.5} justifyContent="flex-end">
      <Tooltip title="Edit Quota / Available Balance">
        <IconButton
          size="small"
          aria-label={`Edit leave balance for ${formatEmployeeName(bal.employee)}`}
          onClick={() => {
            setEditingBalance(bal);
            setFormOpen(true);
          }}
        >
          <EditOutlinedIcon fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title="Delete Balance Record">
        <IconButton
          size="small"
          color="error"
          aria-label={`Delete leave balance for ${formatEmployeeName(bal.employee)}`}
          onClick={() => setDeleteTarget(bal)}
        >
          <DeleteOutlineIcon fontSize="small" />
        </IconButton>
      </Tooltip>
    </Stack>
  );

  return (
    <Box>
      <PageHeader
        category="QUOTA & ENTITLEMENT"
        title="Leave Balances & Allocation"
        subtitle="Inspect employee-wise annual entitlements, adjust quotas, and initialize default policies across teams."
        action={
          <Stack direction="row" spacing={1.25} alignItems="center" flexWrap="wrap">
            <Button
              variant="outlined"
              size="small"
              startIcon={refreshing ? <CircularProgress size={14} /> : <RefreshOutlinedIcon />}
              onClick={refreshAfterMutation}
              disabled={refreshing}
              sx={{ borderColor: '#D6CFC2', color: '#111315' }}
            >
              Refresh
            </Button>
            <Button
              variant="outlined"
              startIcon={<AutoFixHighOutlinedIcon />}
              onClick={() => setInitOpen(true)}
              sx={{
                borderColor: '#B8976C',
                color: '#8C6E45',
                '&:hover': { borderColor: '#8C6E45', backgroundColor: '#FDF8EB' },
              }}
            >
              Initialize Balances
            </Button>
            <Button
              variant="contained"
              startIcon={<AddCircleOutlineIcon />}
              onClick={() => {
                setEditingBalance(null);
                setFormOpen(true);
              }}
              sx={{
                backgroundColor: '#111315',
                color: '#FAF9F6',
                px: 2.25,
                '&:hover': { backgroundColor: '#23272C' },
              }}
            >
              Allocate Balance
            </Button>
          </Stack>
        }
      />

      {/* Executive Summary Cards */}
      <Grid container spacing={2.5} sx={{ mb: 3 }}>
        <Grid item xs={12} sm={4}>
          <Card
            elevation={0}
            sx={{ p: 2.5, border: '1px solid #EAE6DF', borderRadius: '10px', height: '100%' }}
          >
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Box>
                <Typography variant="caption" sx={{ color: '#6B7280', fontWeight: 600 }}>
                  BALANCE RECORDS ({orgYearFilter === 'ALL' ? 'ALL YEARS' : orgYearFilter})
                </Typography>
                <Typography
                  variant="h4"
                  sx={{ mt: 0.5, fontFamily: '"Playfair Display", Georgia, serif', color: '#111315' }}
                >
                  {orgKpis.recordCount}
                </Typography>
                <Typography variant="caption" sx={{ color: '#6B7280' }}>
                  {orgKpis.coveredCount} of {employees.length} employees provisioned
                </Typography>
              </Box>
              <Box
                sx={{
                  width: 42,
                  height: 42,
                  borderRadius: '10px',
                  backgroundColor: '#FAF9F6',
                  border: '1px solid #EAE6DF',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#B8976C',
                }}
              >
                <PeopleOutlineOutlinedIcon />
              </Box>
            </Stack>
          </Card>
        </Grid>

        <Grid item xs={12} sm={4}>
          <Card
            elevation={0}
            sx={{ p: 2.5, border: '1px solid #EAE6DF', borderRadius: '10px', height: '100%' }}
          >
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Box>
                <Typography variant="caption" sx={{ color: '#6B7280', fontWeight: 600 }}>
                  TOTAL AVAILABLE DAYS
                </Typography>
                <Typography
                  variant="h4"
                  sx={{ mt: 0.5, fontFamily: '"Playfair Display", Georgia, serif', color: '#235A36' }}
                >
                  {orgKpis.availableDays}
                </Typography>
                <Typography variant="caption" sx={{ color: '#235A36' }}>
                  Out of {orgKpis.totalDays} total allocated days
                </Typography>
              </Box>
              <Box
                sx={{
                  width: 42,
                  height: 42,
                  borderRadius: '10px',
                  backgroundColor: '#EBF5EE',
                  border: '1px solid #D1E8D7',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#235A36',
                }}
              >
                <AccountBalanceWalletOutlinedIcon />
              </Box>
            </Stack>
          </Card>
        </Grid>

        <Grid item xs={12} sm={4}>
          <Card
            elevation={0}
            sx={{ p: 2.5, border: '1px solid #EAE6DF', borderRadius: '10px', height: '100%' }}
          >
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Box>
                <Typography variant="caption" sx={{ color: '#6B7280', fontWeight: 600 }}>
                  DAYS UTILIZED
                </Typography>
                <Typography
                  variant="h4"
                  sx={{ mt: 0.5, fontFamily: '"Playfair Display", Georgia, serif', color: '#8C6B1C' }}
                >
                  {orgKpis.usedDays}
                </Typography>
                <Typography variant="caption" sx={{ color: '#6B7280' }}>
                  {orgKpis.totalDays > 0
                    ? `${Math.round((orgKpis.usedDays / orgKpis.totalDays) * 100)}% organization consumption`
                    : 'No quotas consumed yet'}
                </Typography>
              </Box>
              <Box
                sx={{
                  width: 42,
                  height: 42,
                  borderRadius: '10px',
                  backgroundColor: '#FDF8EB',
                  border: '1px solid #F4E3B8',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#8C6B1C',
                }}
              >
                <EventBusyOutlinedIcon />
              </Box>
            </Stack>
          </Card>
        </Grid>
      </Grid>

      {errorMsg && (
        <Alert
          severity="error"
          sx={{ mb: 2.5, borderRadius: '8px' }}
          action={
            <Button color="inherit" size="small" onClick={() => loadBaseData()}>
              Retry
            </Button>
          }
        >
          {errorMsg}
        </Alert>
      )}

      {/* Main Tabbed Workspace */}
      <Card
        elevation={0}
        sx={{
          border: '1px solid #EAE6DF',
          borderRadius: '12px',
          overflow: 'hidden',
          backgroundColor: '#FFFFFF',
        }}
      >
        <Box sx={{ borderBottom: '1px solid #EAE6DF', px: 2.5, backgroundColor: '#FAF9F6' }}>
          <Tabs
            value={activeTab}
            onChange={(_e, val: BalanceTab) => setActiveTab(val)}
            sx={{
              '& .MuiTab-root': {
                textTransform: 'none',
                fontWeight: 600,
                fontSize: '0.9rem',
                color: '#6B7280',
              },
              '& .Mui-selected': { color: '#111315' },
              '& .MuiTabs-indicator': { backgroundColor: '#B8976C', height: 2.5 },
            }}
          >
            <Tab label="Employee-Wise Leave Balance View" value="EMPLOYEE_VIEW" />
            <Tab
              label={`All Organization Allocations (${allBalances.length})`}
              value="ALL_BALANCES"
            />
          </Tabs>
        </Box>

        {loading ? (
          <Box sx={{ p: 4 }}>
            <LoadingSpinner message="Loading leave allocations..." />
          </Box>
        ) : activeTab === 'EMPLOYEE_VIEW' ? (
          <Box sx={{ p: 3, backgroundColor: '#FAF9F6' }}>
            {/* Employee & Year Picker */}
            <Box
              sx={{
                p: 2.5,
                mb: 2.5,
                backgroundColor: '#FFFFFF',
                border: '1px solid #EAE6DF',
                borderRadius: '10px',
              }}
            >
              <Grid container spacing={2} alignItems="center">
                <Grid item xs={12} md={6}>
                  <TextField
                    select
                    fullWidth
                    size="small"
                    label="Select Employee"
                    value={selectedEmployeeId === '' ? '' : String(selectedEmployeeId)}
                    onChange={(e) => setSelectedEmployeeId(Number(e.target.value))}
                  >
                    {sortedEmployees.map((emp) => (
                      <MenuItem key={emp.id} value={String(emp.id)}>
                        {formatEmployeeName(emp)} ({emp.employeeCode})
                        {emp.department?.name ? ` — ${emp.department.name}` : ''}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid item xs={12} sm={6} md={3}>
                  <TextField
                    select
                    fullWidth
                    size="small"
                    label="Calendar Year"
                    value={String(employeeYearFilter)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setEmployeeYearFilter(val === 'ALL' ? 'ALL' : Number(val));
                    }}
                  >
                    <MenuItem value="ALL">All Years</MenuItem>
                    {availableYears.map((yr) => (
                      <MenuItem key={yr} value={String(yr)}>
                        {yr}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>

                <Grid item xs={12} sm={6} md={3}>
                  <Stack direction="row" spacing={1} justifyContent={{ xs: 'flex-start', md: 'flex-end' }}>
                    <Button
                      size="small"
                      variant="outlined"
                      startIcon={<AutoFixHighOutlinedIcon />}
                      disabled={!selectedEmployeeId}
                      onClick={() => setInitOpen(true)}
                      sx={{ borderColor: '#B8976C', color: '#8C6E45', whiteSpace: 'nowrap' }}
                    >
                      Initialize Year
                    </Button>
                  </Stack>
                </Grid>
              </Grid>
            </Box>

            {/* Selected Employee Header Strip */}
            {selectedEmployeeObj && (
              <Card
                elevation={0}
                sx={{
                  p: 2.5,
                  mb: 2.5,
                  border: '1px solid #EAE6DF',
                  borderRadius: '10px',
                  backgroundColor: '#111315',
                  color: '#FAF9F6',
                }}
              >
                <Stack
                  direction={{ xs: 'column', sm: 'row' }}
                  justifyContent="space-between"
                  alignItems={{ xs: 'flex-start', sm: 'center' }}
                  spacing={2}
                >
                  <Stack direction="row" spacing={2} alignItems="center">
                    <Avatar
                      sx={{
                        width: 46,
                        height: 46,
                        fontWeight: 700,
                        backgroundColor: '#B8976C',
                        color: '#111315',
                      }}
                    >
                      {getEmployeeInitials(selectedEmployeeObj)}
                    </Avatar>
                    <Box>
                      <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                        <Typography
                          variant="h6"
                          sx={{
                            color: '#FAF9F6',
                            fontFamily: '"Playfair Display", Georgia, serif',
                          }}
                        >
                          {formatEmployeeName(selectedEmployeeObj)}
                        </Typography>
                        <Chip
                          size="small"
                          label={selectedEmployeeObj.employeeCode}
                          sx={{
                            height: 20,
                            fontSize: '0.7rem',
                            backgroundColor: 'rgba(255,255,255,0.12)',
                            color: '#E5D3B3',
                          }}
                        />
                      </Stack>
                      <Typography variant="caption" sx={{ color: '#9CA3AF' }}>
                        {selectedEmployeeObj.department?.name || 'No Department'} ·{' '}
                        {selectedEmployeeObj.email}
                      </Typography>
                    </Box>
                  </Stack>

                  <Stack direction="row" spacing={2} flexWrap="wrap" useFlexGap>
                    <Box sx={{ textAlign: { xs: 'left', sm: 'right' } }}>
                      <Typography variant="caption" sx={{ color: '#9CA3AF', display: 'block' }}>
                        TOTAL QUOTA
                      </Typography>
                      <Typography variant="h6" sx={{ color: '#FAF9F6', fontWeight: 700 }}>
                        {employeeStats.total}d
                      </Typography>
                    </Box>
                    <Box sx={{ textAlign: { xs: 'left', sm: 'right' } }}>
                      <Typography variant="caption" sx={{ color: '#9CA3AF', display: 'block' }}>
                        USED
                      </Typography>
                      <Typography variant="h6" sx={{ color: '#E5D3B3', fontWeight: 700 }}>
                        {employeeStats.used}d
                      </Typography>
                    </Box>
                    <Box sx={{ textAlign: { xs: 'left', sm: 'right' } }}>
                      <Typography variant="caption" sx={{ color: '#9CA3AF', display: 'block' }}>
                        AVAILABLE
                      </Typography>
                      <Typography variant="h6" sx={{ color: '#86EFAC', fontWeight: 700 }}>
                        {employeeStats.available}d
                      </Typography>
                    </Box>
                  </Stack>
                </Stack>
              </Card>
            )}

            {empBalError && <Alert severity="error" sx={{ mb: 2 }}>{empBalError}</Alert>}

            {empBalLoading ? (
              <LoadingSpinner message="Loading employee balances..." />
            ) : !selectedEmployeeId ? (
              <Alert severity="info">Select an employee to view their leave balances.</Alert>
            ) : employeeBalances.length === 0 ? (
              <Box
                sx={{
                  p: 5,
                  textAlign: 'center',
                  backgroundColor: '#FFFFFF',
                  borderRadius: '10px',
                  border: '1px dashed #D6CFC2',
                }}
              >
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                  No Balances Provisioned Yet
                </Typography>
                <Typography variant="body2" sx={{ color: '#6B7280', mt: 0.5, mb: 2 }}>
                  Initialize default active policies for{' '}
                  {selectedEmployeeObj ? formatEmployeeName(selectedEmployeeObj) : 'this employee'}{' '}
                  or manually allocate a specific leave category.
                </Typography>
                <Stack direction="row" spacing={1.5} justifyContent="center">
                  <Button
                    variant="outlined"
                    startIcon={<AutoFixHighOutlinedIcon />}
                    onClick={() => setInitOpen(true)}
                    sx={{ borderColor: '#B8976C', color: '#8C6E45' }}
                  >
                    Initialize Default Balances
                  </Button>
                  <Button
                    variant="contained"
                    startIcon={<AddCircleOutlineIcon />}
                    onClick={() => {
                      setEditingBalance(null);
                      setFormOpen(true);
                    }}
                    sx={{ backgroundColor: '#111315', color: '#FAF9F6' }}
                  >
                    Allocate Balance
                  </Button>
                </Stack>
              </Box>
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
                        Leave Category
                      </TableCell>
                      <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>Year</TableCell>
                      <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>Total</TableCell>
                      <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>Used</TableCell>
                      <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>Available</TableCell>
                      <TableCell sx={{ fontWeight: 600, color: '#4B5563', minWidth: 180 }}>
                        Utilization
                      </TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600, color: '#4B5563' }}>
                        Actions
                      </TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {employeeBalances.map((bal) => {
                      const { total, used, available } = resolveDays(bal);
                      return (
                        <TableRow key={bal.id} hover sx={{ '&:last-child td': { borderBottom: 0 } }}>
                          <TableCell sx={{ py: 1.5 }}>
                            <Stack direction="row" spacing={1} alignItems="center">
                              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                {bal.leaveType?.name || 'Unknown'}
                              </Typography>
                              {bal.leaveType && !bal.leaveType.active && (
                                <Chip
                                  size="small"
                                  label="Inactive Type"
                                  sx={{ height: 19, fontSize: '0.66rem' }}
                                />
                              )}
                            </Stack>
                          </TableCell>
                          <TableCell>{bal.year}</TableCell>
                          <TableCell sx={{ fontWeight: 600 }}>{total}</TableCell>
                          <TableCell>{used}</TableCell>
                          <TableCell sx={{ fontWeight: 600, color: '#235A36' }}>
                            {available}
                          </TableCell>
                          <TableCell>
                            <BalanceUtilizationBar
                              total={total}
                              used={used}
                              available={available}
                            />
                          </TableCell>
                          <TableCell align="right">{renderBalanceRowActions(bal)}</TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </TableContainer>
            )}
          </Box>
        ) : (
          /* Tab 2: Organization-Wide Balances */
          <Box sx={{ p: 2.5 }}>
            <Grid container spacing={1.75} alignItems="center" sx={{ mb: 2.5 }}>
              <Grid item xs={12} md={4}>
                <TextField
                  fullWidth
                  size="small"
                  placeholder="Search employee, code, email, leave type..."
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setPage(0);
                  }}
                  InputProps={{
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchIcon fontSize="small" sx={{ color: '#9CA3AF' }} />
                      </InputAdornment>
                    ),
                    endAdornment: searchQuery ? (
                      <InputAdornment position="end">
                        <IconButton
                          size="small"
                          onClick={() => setSearchQuery('')}
                          aria-label="Clear balance search"
                        >
                          <ClearIcon fontSize="small" />
                        </IconButton>
                      </InputAdornment>
                    ) : undefined,
                  }}
                />
              </Grid>

              <Grid item xs={6} sm={4} md={2.5}>
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="Year"
                  value={String(orgYearFilter)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setOrgYearFilter(val === 'ALL' ? 'ALL' : Number(val));
                    setPage(0);
                  }}
                >
                  <MenuItem value="ALL">All Years</MenuItem>
                  {availableYears.map((yr) => (
                    <MenuItem key={yr} value={String(yr)}>
                      {yr}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>

              <Grid item xs={6} sm={4} md={2.75}>
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="Department"
                  value={String(orgDeptFilter)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setOrgDeptFilter(val === 'ALL' ? 'ALL' : Number(val));
                    setPage(0);
                  }}
                >
                  <MenuItem value="ALL">All Departments</MenuItem>
                  {departments.map((d) => (
                    <MenuItem key={d.id} value={String(d.id)}>
                      {d.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>

              <Grid item xs={12} sm={4} md={2.75}>
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="Leave Type"
                  value={String(orgTypeFilter)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setOrgTypeFilter(val === 'ALL' ? 'ALL' : Number(val));
                    setPage(0);
                  }}
                >
                  <MenuItem value="ALL">All Leave Types</MenuItem>
                  {leaveTypes.map((lt) => (
                    <MenuItem key={lt.id} value={String(lt.id)}>
                      {lt.name}
                    </MenuItem>
                  ))}
                </TextField>
              </Grid>
            </Grid>

            {paginatedOrgBalances.length === 0 ? (
              <Box
                sx={{
                  py: 6,
                  textAlign: 'center',
                  backgroundColor: '#FAF9F6',
                  borderRadius: '10px',
                  border: '1px dashed #D6CFC2',
                }}
              >
                <Typography variant="subtitle1" sx={{ fontWeight: 600 }}>
                  No Matching Leave Balances
                </Typography>
                <Typography variant="body2" sx={{ color: '#6B7280', mt: 0.5 }}>
                  Try adjusting search or filter selections, or initialize department balances.
                </Typography>
              </Box>
            ) : (
              <>
                <TableContainer
                  component={Paper}
                  elevation={0}
                  sx={{ border: '1px solid #EAE6DF', borderRadius: '10px' }}
                >
                  <Table size="small">
                    <TableHead sx={{ backgroundColor: '#FAF9F6' }}>
                      <TableRow>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563', py: 1.5 }}>
                          Employee
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                          Department
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                          Leave Type
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>Year</TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563', minWidth: 180 }}>
                          Balance Utilization
                        </TableCell>
                        <TableCell align="right" sx={{ fontWeight: 600, color: '#4B5563' }}>
                          Actions
                        </TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {paginatedOrgBalances.map((bal) => {
                        const { total, used, available } = resolveDays(bal);
                        return (
                          <TableRow key={bal.id} hover sx={{ '&:last-child td': { borderBottom: 0 } }}>
                            <TableCell sx={{ py: 1.4 }}>
                              <Stack
                                direction="row"
                                spacing={1.25}
                                alignItems="center"
                                onClick={() => {
                                  if (bal.employee?.id) {
                                    setSelectedEmployeeId(bal.employee.id);
                                    setEmployeeYearFilter(bal.year);
                                    setActiveTab('EMPLOYEE_VIEW');
                                  }
                                }}
                                sx={{ cursor: bal.employee?.id ? 'pointer' : 'default' }}
                              >
                                <Avatar
                                  sx={{
                                    width: 30,
                                    height: 30,
                                    fontSize: '0.75rem',
                                    backgroundColor: '#111315',
                                    color: '#FAF9F6',
                                  }}
                                >
                                  {getEmployeeInitials(bal.employee)}
                                </Avatar>
                                <Box>
                                  <Typography
                                    variant="body2"
                                    sx={{
                                      fontWeight: 600,
                                      '&:hover': { color: '#8C6E45' },
                                    }}
                                  >
                                    {formatEmployeeName(bal.employee)}
                                  </Typography>
                                  <Typography variant="caption" sx={{ color: '#6B7280' }}>
                                    {bal.employee?.employeeCode || ''}
                                  </Typography>
                                </Box>
                              </Stack>
                            </TableCell>

                            <TableCell>
                              <Typography variant="body2" sx={{ color: '#4B5563' }}>
                                {bal.employee?.department?.name || '—'}
                              </Typography>
                            </TableCell>

                            <TableCell>
                              <Chip
                                size="small"
                                label={bal.leaveType?.name || 'Unknown'}
                                sx={{
                                  backgroundColor: '#FAF9F6',
                                  border: '1px solid #EAE6DF',
                                  fontWeight: 500,
                                }}
                              />
                            </TableCell>

                            <TableCell>{bal.year}</TableCell>

                            <TableCell>
                              <BalanceUtilizationBar
                                total={total}
                                used={used}
                                available={available}
                              />
                            </TableCell>

                            <TableCell align="right">{renderBalanceRowActions(bal)}</TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>

                <TablePagination
                  component="div"
                  count={filteredOrgBalances.length}
                  page={page}
                  onPageChange={(_e, nextPage) => setPage(nextPage)}
                  rowsPerPage={rowsPerPage}
                  onRowsPerPageChange={(e) => {
                    setRowsPerPage(parseInt(e.target.value, 10));
                    setPage(0);
                  }}
                  rowsPerPageOptions={[5, 10, 25, 50]}
                />
              </>
            )}
          </Box>
        )}
      </Card>

      {/* Allocate / Edit Leave Balance Dialog */}
      <LeaveBalanceFormDialog
        open={formOpen}
        balance={editingBalance}
        employees={employees}
        leaveTypes={leaveTypes}
        defaultEmployeeId={selectedEmployeeId !== '' ? selectedEmployeeId : undefined}
        defaultYear={employeeYearFilter !== 'ALL' ? employeeYearFilter : currentYear}
        onClose={() => {
          setFormOpen(false);
          setEditingBalance(null);
        }}
        onSaved={() => refreshAfterMutation()}
      />

      {/* Initialize Annual Balances Dialog */}
      <InitializeBalancesDialog
        open={initOpen}
        employees={employees}
        departments={departments}
        leaveTypes={leaveTypes}
        defaultEmployeeId={selectedEmployeeId !== '' ? selectedEmployeeId : undefined}
        defaultYear={employeeYearFilter !== 'ALL' ? employeeYearFilter : currentYear}
        onClose={() => setInitOpen(false)}
        onInitialized={(targetEmpId, targetYr) => {
          if (targetEmpId) setSelectedEmployeeId(targetEmpId);
          if (targetYr) setEmployeeYearFilter(targetYr);
          refreshAfterMutation();
        }}
      />

      {/* Delete Balance Confirmation */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="delete-balance-dialog-title"
      >
        <DialogTitle
          id="delete-balance-dialog-title"
          sx={{ fontFamily: '"Playfair Display", Georgia, serif' }}
        >
          Delete Leave Balance?
        </DialogTitle>
        <DialogContent>
          <DialogContentText variant="body2">
            Are you sure you want to remove the{' '}
            <strong>{deleteTarget?.leaveType?.name}</strong> balance ({deleteTarget?.year}) for{' '}
            <strong>{formatEmployeeName(deleteTarget?.employee)}</strong>? Deletion is blocked if
            pending or approved requests exist for this category.
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDeleteTarget(null)} disabled={deleting} color="inherit">
            Cancel
          </Button>
          <Button
            onClick={handleConfirmDelete}
            variant="contained"
            color="error"
            disabled={deleting}
          >
            {deleting ? 'Deleting...' : 'Delete'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default LeaveBalanceManagement;
