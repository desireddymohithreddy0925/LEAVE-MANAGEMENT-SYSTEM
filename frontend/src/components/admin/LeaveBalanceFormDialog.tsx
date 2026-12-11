import React, { useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Grid,
  IconButton,
  InputAdornment,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import apiClient from '../../api/client';
import { Employee, LeaveBalance, LeaveBalanceRequest, LeaveType } from '../../types';
import { formatEmployeeName, parseApiError } from '../../utils/organizationUtils';
import { useNotification } from '../../context/NotificationContext';

interface LeaveBalanceFormDialogProps {
  open: boolean;
  balance: LeaveBalance | null;
  employees: Employee[];
  leaveTypes: LeaveType[];
  defaultEmployeeId?: number;
  defaultYear?: number;
  onClose: () => void;
  onSaved: (saved: LeaveBalance, isEdit: boolean) => void;
}

export const LeaveBalanceFormDialog: React.FC<LeaveBalanceFormDialogProps> = ({
  open,
  balance,
  employees,
  leaveTypes,
  defaultEmployeeId,
  defaultYear,
  onClose,
  onSaved,
}) => {
  const { showSuccess, showError } = useNotification();
  const isEdit = Boolean(balance);
  const currentYear = defaultYear || new Date().getFullYear();

  const [employeeId, setEmployeeId] = useState('');
  const [leaveTypeId, setLeaveTypeId] = useState('');
  const [year, setYear] = useState(String(currentYear));
  const [total, setTotal] = useState('');
  const [available, setAvailable] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const activeLeaveTypes = useMemo(
    () => leaveTypes.filter((lt) => lt.active),
    [leaveTypes]
  );

  useEffect(() => {
    if (!open) return;
    setFieldErrors({});
    setSubmitError(null);

    if (balance) {
      setEmployeeId(balance.employee?.id ? String(balance.employee.id) : '');
      setLeaveTypeId(balance.leaveType?.id ? String(balance.leaveType.id) : '');
      setYear(String(balance.year || currentYear));
      const existingTotal = balance.total ?? balance.totalDays ?? 0;
      const existingAvail = balance.available ?? balance.availableDays ?? 0;
      setTotal(String(existingTotal));
      setAvailable(String(existingAvail));
    } else {
      const initialType = activeLeaveTypes[0];
      setEmployeeId(defaultEmployeeId ? String(defaultEmployeeId) : '');
      setLeaveTypeId(initialType ? String(initialType.id) : '');
      setYear(String(currentYear));
      const initialQuota = initialType ? String(initialType.defaultDays) : '10';
      setTotal(initialQuota);
      setAvailable(initialQuota);
    }
  }, [open, balance, activeLeaveTypes, defaultEmployeeId, currentYear]);

  const handleSelectLeaveType = (nextTypeId: string) => {
    setLeaveTypeId(nextTypeId);
    const matched = leaveTypes.find((lt) => String(lt.id) === nextTypeId);
    if (!isEdit && matched) {
      setTotal(String(matched.defaultDays));
      setAvailable(String(matched.defaultDays));
    }
  };

  const currentUsed = balance ? (balance.used ?? balance.usedDays ?? 0) : 0;

  const validate = (): boolean => {
    const errors: Record<string, string> = {};
    const totalNum = Number(total);
    const availNum = Number(available);
    const yearNum = Number(year);

    if (!isEdit) {
      if (!employeeId) errors.employeeId = 'Select an employee';
      if (!leaveTypeId) errors.leaveTypeId = 'Select an active leave type';
      if (!year || Number.isNaN(yearNum) || yearNum < 1900 || yearNum > 2100) {
        errors.year = 'Enter a valid year (1900–2100)';
      }
    }

    if (total === '' || Number.isNaN(totalNum) || !Number.isInteger(totalNum)) {
      errors.total = 'Total days must be a whole number';
    } else if (totalNum < 0 || totalNum > 365) {
      errors.total = 'Total days must be between 0 and 365';
    }

    if (available === '' || Number.isNaN(availNum) || !Number.isInteger(availNum)) {
      errors.available = 'Available days must be a whole number';
    } else if (availNum < 0 || availNum > 365) {
      errors.available = 'Available days must be between 0 and 365';
    }

    if (!errors.total && !errors.available) {
      if (availNum > totalNum) {
        errors.available = 'Available days cannot exceed total days';
      } else if (!isEdit && availNum !== totalNum) {
        errors.available = 'Initial available days must equal total days when creating a balance';
      } else if (isEdit && currentUsed + availNum > totalNum) {
        errors.available = `Used (${currentUsed}) + Available (${availNum}) cannot exceed Total (${totalNum})`;
      }
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setSubmitting(true);
    setSubmitError(null);

    try {
      let saved: LeaveBalance;
      if (isEdit && balance) {
        const payload: LeaveBalanceRequest = {
          total: Number(total),
          available: Number(available),
        };
        const res = await apiClient.put<LeaveBalance>(`/api/leave-balances/${balance.id}`, payload);
        saved = res.data;
        showSuccess(
          `Updated ${saved.leaveType?.name || 'leave'} balance (${saved.available ?? saved.availableDays}/${saved.total ?? saved.totalDays} days).`
        );
      } else {
        const payload: LeaveBalanceRequest = {
          employeeId: Number(employeeId),
          leaveTypeId: Number(leaveTypeId),
          year: Number(year),
          total: Number(total),
          available: Number(available),
        };
        const res = await apiClient.post<LeaveBalance>('/api/leave-balances', payload);
        saved = res.data;
        showSuccess(
          `Allocated ${saved.total ?? saved.totalDays} days of ${saved.leaveType?.name} for ${saved.year}.`
        );
      }
      onSaved(saved, isEdit);
      onClose();
    } catch (err) {
      const parsed = parseApiError(
        err,
        isEdit ? 'Unable to update leave balance.' : 'Unable to allocate leave balance.'
      );
      setFieldErrors(parsed.fieldErrors);
      setSubmitError(parsed.message);
      showError(parsed.message);
    } finally {
      setSubmitting(false);
    }
  };

  const sortedEmployees = useMemo(
    () =>
      [...employees].sort((a, b) => formatEmployeeName(a).localeCompare(formatEmployeeName(b))),
    [employees]
  );

  return (
    <Dialog
      open={open}
      onClose={() => !submitting && onClose()}
      maxWidth="sm"
      fullWidth
      aria-labelledby="leave-balance-form-dialog-title"
      PaperProps={{
        sx: {
          borderRadius: '12px',
          border: '1px solid #EAE6DF',
          boxShadow: '0 24px 48px rgba(17, 19, 21, 0.15)',
        },
      }}
    >
      <DialogTitle
        component="div"
        id="leave-balance-form-dialog-header"
        sx={{
          backgroundColor: '#111315',
          color: '#FAF9F6',
          py: 2.25,
          px: 3,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <Stack direction="row" spacing={1.5} alignItems="center">
          <Box
            sx={{
              width: 36,
              height: 36,
              borderRadius: '8px',
              backgroundColor: 'rgba(184, 151, 108, 0.16)',
              border: '1px solid rgba(184, 151, 108, 0.35)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              color: '#C8A882',
            }}
          >
            {isEdit ? (
              <EditOutlinedIcon fontSize="small" />
            ) : (
              <AccountBalanceWalletOutlinedIcon fontSize="small" />
            )}
          </Box>
          <Box>
            <Typography
              id="leave-balance-form-dialog-title"
              component="h2"
              variant="h6"
              sx={{
                color: '#FAF9F6',
                fontFamily: '"Playfair Display", Georgia, serif',
                fontSize: '1.15rem',
              }}
            >
              {isEdit ? 'Adjust Leave Balance' : 'Allocate Leave Balance'}
            </Typography>
            <Typography variant="caption" sx={{ color: '#9CA3AF' }}>
              {isEdit && balance
                ? `${formatEmployeeName(balance.employee)} · ${balance.leaveType?.name} (${balance.year})`
                : 'Assign annual leave entitlement for a specific employee and category'}
            </Typography>
          </Box>
        </Stack>
        <IconButton
          size="small"
          onClick={onClose}
          disabled={submitting}
          aria-label="Close leave balance dialog"
          sx={{ color: '#9CA3AF', '&:hover': { color: '#FAF9F6' } }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <form onSubmit={handleSubmit} noValidate>
        <DialogContent sx={{ p: 3, backgroundColor: '#FAF9F6' }}>
          <Stack spacing={2.25}>
            {submitError && (
              <Alert severity="error" sx={{ borderRadius: '8px' }}>
                {submitError}
              </Alert>
            )}

            {isEdit && balance && (
              <Box
                sx={{
                  p: 2,
                  borderRadius: '10px',
                  backgroundColor: '#FFFFFF',
                  border: '1px solid #EAE6DF',
                }}
              >
                <Stack direction="row" justifyContent="space-between" alignItems="center" flexWrap="wrap" gap={1}>
                  <Box>
                    <Typography variant="subtitle2" sx={{ fontWeight: 600 }}>
                      {formatEmployeeName(balance.employee)}
                    </Typography>
                    <Typography variant="caption" sx={{ color: '#6B7280' }}>
                      {balance.leaveType?.name} · Year {balance.year}
                    </Typography>
                  </Box>
                  <Chip
                    size="small"
                    label={`Already Used: ${currentUsed} day(s)`}
                    sx={{
                      backgroundColor: '#FDF8EB',
                      color: '#8C6B1C',
                      border: '1px solid #F4E3B8',
                      fontWeight: 600,
                    }}
                  />
                </Stack>
              </Box>
            )}

            <Box
              sx={{
                p: 2.5,
                borderRadius: '10px',
                backgroundColor: '#FFFFFF',
                border: '1px solid #EAE6DF',
              }}
            >
              <Grid container spacing={2}>
                {!isEdit && (
                  <>
                    <Grid item xs={12}>
                      <TextField
                        select
                        required
                        fullWidth
                        size="small"
                        label="Employee"
                        value={employeeId}
                        onChange={(e) => {
                          setEmployeeId(e.target.value);
                          if (fieldErrors.employeeId) {
                            setFieldErrors((p) => ({ ...p, employeeId: '' }));
                          }
                        }}
                        error={Boolean(fieldErrors.employeeId)}
                        helperText={fieldErrors.employeeId}
                      >
                        {sortedEmployees.map((emp) => (
                          <MenuItem key={emp.id} value={String(emp.id)}>
                            {formatEmployeeName(emp)} ({emp.employeeCode})
                            {emp.department?.name ? ` — ${emp.department.name}` : ''}
                          </MenuItem>
                        ))}
                      </TextField>
                    </Grid>

                    <Grid item xs={12} sm={8}>
                      <TextField
                        select
                        required
                        fullWidth
                        size="small"
                        label="Active Leave Type"
                        value={leaveTypeId}
                        onChange={(e) => handleSelectLeaveType(e.target.value)}
                        error={Boolean(fieldErrors.leaveTypeId)}
                        helperText={
                          fieldErrors.leaveTypeId ||
                          (activeLeaveTypes.length === 0
                            ? 'Activate or create a leave type first'
                            : 'Only active leave types can receive new allocations')
                        }
                      >
                        {activeLeaveTypes.map((lt) => (
                          <MenuItem key={lt.id} value={String(lt.id)}>
                            {lt.name} (Default: {lt.defaultDays} days)
                          </MenuItem>
                        ))}
                      </TextField>
                    </Grid>

                    <Grid item xs={12} sm={4}>
                      <TextField
                        required
                        fullWidth
                        size="small"
                        type="number"
                        label="Calendar Year"
                        value={year}
                        onChange={(e) => setYear(e.target.value)}
                        error={Boolean(fieldErrors.year)}
                        helperText={fieldErrors.year}
                        inputProps={{ min: 1900, max: 2100 }}
                      />
                    </Grid>
                  </>
                )}

                <Grid item xs={12} sm={6}>
                  <TextField
                    required
                    fullWidth
                    size="small"
                    type="number"
                    label="Total Annual Quota"
                    value={total}
                    onChange={(e) => {
                      const nextTotal = e.target.value;
                      setTotal(nextTotal);
                      if (!isEdit) {
                        setAvailable(nextTotal);
                      }
                      if (fieldErrors.total) setFieldErrors((p) => ({ ...p, total: '' }));
                    }}
                    error={Boolean(fieldErrors.total)}
                    helperText={fieldErrors.total || 'Maximum entitlement for the year'}
                    InputProps={{
                      endAdornment: <InputAdornment position="end">days</InputAdornment>,
                    }}
                    inputProps={{ min: 0, max: 365 }}
                  />
                </Grid>

                <Grid item xs={12} sm={6}>
                  <TextField
                    required
                    fullWidth
                    size="small"
                    type="number"
                    label="Available Balance"
                    value={available}
                    disabled={!isEdit}
                    onChange={(e) => {
                      setAvailable(e.target.value);
                      if (fieldErrors.available) setFieldErrors((p) => ({ ...p, available: '' }));
                    }}
                    error={Boolean(fieldErrors.available)}
                    helperText={
                      fieldErrors.available ||
                      (isEdit
                        ? `Must keep used (${currentUsed}) + available <= total`
                        : 'Matches total quota upon creation')
                    }
                    InputProps={{
                      endAdornment: <InputAdornment position="end">days</InputAdornment>,
                    }}
                    inputProps={{ min: 0, max: 365 }}
                  />
                </Grid>
              </Grid>
            </Box>
          </Stack>
        </DialogContent>

        <DialogActions
          sx={{
            px: 3,
            py: 2,
            backgroundColor: '#FFFFFF',
            borderTop: '1px solid #EAE6DF',
          }}
        >
          <Button onClick={onClose} disabled={submitting} color="inherit">
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={submitting || (!isEdit && activeLeaveTypes.length === 0)}
            startIcon={submitting ? <CircularProgress size={16} color="inherit" /> : undefined}
            sx={{
              backgroundColor: '#111315',
              color: '#FAF9F6',
              px: 3,
              '&:hover': { backgroundColor: '#23272C' },
            }}
          >
            {submitting ? 'Saving...' : isEdit ? 'Update Balance' : 'Allocate Balance'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
};

export default LeaveBalanceFormDialog;
