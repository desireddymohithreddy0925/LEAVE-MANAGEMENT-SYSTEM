import React, { useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  MenuItem,
  Typography,
  Alert,
  Stack,
  Box,
  Chip,
  CircularProgress,
  IconButton,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import SupervisorAccountOutlinedIcon from '@mui/icons-material/SupervisorAccountOutlined';
import ArrowForwardIcon from '@mui/icons-material/ArrowForward';
import apiClient from '../../api/client';
import { Department, Employee } from '../../types';
import { formatEmployeeName, parseApiError } from '../../utils/organizationUtils';
import { useNotification } from '../../context/NotificationContext';

export type ManagerAssignmentTarget =
  | { type: 'employee'; employee: Employee }
  | { type: 'department'; department: Department }
  | null;

interface ManagerAssignDialogProps {
  target: ManagerAssignmentTarget;
  candidateManagers: Employee[];
  onClose: () => void;
  onAssigned: () => void;
}

export const ManagerAssignDialog: React.FC<ManagerAssignDialogProps> = ({
  target,
  candidateManagers,
  onClose,
  onAssigned,
}) => {
  const { showSuccess, showError } = useNotification();
  const [selectedManagerId, setSelectedManagerId] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!target) return;
    setErrorMsg(null);
    if (target.type === 'employee') {
      setSelectedManagerId(target.employee.managerId ? String(target.employee.managerId) : '');
    } else {
      setSelectedManagerId(target.department.managerId ? String(target.department.managerId) : '');
    }
  }, [target]);

  const eligibleManagers = useMemo(() => {
    if (!target) return [];
    return candidateManagers
      .filter((emp) => {
        if (emp.status !== 'ACTIVE') return false;
        if (target.type === 'employee' && emp.id === target.employee.id) return false;
        return true;
      })
      .sort((a, b) => formatEmployeeName(a).localeCompare(formatEmployeeName(b)));
  }, [candidateManagers, target]);

  const isTargetInactiveEmployee =
    target?.type === 'employee' && target.employee.status !== 'ACTIVE';

  const currentManagerLabel = useMemo(() => {
    if (!target) return 'Unassigned';
    return target.type === 'employee'
      ? target.employee.managerName || 'Unassigned'
      : target.department.managerName || 'Unassigned';
  }, [target]);

  const selectedManagerLabel = useMemo(() => {
    if (!selectedManagerId) return 'Unassigned';
    const match = eligibleManagers.find((m) => String(m.id) === selectedManagerId);
    return match ? formatEmployeeName(match) : 'Selected Manager';
  }, [eligibleManagers, selectedManagerId]);

  const handleConfirm = async () => {
    if (!target) return;
    setSubmitting(true);
    setErrorMsg(null);

    const params = selectedManagerId ? { managerId: Number(selectedManagerId) } : {};

    try {
      if (target.type === 'employee') {
        await apiClient.patch<Employee>(
          `/api/employees/${target.employee.id}/manager`,
          null,
          { params }
        );
        showSuccess(
          selectedManagerId
            ? `Assigned ${selectedManagerLabel} as reporting manager for ${formatEmployeeName(target.employee)}.`
            : `Removed reporting manager assignment for ${formatEmployeeName(target.employee)}.`
        );
      } else {
        await apiClient.patch<Department>(
          `/api/departments/${target.department.id}/manager`,
          null,
          { params }
        );
        showSuccess(
          selectedManagerId
            ? `Assigned ${selectedManagerLabel} as head of ${target.department.name}.`
            : `Removed department manager from ${target.department.name}.`
        );
      }
      onAssigned();
      onClose();
    } catch (err) {
      const parsed = parseApiError(err, 'Unable to update manager assignment.');
      setErrorMsg(parsed.message);
      showError(parsed.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={Boolean(target)}
      onClose={() => !submitting && onClose()}
      maxWidth="sm"
      fullWidth
      aria-labelledby="manager-assign-dialog-title"
      PaperProps={{
        sx: {
          borderRadius: '12px',
          border: '1px solid #EAE6DF',
          boxShadow: '0 24px 48px rgba(17, 19, 21, 0.14)',
        },
      }}
    >
      <DialogTitle
        component="div"
        id="manager-assign-dialog-header"
        sx={{
          backgroundColor: '#111315',
          color: '#FAF9F6',
          py: 2,
          px: 3,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <Stack direction="row" spacing={1.25} alignItems="center">
          <SupervisorAccountOutlinedIcon sx={{ color: '#C8A882' }} />
          <Box>
            <Typography
              id="manager-assign-dialog-title"
              component="h2"
              variant="h6"
              sx={{
                color: '#FAF9F6',
                fontFamily: '"Playfair Display", Georgia, serif',
                fontSize: '1.1rem',
              }}
            >
              {target?.type === 'department' ? 'Assign Department Head' : 'Assign Reporting Manager'}
            </Typography>
            <Typography variant="caption" sx={{ color: '#9CA3AF' }}>
              {target?.type === 'department'
                ? target.department.name
                : target?.type === 'employee'
                ? `${formatEmployeeName(target.employee)} (${target.employee.employeeCode})`
                : ''}
            </Typography>
          </Box>
        </Stack>
        <IconButton
          size="small"
          onClick={onClose}
          disabled={submitting}
          aria-label="Close manager assignment dialog"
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

          {isTargetInactiveEmployee && (
            <Alert severity="warning" sx={{ borderRadius: '8px' }}>
              This employee is currently <strong>INACTIVE</strong>. Activate the employee first before
              assigning a reporting manager.
            </Alert>
          )}

          <Box
            sx={{
              p: 2,
              backgroundColor: '#FFFFFF',
              border: '1px solid #EAE6DF',
              borderRadius: '8px',
            }}
          >
            <Typography variant="caption" sx={{ color: '#6B7280', fontWeight: 600, display: 'block', mb: 1 }}>
              ASSIGNMENT PREVIEW
            </Typography>
            <Stack direction="row" spacing={1.25} alignItems="center" flexWrap="wrap" useFlexGap>
              <Chip
                size="small"
                label={currentManagerLabel}
                sx={{ backgroundColor: '#F3F4F6', color: '#374151', fontWeight: 500 }}
              />
              <ArrowForwardIcon sx={{ fontSize: 16, color: '#B8976C' }} />
              <Chip
                size="small"
                label={selectedManagerLabel}
                sx={{
                  backgroundColor: selectedManagerId ? '#FDF8EB' : '#F3F4F6',
                  color: selectedManagerId ? '#8C6B1C' : '#4B5563',
                  border: selectedManagerId ? '1px solid #E5D3B3' : '1px solid #E5E7EB',
                  fontWeight: 600,
                }}
              />
            </Stack>
          </Box>

          <TextField
            select
            fullWidth
            size="small"
            label={target?.type === 'department' ? 'Department Manager' : 'Reporting Manager'}
            value={selectedManagerId}
            onChange={(e) => {
              setSelectedManagerId(e.target.value);
              if (errorMsg) setErrorMsg(null);
            }}
            disabled={submitting || isTargetInactiveEmployee}
            sx={{ backgroundColor: '#FFFFFF' }}
            helperText={
              target?.type === 'employee'
                ? 'Circular reporting chains and inactive managers are automatically rejected.'
                : 'Select an ACTIVE employee to serve as department head, or leave unassigned.'
            }
          >
            <MenuItem value="">
              <em>Unassigned (Remove Manager)</em>
            </MenuItem>
            {eligibleManagers.map((emp) => (
              <MenuItem key={emp.id} value={String(emp.id)}>
                {formatEmployeeName(emp)} ({emp.employeeCode})
                {emp.department?.name ? ` — ${emp.department.name}` : ''}
              </MenuItem>
            ))}
          </TextField>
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
        <Button onClick={onClose} disabled={submitting} color="inherit" sx={{ color: '#4B5563' }}>
          Cancel
        </Button>
        <Button
          onClick={handleConfirm}
          variant="contained"
          disabled={submitting || isTargetInactiveEmployee}
          startIcon={submitting ? <CircularProgress size={16} color="inherit" /> : undefined}
          sx={{
            backgroundColor: '#111315',
            color: '#FAF9F6',
            '&:hover': { backgroundColor: '#23272C' },
          }}
        >
          {submitting ? 'Updating...' : 'Confirm Assignment'}
        </Button>
      </DialogActions>
    </Dialog>
  );
};

export default ManagerAssignDialog;
