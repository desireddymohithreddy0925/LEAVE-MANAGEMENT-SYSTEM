import React, { useEffect, useState } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogContentText,
  DialogActions,
  Box,
  Typography,
  Avatar,
  Stack,
  Chip,
  Button,
  IconButton,
  Grid,
  MenuItem,
  TextField,
  Alert,
  CircularProgress,
  Divider,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import EmailOutlinedIcon from '@mui/icons-material/EmailOutlined';
import PhoneOutlinedIcon from '@mui/icons-material/PhoneOutlined';
import BadgeOutlinedIcon from '@mui/icons-material/BadgeOutlined';
import BusinessOutlinedIcon from '@mui/icons-material/BusinessOutlined';
import SupervisorAccountOutlinedIcon from '@mui/icons-material/SupervisorAccountOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import EventNoteOutlinedIcon from '@mui/icons-material/EventNoteOutlined';
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined';
import SwapHorizOutlinedIcon from '@mui/icons-material/SwapHorizOutlined';
import ToggleOnOutlinedIcon from '@mui/icons-material/ToggleOnOutlined';
import apiClient from '../../api/client';
import { Department, Employee, Page, RoleType, UserAccount } from '../../types';
import {
  canManagerViewEmployeeRecord,
  canViewEmployeeSensitiveFields,
  formatEmployeeName,
  formatSalary,
  getEmployeeInitials,
  maskPhoneForDisplay,
  parseApiError,
} from '../../utils/organizationUtils';
import { useAuth } from '../../context/AuthContext';
import { useNotification } from '../../context/NotificationContext';

interface EmployeeDetailModalProps {
  employee: Employee | null;
  departments: Department[];
  onClose: () => void;
  onEdit: (employee: Employee) => void;
  onAssignManager: (employee: Employee) => void;
  onViewHierarchy?: (employee: Employee) => void;
  onViewLeaves?: (employee: Employee) => void;
  onDeleteRequest: (employee: Employee) => void;
  onEmployeeUpdated: () => void;
}

const AVAILABLE_ROLES: { value: RoleType; label: string }[] = [
  { value: 'EMPLOYEE', label: 'EMPLOYEE — Standard Self-Service' },
  { value: 'MANAGER', label: 'MANAGER — Team Oversight & Level-1 Approval' },
  { value: 'HR', label: 'HR — People Operations & Dual Approval' },
  { value: 'ADMIN', label: 'ADMIN — Full System & Role Administration' },
  { value: 'SECURITY_OFFICER', label: 'SECURITY_OFFICER — Security Audit & Incident Triage' },
];

export const EmployeeDetailModal: React.FC<EmployeeDetailModalProps> = ({
  employee,
  departments,
  onClose,
  onEdit,
  onAssignManager,
  onViewHierarchy,
  onViewLeaves,
  onDeleteRequest,
  onEmployeeUpdated,
}) => {
  const { employee: currentEmployee, user: currentUser, isAdmin, isHR, isManager } = useAuth();
  const { showSuccess, showError } = useNotification();

  const canManageEmployees = isAdmin || isHR;
  const canManageRoles = isAdmin;
  const canInspectPrivateRecord = employee
    ? canManagerViewEmployeeRecord(employee, {
        isAdmin,
        isHR,
        isManager,
        currentEmployeeId: currentEmployee?.id,
      })
    : false;

  const [detail, setDetail] = useState<Employee | null>(employee);
  const [loadingFresh, setLoadingFresh] = useState(false);
  const [transferDeptId, setTransferDeptId] = useState<string>('');
  const [selectedRole, setSelectedRole] = useState<RoleType>('EMPLOYEE');
  const [currentAccountRoles, setCurrentAccountRoles] = useState<RoleType[]>([]);
  const [roleConfirmOpen, setRoleConfirmOpen] = useState(false);
  const [statusConfirmOpen, setStatusConfirmOpen] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);

  useEffect(() => {
    if (!employee) {
      setDetail(null);
      return;
    }

    setDetail(employee);
    setTransferDeptId(employee.department?.id ? String(employee.department.id) : '');
    setCurrentAccountRoles([]);
    setSelectedRole('EMPLOYEE');
    setActionError(null);
    setRoleConfirmOpen(false);
    setStatusConfirmOpen(false);

    if (!canInspectPrivateRecord) {
      setLoadingFresh(false);
      return;
    }

    let cancelled = false;
    setLoadingFresh(true);
    apiClient
      .get<Employee>(`/api/employees/${employee.id}`)
      .then((res) => {
        if (!cancelled) {
          setDetail(res.data);
          setTransferDeptId(res.data.department?.id ? String(res.data.department.id) : '');
        }
      })
      .catch(() => {
        // Keep passed employee record if refresh call fails
      })
      .finally(() => {
        if (!cancelled) setLoadingFresh(false);
      });

    if (canManageRoles && employee.email) {
      const targetEmail = employee.email.toLowerCase();
      const loadLinkedRoles = async () => {
        const first = await apiClient.get<Page<UserAccount>>('/api/users', {
          params: { page: 0, size: 200 },
        });
        let matched = (first.data?.content || []).find(
          (u) => u.email?.toLowerCase() === targetEmail
        );
        const totalPages = first.data?.totalPages ?? 1;
        for (let p = 1; !matched && p < totalPages; p += 1) {
          const nextPage = await apiClient.get<Page<UserAccount>>('/api/users', {
            params: { page: p, size: 200 },
          });
          matched = (nextPage.data?.content || []).find(
            (u) => u.email?.toLowerCase() === targetEmail
          );
        }
        if (!cancelled && matched?.roles?.length) {
          const roleNames = matched.roles.map((r) => r.name as RoleType);
          setCurrentAccountRoles(roleNames);
          const priority: RoleType[] = ['ADMIN', 'SECURITY_OFFICER', 'HR', 'MANAGER', 'EMPLOYEE'];
          const primary =
            priority.find((r) => roleNames.includes(r)) || roleNames[0] || 'EMPLOYEE';
          setSelectedRole(primary);
        }
      };
      loadLinkedRoles().catch(() => {
        // Non-blocking fallback when /api/users cannot resolve linked roles
      });
    }

    return () => {
      cancelled = true;
    };
  }, [employee, canInspectPrivateRecord, canManageRoles]);

  if (!detail) return null;

  const isActive = detail.status === 'ACTIVE';
  const currentDeptId = detail.department?.id ? String(detail.department.id) : '';
  const hasDeptChanged = Boolean(transferDeptId && transferDeptId !== currentDeptId);
  const nextStatus: 'ACTIVE' | 'INACTIVE' = isActive ? 'INACTIVE' : 'ACTIVE';
  const isSelfAccount = Boolean(
    (currentEmployee?.id && detail.id === currentEmployee.id) ||
      (currentUser?.email && detail.email && currentUser.email.toLowerCase() === detail.email.toLowerCase())
  );

  const handleTransferDepartment = async () => {
    if (!hasDeptChanged) return;
    setActionBusy(true);
    setActionError(null);
    try {
      const res = await apiClient.put<Employee>(
        `/api/employees/${detail.id}/department`,
        null,
        { params: { departmentId: Number(transferDeptId) } }
      );
      setDetail(res.data);
      showSuccess(
        `Transferred ${formatEmployeeName(res.data)} to ${res.data.department?.name || 'new department'}.`
      );
      onEmployeeUpdated();
    } catch (err) {
      const parsed = parseApiError(err, 'Failed to transfer department.');
      setActionError(parsed.message);
      showError(parsed.message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleToggleStatus = async () => {
    setActionBusy(true);
    setActionError(null);
    try {
      const res = await apiClient.patch<Employee>(
        `/api/employees/${detail.id}/status`,
        null,
        { params: { status: nextStatus } }
      );
      setDetail(res.data);
      setStatusConfirmOpen(false);
      showSuccess(
        `${formatEmployeeName(res.data)} is now marked ${res.data.status}.`
      );
      onEmployeeUpdated();
    } catch (err) {
      const parsed = parseApiError(err, 'Failed to update employment status.');
      setActionError(parsed.message);
      showError(parsed.message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleRoleAssign = async () => {
    setActionBusy(true);
    setActionError(null);
    try {
      const res = await apiClient.patch<Employee>(
        `/api/employees/${detail.id}/role`,
        null,
        { params: { roleName: selectedRole } }
      );
      setDetail(res.data);
      setCurrentAccountRoles([selectedRole]);
      setRoleConfirmOpen(false);
      showSuccess(
        `Assigned role ${selectedRole} to ${formatEmployeeName(res.data)}.`
      );
      onEmployeeUpdated();
    } catch (err) {
      const parsed = parseApiError(err, 'Failed to update user role.');
      setActionError(parsed.message);
      showError(parsed.message);
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <Dialog
      open={Boolean(employee)}
      onClose={() => !actionBusy && onClose()}
      maxWidth="md"
      fullWidth
      aria-labelledby="employee-detail-dialog-title"
      PaperProps={{
        sx: {
          borderRadius: '12px',
          border: '1px solid #EAE6DF',
          boxShadow: '0 24px 48px rgba(17, 19, 21, 0.16)',
        },
      }}
    >
      {/* Top Executive Header */}
      <DialogTitle
        component="div"
        id="employee-detail-dialog-header"
        sx={{
          backgroundColor: '#111315',
          color: '#FAF9F6',
          p: 3,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'space-between',
          gap: 2,
        }}
      >
        <Stack direction="row" spacing={2} alignItems="center">
          <Avatar
            sx={{
              width: 54,
              height: 54,
              fontSize: '1.15rem',
              fontWeight: 700,
              backgroundColor: '#B8976C',
              color: '#111315',
            }}
          >
            {getEmployeeInitials(detail)}
          </Avatar>
          <Box>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap" useFlexGap>
              <Typography
                id="employee-detail-dialog-title"
                component="h2"
                variant="h5"
                sx={{
                  color: '#FAF9F6',
                  fontFamily: '"Playfair Display", Georgia, serif',
                  fontSize: '1.35rem',
                }}
              >
                {formatEmployeeName(detail)}
              </Typography>
              <Chip
                size="small"
                label={detail.status}
                sx={{
                  height: 22,
                  fontSize: '0.7rem',
                  fontWeight: 700,
                  backgroundColor: isActive ? '#EBF5EE' : '#374151',
                  color: isActive ? '#235A36' : '#E5E7EB',
                }}
              />
              {loadingFresh && <CircularProgress size={14} sx={{ color: '#C8A882' }} />}
            </Stack>
            <Stack direction="row" spacing={1.5} alignItems="center" sx={{ mt: 0.75 }} flexWrap="wrap">
              <Typography variant="caption" sx={{ color: '#C8A882', fontWeight: 600 }}>
                {detail.employeeCode}
              </Typography>
              <Typography variant="caption" sx={{ color: '#9CA3AF' }}>
                {detail.department?.name || 'No Department Assigned'}
              </Typography>
            </Stack>
          </Box>
        </Stack>

        <IconButton
          size="small"
          onClick={onClose}
          disabled={actionBusy}
          aria-label="Close employee details"
          sx={{ color: '#9CA3AF', '&:hover': { color: '#FAF9F6' } }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ p: 3, backgroundColor: '#FAF9F6' }}>
        <Stack spacing={2.5}>
          {actionError && (
            <Alert severity="error" sx={{ borderRadius: '8px' }}>
              {actionError}
            </Alert>
          )}

          {/* Profile Quick Facts */}
          <Box
            sx={{
              p: 2.5,
              borderRadius: '10px',
              backgroundColor: '#FFFFFF',
              border: '1px solid #EAE6DF',
            }}
          >
            <Typography
              variant="overline"
              sx={{ color: '#8C6E45', fontWeight: 700, letterSpacing: '0.1em', mb: 1.5, display: 'block' }}
            >
              Profile & Compensation Summary
            </Typography>
            <Grid container spacing={2}>
              <Grid item xs={12} sm={6}>
                <Stack direction="row" spacing={1.25} alignItems="center">
                  <EmailOutlinedIcon sx={{ fontSize: 18, color: '#8C6E45' }} />
                  <Box>
                    <Typography variant="caption" sx={{ color: '#6B7280', display: 'block' }}>
                      Work Email
                    </Typography>
                    <Typography variant="body2" sx={{ fontWeight: 500, color: '#181A1D' }}>
                      {detail.email}
                    </Typography>
                  </Box>
                </Stack>
              </Grid>

              <Grid item xs={12} sm={6}>
                <Stack direction="row" spacing={1.25} alignItems="center">
                  <PhoneOutlinedIcon sx={{ fontSize: 18, color: '#8C6E45' }} />
                  <Box>
                    <Typography variant="caption" sx={{ color: '#6B7280', display: 'block' }}>
                      Phone Number
                    </Typography>
                    <Typography variant="body2" sx={{ fontWeight: 500, color: '#181A1D' }}>
                      {canViewEmployeeSensitiveFields(detail, {
                        isAdmin,
                        isHR,
                        isManager,
                        currentEmployeeId: currentEmployee?.id,
                      })
                        ? detail.phone || 'Not provided'
                        : detail.phone
                        ? maskPhoneForDisplay(detail.phone)
                        : 'Protected'}
                    </Typography>
                  </Box>
                </Stack>
              </Grid>

              <Grid item xs={12} sm={6}>
                <Stack direction="row" spacing={1.25} alignItems="center">
                  <BadgeOutlinedIcon sx={{ fontSize: 18, color: '#8C6E45' }} />
                  <Box>
                    <Typography variant="caption" sx={{ color: '#6B7280', display: 'block' }}>
                      Annual Compensation
                    </Typography>
                    {canViewEmployeeSensitiveFields(detail, {
                      isAdmin,
                      isHR,
                      isManager,
                      currentEmployeeId: currentEmployee?.id,
                    }) &&
                    detail.salary !== null &&
                    detail.salary !== undefined ? (
                      <Typography variant="body2" sx={{ fontWeight: 600, color: '#181A1D' }}>
                        {formatSalary(detail.salary)}
                      </Typography>
                    ) : (
                      <Chip
                        size="small"
                        icon={<LockOutlinedIcon sx={{ fontSize: '13px !important' }} />}
                        label="Protected (Admin / HR Only)"
                        sx={{
                          mt: 0.25,
                          height: 22,
                          fontSize: '0.7rem',
                          backgroundColor: '#F3F4F6',
                          color: '#4B5563',
                        }}
                      />
                    )}
                  </Box>
                </Stack>
              </Grid>

              <Grid item xs={12} sm={6}>
                <Stack direction="row" spacing={1.25} alignItems="center">
                  <SupervisorAccountOutlinedIcon sx={{ fontSize: 18, color: '#8C6E45' }} />
                  <Box>
                    <Typography variant="caption" sx={{ color: '#6B7280', display: 'block' }}>
                      Reporting Manager
                    </Typography>
                    <Stack direction="row" spacing={1} alignItems="center">
                      <Typography variant="body2" sx={{ fontWeight: 500, color: '#181A1D' }}>
                        {detail.managerName || 'Unassigned'}
                      </Typography>
                      {canManageEmployees && (
                        <Button
                          size="small"
                          onClick={() => onAssignManager(detail)}
                          sx={{
                            minWidth: 0,
                            px: 1,
                            py: 0.2,
                            fontSize: '0.72rem',
                            color: '#8C6E45',
                          }}
                        >
                          Change
                        </Button>
                      )}
                    </Stack>
                  </Box>
                </Stack>
              </Grid>
            </Grid>
          </Box>

          {/* Department Transfer & Status Control (HR / Admin) */}
          <Box
            sx={{
              p: 2.5,
              borderRadius: '10px',
              backgroundColor: '#FFFFFF',
              border: '1px solid #EAE6DF',
            }}
          >
            <Typography
              variant="overline"
              sx={{ color: '#8C6E45', fontWeight: 700, letterSpacing: '0.1em', mb: 1.5, display: 'block' }}
            >
              Organizational Governance & Permissions
            </Typography>

            <Grid container spacing={2.5}>
              {/* Department Transfer */}
              <Grid item xs={12} md={6}>
                <Stack spacing={1.25}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <BusinessOutlinedIcon sx={{ fontSize: 17, color: '#6B7280' }} />
                    <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                      Department Assignment
                    </Typography>
                  </Stack>
                  {canManageEmployees ? (
                    <Stack direction="row" spacing={1}>
                      <TextField
                        select
                        fullWidth
                        size="small"
                        value={transferDeptId}
                        onChange={(e) => setTransferDeptId(e.target.value)}
                        disabled={actionBusy}
                      >
                        {departments.map((d) => (
                          <MenuItem key={d.id} value={String(d.id)}>
                            {d.name}
                          </MenuItem>
                        ))}
                      </TextField>
                      <Button
                        variant="outlined"
                        size="small"
                        disabled={!hasDeptChanged || actionBusy}
                        startIcon={<SwapHorizOutlinedIcon />}
                        onClick={handleTransferDepartment}
                        sx={{
                          whiteSpace: 'nowrap',
                          borderColor: '#D6CFC2',
                          color: '#111315',
                        }}
                      >
                        Transfer
                      </Button>
                    </Stack>
                  ) : (
                    <Typography variant="body2" sx={{ color: '#4B5563' }}>
                      {detail.department?.name || 'No department assigned'} (View Only)
                    </Typography>
                  )}
                </Stack>
              </Grid>

              {/* Employment Status */}
              <Grid item xs={12} md={6}>
                <Stack spacing={1.25}>
                  <Stack direction="row" spacing={1} alignItems="center">
                    <ToggleOnOutlinedIcon sx={{ fontSize: 18, color: '#6B7280' }} />
                    <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                      Employment Lifecycle
                    </Typography>
                  </Stack>
                  {canManageEmployees ? (
                    !statusConfirmOpen ? (
                      <Stack direction="row" spacing={1.5} alignItems="center">
                        <Button
                          size="small"
                          variant="outlined"
                          color={isActive ? 'warning' : 'success'}
                          disabled={actionBusy}
                          onClick={() => setStatusConfirmOpen(true)}
                        >
                          {isActive ? 'Deactivate Employee' : 'Activate Employee'}
                        </Button>
                        <Typography variant="caption" sx={{ color: '#6B7280' }}>
                          {isActive
                            ? 'Suspends login & manager eligibility'
                            : 'Restores active portal access'}
                        </Typography>
                      </Stack>
                    ) : (
                      <Alert
                        severity="warning"
                        sx={{ py: 0.5, borderRadius: '8px' }}
                        action={
                          <Stack direction="row" spacing={0.5}>
                            <Button
                              size="small"
                              color="inherit"
                              onClick={() => setStatusConfirmOpen(false)}
                              disabled={actionBusy}
                            >
                              Cancel
                            </Button>
                            <Button
                              size="small"
                              variant="contained"
                              color="warning"
                              onClick={handleToggleStatus}
                              disabled={actionBusy}
                            >
                              Confirm {nextStatus}
                            </Button>
                          </Stack>
                        }
                      >
                        Mark as {nextStatus}?
                      </Alert>
                    )
                  ) : (
                    <Typography variant="body2" sx={{ color: '#4B5563' }}>
                      Current Status: <strong>{detail.status}</strong> (HR/Admin required to modify)
                    </Typography>
                  )}
                </Stack>
              </Grid>
            </Grid>

            <Divider sx={{ my: 2.25, borderColor: '#EAE6DF' }} />

            {/* System Role Assignment (Strictly Admin ROLE_PERMISSION_MANAGE) */}
            <Stack spacing={1.25}>
              <Stack direction="row" spacing={1} alignItems="center" justifyContent="space-between">
                <Stack direction="row" spacing={1} alignItems="center">
                  <AdminPanelSettingsOutlinedIcon sx={{ fontSize: 18, color: '#8C6E45' }} />
                  <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                    System Security Role
                  </Typography>
                </Stack>
                <Chip
                  size="small"
                  label={canManageRoles ? 'ADMIN Authority Active' : 'ADMIN Authority Required'}
                  sx={{
                    height: 21,
                    fontSize: '0.68rem',
                    fontWeight: 600,
                    backgroundColor: canManageRoles ? '#EBF5EE' : '#F3F4F6',
                    color: canManageRoles ? '#235A36' : '#6B7280',
                  }}
                />
              </Stack>

              {canManageRoles ? (
                <>
                  {currentAccountRoles.length > 0 && (
                    <Stack direction="row" spacing={0.75} alignItems="center" flexWrap="wrap" useFlexGap>
                      <Typography variant="caption" sx={{ color: '#6B7280', fontWeight: 500 }}>
                        Current Role(s):
                      </Typography>
                      {currentAccountRoles.map((rName) => (
                        <Chip
                          key={rName}
                          size="small"
                          label={rName}
                          sx={{
                            height: 20,
                            fontSize: '0.68rem',
                            fontWeight: 700,
                            backgroundColor: rName === 'ADMIN' ? '#111315' : '#FAF9F6',
                            color: rName === 'ADMIN' ? '#FAF9F6' : '#181A1D',
                            border: '1px solid #EAE6DF',
                          }}
                        />
                      ))}
                    </Stack>
                  )}

                  {isSelfAccount && (
                    <Alert severity="info" sx={{ py: 0.25, borderRadius: '8px' }}>
                      Self-protection active: You cannot overwrite your own active Administrator role.
                    </Alert>
                  )}

                  <Stack direction={{ xs: 'column', sm: 'row' }} spacing={1.25}>
                    <TextField
                      select
                      fullWidth
                      size="small"
                      label="Assign System Role"
                      value={selectedRole}
                      onChange={(e) => {
                        setSelectedRole(e.target.value as RoleType);
                        setRoleConfirmOpen(false);
                      }}
                      disabled={actionBusy || isSelfAccount}
                    >
                      {AVAILABLE_ROLES.map((r) => (
                        <MenuItem key={r.value} value={r.value}>
                          {r.label}
                        </MenuItem>
                      ))}
                    </TextField>
                    <Button
                      variant="contained"
                      disabled={actionBusy || isSelfAccount}
                      onClick={() => setRoleConfirmOpen(true)}
                      sx={{
                        backgroundColor: '#111315',
                        color: '#FAF9F6',
                        whiteSpace: 'nowrap',
                        '&:hover': { backgroundColor: '#23272C' },
                      }}
                    >
                      Update Role
                    </Button>
                  </Stack>

                  {roleConfirmOpen && (
                    <Alert
                      severity="warning"
                      sx={{ borderRadius: '8px' }}
                      action={
                        <Stack direction="row" spacing={0.75}>
                          <Button
                            size="small"
                            color="inherit"
                            onClick={() => setRoleConfirmOpen(false)}
                            disabled={actionBusy}
                          >
                            Cancel
                          </Button>
                          <Button
                            size="small"
                            variant="contained"
                            color="primary"
                            onClick={handleRoleAssign}
                            disabled={actionBusy}
                          >
                            Confirm Role Change
                          </Button>
                        </Stack>
                      }
                    >
                      Reassign portal privileges for {formatEmployeeName(detail)} to{' '}
                      <strong>{selectedRole}</strong>? This replaces existing user roles immediately.
                    </Alert>
                  )}
                </>
              ) : (
                <Typography variant="caption" sx={{ color: '#6B7280' }}>
                  Role changes (`ROLE_PERMISSION_MANAGE`) are restricted to System Administrators.
                  {isHR ? ' HR accounts may create/edit profiles and assign managers.' : ''}
                </Typography>
              )}
            </Stack>
          </Box>
        </Stack>
      </DialogContent>

      <DialogActions
        sx={{
          px: 3,
          py: 2,
          backgroundColor: '#FFFFFF',
          borderTop: '1px solid #EAE6DF',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 1,
        }}
      >
        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          {onViewHierarchy && canInspectPrivateRecord && (
            <Button
              size="small"
              variant="outlined"
              startIcon={<AccountTreeOutlinedIcon />}
              onClick={() => {
                onClose();
                onViewHierarchy(detail);
              }}
              sx={{ borderColor: '#D6CFC2', color: '#111315' }}
            >
              View Hierarchy
            </Button>
          )}
          {onViewLeaves && canInspectPrivateRecord && (
            <Button
              size="small"
              variant="outlined"
              startIcon={<EventNoteOutlinedIcon />}
              onClick={() => {
                onClose();
                onViewLeaves(detail);
              }}
              sx={{ borderColor: '#D6CFC2', color: '#111315' }}
            >
              Leave &amp; Balances
            </Button>
          )}
        </Stack>

        <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
          {canManageEmployees && (
            <>
              <Button
                size="small"
                color="error"
                startIcon={<DeleteOutlineIcon />}
                onClick={() => {
                  onClose();
                  onDeleteRequest(detail);
                }}
              >
                Delete
              </Button>
              <Button
                size="small"
                variant="contained"
                startIcon={<EditOutlinedIcon />}
                onClick={() => {
                  onClose();
                  onEdit(detail);
                }}
                sx={{
                  backgroundColor: '#111315',
                  color: '#FAF9F6',
                  '&:hover': { backgroundColor: '#23272C' },
                }}
              >
                Edit Employee
              </Button>
            </>
          )}
          <Button size="small" onClick={onClose} color="inherit" sx={{ color: '#4B5563' }}>
            Close
          </Button>
        </Stack>
      </DialogActions>
    </Dialog>
  );
};

interface DeleteEmployeeDialogProps {
  employee: Employee | null;
  onClose: () => void;
  onDeleted: () => void;
}

export const DeleteEmployeeDialog: React.FC<DeleteEmployeeDialogProps> = ({
  employee,
  onClose,
  onDeleted,
}) => {
  const { showSuccess, showError } = useNotification();
  const [deleting, setDeleting] = useState(false);

  const handleConfirm = async () => {
    if (!employee) return;
    setDeleting(true);
    try {
      await apiClient.delete(`/api/employees/${employee.id}`);
      showSuccess(`Removed employee ${formatEmployeeName(employee)}.`);
      onDeleted();
      onClose();
    } catch (err) {
      const parsed = parseApiError(
        err,
        'Unable to delete employee. Employees with leave history should be set to INACTIVE instead.'
      );
      showError(parsed.message);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog
      open={Boolean(employee)}
      onClose={() => !deleting && onClose()}
      maxWidth="xs"
      fullWidth
      aria-labelledby="delete-employee-dialog-title"
    >
      <DialogTitle
        id="delete-employee-dialog-title"
        sx={{ fontFamily: '"Playfair Display", Georgia, serif' }}
      >
        Delete Employee Record?
      </DialogTitle>
      <DialogContent>
        <DialogContentText variant="body2">
          Are you sure you want to permanently delete{' '}
          <strong>{employee ? formatEmployeeName(employee) : ''}</strong>? If this employee has
          historical leave records, deletion will be blocked and you should set their status to{' '}
          <strong>INACTIVE</strong> instead.
        </DialogContentText>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={deleting} color="inherit">
          Cancel
        </Button>
        <Button onClick={handleConfirm} color="error" variant="contained" disabled={deleting}>
          {deleting ? 'Deleting...' : 'Delete Permanently'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default EmployeeDetailModal;
