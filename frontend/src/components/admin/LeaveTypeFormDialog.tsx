import React, { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  InputAdornment,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import CategoryOutlinedIcon from '@mui/icons-material/CategoryOutlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import apiClient from '../../api/client';
import { LeaveType, LeaveTypeRequest } from '../../types';
import { parseApiError } from '../../utils/organizationUtils';
import { useNotification } from '../../context/NotificationContext';

interface LeaveTypeFormDialogProps {
  open: boolean;
  leaveType: LeaveType | null;
  onClose: () => void;
  onSaved: (saved: LeaveType, isEdit: boolean) => void;
}

export const LeaveTypeFormDialog: React.FC<LeaveTypeFormDialogProps> = ({
  open,
  leaveType,
  onClose,
  onSaved,
}) => {
  const { showSuccess, showError } = useNotification();
  const isEdit = Boolean(leaveType);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [defaultDays, setDefaultDays] = useState('15');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFieldErrors({});
    setSubmitError(null);

    if (leaveType) {
      setName(leaveType.name || '');
      setDescription(leaveType.description || '');
      setDefaultDays(String(leaveType.defaultDays ?? 1));
    } else {
      setName('');
      setDescription('');
      setDefaultDays('15');
    }
  }, [open, leaveType]);

  const validate = (): boolean => {
    const errors: Record<string, string> = {};
    const trimmedName = name.trim();
    const trimmedDesc = description.trim();
    const daysNum = Number(defaultDays);

    if (!trimmedName) errors.name = 'Leave type name is required';
    else if (trimmedName.length > 100) errors.name = 'Name must not exceed 100 characters';

    if (trimmedDesc.length > 255) errors.description = 'Description must not exceed 255 characters';

    if (!defaultDays || Number.isNaN(daysNum) || !Number.isInteger(daysNum)) {
      errors.defaultDays = 'Default days must be a whole number';
    } else if (daysNum < 1 || daysNum > 365) {
      errors.defaultDays = 'Default days must be between 1 and 365';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setSubmitting(true);
    setSubmitError(null);

    const payload: LeaveTypeRequest = {
      name: name.trim(),
      description: description.trim() || undefined,
      defaultDays: Number(defaultDays),
    };

    try {
      const response =
        isEdit && leaveType
          ? await apiClient.put<LeaveType>(`/api/leave-types/${leaveType.id}`, payload)
          : await apiClient.post<LeaveType>('/api/leave-types', payload);

      const saved = response.data;
      showSuccess(
        isEdit
          ? `Updated leave type "${saved.name}".`
          : `Created leave type "${saved.name}" (${saved.defaultDays} default days).`
      );
      onSaved(saved, isEdit);
      onClose();
    } catch (err) {
      const parsed = parseApiError(
        err,
        isEdit ? 'Unable to update leave type.' : 'Unable to create leave type.'
      );
      setFieldErrors(parsed.fieldErrors);
      setSubmitError(parsed.message);
      showError(parsed.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={() => !submitting && onClose()}
      maxWidth="sm"
      fullWidth
      aria-labelledby="leave-type-form-dialog-title"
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
        id="leave-type-form-dialog-header"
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
            {isEdit ? <EditOutlinedIcon fontSize="small" /> : <CategoryOutlinedIcon fontSize="small" />}
          </Box>
          <Box>
            <Typography
              id="leave-type-form-dialog-title"
              component="h2"
              variant="h6"
              sx={{
                color: '#FAF9F6',
                fontFamily: '"Playfair Display", Georgia, serif',
                fontSize: '1.15rem',
              }}
            >
              {isEdit ? `Edit Leave Type — ${leaveType?.name}` : 'Create Leave Policy Type'}
            </Typography>
            <Typography variant="caption" sx={{ color: '#9CA3AF' }}>
              Configure category metadata and annual baseline quota
            </Typography>
          </Box>
        </Stack>
        <IconButton
          size="small"
          onClick={onClose}
          disabled={submitting}
          aria-label="Close leave type dialog"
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

            <Box
              sx={{
                p: 2.5,
                borderRadius: '10px',
                backgroundColor: '#FFFFFF',
                border: '1px solid #EAE6DF',
              }}
            >
              <Stack spacing={2}>
                <TextField
                  label="Leave Type Name"
                  required
                  fullWidth
                  size="small"
                  placeholder="e.g. Annual Leave, Sabbatical, Bereavement"
                  value={name}
                  onChange={(e) => {
                    setName(e.target.value);
                    if (fieldErrors.name) setFieldErrors((p) => ({ ...p, name: '' }));
                    if (submitError) setSubmitError(null);
                  }}
                  error={Boolean(fieldErrors.name)}
                  helperText={fieldErrors.name || 'Must be unique across the organization (max 100 chars)'}
                />

                <TextField
                  label="Default Annual Allowance"
                  type="number"
                  required
                  fullWidth
                  size="small"
                  value={defaultDays}
                  onChange={(e) => {
                    setDefaultDays(e.target.value);
                    if (fieldErrors.defaultDays) setFieldErrors((p) => ({ ...p, defaultDays: '' }));
                  }}
                  error={Boolean(fieldErrors.defaultDays)}
                  helperText={
                    fieldErrors.defaultDays ||
                    'Used automatically when initializing annual balances (1–365 days)'
                  }
                  InputProps={{
                    endAdornment: <InputAdornment position="end">days / yr</InputAdornment>,
                  }}
                  inputProps={{ min: 1, max: 365 }}
                />

                <TextField
                  label="Policy Description"
                  fullWidth
                  multiline
                  rows={3}
                  size="small"
                  placeholder="Describe eligibility rules, carryover policy, or documentation requirements..."
                  value={description}
                  onChange={(e) => {
                    setDescription(e.target.value);
                    if (fieldErrors.description) setFieldErrors((p) => ({ ...p, description: '' }));
                  }}
                  error={Boolean(fieldErrors.description)}
                  helperText={fieldErrors.description || `${description.length}/255 characters`}
                />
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
          }}
        >
          <Button onClick={onClose} disabled={submitting} color="inherit">
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={submitting}
            startIcon={submitting ? <CircularProgress size={16} color="inherit" /> : undefined}
            sx={{
              backgroundColor: '#111315',
              color: '#FAF9F6',
              px: 3,
              '&:hover': { backgroundColor: '#23272C' },
            }}
          >
            {submitting ? 'Saving...' : isEdit ? 'Save Changes' : 'Create Leave Type'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
};

export default LeaveTypeFormDialog;
