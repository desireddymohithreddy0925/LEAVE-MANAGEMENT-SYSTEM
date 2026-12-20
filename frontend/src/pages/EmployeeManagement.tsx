import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  Avatar,
  Box,
  Button,
  Card,
  Chip,
  CircularProgress,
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
import PersonAddAlt1OutlinedIcon from '@mui/icons-material/PersonAddAlt1Outlined';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import SupervisorAccountOutlinedIcon from '@mui/icons-material/SupervisorAccountOutlined';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import BusinessOutlinedIcon from '@mui/icons-material/BusinessOutlined';
import VerifiedUserOutlinedIcon from '@mui/icons-material/VerifiedUserOutlined';
import apiClient from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Department, Employee, Page } from '../types';
import {
  canManagerViewEmployeeRecord,
  canViewEmployeeSensitiveFields,
  fetchAllEmployeesDirectory,
  formatEmployeeName,
  formatSalary,
  getEmployeeInitials,
  maskPhoneForDisplay,
  parseApiError,
} from '../utils/organizationUtils';
import PageHeader from '../components/common/PageHeader';
import LoadingSpinner from '../components/common/LoadingSpinner';
import EmployeeLeaveDrawer from '../components/manager/EmployeeLeaveDrawer';
import EmployeeFormDialog from '../components/organization/EmployeeFormDialog';
import EmployeeDetailModal, {
  DeleteEmployeeDialog,
} from '../components/organization/EmployeeDetailModal';
import ManagerAssignDialog, {
  ManagerAssignmentTarget,
} from '../components/organization/ManagerAssignDialog';
import { EmployeeHierarchyPanel } from '../components/organization/HierarchyTreeView';

type DirectoryTab = 'DIRECTORY' | 'HIERARCHY';

export const EmployeeManagement: React.FC = () => {
  const { employee: currentEmployee, isAdmin, isHR, isManager } = useAuth();

  const canManageEmployees = isAdmin || isHR;

  // Directory State
  const [activeTab, setActiveTab] = useState<DirectoryTab>('DIRECTORY');
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [totalElements, setTotalElements] = useState<number>(0);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [candidateManagers, setCandidateManagers] = useState<Employee[]>([]);

  // Filters & Pagination
  const [searchInput, setSearchInput] = useState<string>('');
  const [debouncedSearch, setDebouncedSearch] = useState<string>('');
  const [departmentFilter, setDepartmentFilter] = useState<number | 'ALL'>('ALL');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ACTIVE' | 'INACTIVE'>('ALL');
  const [sortOption, setSortOption] = useState<string>('firstName,asc');
  const [page, setPage] = useState<number>(0);
  const [rowsPerPage, setRowsPerPage] = useState<number>(10);

  // Loading & Errors
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Interactive Dialogs & Drawers
  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [detailEmployee, setDetailEmployee] = useState<Employee | null>(null);
  const [assignTarget, setAssignTarget] = useState<ManagerAssignmentTarget>(null);
  const [leaveDrawerEmployee, setLeaveDrawerEmployee] = useState<Employee | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [hierarchyTargetId, setHierarchyTargetId] = useState<number | 'me'>(
    currentEmployee?.id || 'me'
  );

  // Fallback to first available employee if signed-in account (e.g. system Admin) lacks an employee record
  useEffect(() => {
    if (!currentEmployee?.id && hierarchyTargetId === 'me') {
      const firstEmp = candidateManagers[0] || employees[0];
      if (firstEmp?.id) {
        setHierarchyTargetId(firstEmp.id);
      }
    }
  }, [currentEmployee, hierarchyTargetId, candidateManagers, employees]);

  // Debounce keyword search to avoid flooding GET /api/employees
  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
      setPage(0);
    }, 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  const candidateManagersRef = useRef<Employee[]>([]);
  const directorySeqRef = useRef<number>(0);

  const loadReferenceData = useCallback(async () => {
    try {
      const [deptRes, allEmployees] = await Promise.all([
        apiClient.get<Department[]>('/api/departments'),
        fetchAllEmployeesDirectory(),
      ]);
      setDepartments(deptRes.data || []);
      candidateManagersRef.current = allEmployees;
      setCandidateManagers(allEmployees);
    } catch {
      // Directory fetch handles primary error reporting
    }
  }, []);

  const fetchDirectory = useCallback(
    async (isRefresh = false) => {
      const requestSeq = ++directorySeqRef.current;
      if (isRefresh) setRefreshing(true);
      else setLoading(true);
      setErrorMsg(null);

      try {
        if (departmentFilter === 'ALL' && statusFilter === 'ALL') {
          const params: Record<string, string | number> = {
            page,
            size: rowsPerPage,
            sort: sortOption,
          };
          if (debouncedSearch) {
            params.search = debouncedSearch;
          }
          const res = await apiClient.get<Page<Employee>>('/api/employees', { params });
          if (requestSeq !== directorySeqRef.current) return;
          setEmployees(res.data?.content || []);
          setTotalElements(res.data?.totalElements ?? (res.data?.content?.length || 0));
        } else if (departmentFilter !== 'ALL') {
          // Department-specific query uses dedicated endpoint for exact complete roster
          const res = await apiClient.get<Employee[]>(
            `/api/departments/${departmentFilter}/employees`
          );
          if (requestSeq !== directorySeqRef.current) return;
          const list = res.data || [];
          setEmployees(list);
          setTotalElements(list.length);
        } else {
          // Reuse already-loaded full employee directory on status switches unless explicitly refreshing
          const list =
            !isRefresh && candidateManagersRef.current.length > 0
              ? candidateManagersRef.current
              : await fetchAllEmployeesDirectory();
          if (requestSeq !== directorySeqRef.current) return;
          candidateManagersRef.current = list;
          setEmployees(list);
          setTotalElements(list.length);
        }
      } catch (err) {
        if (requestSeq !== directorySeqRef.current) return;
        const parsed = parseApiError(err, 'Failed to load employee directory.');
        setErrorMsg(parsed.message);
      } finally {
        if (requestSeq === directorySeqRef.current) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [departmentFilter, statusFilter, page, rowsPerPage, sortOption, debouncedSearch]
  );

  useEffect(() => {
    loadReferenceData();
  }, [loadReferenceData]);

  useEffect(() => {
    fetchDirectory();
  }, [fetchDirectory]);

  const refreshAll = useCallback(() => {
    loadReferenceData();
    fetchDirectory(true);
  }, [loadReferenceData, fetchDirectory]);

  // Apply local filters when departmentFilter !== 'ALL' or statusFilter !== 'ALL'
  const displayedEmployees = useMemo(() => {
    let list = [...employees];

    if ((departmentFilter !== 'ALL' || statusFilter !== 'ALL') && debouncedSearch) {
      const q = debouncedSearch.toLowerCase();
      list = list.filter(
        (emp) =>
          emp.firstName.toLowerCase().includes(q) ||
          emp.lastName.toLowerCase().includes(q) ||
          emp.email.toLowerCase().includes(q) ||
          emp.employeeCode.toLowerCase().includes(q)
      );
    }

    if (statusFilter !== 'ALL') {
      list = list.filter((emp) => emp.status === statusFilter);
    }

    if (departmentFilter !== 'ALL' || statusFilter !== 'ALL') {
      const [field, dir] = sortOption.split(',');
      list.sort((a, b) => {
        const valA =
          field === 'employeeCode'
            ? a.employeeCode
            : field === 'status'
            ? a.status
            : field === 'lastName'
            ? a.lastName
            : a.firstName;
        const valB =
          field === 'employeeCode'
            ? b.employeeCode
            : field === 'status'
            ? b.status
            : field === 'lastName'
            ? b.lastName
            : b.firstName;
        const cmp = (valA || '').localeCompare(valB || '');
        return dir === 'desc' ? -cmp : cmp;
      });
    }

    return list;
  }, [employees, departmentFilter, debouncedSearch, statusFilter, sortOption]);

  const paginatedRows = useMemo(() => {
    if (departmentFilter === 'ALL' && statusFilter === 'ALL') {
      return displayedEmployees;
    }
    const start = page * rowsPerPage;
    return displayedEmployees.slice(start, start + rowsPerPage);
  }, [displayedEmployees, departmentFilter, statusFilter, page, rowsPerPage]);

  const paginationCount =
    departmentFilter === 'ALL' && statusFilter === 'ALL'
      ? totalElements
      : displayedEmployees.length;

  const canInspectEmployeeLeaves = useCallback(
    (emp: Employee): boolean => {
      return canManagerViewEmployeeRecord(emp, {
        isAdmin,
        isHR,
        isManager,
        currentEmployeeId: currentEmployee?.id,
      });
    },
    [isAdmin, isHR, isManager, currentEmployee]
  );

  const authorizedHierarchyCandidates = useMemo(() => {
    const pool = candidateManagers.length > 0 ? candidateManagers : employees;
    return pool.filter((emp) => canInspectEmployeeLeaves(emp));
  }, [candidateManagers, employees, canInspectEmployeeLeaves]);

  const handleOpenHierarchy = (emp: Employee) => {
    setHierarchyTargetId(emp.id);
    setActiveTab('HIERARCHY');
  };

  const activeInPoolCount = useMemo(
    () => candidateManagers.filter((e) => e.status === 'ACTIVE').length,
    [candidateManagers]
  );

  const selectedHierarchyEmp = useMemo(() => {
    if (hierarchyTargetId === 'me') return currentEmployee;
    return (
      candidateManagers.find((e) => e.id === hierarchyTargetId) ||
      employees.find((e) => e.id === hierarchyTargetId) ||
      null
    );
  }, [hierarchyTargetId, candidateManagers, employees, currentEmployee]);

  return (
    <Box>
      <PageHeader
        category="WORKFORCE DIRECTORY"
        title="Employee Management"
        subtitle="Browse personnel records, manage profiles and reporting structures according to your role permissions."
        action={
          <Stack direction="row" spacing={1.25} alignItems="center">
            <Button
              variant="outlined"
              size="small"
              startIcon={refreshing ? <CircularProgress size={14} /> : <RefreshOutlinedIcon />}
              onClick={refreshAll}
              disabled={refreshing}
              sx={{ borderColor: '#D6CFC2', color: '#111315' }}
            >
              Refresh
            </Button>
            {canManageEmployees && (
              <Button
                variant="contained"
                startIcon={<PersonAddAlt1OutlinedIcon />}
                onClick={() => {
                  setEditingEmployee(null);
                  setFormOpen(true);
                }}
                sx={{
                  backgroundColor: '#111315',
                  color: '#FAF9F6',
                  px: 2.25,
                  '&:hover': { backgroundColor: '#23272C' },
                }}
              >
                Add Employee
              </Button>
            )}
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
                  TOTAL DIRECTORY
                </Typography>
                <Typography
                  variant="h4"
                  sx={{ mt: 0.5, fontFamily: '"Playfair Display", Georgia, serif', color: '#111315' }}
                >
                  {candidateManagers.length || totalElements}
                </Typography>
                <Typography variant="caption" sx={{ color: '#235A36', fontWeight: 500 }}>
                  {activeInPoolCount} active personnel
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
                <GroupsOutlinedIcon />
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
                  DEPARTMENTS
                </Typography>
                <Typography
                  variant="h4"
                  sx={{ mt: 0.5, fontFamily: '"Playfair Display", Georgia, serif', color: '#111315' }}
                >
                  {departments.length}
                </Typography>
                <Typography variant="caption" sx={{ color: '#6B7280' }}>
                  {departments.filter((d) => Boolean(d.managerId)).length} with assigned head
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
                <BusinessOutlinedIcon />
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
                  ACCESS LEVEL
                </Typography>
                <Typography
                  variant="h6"
                  sx={{ mt: 0.75, fontWeight: 700, color: '#111315', fontSize: '1.05rem' }}
                >
                  {isAdmin ? 'Admin (Full & Roles)' : isHR ? 'HR Operations' : 'Manager View-Only'}
                </Typography>
                <Typography variant="caption" sx={{ color: '#8C6E45' }}>
                  {isAdmin
                    ? 'Create, edit, delete, roles & salary access'
                    : isHR
                    ? 'Create, edit, managers & salary access'
                    : 'Directory & hierarchy visibility'}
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
                  color: '#235A36',
                }}
              >
                <VerifiedUserOutlinedIcon />
              </Box>
            </Stack>
          </Card>
        </Grid>
      </Grid>

      {/* Main View Tabs */}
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
            onChange={(_e, val: DirectoryTab) => setActiveTab(val)}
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
            <Tab label="Employee Directory" value="DIRECTORY" />
            <Tab label="Reporting Hierarchy Visualizer" value="HIERARCHY" />
          </Tabs>
        </Box>

        {activeTab === 'DIRECTORY' ? (
          <Box sx={{ p: 2.5 }}>
            {/* Search & Filters */}
            <Grid container spacing={1.75} alignItems="center" sx={{ mb: 2.5 }}>
              <Grid item xs={12} md={4}>
                <TextField
                  fullWidth
                  size="small"
                  placeholder="Search by name or work email..."
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  InputProps={{
                    startAdornment: (
                      <InputAdornment position="start">
                        <SearchIcon fontSize="small" sx={{ color: '#9CA3AF' }} />
                      </InputAdornment>
                    ),
                    endAdornment: searchInput ? (
                      <InputAdornment position="end">
                        <IconButton
                          size="small"
                          onClick={() => setSearchInput('')}
                          aria-label="Clear employee search"
                        >
                          <ClearIcon fontSize="small" />
                        </IconButton>
                      </InputAdornment>
                    ) : undefined,
                  }}
                />
              </Grid>

              <Grid item xs={12} sm={4} md={3}>
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="Department"
                  value={String(departmentFilter)}
                  onChange={(e) => {
                    const val = e.target.value;
                    setDepartmentFilter(val === 'ALL' ? 'ALL' : Number(val));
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

              <Grid item xs={6} sm={4} md={2.5}>
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="Status"
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value as 'ALL' | 'ACTIVE' | 'INACTIVE');
                    setPage(0);
                  }}
                >
                  <MenuItem value="ALL">All Statuses</MenuItem>
                  <MenuItem value="ACTIVE">ACTIVE</MenuItem>
                  <MenuItem value="INACTIVE">INACTIVE</MenuItem>
                </TextField>
              </Grid>

              <Grid item xs={6} sm={4} md={2.5}>
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="Sort By"
                  value={sortOption}
                  onChange={(e) => {
                    setSortOption(e.target.value);
                    setPage(0);
                  }}
                >
                  <MenuItem value="firstName,asc">Name (A–Z)</MenuItem>
                  <MenuItem value="firstName,desc">Name (Z–A)</MenuItem>
                  <MenuItem value="employeeCode,asc">Code (Ascending)</MenuItem>
                  <MenuItem value="status,asc">Status</MenuItem>
                </TextField>
              </Grid>
            </Grid>

            {errorMsg && (
              <Alert
                severity="error"
                sx={{ mb: 2, borderRadius: '8px' }}
                action={
                  <Button color="inherit" size="small" onClick={() => fetchDirectory()}>
                    Retry
                  </Button>
                }
              >
                {errorMsg}
              </Alert>
            )}

            {loading ? (
              <LoadingSpinner message="Loading employee records..." />
            ) : paginatedRows.length === 0 ? (
              <Box
                sx={{
                  py: 6,
                  textAlign: 'center',
                  backgroundColor: '#FAF9F6',
                  borderRadius: '10px',
                  border: '1px dashed #D6CFC2',
                }}
              >
                <Typography variant="subtitle1" sx={{ fontWeight: 600, color: '#181A1D' }}>
                  No Employees Match Your Criteria
                </Typography>
                <Typography variant="body2" sx={{ color: '#6B7280', mt: 0.5 }}>
                  Try clearing search or filter selections, or add a new team member.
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
                          Contact
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                          Department
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                          Reporting Manager
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                          Salary
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                          Status
                        </TableCell>
                        <TableCell align="right" sx={{ fontWeight: 600, color: '#4B5563' }}>
                          Actions
                        </TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {paginatedRows.map((emp) => {
                        const isActive = emp.status === 'ACTIVE';
                        return (
                          <TableRow
                            key={emp.id}
                            hover
                            sx={{ '&:last-child td': { borderBottom: 0 } }}
                          >
                            <TableCell sx={{ py: 1.5 }}>
                              <Stack
                                direction="row"
                                spacing={1.5}
                                alignItems="center"
                                onClick={() => setDetailEmployee(emp)}
                                sx={{ cursor: 'pointer' }}
                              >
                                <Avatar
                                  sx={{
                                    width: 34,
                                    height: 34,
                                    fontSize: '0.8rem',
                                    fontWeight: 600,
                                    backgroundColor: '#111315',
                                    color: '#FAF9F6',
                                  }}
                                >
                                  {getEmployeeInitials(emp)}
                                </Avatar>
                                <Box>
                                  <Typography
                                    variant="body2"
                                    sx={{
                                      fontWeight: 600,
                                      color: '#181A1D',
                                      '&:hover': { color: '#8C6E45' },
                                    }}
                                  >
                                    {formatEmployeeName(emp)}
                                  </Typography>
                                  <Typography variant="caption" sx={{ color: '#6B7280' }}>
                                    {emp.employeeCode}
                                  </Typography>
                                </Box>
                              </Stack>
                            </TableCell>

                            <TableCell>
                              <Typography variant="body2" sx={{ color: '#181A1D' }}>
                                {emp.email}
                              </Typography>
                              <Typography variant="caption" sx={{ color: '#6B7280' }}>
                                {canViewEmployeeSensitiveFields(emp, {
                                  isAdmin,
                                  isHR,
                                  isManager,
                                  currentEmployeeId: currentEmployee?.id,
                                })
                                  ? emp.phone || 'No phone'
                                  : emp.phone
                                  ? maskPhoneForDisplay(emp.phone)
                                  : 'Protected'}
                              </Typography>
                            </TableCell>

                            <TableCell>
                              {emp.department ? (
                                <Chip
                                  size="small"
                                  label={emp.department.name}
                                  sx={{
                                    backgroundColor: '#FAF9F6',
                                    border: '1px solid #EAE6DF',
                                    fontWeight: 500,
                                    fontSize: '0.74rem',
                                  }}
                                />
                              ) : (
                                <Typography variant="caption" sx={{ color: '#9CA3AF' }}>
                                  Unassigned
                                </Typography>
                              )}
                            </TableCell>

                            <TableCell>
                              {emp.managerName ? (
                                <Typography variant="body2" sx={{ color: '#181A1D', fontWeight: 500 }}>
                                  {emp.managerName}
                                </Typography>
                              ) : (
                                <Chip
                                  size="small"
                                  label="None"
                                  sx={{
                                    height: 20,
                                    fontSize: '0.7rem',
                                    backgroundColor: '#F3F4F6',
                                    color: '#6B7280',
                                  }}
                                />
                              )}
                            </TableCell>

                            <TableCell>
                              {canViewEmployeeSensitiveFields(emp, {
                                isAdmin,
                                isHR,
                                isManager,
                                currentEmployeeId: currentEmployee?.id,
                              }) &&
                              emp.salary !== null &&
                              emp.salary !== undefined ? (
                                <Typography variant="body2" sx={{ fontWeight: 600, color: '#181A1D' }}>
                                  {formatSalary(emp.salary)}
                                </Typography>
                              ) : (
                                <Chip
                                  size="small"
                                  icon={<LockOutlinedIcon sx={{ fontSize: '12px !important' }} />}
                                  label="Protected"
                                  sx={{
                                    height: 22,
                                    fontSize: '0.7rem',
                                    backgroundColor: '#F3F4F6',
                                    color: '#6B7280',
                                  }}
                                />
                              )}
                            </TableCell>

                            <TableCell>
                              <Chip
                                size="small"
                                label={emp.status}
                                sx={{
                                  fontWeight: 600,
                                  fontSize: '0.72rem',
                                  backgroundColor: isActive ? '#EBF5EE' : '#F3F4F6',
                                  color: isActive ? '#235A36' : '#4B5563',
                                  border: isActive
                                    ? '1px solid #D1E8D7'
                                    : '1px solid #E5E7EB',
                                }}
                              />
                            </TableCell>

                            <TableCell align="right">
                              <Stack direction="row" spacing={0.25} justifyContent="flex-end">
                                <Tooltip title="Profile & Governance Details">
                                  <IconButton
                                    size="small"
                                    aria-label={`View details for ${formatEmployeeName(emp)}`}
                                    onClick={() => setDetailEmployee(emp)}
                                  >
                                    <VisibilityOutlinedIcon fontSize="small" />
                                  </IconButton>
                                </Tooltip>

                                {canInspectEmployeeLeaves(emp) && (
                                  <Tooltip title="View Reporting Hierarchy">
                                    <IconButton
                                      size="small"
                                      aria-label={`View reporting hierarchy for ${formatEmployeeName(emp)}`}
                                      onClick={() => handleOpenHierarchy(emp)}
                                    >
                                      <AccountTreeOutlinedIcon fontSize="small" />
                                    </IconButton>
                                  </Tooltip>
                                )}

                                {canInspectEmployeeLeaves(emp) && (
                                  <Tooltip title="Leave Balances & History">
                                    <IconButton
                                      size="small"
                                      aria-label={`View leave balances for ${formatEmployeeName(emp)}`}
                                      onClick={() => setLeaveDrawerEmployee(emp)}
                                    >
                                      <EventNoteOutlinedIcon fontSize="small" />
                                    </IconButton>
                                  </Tooltip>
                                )}

                                {canManageEmployees && (
                                  <>
                                    <Tooltip title="Assign Manager">
                                      <IconButton
                                        size="small"
                                        aria-label={`Assign manager for ${formatEmployeeName(emp)}`}
                                        onClick={() =>
                                          setAssignTarget({ type: 'employee', employee: emp })
                                        }
                                      >
                                        <SupervisorAccountOutlinedIcon fontSize="small" />
                                      </IconButton>
                                    </Tooltip>

                                    <Tooltip title="Edit Employee">
                                      <IconButton
                                        size="small"
                                        aria-label={`Edit employee ${formatEmployeeName(emp)}`}
                                        onClick={() => {
                                          setEditingEmployee(emp);
                                          setFormOpen(true);
                                        }}
                                      >
                                        <EditOutlinedIcon fontSize="small" />
                                      </IconButton>
                                    </Tooltip>

                                    <Tooltip title="Delete Employee">
                                      <IconButton
                                        size="small"
                                        color="error"
                                        aria-label={`Delete employee ${formatEmployeeName(emp)}`}
                                        onClick={() => setDeleteTarget(emp)}
                                      >
                                        <DeleteOutlineIcon fontSize="small" />
                                      </IconButton>
                                    </Tooltip>
                                  </>
                                )}
                              </Stack>
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>

                <TablePagination
                  component="div"
                  count={paginationCount}
                  page={page}
                  onPageChange={(_e, newPage) => setPage(newPage)}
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
        ) : (
          /* Tab 2: Employee Hierarchy Visualizer */
          <Box sx={{ p: 3, backgroundColor: '#FAF9F6' }}>
            <Box
              sx={{
                p: 2.25,
                mb: 3,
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
                    label="Inspect Reporting Chain For Employee"
                    value={
                      hierarchyTargetId === 'me'
                        ? currentEmployee?.id
                          ? String(currentEmployee.id)
                          : ''
                        : String(hierarchyTargetId)
                    }
                    onChange={(e) => setHierarchyTargetId(Number(e.target.value))}
                  >
                    {authorizedHierarchyCandidates.map((emp) => (
                      <MenuItem key={emp.id} value={String(emp.id)}>
                        {formatEmployeeName(emp)} ({emp.employeeCode})
                        {emp.department?.name ? ` — ${emp.department.name}` : ''}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>
                <Grid item xs={12} md={6}>
                  <Typography variant="body2" sx={{ color: '#4B5563' }}>
                    {selectedHierarchyEmp
                      ? `Showing upward executive reporting chain and direct reports for ${formatEmployeeName(
                          selectedHierarchyEmp
                        )}.`
                      : 'Select any employee to inspect reporting structure.'}
                  </Typography>
                </Grid>
              </Grid>
            </Box>

            <EmployeeHierarchyPanel
              initialTarget={hierarchyTargetId}
              onInspectProfile={(emp) => setDetailEmployee(emp)}
            />
          </Box>
        )}
      </Card>

      {/* Create / Edit Employee Modal */}
      <EmployeeFormDialog
        open={formOpen}
        employee={editingEmployee}
        departments={departments}
        candidateManagers={candidateManagers.length > 0 ? candidateManagers : employees}
        defaultDepartmentId={departmentFilter !== 'ALL' ? departmentFilter : undefined}
        onClose={() => {
          setFormOpen(false);
          setEditingEmployee(null);
        }}
        onSaved={() => {
          refreshAll();
        }}
      />

      {/* Profile, Transfer, Status, Role (Admin Only) Modal */}
      <EmployeeDetailModal
        employee={detailEmployee}
        departments={departments}
        onClose={() => setDetailEmployee(null)}
        onEdit={(emp) => {
          setEditingEmployee(emp);
          setFormOpen(true);
        }}
        onAssignManager={(emp) => setAssignTarget({ type: 'employee', employee: emp })}
        onViewHierarchy={
          detailEmployee && canInspectEmployeeLeaves(detailEmployee)
            ? handleOpenHierarchy
            : undefined
        }
        onViewLeaves={
          detailEmployee && canInspectEmployeeLeaves(detailEmployee)
            ? (emp) => setLeaveDrawerEmployee(emp)
            : undefined
        }
        onDeleteRequest={(emp) => setDeleteTarget(emp)}
        onEmployeeUpdated={refreshAll}
      />

      {/* Manager Assignment Modal */}
      <ManagerAssignDialog
        target={assignTarget}
        candidateManagers={candidateManagers.length > 0 ? candidateManagers : employees}
        onClose={() => setAssignTarget(null)}
        onAssigned={refreshAll}
      />

      {/* Employee Leave Balances & History Drawer */}
      <EmployeeLeaveDrawer
        employee={leaveDrawerEmployee}
        onClose={() => setLeaveDrawerEmployee(null)}
      />

      {/* Delete Confirmation Dialog */}
      <DeleteEmployeeDialog
        employee={deleteTarget}
        onClose={() => setDeleteTarget(null)}
        onDeleted={refreshAll}
      />
    </Box>
  );
};

export default EmployeeManagement;
