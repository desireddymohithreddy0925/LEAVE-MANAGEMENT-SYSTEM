import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  Checkbox,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  Divider,
  FormControlLabel,
  Grid,
  IconButton,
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
import SecurityOutlinedIcon from '@mui/icons-material/SecurityOutlined';
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import LockOpenOutlinedIcon from '@mui/icons-material/LockOpenOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import SaveOutlinedIcon from '@mui/icons-material/SaveOutlined';
import UndoOutlinedIcon from '@mui/icons-material/UndoOutlined';
import PeopleOutlineOutlinedIcon from '@mui/icons-material/PeopleOutlineOutlined';
import WarningAmberOutlinedIcon from '@mui/icons-material/WarningAmberOutlined';
import { useNavigate } from 'react-router-dom';
import apiClient from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useNotification } from '../context/NotificationContext';
import { Page, Permission, Role, UserAccount } from '../types';
import { parseApiError } from '../utils/organizationUtils';
import PageHeader from '../components/common/PageHeader';
import LoadingSpinner from '../components/common/LoadingSpinner';

type AccessTab = 'ROLES_MATRIX' | 'USER_ACCESS';

const categorizePermission = (name: string): string => {
  if (name.startsWith('EMPLOYEE_')) return 'Employee Directory & Lifecycle';
  if (name.startsWith('DEPARTMENT_')) return 'Department & Organization Structure';
  if (name.startsWith('LEAVE_')) return 'Leave Workflows, Types & Balances';
  return 'System Administration, Roles & Security';
};

const CATEGORY_ORDER = [
  'Employee Directory & Lifecycle',
  'Department & Organization Structure',
  'Leave Workflows, Types & Balances',
  'System Administration, Roles & Security',
];

const formatDateTime = (iso?: string | null): string => {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

export const RolesPermissions: React.FC = () => {
  const navigate = useNavigate();
  const { user: currentUser, isAdmin, isHR } = useAuth();
  const { showSuccess, showError } = useNotification();

  const canManageRoleMatrix = isAdmin;
  const canOpenWorkforceDirectory = isAdmin || isHR;

  const [activeTab, setActiveTab] = useState<AccessTab>(
    canManageRoleMatrix ? 'ROLES_MATRIX' : 'USER_ACCESS'
  );

  // Role & Permission Matrix State
  const [roles, setRoles] = useState<Role[]>([]);
  const [permissions, setPermissions] = useState<Permission[]>([]);
  const [rolePermMap, setRolePermMap] = useState<Record<number, number[]>>({});
  const [selectedRoleId, setSelectedRoleId] = useState<number | null>(null);
  const [draftPermissionIds, setDraftPermissionIds] = useState<number[]>([]);
  const [loadingMatrix, setLoadingMatrix] = useState<boolean>(true);
  const [matrixError, setMatrixError] = useState<string | null>(null);
  const [saveConfirmOpen, setSaveConfirmOpen] = useState<boolean>(false);
  const [savingMatrix, setSavingMatrix] = useState<boolean>(false);

  // User Access & Lock Management State
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [usersTotal, setUsersTotal] = useState<number>(0);
  const [lockedFilter, setLockedFilter] = useState<'ALL' | 'LOCKED' | 'UNLOCKED'>('ALL');
  const [usersPage, setUsersPage] = useState<number>(0);
  const [usersRowsPerPage, setUsersRowsPerPage] = useState<number>(10);
  const [loadingUsers, setLoadingUsers] = useState<boolean>(true);
  const [usersError, setUsersError] = useState<string | null>(null);

  // Lock / Unlock modal state
  const [lockTarget, setLockTarget] = useState<UserAccount | null>(null);
  const [lockReason, setLockReason] = useState<string>('');
  const [unlockTarget, setUnlockTarget] = useState<UserAccount | null>(null);
  const [lockBusy, setLockBusy] = useState<boolean>(false);

  const loadRolePermissionMatrix = useCallback(async () => {
    if (!canManageRoleMatrix) {
      setLoadingMatrix(false);
      return;
    }
    setLoadingMatrix(true);
    setMatrixError(null);
    try {
      const [rolesRes, permsRes] = await Promise.all([
        apiClient.get<Role[]>('/api/roles'),
        apiClient.get<Permission[]>('/api/permissions'),
      ]);

      const roleList = rolesRes.data || [];
      const permList = (permsRes.data || []).sort((a, b) => a.name.localeCompare(b.name));

      const mapEntries = await Promise.all(
        roleList.map(async (r) => {
          const rPerms = await apiClient
            .get<Permission[]>(`/api/roles/${r.id}/permissions`)
            .then((res) => (res.data || []).map((p) => p.id))
            .catch(() => [] as number[]);
          return [r.id, rPerms] as const;
        })
      );

      const permMap: Record<number, number[]> = {};
      mapEntries.forEach(([roleId, ids]) => {
        permMap[roleId] = ids;
      });

      setRoles(roleList);
      setPermissions(permList);
      setRolePermMap(permMap);

      setSelectedRoleId((prev) => {
        const targetId = prev && roleList.some((r) => r.id === prev) ? prev : roleList[0]?.id ?? null;
        if (targetId !== null) {
          setDraftPermissionIds(permMap[targetId] || []);
        }
        return targetId;
      });
    } catch (err) {
      const parsed = parseApiError(err, 'Failed to load roles and permissions matrix.');
      setMatrixError(parsed.message);
    } finally {
      setLoadingMatrix(false);
    }
  }, [canManageRoleMatrix]);

  const loadUsers = useCallback(async () => {
    setLoadingUsers(true);
    setUsersError(null);
    try {
      const params: Record<string, string | number | boolean> = {
        page: usersPage,
        size: usersRowsPerPage,
        sort: 'id,asc',
      };
      if (lockedFilter === 'LOCKED') params.locked = true;
      else if (lockedFilter === 'UNLOCKED') params.locked = false;

      const res = await apiClient.get<Page<UserAccount>>('/api/users', { params });
      setUsers(res.data?.content || []);
      setUsersTotal(res.data?.totalElements ?? (res.data?.content?.length || 0));
    } catch (err) {
      const parsed = parseApiError(err, 'Failed to load user accounts.');
      setUsersError(parsed.message);
    } finally {
      setLoadingUsers(false);
    }
  }, [lockedFilter, usersPage, usersRowsPerPage]);

  useEffect(() => {
    loadRolePermissionMatrix();
  }, [loadRolePermissionMatrix]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const handleSelectRole = (roleId: number) => {
    setSelectedRoleId(roleId);
    setDraftPermissionIds(rolePermMap[roleId] || []);
  };

  const selectedRole = useMemo(
    () => roles.find((r) => r.id === selectedRoleId) || null,
    [roles, selectedRoleId]
  );

  const savedPermissionSet = useMemo(
    () => new Set(selectedRoleId ? rolePermMap[selectedRoleId] || [] : []),
    [rolePermMap, selectedRoleId]
  );

  const draftPermissionSet = useMemo(() => new Set(draftPermissionIds), [draftPermissionIds]);

  const diffSummary = useMemo(() => {
    const added: Permission[] = [];
    const removed: Permission[] = [];
    permissions.forEach((p) => {
      const wasSaved = savedPermissionSet.has(p.id);
      const isDraft = draftPermissionSet.has(p.id);
      if (!wasSaved && isDraft) added.push(p);
      if (wasSaved && !isDraft) removed.push(p);
    });
    return {
      added,
      removed,
      hasChanges: added.length > 0 || removed.length > 0,
    };
  }, [permissions, savedPermissionSet, draftPermissionSet]);

  const groupedPermissions = useMemo(() => {
    const map = new Map<string, Permission[]>();
    CATEGORY_ORDER.forEach((cat) => map.set(cat, []));
    permissions.forEach((p) => {
      const cat = categorizePermission(p.name);
      const list = map.get(cat) || [];
      list.push(p);
      map.set(cat, list);
    });
    return Array.from(map.entries()).filter(([, list]) => list.length > 0);
  }, [permissions]);

  const togglePermission = (permissionId: number) => {
    setDraftPermissionIds((prev) =>
      prev.includes(permissionId)
        ? prev.filter((id) => id !== permissionId)
        : [...prev, permissionId]
    );
  };

  const handleSavePermissions = async () => {
    if (!selectedRole) return;
    setSavingMatrix(true);
    try {
      const res = await apiClient.put<Permission[]>(
        `/api/roles/${selectedRole.id}/permissions`,
        draftPermissionIds
      );
      const updatedIds = (res.data || []).map((p) => p.id);
      setRolePermMap((prev) => ({ ...prev, [selectedRole.id]: updatedIds }));
      setDraftPermissionIds(updatedIds);
      setSaveConfirmOpen(false);
      showSuccess(
        `Saved ${updatedIds.length} permission(s) for role ${selectedRole.name}.`
      );
    } catch (err) {
      const parsed = parseApiError(err, 'Failed to update role permissions.');
      showError(parsed.message);
    } finally {
      setSavingMatrix(false);
    }
  };

  const handleLockUser = async () => {
    if (!lockTarget) return;
    setLockBusy(true);
    try {
      const params = lockReason.trim() ? { reason: lockReason.trim() } : {};
      await apiClient.put<UserAccount>(`/api/users/${lockTarget.id}/lock`, null, { params });
      showSuccess(`Locked user account ${lockTarget.email}.`);
      setLockTarget(null);
      setLockReason('');
      loadUsers();
    } catch (err) {
      const parsed = parseApiError(err, 'Unable to lock user account.');
      showError(parsed.message);
    } finally {
      setLockBusy(false);
    }
  };

  const handleUnlockUser = async () => {
    if (!unlockTarget) return;
    setLockBusy(true);
    try {
      await apiClient.put<UserAccount>(`/api/users/${unlockTarget.id}/unlock`);
      showSuccess(`Unlocked user account ${unlockTarget.email}.`);
      setUnlockTarget(null);
      loadUsers();
    } catch (err) {
      const parsed = parseApiError(err, 'Unable to unlock user account.');
      showError(parsed.message);
    } finally {
      setLockBusy(false);
    }
  };

  const isRemovingAdminCriticalPerm = useMemo(() => {
    if (selectedRole?.name !== 'ADMIN') return false;
    return diffSummary.removed.some(
      (p) => p.name === 'ROLE_PERMISSION_MANAGE' || p.name === 'ADMIN_VIEW'
    );
  }, [selectedRole, diffSummary.removed]);

  return (
    <Box>
      <PageHeader
        category="ACCESS CONTROL & SECURITY"
        title="Roles, Permissions & User Access"
        subtitle="Configure role capability matrices and manage user account security lockouts."
        action={
          <Stack direction="row" spacing={1.25} alignItems="center">
            {canOpenWorkforceDirectory && (
              <Button
                variant="outlined"
                size="small"
                startIcon={<PeopleOutlineOutlinedIcon />}
                onClick={() => navigate('/employees')}
                sx={{ borderColor: '#D6CFC2', color: '#111315' }}
              >
                Assign User Roles
              </Button>
            )}
            <Button
              variant="outlined"
              size="small"
              startIcon={<RefreshOutlinedIcon />}
              onClick={() => {
                if (canManageRoleMatrix) loadRolePermissionMatrix();
                loadUsers();
              }}
              sx={{ borderColor: '#D6CFC2', color: '#111315' }}
            >
              Refresh
            </Button>
          </Stack>
        }
      />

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
            onChange={(_e, val: AccessTab) => setActiveTab(val)}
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
            {canManageRoleMatrix && (
              <Tab
                label={`Role & Permission Matrix (${roles.length} Roles)`}
                value="ROLES_MATRIX"
              />
            )}
            <Tab
              label={`User Account Access & Lockouts (${usersTotal})`}
              value="USER_ACCESS"
            />
          </Tabs>
        </Box>

        {activeTab === 'ROLES_MATRIX' && canManageRoleMatrix ? (
          <Box sx={{ p: 3, backgroundColor: '#FAF9F6' }}>
            {matrixError && (
              <Alert
                severity="error"
                sx={{ mb: 2.5, borderRadius: '8px' }}
                action={
                  <Button color="inherit" size="small" onClick={loadRolePermissionMatrix}>
                    Retry
                  </Button>
                }
              >
                {matrixError}
              </Alert>
            )}

            {loadingMatrix ? (
              <LoadingSpinner message="Loading roles and permissions..." />
            ) : (
              <Grid container spacing={3}>
                {/* Left Role Selector Column */}
                <Grid item xs={12} md={4}>
                  <Card
                    elevation={0}
                    sx={{
                      p: 2,
                      border: '1px solid #EAE6DF',
                      borderRadius: '10px',
                      backgroundColor: '#FFFFFF',
                    }}
                  >
                    <Typography
                      variant="overline"
                      sx={{
                        color: '#8C6E45',
                        fontWeight: 700,
                        letterSpacing: '0.1em',
                        display: 'block',
                        mb: 1.5,
                      }}
                    >
                      System Roles
                    </Typography>

                    <Stack spacing={1.25}>
                      {roles.map((role) => {
                        const isSelected = role.id === selectedRoleId;
                        const grantedCount = (rolePermMap[role.id] || []).length;
                        return (
                          <Box
                            key={role.id}
                            onClick={() => handleSelectRole(role.id)}
                            role="button"
                            tabIndex={0}
                            aria-pressed={isSelected}
                            aria-label={`Select role ${role.name}`}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                handleSelectRole(role.id);
                              }
                            }}
                            sx={{
                              p: 1.75,
                              borderRadius: '8px',
                              cursor: 'pointer',
                              backgroundColor: isSelected ? '#111315' : '#FAF9F6',
                              color: isSelected ? '#FAF9F6' : '#181A1D',
                              border: isSelected ? '1.5px solid #B8976C' : '1px solid #EAE6DF',
                              transition: 'all 0.16s ease',
                              '&:hover': {
                                borderColor: '#B8976C',
                              },
                              '&:focus-visible': {
                                outline: '2px solid #B8976C',
                                outlineOffset: '2px',
                              },
                            }}
                          >
                            <Stack direction="row" justifyContent="space-between" alignItems="center">
                              <Stack direction="row" spacing={1} alignItems="center">
                                <AdminPanelSettingsOutlinedIcon
                                  fontSize="small"
                                  sx={{ color: isSelected ? '#C8A882' : '#8C6E45' }}
                                />
                                <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
                                  {role.name}
                                </Typography>
                              </Stack>
                              <Chip
                                size="small"
                                label={`${grantedCount} / ${permissions.length}`}
                                sx={{
                                  height: 22,
                                  fontSize: '0.72rem',
                                  fontWeight: 600,
                                  backgroundColor: isSelected
                                    ? 'rgba(184, 151, 108, 0.22)'
                                    : '#FFFFFF',
                                  color: isSelected ? '#F4E3B8' : '#4B5563',
                                  border: isSelected ? 'none' : '1px solid #EAE6DF',
                                }}
                              />
                            </Stack>
                          </Box>
                        );
                      })}
                    </Stack>
                  </Card>
                </Grid>

                {/* Right Permissions Checklist */}
                <Grid item xs={12} md={8}>
                  <Card
                    elevation={0}
                    sx={{
                      p: 2.5,
                      border: '1px solid #EAE6DF',
                      borderRadius: '10px',
                      backgroundColor: '#FFFFFF',
                    }}
                  >
                    {!selectedRole ? (
                      <Alert severity="info">Select a role to configure its permissions.</Alert>
                    ) : (
                      <>
                        <Stack
                          direction={{ xs: 'column', sm: 'row' }}
                          justifyContent="space-between"
                          alignItems={{ xs: 'flex-start', sm: 'center' }}
                          spacing={1.5}
                          sx={{ mb: 2 }}
                        >
                          <Box>
                            <Typography
                              variant="h6"
                              sx={{ fontFamily: '"Playfair Display", Georgia, serif' }}
                            >
                              {selectedRole.name} Permissions
                            </Typography>
                            <Typography variant="caption" sx={{ color: '#6B7280' }}>
                              {draftPermissionIds.length} of {permissions.length} permissions enabled
                              {diffSummary.hasChanges
                                ? ` (+${diffSummary.added.length} / -${diffSummary.removed.length} unsaved)`
                                : ''}
                            </Typography>
                          </Box>

                          <Stack direction="row" spacing={1}>
                            <Button
                              size="small"
                              variant="outlined"
                              startIcon={<UndoOutlinedIcon />}
                              disabled={!diffSummary.hasChanges}
                              onClick={() =>
                                setDraftPermissionIds(rolePermMap[selectedRole.id] || [])
                              }
                              sx={{ borderColor: '#D6CFC2', color: '#4B5563' }}
                            >
                              Reset
                            </Button>
                            <Button
                              size="small"
                              variant="contained"
                              startIcon={<SaveOutlinedIcon />}
                              disabled={!diffSummary.hasChanges}
                              onClick={() => setSaveConfirmOpen(true)}
                              sx={{
                                backgroundColor: '#111315',
                                color: '#FAF9F6',
                                '&:hover': { backgroundColor: '#23272C' },
                              }}
                            >
                              Save Permissions
                            </Button>
                          </Stack>
                        </Stack>

                        {diffSummary.hasChanges && (
                          <Alert severity="info" sx={{ mb: 2, borderRadius: '8px' }}>
                            Pending changes for <strong>{selectedRole.name}</strong>:{' '}
                            {diffSummary.added.length} permission(s) to grant,{' '}
                            {diffSummary.removed.length} to revoke. Click{' '}
                            <strong>Save Permissions</strong> to commit.
                          </Alert>
                        )}

                        <Stack spacing={2.5}>
                          {groupedPermissions.map(([category, perms]) => (
                            <Box
                              key={category}
                              sx={{
                                p: 2,
                                borderRadius: '8px',
                                backgroundColor: '#FAF9F6',
                                border: '1px solid #EAE6DF',
                              }}
                            >
                              <Stack
                                direction="row"
                                justifyContent="space-between"
                                alignItems="center"
                                sx={{ mb: 1 }}
                              >
                                <Typography
                                  variant="overline"
                                  sx={{
                                    color: '#8C6E45',
                                    fontWeight: 700,
                                    letterSpacing: '0.08em',
                                  }}
                                >
                                  {category}
                                </Typography>
                                <Chip
                                  size="small"
                                  label={`${
                                    perms.filter((p) => draftPermissionSet.has(p.id)).length
                                  }/${perms.length}`}
                                  sx={{
                                    height: 20,
                                    fontSize: '0.7rem',
                                    backgroundColor: '#FFFFFF',
                                    border: '1px solid #EAE6DF',
                                  }}
                                />
                              </Stack>
                              <Divider sx={{ mb: 1.5, borderColor: '#EAE6DF' }} />
                              <Grid container spacing={1}>
                                {perms.map((perm) => {
                                  const checked = draftPermissionSet.has(perm.id);
                                  return (
                                    <Grid item xs={12} sm={6} key={perm.id}>
                                      <Box
                                        sx={{
                                          p: 1,
                                          borderRadius: '6px',
                                          backgroundColor: '#FFFFFF',
                                          border: checked
                                            ? '1px solid #C8A882'
                                            : '1px solid #EAE6DF',
                                          height: '100%',
                                        }}
                                      >
                                        <FormControlLabel
                                          sx={{ alignItems: 'flex-start', m: 0, width: '100%' }}
                                          control={
                                            <Checkbox
                                              size="small"
                                              checked={checked}
                                              onChange={() => togglePermission(perm.id)}
                                              sx={{
                                                pt: 0.25,
                                                color: '#8C6E45',
                                                '&.Mui-checked': { color: '#111315' },
                                              }}
                                            />
                                          }
                                          label={
                                            <Box>
                                              <Typography
                                                variant="body2"
                                                sx={{
                                                  fontWeight: 600,
                                                  fontSize: '0.82rem',
                                                  color: '#181A1D',
                                                }}
                                              >
                                                {perm.name}
                                              </Typography>
                                              {perm.description && (
                                                <Typography
                                                  variant="caption"
                                                  sx={{ color: '#6B7280', display: 'block' }}
                                                >
                                                  {perm.description}
                                                </Typography>
                                              )}
                                            </Box>
                                          }
                                        />
                                      </Box>
                                    </Grid>
                                  );
                                })}
                              </Grid>
                            </Box>
                          ))}
                        </Stack>
                      </>
                    )}
                  </Card>
                </Grid>
              </Grid>
            )}
          </Box>
        ) : (
          /* Tab 2: User Account Access & Security Lockouts */
          <Box sx={{ p: 2.5 }}>
            <Grid container spacing={2} alignItems="center" sx={{ mb: 2.5 }}>
              <Grid item xs={12} sm={4} md={3}>
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="Lockout Filter"
                  value={lockedFilter}
                  onChange={(e) => {
                    setLockedFilter(e.target.value as 'ALL' | 'LOCKED' | 'UNLOCKED');
                    setUsersPage(0);
                  }}
                >
                  <MenuItem value="ALL">All Accounts</MenuItem>
                  <MenuItem value="LOCKED">Locked Accounts Only</MenuItem>
                  <MenuItem value="UNLOCKED">Unlocked Accounts Only</MenuItem>
                </TextField>
              </Grid>
              <Grid item xs={12} sm={8} md={9}>
                <Typography variant="caption" sx={{ color: '#6B7280' }}>
                  Account role reassignment (`ADMIN`, `HR`, `MANAGER`, `SECURITY_OFFICER`, `EMPLOYEE`)
                  is managed via Employee Details in the Workforce Directory.
                </Typography>
              </Grid>
            </Grid>

            {usersError && (
              <Alert
                severity="error"
                sx={{ mb: 2 }}
                action={
                  <Button color="inherit" size="small" onClick={loadUsers}>
                    Retry
                  </Button>
                }
              >
                {usersError}
              </Alert>
            )}

            {loadingUsers ? (
              <LoadingSpinner message="Loading user accounts..." />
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
                          Account Email
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>Roles</TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>Status</TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                          Failed Attempts
                        </TableCell>
                        <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                          Last Sign-In
                        </TableCell>
                        <TableCell align="right" sx={{ fontWeight: 600, color: '#4B5563' }}>
                          Security Action
                        </TableCell>
                      </TableRow>
                    </TableHead>
                    <TableBody>
                      {users.map((u) => {
                        const isSelf = currentUser?.id === u.id;
                        const isLocked = !u.accountNonLocked;

                        return (
                          <TableRow key={u.id} hover sx={{ '&:last-child td': { borderBottom: 0 } }}>
                            <TableCell sx={{ py: 1.5 }}>
                              <Typography variant="body2" sx={{ fontWeight: 600 }}>
                                {u.email}
                              </Typography>
                              <Typography variant="caption" sx={{ color: '#6B7280' }}>
                                User #{u.id} · {u.loginCount ?? 0} total login(s)
                              </Typography>
                            </TableCell>

                            <TableCell>
                              <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap>
                                {(u.roles || []).map((r) => (
                                  <Chip
                                    key={r.id}
                                    size="small"
                                    label={r.name}
                                    sx={{
                                      height: 21,
                                      fontSize: '0.7rem',
                                      fontWeight: 600,
                                      backgroundColor:
                                        r.name === 'ADMIN' ? '#111315' : '#FAF9F6',
                                      color: r.name === 'ADMIN' ? '#FAF9F6' : '#181A1D',
                                      border: '1px solid #EAE6DF',
                                    }}
                                  />
                                ))}
                              </Stack>
                            </TableCell>

                            <TableCell>
                              <Stack direction="row" spacing={0.75}>
                                <Chip
                                  size="small"
                                  label={isLocked ? 'LOCKED' : 'UNLOCKED'}
                                  sx={{
                                    height: 21,
                                    fontSize: '0.7rem',
                                    fontWeight: 600,
                                    backgroundColor: isLocked ? '#FAF0F0' : '#EBF5EE',
                                    color: isLocked ? '#8C2D2D' : '#235A36',
                                  }}
                                />
                                {!u.active && (
                                  <Chip
                                    size="small"
                                    label="INACTIVE"
                                    sx={{ height: 21, fontSize: '0.7rem' }}
                                  />
                                )}
                              </Stack>
                            </TableCell>

                            <TableCell>
                              <Typography
                                variant="body2"
                                sx={{
                                  color: u.failedLoginAttempts > 0 ? '#8C2D2D' : '#6B7280',
                                  fontWeight: u.failedLoginAttempts > 0 ? 600 : 400,
                                }}
                              >
                                {u.failedLoginAttempts}
                              </Typography>
                            </TableCell>

                            <TableCell>
                              <Typography variant="body2" sx={{ color: '#4B5563' }}>
                                {formatDateTime(u.lastLoginAt)}
                              </Typography>
                              {u.lastLoginIp && (
                                <Typography variant="caption" sx={{ color: '#6B7280' }}>
                                  IP: {u.lastLoginIp}
                                </Typography>
                              )}
                            </TableCell>

                            <TableCell align="right">
                              {isLocked ? (
                                <Button
                                  size="small"
                                  variant="outlined"
                                  color="success"
                                  startIcon={<LockOpenOutlinedIcon />}
                                  onClick={() => setUnlockTarget(u)}
                                >
                                  Unlock
                                </Button>
                              ) : (
                                <Tooltip
                                  title={
                                    isSelf
                                      ? 'You cannot lock your own signed-in account'
                                      : 'Lock User Account'
                                  }
                                >
                                  <span>
                                    <IconButton
                                      size="small"
                                      color="warning"
                                      disabled={isSelf}
                                      aria-label={`Lock account ${u.email}`}
                                      onClick={() => {
                                        setLockTarget(u);
                                        setLockReason('');
                                      }}
                                    >
                                      <LockOutlinedIcon fontSize="small" />
                                    </IconButton>
                                  </span>
                                </Tooltip>
                              )}
                            </TableCell>
                          </TableRow>
                        );
                      })}
                    </TableBody>
                  </Table>
                </TableContainer>

                <TablePagination
                  component="div"
                  count={usersTotal}
                  page={usersPage}
                  onPageChange={(_e, p) => setUsersPage(p)}
                  rowsPerPage={usersRowsPerPage}
                  onRowsPerPageChange={(e) => {
                    setUsersRowsPerPage(parseInt(e.target.value, 10));
                    setUsersPage(0);
                  }}
                  rowsPerPageOptions={[10, 20, 50]}
                />
              </>
            )}
          </Box>
        )}
      </Card>

      {/* Save Role Permissions Confirmation Dialog */}
      <Dialog
        open={saveConfirmOpen}
        onClose={() => !savingMatrix && setSaveConfirmOpen(false)}
        maxWidth="sm"
        fullWidth
        aria-labelledby="save-role-permissions-title"
      >
        <DialogTitle
          id="save-role-permissions-title"
          sx={{
            fontFamily: '"Playfair Display", Georgia, serif',
            display: 'flex',
            alignItems: 'center',
            gap: 1,
          }}
        >
          <SecurityOutlinedIcon sx={{ color: '#B8976C' }} />
          Confirm Role Permission Update
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            {isRemovingAdminCriticalPerm && (
              <Alert severity="warning" icon={<WarningAmberOutlinedIcon />}>
                You are revoking core administrative authority from <strong>ADMIN</strong>. This may
                lock administrators out of role management or governance consoles.
              </Alert>
            )}

            <DialogContentText variant="body2">
              Apply updated permission matrix for role <strong>{selectedRole?.name}</strong>?
            </DialogContentText>

            {diffSummary.added.length > 0 && (
              <Box>
                <Typography variant="caption" sx={{ color: '#235A36', fontWeight: 700 }}>
                  GRANTING ({diffSummary.added.length})
                </Typography>
                <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>
                  {diffSummary.added.map((p) => (
                    <Chip
                      key={p.id}
                      size="small"
                      label={p.name}
                      sx={{ backgroundColor: '#EBF5EE', color: '#235A36', fontSize: '0.72rem' }}
                    />
                  ))}
                </Stack>
              </Box>
            )}

            {diffSummary.removed.length > 0 && (
              <Box>
                <Typography variant="caption" sx={{ color: '#8C2D2D', fontWeight: 700 }}>
                  REVOKING ({diffSummary.removed.length})
                </Typography>
                <Stack direction="row" spacing={0.5} flexWrap="wrap" useFlexGap sx={{ mt: 0.5 }}>
                  {diffSummary.removed.map((p) => (
                    <Chip
                      key={p.id}
                      size="small"
                      label={p.name}
                      sx={{ backgroundColor: '#FAF0F0', color: '#8C2D2D', fontSize: '0.72rem' }}
                    />
                  ))}
                </Stack>
              </Box>
            )}
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button
            onClick={() => setSaveConfirmOpen(false)}
            disabled={savingMatrix}
            color="inherit"
          >
            Cancel
          </Button>
          <Button
            onClick={handleSavePermissions}
            variant="contained"
            disabled={savingMatrix}
            startIcon={savingMatrix ? <CircularProgress size={16} color="inherit" /> : undefined}
            sx={{ backgroundColor: '#111315', color: '#FAF9F6' }}
          >
            {savingMatrix ? 'Saving...' : 'Commit Matrix'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Lock User Account Dialog */}
      <Dialog
        open={Boolean(lockTarget)}
        onClose={() => !lockBusy && setLockTarget(null)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="lock-user-dialog-title"
      >
        <DialogTitle
          id="lock-user-dialog-title"
          sx={{ fontFamily: '"Playfair Display", Georgia, serif' }}
        >
          Lock User Account?
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2}>
            <DialogContentText variant="body2">
              Locking <strong>{lockTarget?.email}</strong> immediately blocks authentication until an
              administrator unlocks the account.
            </DialogContentText>
            <TextField
              fullWidth
              size="small"
              label="Security Reason (optional)"
              placeholder="e.g. Suspected credential compromise"
              value={lockReason}
              onChange={(e) => setLockReason(e.target.value)}
            />
          </Stack>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setLockTarget(null)} disabled={lockBusy} color="inherit">
            Cancel
          </Button>
          <Button
            onClick={handleLockUser}
            variant="contained"
            color="warning"
            disabled={lockBusy}
          >
            {lockBusy ? 'Locking...' : 'Lock Account'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Unlock User Confirmation */}
      <Dialog
        open={Boolean(unlockTarget)}
        onClose={() => !lockBusy && setUnlockTarget(null)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="unlock-user-dialog-title"
      >
        <DialogTitle
          id="unlock-user-dialog-title"
          sx={{ fontFamily: '"Playfair Display", Georgia, serif' }}
        >
          Unlock User Account?
        </DialogTitle>
        <DialogContent>
          <DialogContentText variant="body2">
            Restore access for <strong>{unlockTarget?.email}</strong> and reset failed login
            counters?
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setUnlockTarget(null)} disabled={lockBusy} color="inherit">
            Cancel
          </Button>
          <Button
            onClick={handleUnlockUser}
            variant="contained"
            color="success"
            disabled={lockBusy}
          >
            {lockBusy ? 'Unlocking...' : 'Unlock Account'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default RolesPermissions;
