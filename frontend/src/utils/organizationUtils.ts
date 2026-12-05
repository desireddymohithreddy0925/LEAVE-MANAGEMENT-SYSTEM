import { ApiErrorResponse, Employee } from '../types';

export interface ParsedApiError {
  message: string;
  fieldErrors: Record<string, string>;
}

/**
 * Extracts user-friendly summary and DTO field-level validation messages
 * from Spring Boot ErrorResponseDTO payloads.
 */
export const parseApiError = (
  err: unknown,
  fallbackMessage = 'An unexpected error occurred. Please try again.'
): ParsedApiError => {
  const axiosErr = err as {
    response?: {
      status?: number;
      data?: Partial<ApiErrorResponse> | string;
    };
    message?: string;
  };

  const data = axiosErr?.response?.data;
  if (typeof data === 'string' && data.trim()) {
    return { message: data.trim(), fieldErrors: {} };
  }

  if (data && typeof data === 'object') {
    const fieldErrors =
      data.errors && typeof data.errors === 'object' ? { ...data.errors } : {};
    const summary =
      data.message ||
      (Object.keys(fieldErrors).length > 0
        ? Object.values(fieldErrors).join(', ')
        : fallbackMessage);
    return { message: summary, fieldErrors };
  }

  if (axiosErr?.response?.status === 403) {
    return {
      message: 'You do not have permission to perform this action.',
      fieldErrors: {},
    };
  }

  return {
    message: axiosErr?.message || fallbackMessage,
    fieldErrors: {},
  };
};

export const getEmployeeInitials = (
  employee?: Pick<Employee, 'firstName' | 'lastName'> | null
): string => {
  if (!employee) return '?';
  const first = employee.firstName?.charAt(0) || '';
  const last = employee.lastName?.charAt(0) || '';
  return `${first}${last}`.toUpperCase() || '?';
};

export const formatEmployeeName = (
  employee?: Pick<Employee, 'firstName' | 'lastName'> | null
): string => {
  if (!employee) return 'Unassigned';
  return `${employee.firstName || ''} ${employee.lastName || ''}`.trim() || 'Unknown';
};

/**
 * Formats employee compensation safely, handling nulls returned when
 * @SensitiveData redacts salary for viewers without Admin/HR privileges.
 */
export const formatSalary = (salary?: number | null): string => {
  if (salary === null || salary === undefined || Number.isNaN(Number(salary))) {
    return 'Protected';
  }
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(Number(salary));
};

/**
 * Formats a Date in the user's local calendar timezone as YYYY-MM-DD,
 * avoiding off-by-one UTC date shifts from Date#toISOString().
 */
export const getLocalIsoDate = (date: Date = new Date()): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};
