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
  IconButton,
  LinearProgress,
  MenuItem,
  Radio,
  RadioGroup,
  FormControlLabel,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import AutoFixHighOutlinedIcon from '@mui/icons-material/AutoFixHighOutlined';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import apiClient from '../../api/client';
import { Department, Employee, LeaveBalance, LeaveType } from '../../types';
import { formatEmployeeName, parseApiError } from '../../utils/organizationUtils';
import { useNotification } from '../../context/NotificationContext';

interface InitializeBalancesDialogProps {
  open: boolean;
  employees: Employee[];
  departments: Department[];
  leaveTypes: LeaveType[];
  defaultEmployeeId?: number;
  defaultYear?: number;
  onClose: () => void;
  onInitialized: (targetEmployeeId?: number, targetYear?: number) => void;
}

type ScopeMode = 'SINGLE' | 'DEPARTMENT';

export const InitializeBalancesDialog: React.FC<InitializeBalancesDialogProps> = ({
  open,
  employees,
  departments,
  leaveTypes,
  defaultEmployeeId,
  defaultYear,
  onClose,
  onInitialized,
}) => {
  const { showSuccess, showError } = useNotification();
  const initialYear = defaultYear || new Date().getFullYear();

  const [scope, setScope] = useState<ScopeMode>('SINGLE');
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('');
  const [selectedDepartmentId, setSelectedDepartmentId] = useState<string>('');
  const [targetYear, setTargetYear] = useState<string>(String(initialYear));
  const [running, setRunning] = useState<boolean>(false);
  const [progress, setProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 });
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [resultSummary, setResultSummary] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setErrorMsg(null);
    setResultSummary(null);
    setProgress({ done: 0, total: 0 });
    setScope('SINGLE');
    setSelectedEmployeeId(defaultEmployeeId ? String(defaultEmployeeId) : '');
    setSelectedDepartmentId(departments[0]?.id ? String(departments[0].id) : '');
    setTargetYear(String(defaultYear || new Date().getFullYear()));
  }, [open, defaultEmployeeId, defaultYear, departments]);

  const activeLeaveTypes = useMemo(
    () => leaveTypes.filter((lt) => lt.active),
    [leaveTypes]
  );

  const sortedEmployees = useMemo(
    () =>
      [...employees].sort((a, b) => formatEmployeeName(a).localeCompare(formatEmployeeName(b))),
    [employees]
  );

  const handleRun = async () => {
    const yearNum = Number(targetYear);
    if (!targetYear || Number.isNaN(yearNum) || yearNum < 1900 || yearNum > 2100) {
      setErrorMsg('Enter a valid calendar year between 1900 and 2100.');
      return;
    }

    if (activeLeaveTypes.length === 0) {
      setErrorMsg('No active leave types exist. Activate at least one leave type first.');
      return;
    }

    setRunning(true);
    setErrorMsg(null);
    setResultSummary(null);

    try {
      if (scope === 'SINGLE') {
        if (!selectedEmployeeId) {
          setErrorMsg('Please select an employee.');
          setRunning(false);
          return;
        }
        const empId = Number(selectedEmployeeId);
        setProgress({ done: 0, total: 1 });
        const res = await apiClient.post<LeaveBalance[]>(
          `/api/leave-balances/employee/${empId}/initialize`,
          null,
          { params: { year: yearNum } }
        );
        setProgress({ done: 1, total: 1 });
        const count = res.data?.length ?? 0;
        const empName =
          formatEmployeeName(employees.find((e) => e.id === empId)) || `Employee #${empId}`;
        const msg = `Initialized ${count} leave balance record(s) for ${empName} (${yearNum}).`;
        showSuccess(msg);
        onInitialized(empId, yearNum);
        onClose();
        return;
      }

      // DEPARTMENT batch mode using existing /api/departments/{id}/employees + per-employee /initialize
      if (!selectedDepartmentId) {
        setErrorMsg('Please select a department.');
        setRunning(false);
        return;
      }

      const deptRes = await apiClient.get<Employee[]>(
        `/api/departments/${selectedDepartmentId}/employees`
      );
      const activeStaff = (deptRes.data || []).filter((e) => e.status === 'ACTIVE');

      if (activeStaff.length === 0) {
        setErrorMsg('Selected department has no ACTIVE employees to initialize.');
        setRunning(false);
        return;
      }

      setProgress({ done: 0, total: activeStaff.length });
      let succeeded = 0;
      const failedNames: string[] = [];

      for (let idx = 0; idx < activeStaff.length; idx += 1) {
        const emp = activeStaff[idx];
        try {
          await apiClient.post<LeaveBalance[]>(
            `/api/leave-balances/employee/${emp.id}/initialize`,
            null,
            { params: { year: yearNum } }
          );
          succeeded += 1;
        } catch {
          failedNames.push(formatEmployeeName(emp));
        }
        setProgress({ done: idx + 1, total: activeStaff.length });
      }

      const deptName =
        departments.find((d) => String(d.id) === selectedDepartmentId)?.name || 'Department';
      if (failedNames.length === 0) {
        showSuccess(
          `Initialized ${yearNum} leave balances for all ${succeeded} ACTIVE member(s) in ${deptName}.`
        );
        onInitialized(undefined, yearNum);
        onClose();
      } else {
        const msg = `Initialized ${succeeded}/${activeStaff.length} employees in ${deptName}. Failed: ${failedNames.join(', ')}.`;
        setResultSummary(msg);
        showError(msg);
        onInitialized(undefined, yearNum);
      }
    } catch (err) {
      const parsed = parseApiError(err, 'Unable to initialize leave balances.');
      setErrorMsg(parsed.message);
      showError(parsed.message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => !running && onClose()}
      maxWidth="sm"
      fullWidth
      aria-labelledby="initialize-balances-dialog-title"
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
        id="initialize-balances-dialog-header"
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
            <AutoFixHighOutlinedIcon fontSize="small" />
          </Box>
          <Box>
            <Typography
              id="initialize-balances-dialog-title"
              component="h2"
              variant="h6"
              sx={{
                color: '#FAF9F6',
                fontFamily: '"Playfair Display", Georgia, serif',
                fontSize: '1.15rem',
              }}
            >
              Initialize Annual Leave Balances
            </Typography>
            <Typography variant="caption" sx={{ color: '#9CA3AF' }}>
              Provision missing active leave categories using configured default quotas
            </Typography>
          </Box>
        </Stack>
        <IconButton
          size="small"
          onClick={onClose}
          disabled={running}
          aria-label="Close initialize leave balances dialog"
          sx={{ color: '#9CA3AF', '&:hover': { color: '#FAF9F6' } }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent sx={{ p: 3, backgroundColor: '#FAF9F6' }}>
        <Stack spacing={2.25}>
          {errorMsg && (
            <Alert severity="error" sx={{ borderRadius: '8px' }}>
              {errorMsg}
            </Alert>
          )}
          {resultSummary && (
            <Alert severity="warning" sx={{ borderRadius: '8px' }}>
              {resultSummary}
            </Alert>
          )}

          {/* Scope Selector */}
          <Box
            sx={{
              p: 2.25,
              borderRadius: '10px',
              backgroundColor: '#FFFFFF',
              border: '1px solid #EAE6DF',
            }}
          >
            <Typography
              variant="overline"
              sx={{ color: '#8C6E45', fontWeight: 700, letterSpacing: '0.09em', display: 'block', mb: 1 }}
            >
              Initialization Target
            </Typography>
            <RadioGroup
              row
              value={scope}
              onChange={(e) => setScope(e.target.value as ScopeMode)}
              sx={{ mb: 2 }}
            >
              <FormControlLabel value="SINGLE" control={<Radio size="small" />} label="Single Employee" />
              <FormControlLabel
                value="DEPARTMENT"
                control={<Radio size="small" />}
                label="All Active Staff in Department"
              />
            </RadioGroup>

            <Stack spacing={2}>
              {scope === 'SINGLE' ? (
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="Select Employee"
                  value={selectedEmployeeId}
                  onChange={(e) => setSelectedEmployeeId(e.target.value)}
                  disabled={running}
                >
                  {sortedEmployees.map((emp) => (
                    <MenuItem key={emp.id} value={String(emp.id)}>
                      {formatEmployeeName(emp)} ({emp.employeeCode})
                      {emp.department?.name ? ` — ${emp.department.name}` : ''}
                    </MenuItem>
                  ))}
                </TextField>
              ) : (
                <TextField
                  select
                  fullWidth
                  size="small"
                  label="Select Department"
                  value={selectedDepartmentId}
                  onChange={(e) => setSelectedDepartmentId(e.target.value)}
                  disabled={running}
                >
                  {departments.map((d) => (
                    <MenuItem key={d.id} value={String(d.id)}>
                      {d.name}
                    </MenuItem>
                  ))}
                </TextField>
              )}

              <TextField
                fullWidth
                size="small"
                type="number"
                label="Target Calendar Year"
                value={targetYear}
                onChange={(e) => setTargetYear(e.target.value)}
                disabled={running}
                inputProps={{ min: 1900, max: 2100 }}
                helperText="Safe & idempotent: existing balances for this year are preserved untouched."
              />
            </Stack>
          </Box>

          {/* Active Leave Types Preview */}
          <Box
            sx={{
              p: 2.25,
              borderRadius: '10px',
              backgroundColor: '#FFFFFF',
              border: '1px solid #EAE6DF',
            }}
          >
            <Typography
              variant="overline"
              sx={{ color: '#8C6E45', fontWeight: 700, letterSpacing: '0.09em', display: 'block', mb: 1 }}
            >
              Active Leave Policies Applied ({activeLeaveTypes.length})
            </Typography>
            {activeLeaveTypes.length === 0 ? (
              <Typography variant="body2" color="error">
                No active leave types configured.
              </Typography>
            ) : (
              <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                {activeLeaveTypes.map((lt) => (
                  <Chip
                    key={lt.id}
                    size="small"
                    icon={<CheckCircleOutlineIcon sx={{ fontSize: '14px !important', color: '#235A36 !important' }} />}
                    label={`${lt.name}: ${lt.defaultDays}d`}
                    sx={{
                      backgroundColor: '#FAF9F6',
                      border: '1px solid #EAE6DF',
                      fontWeight: 500,
                    }}
                  />
                ))}
              </Stack>
            )}
          </Box>

          {running && progress.total > 0 && (
            <Box>
              <Stack direction="row" justifyContent="space-between" sx={{ mb: 0.5 }}>
                <Typography variant="caption" sx={{ fontWeight: 600 }}>
                  Initializing balances...
                </Typography>
                <Typography variant="caption" sx={{ color: '#6B7280' }}>
                  {progress.done} / {progress.total}
                </Typography>
              </Stack>
              <LinearProgress
                variant="determinate"
                value={(progress.done / progress.total) * 100}
                sx={{
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: '#EAE6DF',
                  '& .MuiLinearProgress-bar': { backgroundColor: '#B8976C' },
                }}
              />
            </Box>
          )}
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
        <Button onClick={onClose} disabled={running} color="inherit">
          Cancel
        </Button>
        <Button
          variant="contained"
          onClick={handleRun}
          disabled={running || activeLeaveTypes.length === 0}
          startIcon={running ? <CircularProgress size={16} color="inherit" /> : <AutoFixHighOutlinedIcon />}
          sx={{
            backgroundColor: '#111315',
            color: '#FAF9F6',
            px: 3,
            '&:hover': { backgroundColor: '#23272C' },
          }}
        >
          {running ? 'Initializing...' : 'Run Initialization'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default InitializeBalancesDialog;
