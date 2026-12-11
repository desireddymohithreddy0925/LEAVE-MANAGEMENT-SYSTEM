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
  Drawer,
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
  TableRow,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import ClearIcon from '@mui/icons-material/Clear';
import AddBusinessOutlinedIcon from '@mui/icons-material/AddBusinessOutlined';
import BusinessOutlinedIcon from '@mui/icons-material/BusinessOutlined';
import SupervisorAccountOutlinedIcon from '@mui/icons-material/SupervisorAccountOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import CloseIcon from '@mui/icons-material/Close';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import apiClient from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';
import {
  Department,
  DepartmentHierarchy,
  DepartmentRequest,
  Employee,
} from '../types';
import {
  fetchAllEmployeesDirectory,
  formatEmployeeName,
  getEmployeeInitials,
  parseApiError,
} from '../utils/organizationUtils';
import PageHeader from '../components/common/PageHeader';
import LoadingSpinner from '../components/common/LoadingSpinner';
import ManagerAssignDialog, {
  ManagerAssignmentTarget,
} from '../components/organization/ManagerAssignDialog';
import EmployeeDetailModal, {
  DeleteEmployeeDialog,
} from '../components/organization/EmployeeDetailModal';
import EmployeeFormDialog from '../components/organization/EmployeeFormDialog';
import {
  EmployeeHierarchyPanel,
  OrganizationHierarchyExplorer,
} from '../components/organization/HierarchyTreeView';

type DepartmentTab = 'DEPARTMENTS' | 'HIERARCHY';

export const DepartmentManagement: React.FC = () => {
  const { isAdmin, isHR } = useAuth();
  const { showSuccess, showError } = useNotification();

  const canManageDepartments = isAdmin || isHR;
  const canManageEmployees = isAdmin || isHR;

  // Data state
  const [activeTab, setActiveTab] = useState<DepartmentTab>('DEPARTMENTS');
  const [departments, setDepartments] = useState<Department[]>([]);
  const [hierarchies, setHierarchies] = useState<DepartmentHierarchy[]>([]);
  const [candidateManagers, setCandidateManagers] = useState<Employee[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [hierarchyWarning, setHierarchyWarning] = useState<string | null>(null);

  // Filters
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [hierarchyFilterDeptId, setHierarchyFilterDeptId] = useState<number | 'ALL'>('ALL');
  const [singleHierarchyLoading, setSingleHierarchyLoading] = useState<boolean>(false);
  const [singleDeptHierarchy, setSingleDeptHierarchy] = useState<DepartmentHierarchy | null>(null);

  // Create / Edit Department dialog
  const [deptFormOpen, setDeptFormOpen] = useState<boolean>(false);
  const [editingDept, setEditingDept] = useState<Department | null>(null);
  const [deptNameInput, setDeptNameInput] = useState<string>('');
  const [deptFormError, setDeptFormError] = useState<string | null>(null);
  const [deptSubmitting, setDeptSubmitting] = useState<boolean>(false);

  // Assign Manager & Delete
  const [assignTarget, setAssignTarget] = useState<ManagerAssignmentTarget>(null);
  const [deleteTarget, setDeleteTarget] = useState<Department | null>(null);
  const [deleting, setDeleting] = useState<boolean>(false);

  // Department Roster Drawer
  const [rosterDept, setRosterDept] = useState<Department | null>(null);
  const [rosterEmployees, setRosterEmployees] = useState<Employee[]>([]);
  const [rosterLoading, setRosterLoading] = useState<boolean>(false);
  const [rosterError, setRosterError] = useState<string | null>(null);

  // Interactive employee inspection modals launched from roster / tree
  const [detailEmployee, setDetailEmployee] = useState<Employee | null>(null);
  const [editEmployee, setEditEmployee] = useState<Employee | null>(null);
  const [deleteEmployeeTarget, setDeleteEmployeeTarget] = useState<Employee | null>(null);
  const [empFormOpen, setEmpFormOpen] = useState<boolean>(false);
  const [empHierarchyModalTarget, setEmpHierarchyModalTarget] = useState<Employee | null>(null);

  const loadDepartmentData = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setErrorMsg(null);

    try {
      setHierarchyWarning(null);
      const [deptRes, hierarchyRes, allEmployees] = await Promise.all([
        apiClient.get<Department[]>('/api/departments'),
        apiClient.get<DepartmentHierarchy[]>('/api/departments/hierarchy').catch((hierErr) => {
          const parsed = parseApiError(hierErr, 'Department hierarchy tree failed to load.');
          setHierarchyWarning(parsed.message);
          return { data: [] as DepartmentHierarchy[] };
        }),
        fetchAllEmployeesDirectory().catch((empErr) => {
          const parsed = parseApiError(empErr, 'Manager lookup directory failed to load.');
          setHierarchyWarning((prev) => prev || parsed.message);
          return [] as Employee[];
        }),
      ]);

      setDepartments(deptRes.data || []);
      setHierarchies(hierarchyRes.data || []);
      setCandidateManagers(allEmployees);
    } catch (err) {
      const parsed = parseApiError(err, 'Failed to load department records.');
      setErrorMsg(parsed.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadDepartmentData();
  }, [loadDepartmentData]);

  // Load focused GET /api/departments/{id}/hierarchy when selecting a specific department in Hierarchy tab
  useEffect(() => {
    if (activeTab !== 'HIERARCHY' || hierarchyFilterDeptId === 'ALL') {
      setSingleDeptHierarchy(null);
      return;
    }

    let cancelled = false;
    setSingleHierarchyLoading(true);
    apiClient
      .get<DepartmentHierarchy>(`/api/departments/${hierarchyFilterDeptId}/hierarchy`)
      .then((res) => {
        if (!cancelled) setSingleDeptHierarchy(res.data);
      })
      .catch(() => {
        if (!cancelled) setSingleDeptHierarchy(null);
      })
      .finally(() => {
        if (!cancelled) setSingleHierarchyLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [activeTab, hierarchyFilterDeptId]);

  const hierarchyByDeptId = useMemo(() => {
    const map = new Map<number, DepartmentHierarchy>();
    hierarchies.forEach((h) => map.set(h.departmentId, h));
    return map;
  }, [hierarchies]);

  const filteredDepartments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const sorted = [...departments].sort((a, b) => a.name.localeCompare(b.name));
    if (!q) return sorted;
    return sorted.filter(
      (d) =>
        d.name.toLowerCase().includes(q) ||
        (d.managerName && d.managerName.toLowerCase().includes(q))
    );
  }, [departments, searchQuery]);

  const openRosterDrawer = async (dept: Department) => {
    setRosterDept(dept);
    setRosterLoading(true);
    setRosterError(null);
    setRosterEmployees([]);

    try {
      const res = await apiClient.get<Employee[]>(`/api/departments/${dept.id}/employees`);
      setRosterEmployees(res.data || []);
    } catch (err) {
      const parsed = parseApiError(err, 'Unable to load department employees.');
      setRosterError(parsed.message);
    } finally {
      setRosterLoading(false);
    }
  };

  const openCreateDept = () => {
    setEditingDept(null);
    setDeptNameInput('');
    setDeptFormError(null);
    setDeptFormOpen(true);
  };

  const openEditDept = (dept: Department) => {
    setEditingDept(dept);
    setDeptNameInput(dept.name);
    setDeptFormError(null);
    setDeptFormOpen(true);
  };

  const handleSaveDepartment = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = deptNameInput.trim();
    if (!trimmed) {
      setDeptFormError('Department name is required');
      return;
    }
    if (trimmed.length > 100) {
      setDeptFormError('Department name cannot exceed 100 characters');
      return;
    }

    setDeptSubmitting(true);
    setDeptFormError(null);
    const payload: DepartmentRequest = { name: trimmed };

    try {
      if (editingDept) {
        await apiClient.put<Department>(`/api/departments/${editingDept.id}`, payload);
        showSuccess(`Renamed department to "${trimmed}".`);
      } else {
        await apiClient.post<Department>('/api/departments', payload);
        showSuccess(`Created department "${trimmed}".`);
      }
      setDeptFormOpen(false);
      loadDepartmentData(true);
    } catch (err) {
      const parsed = parseApiError(err, 'Unable to save department.');
      setDeptFormError(parsed.fieldErrors.name || parsed.message);
      showError(parsed.message);
    } finally {
      setDeptSubmitting(false);
    }
  };

  const handleDeleteDepartment = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiClient.delete(`/api/departments/${deleteTarget.id}`);
      showSuccess(`Deleted department "${deleteTarget.name}".`);
      setDeleteTarget(null);
      if (hierarchyFilterDeptId === deleteTarget.id) {
        setHierarchyFilterDeptId('ALL');
      }
      loadDepartmentData(true);
    } catch (err) {
      const parsed = parseApiError(
        err,
        'Unable to delete department. Reassign all employees before deleting.'
      );
      showError(parsed.message);
    } finally {
      setDeleting(false);
    }
  };

  const totalAssignedEmployees = useMemo(
    () => hierarchies.reduce((sum, h) => sum + (h.totalEmployees || 0), 0),
    [hierarchies]
  );

  const headedDepartmentsCount = useMemo(
    () => departments.filter((d) => Boolean(d.managerId)).length,
    [departments]
  );

  const explorerData = useMemo(() => {
    if (hierarchyFilterDeptId === 'ALL') return hierarchies;
    if (singleDeptHierarchy) return [singleDeptHierarchy];
    return hierarchies.filter((h) => h.departmentId === hierarchyFilterDeptId);
  }, [hierarchyFilterDeptId, hierarchies, singleDeptHierarchy]);

  return (
    <Box>
      <PageHeader
        category="ORGANIZATIONAL STRUCTURE"
        title="Department Management"
        subtitle="Manage corporate departments, assign department heads, inspect rosters, and explore team reporting trees."
        action={
          <Stack direction="row" spacing={1.25} alignItems="center">
            <Button
              variant="outlined"
              size="small"
              startIcon={refreshing ? <CircularProgress size={14} /> : <RefreshOutlinedIcon />}
              onClick={() => loadDepartmentData(true)}
              disabled={refreshing}
              sx={{ borderColor: '#D6CFC2', color: '#111315' }}
            >
              Refresh
            </Button>
            {canManageDepartments && (
              <Button
                variant="contained"
                startIcon={<AddBusinessOutlinedIcon />}
                onClick={openCreateDept}
                sx={{
                  backgroundColor: '#111315',
                  color: '#FAF9F6',
                  px: 2.25,
                  '&:hover': { backgroundColor: '#23272C' },
                }}
              >
                Create Department
              </Button>
            )}
          </Stack>
        }
      />

      {/* Executive Summary KPIs */}
      <Grid container spacing={2.5} sx={{ mb: 3 }}>
        <Grid item xs={12} sm={4}>
          <Card
            elevation={0}
            sx={{ p: 2.5, border: '1px solid #EAE6DF', borderRadius: '10px', height: '100%' }}
          >
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Box>
                <Typography variant="caption" sx={{ color: '#6B7280', fontWeight: 600 }}>
                  TOTAL DEPARTMENTS
                </Typography>
                <Typography
                  variant="h4"
                  sx={{ mt: 0.5, fontFamily: '"Playfair Display", Georgia, serif', color: '#111315' }}
                >
                  {departments.length}
                </Typography>
                <Typography variant="caption" sx={{ color: '#6B7280' }}>
                  Active organizational units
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
                  DEPARTMENT HEADS ASSIGNED
                </Typography>
                <Typography
                  variant="h4"
                  sx={{ mt: 0.5, fontFamily: '"Playfair Display", Georgia, serif', color: '#111315' }}
                >
                  {headedDepartmentsCount} / {departments.length}
                </Typography>
                <Typography
                  variant="caption"
                  sx={{
                    color:
                      departments.length - headedDepartmentsCount > 0 ? '#8C6B1C' : '#235A36',
                    fontWeight: 500,
                  }}
                >
                  {departments.length - headedDepartmentsCount === 0
                    ? 'All units have leadership'
                    : `${departments.length - headedDepartmentsCount} pending head assignment`}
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
                <SupervisorAccountOutlinedIcon />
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
                  STAFFED HEADCOUNT
                </Typography>
                <Typography
                  variant="h4"
                  sx={{ mt: 0.5, fontFamily: '"Playfair Display", Georgia, serif', color: '#111315' }}
                >
                  {totalAssignedEmployees}
                </Typography>
                <Typography variant="caption" sx={{ color: '#6B7280' }}>
                  Personnel mapped across units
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
                <GroupsOutlinedIcon />
              </Box>
            </Stack>
          </Card>
        </Grid>
      </Grid>

      {/* Tabs Container */}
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
            onChange={(_e, val: DepartmentTab) => setActiveTab(val)}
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
            <Tab label="Departments Directory" value="DEPARTMENTS" />
            <Tab label="Organization Hierarchy Tree" value="HIERARCHY" />
          </Tabs>
        </Box>

        {activeTab === 'DEPARTMENTS' ? (
          <Box sx={{ p: 2.5 }}>
            <Grid container spacing={2} alignItems="center" sx={{ mb: 2.5 }}>
              <Grid item xs={12} md={5}>
                <TextField
                  fullWidth
                  size="small"
                  placeholder="Search departments or managers..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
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
                          aria-label="Clear department search"
                        >
                          <ClearIcon fontSize="small" />
                        </IconButton>
                      </InputAdornment>
                    ) : undefined,
                  }}
                />
              </Grid>
              <Grid item xs={12} md={7} sx={{ textAlign: { xs: 'left', md: 'right' } }}>
                <Typography variant="caption" sx={{ color: '#6B7280' }}>
                  {canManageDepartments
                    ? 'HR / Admin access active: create, rename, assign managers, or remove empty departments.'
                    : 'Manager view-only mode: contact HR or Admin to modify department structures.'}
                </Typography>
              </Grid>
            </Grid>

            {hierarchyWarning && (
              <Alert severity="warning" sx={{ mb: 2, borderRadius: '8px' }}>
                {hierarchyWarning}
              </Alert>
            )}

            {errorMsg && (
              <Alert
                severity="error"
                sx={{ mb: 2, borderRadius: '8px' }}
                action={
                  <Button color="inherit" size="small" onClick={() => loadDepartmentData()}>
                    Retry
                  </Button>
                }
              >
                {errorMsg}
              </Alert>
            )}

            {loading ? (
              <LoadingSpinner message="Loading departments..." />
            ) : filteredDepartments.length === 0 ? (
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
                  No Departments Found
                </Typography>
                <Typography variant="body2" sx={{ color: '#6B7280', mt: 0.5 }}>
                  {searchQuery
                    ? 'No departments match your current search filter.'
                    : 'Create your organization’s first department to get started.'}
                </Typography>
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
                        Department
                      </TableCell>
                      <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                        Department Head
                      </TableCell>
                      <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                        Headcount
                      </TableCell>
                      <TableCell align="right" sx={{ fontWeight: 600, color: '#4B5563' }}>
                        Actions
                      </TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {filteredDepartments.map((dept) => {
                      const deptHierarchy = hierarchyByDeptId.get(dept.id);
                      const headcount = deptHierarchy?.totalEmployees ?? 0;

                      return (
                        <TableRow
                          key={dept.id}
                          hover
                          sx={{ '&:last-child td': { borderBottom: 0 } }}
                        >
                          <TableCell sx={{ py: 1.75 }}>
                            <Stack direction="row" spacing={1.5} alignItems="center">
                              <Box
                                sx={{
                                  width: 34,
                                  height: 34,
                                  borderRadius: '8px',
                                  backgroundColor: '#FAF9F6',
                                  border: '1px solid #EAE6DF',
                                  display: 'flex',
                                  alignItems: 'center',
                                  justifyContent: 'center',
                                  color: '#8C6E45',
                                }}
                              >
                                <BusinessOutlinedIcon fontSize="small" />
                              </Box>
                              <Box>
                                <Typography variant="body2" sx={{ fontWeight: 600, color: '#181A1D' }}>
                                  {dept.name}
                                </Typography>
                                <Typography variant="caption" sx={{ color: '#6B7280' }}>
                                  Unit ID #{dept.id}
                                </Typography>
                              </Box>
                            </Stack>
                          </TableCell>

                          <TableCell>
                            {dept.managerName ? (
                              <Stack direction="row" spacing={1} alignItems="center">
                                <Avatar
                                  sx={{
                                    width: 26,
                                    height: 26,
                                    fontSize: '0.7rem',
                                    backgroundColor: '#111315',
                                    color: '#FAF9F6',
                                  }}
                                >
                                  {dept.managerName
                                    .split(' ')
                                    .map((p) => p.charAt(0))
                                    .join('')
                                    .slice(0, 2)
                                    .toUpperCase()}
                                </Avatar>
                                <Typography variant="body2" sx={{ fontWeight: 500, color: '#181A1D' }}>
                                  {dept.managerName}
                                </Typography>
                              </Stack>
                            ) : (
                              <Chip
                                size="small"
                                label="Unassigned"
                                sx={{
                                  height: 22,
                                  fontSize: '0.72rem',
                                  backgroundColor: '#FDF8EB',
                                  color: '#8C6B1C',
                                  border: '1px solid #F4E3B8',
                                }}
                              />
                            )}
                          </TableCell>

                          <TableCell>
                            <Chip
                              size="small"
                              label={`${headcount} ${headcount === 1 ? 'Employee' : 'Employees'}`}
                              onClick={() => openRosterDrawer(dept)}
                              sx={{
                                backgroundColor: '#FAF9F6',
                                border: '1px solid #EAE6DF',
                                fontWeight: 600,
                                fontSize: '0.74rem',
                                cursor: 'pointer',
                                '&:hover': { borderColor: '#B8976C' },
                              }}
                            />
                          </TableCell>

                          <TableCell align="right">
                            <Stack direction="row" spacing={0.5} justifyContent="flex-end">
                              <Tooltip title="Inspect Department Roster">
                                <Button
                                  size="small"
                                  variant="outlined"
                                  startIcon={<GroupsOutlinedIcon />}
                                  onClick={() => openRosterDrawer(dept)}
                                  sx={{
                                    borderColor: '#EAE6DF',
                                    color: '#111315',
                                    fontSize: '0.75rem',
                                  }}
                                >
                                  Roster
                                </Button>
                              </Tooltip>

                              <Tooltip title="View Department Tree">
                                <IconButton
                                  size="small"
                                  aria-label={`View reporting tree for ${dept.name}`}
                                  onClick={() => {
                                    setHierarchyFilterDeptId(dept.id);
                                    setActiveTab('HIERARCHY');
                                  }}
                                >
                                  <AccountTreeOutlinedIcon fontSize="small" />
                                </IconButton>
                              </Tooltip>

                              {canManageDepartments && (
                                <>
                                  <Tooltip title="Assign Department Head">
                                    <IconButton
                                      size="small"
                                      aria-label={`Assign department head for ${dept.name}`}
                                      onClick={() =>
                                        setAssignTarget({ type: 'department', department: dept })
                                      }
                                    >
                                      <SupervisorAccountOutlinedIcon fontSize="small" />
                                    </IconButton>
                                  </Tooltip>

                                  <Tooltip title="Edit Department">
                                    <IconButton
                                      size="small"
                                      aria-label={`Edit department ${dept.name}`}
                                      onClick={() => openEditDept(dept)}
                                    >
                                      <EditOutlinedIcon fontSize="small" />
                                    </IconButton>
                                  </Tooltip>

                                  <Tooltip title="Delete Department">
                                    <IconButton
                                      size="small"
                                      color="error"
                                      aria-label={`Delete department ${dept.name}`}
                                      onClick={() => setDeleteTarget(dept)}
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
            )}
          </Box>
        ) : (
          /* Tab 2: Organization Hierarchy Explorer */
          <Box sx={{ p: 3, backgroundColor: '#FAF9F6' }}>
            <Box
              sx={{
                p: 2.25,
                mb: 2.5,
                backgroundColor: '#FFFFFF',
                border: '1px solid #EAE6DF',
                borderRadius: '10px',
              }}
            >
              <Grid container spacing={2} alignItems="center">
                <Grid item xs={12} md={5}>
                  <TextField
                    select
                    fullWidth
                    size="small"
                    label="Filter Department Hierarchy"
                    value={String(hierarchyFilterDeptId)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setHierarchyFilterDeptId(val === 'ALL' ? 'ALL' : Number(val));
                    }}
                  >
                    <MenuItem value="ALL">All Departments (Organization Overview)</MenuItem>
                    {departments.map((d) => (
                      <MenuItem key={d.id} value={String(d.id)}>
                        {d.name}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>
                <Grid item xs={12} md={7}>
                  <Typography variant="body2" sx={{ color: '#4B5563' }}>
                    Expand reporting branches or click any team lead or member to inspect profile
                    details and personal reporting chains.
                  </Typography>
                </Grid>
              </Grid>
            </Box>

            <OrganizationHierarchyExplorer
              hierarchies={explorerData}
              loading={loading || singleHierarchyLoading}
              canManageDepartments={canManageDepartments}
              selectedDepartmentId={hierarchyFilterDeptId}
              onAssignDepartmentManager={(deptId) => {
                const match = departments.find((d) => d.id === deptId);
                if (match) setAssignTarget({ type: 'department', department: match });
              }}
              onSelectEmployeeById={(empId) => {
                const match =
                  candidateManagers.find((e) => e.id === empId) ||
                  hierarchies
                    .flatMap((h) => h.employees || [])
                    .find((e) => e.id === empId);
                if (match) setDetailEmployee(match);
              }}
            />
          </Box>
        )}
      </Card>

      {/* Create / Edit Department Modal */}
      <Dialog
        open={deptFormOpen}
        onClose={() => !deptSubmitting && setDeptFormOpen(false)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="department-form-dialog-title"
        PaperProps={{ sx: { borderRadius: '12px', border: '1px solid #EAE6DF' } }}
      >
        <DialogTitle
          component="div"
          id="department-form-dialog-header"
          sx={{
            backgroundColor: '#111315',
            color: '#FAF9F6',
            fontFamily: '"Playfair Display", Georgia, serif',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <span id="department-form-dialog-title">
            {editingDept ? 'Edit Department' : 'Create Department'}
          </span>
          <IconButton
            size="small"
            onClick={() => setDeptFormOpen(false)}
            disabled={deptSubmitting}
            aria-label="Close department dialog"
            sx={{ color: '#9CA3AF' }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <form onSubmit={handleSaveDepartment} noValidate>
          <DialogContent sx={{ p: 3 }}>
            <TextField
              autoFocus
              fullWidth
              required
              size="small"
              label="Department Name"
              placeholder="e.g. Engineering, People Operations"
              value={deptNameInput}
              onChange={(e) => {
                setDeptNameInput(e.target.value);
                if (deptFormError) setDeptFormError(null);
              }}
              error={Boolean(deptFormError)}
              helperText={deptFormError || 'Unique name identifying this corporate unit (max 100 chars)'}
            />
          </DialogContent>
          <DialogActions sx={{ px: 3, pb: 2.5 }}>
            <Button
              onClick={() => setDeptFormOpen(false)}
              disabled={deptSubmitting}
              color="inherit"
            >
              Cancel
            </Button>
            <Button
              type="submit"
              variant="contained"
              disabled={deptSubmitting}
              sx={{
                backgroundColor: '#111315',
                color: '#FAF9F6',
                '&:hover': { backgroundColor: '#23272C' },
              }}
            >
              {deptSubmitting ? 'Saving...' : editingDept ? 'Save Name' : 'Create Department'}
            </Button>
          </DialogActions>
        </form>
      </Dialog>

      {/* Department Roster Slide-Over Drawer */}
      <Drawer
        anchor="right"
        open={Boolean(rosterDept)}
        onClose={() => setRosterDept(null)}
        PaperProps={{
          sx: {
            width: { xs: '100%', sm: 460 },
            backgroundColor: '#FAF9F6',
            borderLeft: '1px solid #EAE6DF',
          },
        }}
      >
        {rosterDept && (
          <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
            <Box
              sx={{
                p: 2.5,
                backgroundColor: '#111315',
                color: '#FAF9F6',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
              }}
            >
              <Box>
                <Typography
                  variant="h6"
                  sx={{ color: '#FAF9F6', fontFamily: '"Playfair Display", Georgia, serif' }}
                >
                  {rosterDept.name} Roster
                </Typography>
                <Typography variant="caption" sx={{ color: '#C8A882' }}>
                  {rosterDept.managerName
                    ? `Department Head: ${rosterDept.managerName}`
                    : 'No Department Head Assigned'}
                </Typography>
              </Box>
              <IconButton
                size="small"
                onClick={() => setRosterDept(null)}
                aria-label="Close department roster"
                sx={{ color: '#9CA3AF' }}
              >
                <CloseIcon fontSize="small" />
              </IconButton>
            </Box>

            <Box sx={{ p: 2.5, overflowY: 'auto', flex: 1 }}>
              {rosterLoading ? (
                <Box sx={{ py: 6, textAlign: 'center' }}>
                  <CircularProgress size={28} sx={{ color: '#B8976C' }} />
                </Box>
              ) : rosterError ? (
                <Alert severity="error">{rosterError}</Alert>
              ) : rosterEmployees.length === 0 ? (
                <Alert severity="info" sx={{ backgroundColor: '#FFFFFF', border: '1px solid #EAE6DF' }}>
                  No employees are currently assigned to {rosterDept.name}.
                </Alert>
              ) : (
                <Stack spacing={1.25}>
                  {rosterEmployees.map((emp) => (
                    <Card
                      key={emp.id}
                      elevation={0}
                      onClick={() => setDetailEmployee(emp)}
                      sx={{
                        p: 1.75,
                        border: '1px solid #EAE6DF',
                        borderRadius: '10px',
                        cursor: 'pointer',
                        '&:hover': { borderColor: '#B8976C' },
                      }}
                    >
                      <Stack direction="row" justifyContent="space-between" alignItems="center">
                        <Stack direction="row" spacing={1.25} alignItems="center">
                          <Avatar
                            sx={{
                              width: 34,
                              height: 34,
                              fontSize: '0.8rem',
                              backgroundColor: '#111315',
                              color: '#FAF9F6',
                            }}
                          >
                            {getEmployeeInitials(emp)}
                          </Avatar>
                          <Box>
                            <Typography variant="body2" sx={{ fontWeight: 600 }}>
                              {formatEmployeeName(emp)}
                            </Typography>
                            <Typography variant="caption" sx={{ color: '#6B7280' }}>
                              {emp.employeeCode} · {emp.email}
                            </Typography>
                          </Box>
                        </Stack>
                        <Chip
                          size="small"
                          label={emp.status}
                          sx={{
                            height: 20,
                            fontSize: '0.68rem',
                            fontWeight: 600,
                            backgroundColor: emp.status === 'ACTIVE' ? '#EBF5EE' : '#F3F4F6',
                            color: emp.status === 'ACTIVE' ? '#235A36' : '#4B5563',
                          }}
                        />
                      </Stack>
                    </Card>
                  ))}
                </Stack>
              )}
            </Box>
          </Box>
        )}
      </Drawer>

      {/* Manager Assignment Dialog (Employee or Department Head) */}
      <ManagerAssignDialog
        target={assignTarget}
        candidateManagers={candidateManagers}
        onClose={() => setAssignTarget(null)}
        onAssigned={() => loadDepartmentData(true)}
      />

      {/* Employee Detail Modal */}
      <EmployeeDetailModal
        employee={detailEmployee}
        departments={departments}
        onClose={() => setDetailEmployee(null)}
        onEdit={(emp) => {
          setEditEmployee(emp);
          setEmpFormOpen(true);
        }}
        onAssignManager={(emp) => setAssignTarget({ type: 'employee', employee: emp })}
        onViewHierarchy={(emp) => setEmpHierarchyModalTarget(emp)}
        onDeleteRequest={(emp) => setDeleteEmployeeTarget(emp)}
        onEmployeeUpdated={() => {
          loadDepartmentData(true);
          if (rosterDept) openRosterDrawer(rosterDept);
        }}
      />

      {/* Quick Edit Employee Modal if triggered from Department Roster */}
      {canManageEmployees && (
        <EmployeeFormDialog
          open={empFormOpen}
          employee={editEmployee}
          departments={departments}
          candidateManagers={candidateManagers}
          onClose={() => {
            setEmpFormOpen(false);
            setEditEmployee(null);
          }}
          onSaved={() => {
            loadDepartmentData(true);
            if (rosterDept) openRosterDrawer(rosterDept);
          }}
        />
      )}

      {/* Focused Employee Reporting Chain Modal */}
      <Dialog
        open={Boolean(empHierarchyModalTarget)}
        onClose={() => setEmpHierarchyModalTarget(null)}
        maxWidth="md"
        fullWidth
        aria-labelledby="emp-hierarchy-modal-title"
        PaperProps={{ sx: { borderRadius: '12px', border: '1px solid #EAE6DF' } }}
      >
        <DialogTitle
          component="div"
          id="emp-hierarchy-modal-header"
          sx={{
            backgroundColor: '#111315',
            color: '#FAF9F6',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
          }}
        >
          <span
            id="emp-hierarchy-modal-title"
            style={{ fontFamily: '"Playfair Display", Georgia, serif' }}
          >
            Employee Reporting Structure
          </span>
          <IconButton
            size="small"
            onClick={() => setEmpHierarchyModalTarget(null)}
            aria-label="Close reporting structure dialog"
            sx={{ color: '#9CA3AF' }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent sx={{ p: 3, backgroundColor: '#FAF9F6' }}>
          {empHierarchyModalTarget && (
            <EmployeeHierarchyPanel
              initialTarget={empHierarchyModalTarget.id}
              onInspectProfile={(emp) => {
                setEmpHierarchyModalTarget(null);
                setDetailEmployee(emp);
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      {/* Delete Employee Confirmation (triggered from Employee Detail Modal) */}
      <DeleteEmployeeDialog
        employee={deleteEmployeeTarget}
        onClose={() => setDeleteEmployeeTarget(null)}
        onDeleted={() => {
          loadDepartmentData(true);
          if (rosterDept) openRosterDrawer(rosterDept);
        }}
      />

      {/* Delete Department Confirmation */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="delete-department-dialog-title"
      >
        <DialogTitle
          id="delete-department-dialog-title"
          sx={{ fontFamily: '"Playfair Display", Georgia, serif' }}
        >
          Delete Department?
        </DialogTitle>
        <DialogContent>
          {deleteTarget && (hierarchyByDeptId.get(deleteTarget.id)?.totalEmployees ?? 0) > 0 ? (
            <Alert
              severity="warning"
              icon={<WarningAmberOutlinedIcon />}
              sx={{ mb: 1.5, borderRadius: '8px' }}
            >
              <strong>{deleteTarget.name}</strong> currently has{' '}
              {hierarchyByDeptId.get(deleteTarget.id)?.totalEmployees} assigned employee(s). You must
              transfer employees to another department before deletion will succeed.
            </Alert>
          ) : null}
          <DialogContentText variant="body2">
            Are you sure you want to permanently remove department{' '}
            <strong>{deleteTarget?.name}</strong>? This action cannot be undone.
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDeleteTarget(null)} disabled={deleting} color="inherit">
            Cancel
          </Button>
          <Button
            onClick={handleDeleteDepartment}
            color="error"
            variant="contained"
            disabled={deleting}
          >
            {deleting ? 'Deleting...' : 'Delete Department'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default DepartmentManagement;
