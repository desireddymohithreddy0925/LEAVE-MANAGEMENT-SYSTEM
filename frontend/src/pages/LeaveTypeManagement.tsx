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
  InputAdornment,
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
import AddCircleOutlineIcon from '@mui/icons-material/AddCircleOutline';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import PauseCircleOutlineIcon from '@mui/icons-material/PauseCircleOutline';
import CategoryOutlinedIcon from '@mui/icons-material/CategoryOutlined';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import DoDisturbOutlinedIcon from '@mui/icons-material/DoDisturbOutlined';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import apiClient from '../api/client';
import { useNotification } from '../context/NotificationContext';
import { LeaveType } from '../types';
import { parseApiError } from '../utils/organizationUtils';
import PageHeader from '../components/common/PageHeader';
import LoadingSpinner from '../components/common/LoadingSpinner';
import LeaveTypeFormDialog from '../components/admin/LeaveTypeFormDialog';

type PolicyStatusFilter = 'ALL' | 'ACTIVE' | 'INACTIVE';

export const LeaveTypeManagement: React.FC = () => {
  const { showSuccess, showError } = useNotification();

  const [leaveTypes, setLeaveTypes] = useState<LeaveType[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [refreshing, setRefreshing] = useState<boolean>(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [statusFilter, setStatusFilter] = useState<PolicyStatusFilter>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Form / Status / Delete states
  const [formOpen, setFormOpen] = useState<boolean>(false);
  const [editingType, setEditingType] = useState<LeaveType | null>(null);
  const [toggleTarget, setToggleTarget] = useState<LeaveType | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<LeaveType | null>(null);
  const [actionBusy, setActionBusy] = useState<boolean>(false);

  const fetchLeaveTypes = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setErrorMsg(null);

    try {
      const res = await apiClient.get<LeaveType[]>('/api/leave-types');
      const sorted = [...(res.data || [])].sort((a, b) => a.name.localeCompare(b.name));
      setLeaveTypes(sorted);
    } catch (err) {
      const parsed = parseApiError(err, 'Failed to load leave types.');
      setErrorMsg(parsed.message);
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    fetchLeaveTypes();
  }, [fetchLeaveTypes]);

  const filteredTypes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return leaveTypes.filter((lt) => {
      if (statusFilter === 'ACTIVE' && !lt.active) return false;
      if (statusFilter === 'INACTIVE' && lt.active) return false;
      if (!q) return true;
      return (
        lt.name.toLowerCase().includes(q) ||
        (lt.description && lt.description.toLowerCase().includes(q))
      );
    });
  }, [leaveTypes, statusFilter, searchQuery]);

  const activeCount = useMemo(() => leaveTypes.filter((lt) => lt.active).length, [leaveTypes]);
  const inactiveCount = leaveTypes.length - activeCount;
  const avgDefaultDays = useMemo(() => {
    if (leaveTypes.length === 0) return 0;
    const sum = leaveTypes.reduce((acc, lt) => acc + (lt.defaultDays || 0), 0);
    return Math.round((sum / leaveTypes.length) * 10) / 10;
  }, [leaveTypes]);

  const handleConfirmStatusToggle = async () => {
    if (!toggleTarget) return;
    setActionBusy(true);
    const nextAction = toggleTarget.active ? 'deactivate' : 'activate';
    try {
      await apiClient.put<LeaveType>(`/api/leave-types/${toggleTarget.id}/${nextAction}`);
      showSuccess(
        `${toggleTarget.name} is now ${toggleTarget.active ? 'INACTIVE' : 'ACTIVE'}.`
      );
      setToggleTarget(null);
      fetchLeaveTypes(true);
    } catch (err) {
      const parsed = parseApiError(err, `Failed to ${nextAction} leave type.`);
      showError(parsed.message);
    } finally {
      setActionBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setActionBusy(true);
    try {
      await apiClient.delete(`/api/leave-types/${deleteTarget.id}`);
      showSuccess(`Deleted leave type "${deleteTarget.name}".`);
      setDeleteTarget(null);
      fetchLeaveTypes(true);
    } catch (err) {
      const parsed = parseApiError(
        err,
        'Cannot delete leave type referenced by existing balances or leave requests. Deactivate it instead.'
      );
      showError(parsed.message);
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <Box>
      <PageHeader
        category="LEAVE POLICY GOVERNANCE"
        title="Leave Type Management"
        subtitle="Configure leave categories, annual default day allowances, and active policy availability."
        action={
          <Stack direction="row" spacing={1.25} alignItems="center">
            <Button
              variant="outlined"
              size="small"
              startIcon={refreshing ? <CircularProgress size={14} /> : <RefreshOutlinedIcon />}
              onClick={() => fetchLeaveTypes(true)}
              disabled={refreshing}
              sx={{ borderColor: '#D6CFC2', color: '#111315' }}
            >
              Refresh
            </Button>
            <Button
              variant="contained"
              startIcon={<AddCircleOutlineIcon />}
              onClick={() => {
                setEditingType(null);
                setFormOpen(true);
              }}
              sx={{
                backgroundColor: '#111315',
                color: '#FAF9F6',
                px: 2.25,
                '&:hover': { backgroundColor: '#23272C' },
              }}
            >
              Create Leave Type
            </Button>
          </Stack>
        }
      />

      {/* Summary KPI Cards */}
      <Grid container spacing={2.5} sx={{ mb: 3 }}>
        <Grid item xs={12} sm={4}>
          <Card
            elevation={0}
            sx={{ p: 2.5, border: '1px solid #EAE6DF', borderRadius: '10px', height: '100%' }}
          >
            <Stack direction="row" justifyContent="space-between" alignItems="center">
              <Box>
                <Typography variant="caption" sx={{ color: '#6B7280', fontWeight: 600 }}>
                  TOTAL LEAVE TYPES
                </Typography>
                <Typography
                  variant="h4"
                  sx={{ mt: 0.5, fontFamily: '"Playfair Display", Georgia, serif', color: '#111315' }}
                >
                  {leaveTypes.length}
                </Typography>
                <Typography variant="caption" sx={{ color: '#6B7280' }}>
                  Avg. {avgDefaultDays} default days / year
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
                <CategoryOutlinedIcon />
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
                  ACTIVE POLICIES
                </Typography>
                <Typography
                  variant="h4"
                  sx={{ mt: 0.5, fontFamily: '"Playfair Display", Georgia, serif', color: '#235A36' }}
                >
                  {activeCount}
                </Typography>
                <Typography variant="caption" sx={{ color: '#235A36' }}>
                  Available for requests & initialization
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
                <EventAvailableOutlinedIcon />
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
                  INACTIVE POLICIES
                </Typography>
                <Typography
                  variant="h4"
                  sx={{ mt: 0.5, fontFamily: '"Playfair Display", Georgia, serif', color: '#4B5563' }}
                >
                  {inactiveCount}
                </Typography>
                <Typography variant="caption" sx={{ color: '#6B7280' }}>
                  Retired from new allocations
                </Typography>
              </Box>
              <Box
                sx={{
                  width: 42,
                  height: 42,
                  borderRadius: '10px',
                  backgroundColor: '#F3F4F6',
                  border: '1px solid #E5E7EB',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#6B7280',
                }}
              >
                <DoDisturbOutlinedIcon />
              </Box>
            </Stack>
          </Card>
        </Grid>
      </Grid>

      {/* Main Card */}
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
            value={statusFilter}
            onChange={(_e, val: PolicyStatusFilter) => setStatusFilter(val)}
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
            <Tab label={`All (${leaveTypes.length})`} value="ALL" />
            <Tab label={`Active (${activeCount})`} value="ACTIVE" />
            <Tab label={`Inactive (${inactiveCount})`} value="INACTIVE" />
          </Tabs>
        </Box>

        <Box sx={{ p: 2.5 }}>
          <Grid container spacing={2} alignItems="center" sx={{ mb: 2.5 }}>
            <Grid item xs={12} md={5}>
              <TextField
                fullWidth
                size="small"
                placeholder="Search leave types by name or description..."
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
                        aria-label="Clear leave type search"
                      >
                        <ClearIcon fontSize="small" />
                      </IconButton>
                    </InputAdornment>
                  ) : undefined,
                }}
              />
            </Grid>
          </Grid>

          {errorMsg && (
            <Alert
              severity="error"
              sx={{ mb: 2, borderRadius: '8px' }}
              action={
                <Button color="inherit" size="small" onClick={() => fetchLeaveTypes()}>
                  Retry
                </Button>
              }
            >
              {errorMsg}
            </Alert>
          )}

          {loading ? (
            <LoadingSpinner message="Loading leave types..." />
          ) : filteredTypes.length === 0 ? (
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
                No Leave Types Found
              </Typography>
              <Typography variant="body2" sx={{ color: '#6B7280', mt: 0.5 }}>
                Adjust filters or create a new leave policy type.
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
                      Leave Type
                    </TableCell>
                    <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                      Description
                    </TableCell>
                    <TableCell sx={{ fontWeight: 600, color: '#4B5563' }}>
                      Default Quota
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
                  {filteredTypes.map((lt) => (
                    <TableRow key={lt.id} hover sx={{ '&:last-child td': { borderBottom: 0 } }}>
                      <TableCell sx={{ py: 1.6 }}>
                        <Typography variant="body2" sx={{ fontWeight: 600, color: '#181A1D' }}>
                          {lt.name}
                        </Typography>
                        <Typography variant="caption" sx={{ color: '#6B7280' }}>
                          Policy #{lt.id}
                        </Typography>
                      </TableCell>

                      <TableCell sx={{ maxWidth: 380 }}>
                        <Typography variant="body2" sx={{ color: '#4B5563' }}>
                          {lt.description || '—'}
                        </Typography>
                      </TableCell>

                      <TableCell>
                        <Chip
                          size="small"
                          label={`${lt.defaultDays} days / yr`}
                          sx={{
                            backgroundColor: '#FAF9F6',
                            border: '1px solid #E5D3B3',
                            color: '#8C6E45',
                            fontWeight: 600,
                            fontSize: '0.74rem',
                          }}
                        />
                      </TableCell>

                      <TableCell>
                        <Chip
                          size="small"
                          label={lt.active ? 'ACTIVE' : 'INACTIVE'}
                          sx={{
                            fontWeight: 600,
                            fontSize: '0.72rem',
                            backgroundColor: lt.active ? '#EBF5EE' : '#F3F4F6',
                            color: lt.active ? '#235A36' : '#4B5563',
                            border: lt.active ? '1px solid #D1E8D7' : '1px solid #E5E7EB',
                          }}
                        />
                      </TableCell>

                      <TableCell align="right">
                        <Stack direction="row" spacing={0.5} justifyContent="flex-end">
                          <Tooltip title="Edit Leave Type">
                            <IconButton
                              size="small"
                              aria-label={`Edit leave type ${lt.name}`}
                              onClick={() => {
                                setEditingType(lt);
                                setFormOpen(true);
                              }}
                            >
                              <EditOutlinedIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>

                          <Tooltip title={lt.active ? 'Deactivate Policy' : 'Activate Policy'}>
                            <IconButton
                              size="small"
                              color={lt.active ? 'warning' : 'success'}
                              aria-label={
                                lt.active
                                  ? `Deactivate policy ${lt.name}`
                                  : `Activate policy ${lt.name}`
                              }
                              onClick={() => setToggleTarget(lt)}
                            >
                              {lt.active ? (
                                <PauseCircleOutlineIcon fontSize="small" />
                              ) : (
                                <CheckCircleOutlineIcon fontSize="small" />
                              )}
                            </IconButton>
                          </Tooltip>

                          <Tooltip title="Delete Leave Type">
                            <IconButton
                              size="small"
                              color="error"
                              aria-label={`Delete leave type ${lt.name}`}
                              onClick={() => setDeleteTarget(lt)}
                            >
                              <DeleteOutlineIcon fontSize="small" />
                            </IconButton>
                          </Tooltip>
                        </Stack>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </TableContainer>
          )}
        </Box>
      </Card>

      {/* Create / Edit Leave Type Modal */}
      <LeaveTypeFormDialog
        open={formOpen}
        leaveType={editingType}
        onClose={() => {
          setFormOpen(false);
          setEditingType(null);
        }}
        onSaved={() => fetchLeaveTypes(true)}
      />

      {/* Activate / Deactivate Confirmation */}
      <Dialog
        open={Boolean(toggleTarget)}
        onClose={() => !actionBusy && setToggleTarget(null)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="toggle-leave-type-dialog-title"
      >
        <DialogTitle
          id="toggle-leave-type-dialog-title"
          sx={{ fontFamily: '"Playfair Display", Georgia, serif' }}
        >
          {toggleTarget?.active ? 'Deactivate Leave Type?' : 'Activate Leave Type?'}
        </DialogTitle>
        <DialogContent>
          <DialogContentText variant="body2">
            {toggleTarget?.active
              ? `Deactivating "${toggleTarget.name}" prevents new leave applications and new balance allocations for this category, while preserving historical balances.`
              : `Activating "${toggleTarget?.name}" makes it eligible for employee requests and automatic balance initialization.`}
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setToggleTarget(null)} disabled={actionBusy} color="inherit">
            Cancel
          </Button>
          <Button
            onClick={handleConfirmStatusToggle}
            variant="contained"
            color={toggleTarget?.active ? 'warning' : 'success'}
            disabled={actionBusy}
          >
            {actionBusy ? 'Updating...' : toggleTarget?.active ? 'Deactivate' : 'Activate'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Delete Confirmation */}
      <Dialog
        open={Boolean(deleteTarget)}
        onClose={() => !actionBusy && setDeleteTarget(null)}
        maxWidth="xs"
        fullWidth
        aria-labelledby="delete-leave-type-dialog-title"
      >
        <DialogTitle
          id="delete-leave-type-dialog-title"
          sx={{ fontFamily: '"Playfair Display", Georgia, serif' }}
        >
          Delete Leave Type?
        </DialogTitle>
        <DialogContent>
          <DialogContentText variant="body2">
            Are you sure you want to permanently delete <strong>{deleteTarget?.name}</strong>? If
            any employee balances or leave requests reference this type, deletion will be blocked
            and you should deactivate it instead.
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setDeleteTarget(null)} disabled={actionBusy} color="inherit">
            Cancel
          </Button>
          <Button
            onClick={handleConfirmDelete}
            variant="contained"
            color="error"
            disabled={actionBusy}
          >
            {actionBusy ? 'Deleting...' : 'Delete Permanently'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

export default LeaveTypeManagement;
