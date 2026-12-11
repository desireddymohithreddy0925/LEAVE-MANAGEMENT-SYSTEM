import React, { useEffect, useMemo, useState } from 'react';
import {
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Grid,
  MenuItem,
  Alert,
  Stack,
  Typography,
  Box,
  CircularProgress,
  InputAdornment,
  IconButton,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import PersonAddAlt1OutlinedIcon from '@mui/icons-material/PersonAddAlt1Outlined';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import apiClient from '../../api/client';
import { Department, Employee, EmployeeRequest } from '../../types';
import { formatEmployeeName, parseApiError } from '../../utils/organizationUtils';
import { useNotification } from '../../context/NotificationContext';

interface EmployeeFormDialogProps {
  open: boolean;
  employee: Employee | null;
  departments: Department[];
  candidateManagers: Employee[];
  defaultDepartmentId?: number;
  onClose: () => void;
  onSaved: (saved: Employee, isEdit: boolean) => void;
}

interface FormState {
  firstName: string;
  lastName: string;
  employeeCode: string;
  email: string;
  phone: string;
  status: 'ACTIVE' | 'INACTIVE';
  salary: string;
  departmentId: string;
  managerId: string;
}

const PHONE_REGEX = /^\+?[0-9\-\s]*$/;
const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const EmployeeFormDialog: React.FC<EmployeeFormDialogProps> = ({
  open,
  employee,
  departments,
  candidateManagers,
  defaultDepartmentId,
  onClose,
  onSaved,
}) => {
  const { showSuccess, showError } = useNotification();
  const isEdit = Boolean(employee);

  const [form, setForm] = useState<FormState>({
    firstName: '',
    lastName: '',
    employeeCode: '',
    email: '',
    phone: '',
    status: 'ACTIVE',
    salary: '',
    departmentId: '',
    managerId: '',
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) return;
    setFieldErrors({});
    setSubmitError(null);

    if (employee) {
      setForm({
        firstName: employee.firstName || '',
        lastName: employee.lastName || '',
        employeeCode: employee.employeeCode || '',
        email: employee.email || '',
        phone: employee.phone || '',
        status: employee.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE',
        salary: employee.salary !== null && employee.salary !== undefined ? String(employee.salary) : '',
        departmentId: employee.department?.id ? String(employee.department.id) : '',
        managerId: employee.managerId ? String(employee.managerId) : '',
      });
    } else {
      setForm({
        firstName: '',
        lastName: '',
        employeeCode: '',
        email: '',
        phone: '',
        status: 'ACTIVE',
        salary: '',
        departmentId: defaultDepartmentId
          ? String(defaultDepartmentId)
          : departments[0]?.id
          ? String(departments[0].id)
          : '',
        managerId: '',
      });
    }
  }, [open, employee, departments, defaultDepartmentId]);

  const eligibleManagers = useMemo(() => {
    return candidateManagers
      .filter((m) => m.status === 'ACTIVE' && (!employee || m.id !== employee.id))
      .sort((a, b) => formatEmployeeName(a).localeCompare(formatEmployeeName(b)));
  }, [candidateManagers, employee]);

  const updateField = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((prev) => ({ ...prev, [key]: value }));
    if (fieldErrors[key]) {
      setFieldErrors((prev) => {
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }
    if (submitError) setSubmitError(null);
  };

  const validate = (): boolean => {
    const errors: Record<string, string> = {};
    const firstName = form.firstName.trim();
    const lastName = form.lastName.trim();
    const employeeCode = form.employeeCode.trim();
    const email = form.email.trim();
    const phone = form.phone.trim();
    const salaryNum = Number(form.salary);
    const deptIdNum = Number(form.departmentId);

    if (!firstName) errors.firstName = 'First name is required';
    else if (firstName.length > 50) errors.firstName = 'First name cannot exceed 50 characters';

    if (!lastName) errors.lastName = 'Last name is required';
    else if (lastName.length > 50) errors.lastName = 'Last name cannot exceed 50 characters';

    if (!employeeCode) errors.employeeCode = 'Employee code is required';

    if (!email) errors.email = 'Email address is required';
    else if (email.length > 100 || !EMAIL_REGEX.test(email)) {
      errors.email = 'Enter a valid email address';
    }

    if (phone && (phone.length > 20 || !PHONE_REGEX.test(phone))) {
      errors.phone = 'Use digits, spaces, hyphens, or leading + (max 20 chars)';
    }

    if (!form.salary || Number.isNaN(salaryNum) || salaryNum <= 0) {
      errors.salary = 'Annual salary must be a positive number';
    }

    if (!form.departmentId || Number.isNaN(deptIdNum) || deptIdNum <= 0) {
      errors.departmentId = 'Department assignment is required';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setSubmitting(true);
    setSubmitError(null);

    const payload: EmployeeRequest = {
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim(),
      employeeCode: form.employeeCode.trim(),
      email: form.email.trim(),
      phone: form.phone.trim() || undefined,
      status: form.status,
      salary: Number(form.salary),
      departmentId: Number(form.departmentId),
      managerId: form.managerId ? Number(form.managerId) : null,
    };

    try {
      const response =
        isEdit && employee
          ? await apiClient.put<Employee>(`/api/employees/${employee.id}`, payload)
          : await apiClient.post<Employee>('/api/employees', payload);

      const saved = response.data;
      showSuccess(
        isEdit
          ? `Updated employee record for ${formatEmployeeName(saved)}.`
          : `Created employee ${formatEmployeeName(saved)} (${saved.employeeCode}).`
      );
      onSaved(saved, isEdit);
      onClose();
    } catch (err) {
      const parsed = parseApiError(
        err,
        isEdit ? 'Failed to update employee details.' : 'Failed to create employee.'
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
      maxWidth="md"
      fullWidth
      aria-labelledby="employee-form-dialog-title"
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
        id="employee-form-dialog-header"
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
            {isEdit ? <EditOutlinedIcon fontSize="small" /> : <PersonAddAlt1OutlinedIcon fontSize="small" />}
          </Box>
          <Box>
            <Typography
              id="employee-form-dialog-title"
              component="h2"
              variant="h6"
              sx={{
                color: '#FAF9F6',
                fontFamily: '"Playfair Display", Georgia, serif',
                fontSize: '1.15rem',
                lineHeight: 1.2,
              }}
            >
              {isEdit ? `Edit Employee — ${formatEmployeeName(employee)}` : 'Onboard New Employee'}
            </Typography>
            <Typography variant="caption" sx={{ color: '#9CA3AF' }}>
              {isEdit
                ? 'Update profile, compensation, department assignment, or reporting line'
                : 'Register a workforce member and provision baseline employee portal access'}
            </Typography>
          </Box>
        </Stack>
        <IconButton
          size="small"
          onClick={onClose}
          disabled={submitting}
          aria-label="Close employee dialog"
          sx={{ color: '#9CA3AF', '&:hover': { color: '#FAF9F6' } }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <form onSubmit={handleSubmit} noValidate>
        <DialogContent sx={{ p: 3, backgroundColor: '#FAF9F6' }}>
          <Stack spacing={2.5}>
            {submitError && (
              <Alert severity="error" sx={{ borderRadius: '8px', border: '1px solid #ECCACA' }}>
                {submitError}
              </Alert>
            )}

            {!isEdit && (
              <Alert
                severity="info"
                icon={<InfoOutlinedIcon fontSize="small" />}
                sx={{
                  borderRadius: '8px',
                  backgroundColor: '#F4F1EA',
                  color: '#374151',
                  border: '1px solid #E5DEC9',
                  '& .MuiAlert-icon': { color: '#8C6E45' },
                }}
              >
                New employees are provisioned automatically with the standard <strong>EMPLOYEE</strong> role.
                System Administrators can adjust roles after onboarding from Employee Details.
              </Alert>
            )}

            <Box
              sx={{
                backgroundColor: '#FFFFFF',
                border: '1px solid #EAE6DF',
                borderRadius: '10px',
                p: 2.5,
              }}
            >
              <Typography
                variant="overline"
                sx={{ color: '#8C6E45', fontWeight: 700, letterSpacing: '0.1em', mb: 1.5, display: 'block' }}
              >
                Identity & Contact
              </Typography>
              <Grid container spacing={2}>
                <Grid item xs={12} sm={6}>
                  <TextField
                    label="First Name"
                    required
                    fullWidth
                    size="small"
                    value={form.firstName}
                    onChange={(e) => updateField('firstName', e.target.value)}
                    error={Boolean(fieldErrors.firstName)}
                    helperText={fieldErrors.firstName}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    label="Last Name"
                    required
                    fullWidth
                    size="small"
                    value={form.lastName}
                    onChange={(e) => updateField('lastName', e.target.value)}
                    error={Boolean(fieldErrors.lastName)}
                    helperText={fieldErrors.lastName}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    label="Employee Code"
                    required
                    fullWidth
                    size="small"
                    placeholder="e.g. EMP-1042"
                    value={form.employeeCode}
                    onChange={(e) => updateField('employeeCode', e.target.value)}
                    error={Boolean(fieldErrors.employeeCode)}
                    helperText={fieldErrors.employeeCode}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    label="Work Email"
                    type="email"
                    required
                    fullWidth
                    size="small"
                    value={form.email}
                    onChange={(e) => updateField('email', e.target.value)}
                    error={Boolean(fieldErrors.email)}
                    helperText={fieldErrors.email}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    label="Phone Number"
                    fullWidth
                    size="small"
                    placeholder="+1 555 234 5678"
                    value={form.phone}
                    onChange={(e) => updateField('phone', e.target.value)}
                    error={Boolean(fieldErrors.phone)}
                    helperText={fieldErrors.phone || 'Optional contact number'}
                  />
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    select
                    label="Employment Status"
                    required
                    fullWidth
                    size="small"
                    value={form.status}
                    onChange={(e) => updateField('status', e.target.value as 'ACTIVE' | 'INACTIVE')}
                    error={Boolean(fieldErrors.status)}
                    helperText={fieldErrors.status}
                  >
                    <MenuItem value="ACTIVE">ACTIVE</MenuItem>
                    <MenuItem value="INACTIVE">INACTIVE</MenuItem>
                  </TextField>
                </Grid>
              </Grid>
            </Box>

            <Box
              sx={{
                backgroundColor: '#FFFFFF',
                border: '1px solid #EAE6DF',
                borderRadius: '10px',
                p: 2.5,
              }}
            >
              <Typography
                variant="overline"
                sx={{ color: '#8C6E45', fontWeight: 700, letterSpacing: '0.1em', mb: 1.5, display: 'block' }}
              >
                Department, Compensation & Reporting
              </Typography>
              <Grid container spacing={2}>
                <Grid item xs={12} sm={6}>
                  <TextField
                    select
                    label="Department"
                    required
                    fullWidth
                    size="small"
                    value={form.departmentId}
                    onChange={(e) => updateField('departmentId', e.target.value)}
                    error={Boolean(fieldErrors.departmentId)}
                    helperText={
                      fieldErrors.departmentId ||
                      (departments.length === 0 ? 'Create a department first' : undefined)
                    }
                  >
                    {departments.map((dept) => (
                      <MenuItem key={dept.id} value={String(dept.id)}>
                        {dept.name}
                        {dept.managerName ? ` (Head: ${dept.managerName})` : ''}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>
                <Grid item xs={12} sm={6}>
                  <TextField
                    label="Annual Salary"
                    type="number"
                    required
                    fullWidth
                    size="small"
                    value={form.salary}
                    onChange={(e) => updateField('salary', e.target.value)}
                    error={Boolean(fieldErrors.salary)}
                    helperText={fieldErrors.salary}
                    InputProps={{
                      startAdornment: <InputAdornment position="start">$</InputAdornment>,
                    }}
                    inputProps={{ min: 1, step: 'any' }}
                  />
                </Grid>
                <Grid item xs={12}>
                  <TextField
                    select
                    label="Reporting Manager"
                    fullWidth
                    size="small"
                    value={form.managerId}
                    onChange={(e) => updateField('managerId', e.target.value)}
                    error={Boolean(fieldErrors.managerId)}
                    helperText={
                      fieldErrors.managerId ||
                      'Only ACTIVE employees can serve as managers. Leave blank if top-level or unassigned.'
                    }
                  >
                    <MenuItem value="">
                      <em>No Manager (Unassigned)</em>
                    </MenuItem>
                    {eligibleManagers.map((mgr) => (
                      <MenuItem key={mgr.id} value={String(mgr.id)}>
                        {formatEmployeeName(mgr)} ({mgr.employeeCode})
                        {mgr.department?.name ? ` — ${mgr.department.name}` : ''}
                      </MenuItem>
                    ))}
                  </TextField>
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
          <Button onClick={onClose} disabled={submitting} color="inherit" sx={{ color: '#4B5563' }}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="contained"
            disabled={submitting || departments.length === 0}
            startIcon={submitting ? <CircularProgress size={16} color="inherit" /> : undefined}
            sx={{
              backgroundColor: '#111315',
              color: '#FAF9F6',
              px: 3,
              '&:hover': { backgroundColor: '#23272C' },
            }}
          >
            {submitting ? 'Saving...' : isEdit ? 'Save Changes' : 'Create Employee'}
          </Button>
        </DialogActions>
      </form>
    </Dialog>
  );
};

export default EmployeeFormDialog;
