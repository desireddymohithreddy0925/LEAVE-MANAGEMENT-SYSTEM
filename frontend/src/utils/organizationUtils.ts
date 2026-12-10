import apiClient from '../api/client';
import { ApiErrorResponse, Employee, LeaveRequest, Page } from '../types';

export interface ParsedApiError {
  message: string;
  fieldErrors: Record<string, string>;
  status?: number;
  isTimeout?: boolean;
  isNetworkError?: boolean;
}

/**
 * Extracts user-friendly summary and DTO field-level validation messages
 * from Spring Boot ErrorResponseDTO payloads, HTTP status codes, and Axios transport failures.
 */
export const parseApiError = (
  err: unknown,
  fallbackMessage = 'An unexpected error occurred. Please try again.'
): ParsedApiError => {
  const axiosErr = err as {
    code?: string;
    response?: {
      status?: number;
      data?: Partial<ApiErrorResponse> | string;
    };
    message?: string;
  };

  const status = axiosErr?.response?.status;
  const rawMessage = axiosErr?.message || '';
  const isTimeout =
    (!axiosErr?.response &&
      (axiosErr?.code === 'ECONNABORTED' ||
        axiosErr?.code === 'ETIMEDOUT' ||
        /timeout/i.test(rawMessage))) ||
    status === 408 ||
    status === 504;

  if (isTimeout) {
    return {
      message: 'The request timed out while waiting for the server. Please verify your connection and try again.',
      fieldErrors: {},
      status,
      isTimeout: true,
      isNetworkError: false,
    };
  }

  const isNetworkError =
    !axiosErr?.response &&
    (axiosErr?.code === 'ERR_NETWORK' ||
      /network error|failed to fetch|econnrefused/i.test(rawMessage) ||
      status === undefined);

  if (isNetworkError && rawMessage && !status && (axiosErr?.code === 'ERR_NETWORK' || /network error|failed to fetch|econnrefused/i.test(rawMessage))) {
    return {
      message: 'Unable to connect to the backend service. Please verify the server is running and check your network.',
      fieldErrors: {},
      isTimeout: false,
      isNetworkError: true,
    };
  }

  const data = axiosErr?.response?.data;
  if (typeof data === 'string' && data.trim() && !/<[a-z][\s\S]*>/i.test(data)) {
    return { message: data.trim(), fieldErrors: {}, status };
  }

  if (data && typeof data === 'object') {
    const fieldErrors =
      data.errors && typeof data.errors === 'object' ? { ...data.errors } : {};
    const statusDefault = getStatusFallbackMessage(status, fallbackMessage);
    const summary =
      data.message ||
      (Object.keys(fieldErrors).length > 0
        ? Object.values(fieldErrors).join(', ')
        : statusDefault);
    return { message: summary, fieldErrors, status };
  }

  if (status) {
    return {
      message: getStatusFallbackMessage(status, fallbackMessage),
      fieldErrors: {},
      status,
    };
  }

  return {
    message: rawMessage || fallbackMessage,
    fieldErrors: {},
    status,
  };
};

const getStatusFallbackMessage = (status: number | undefined, fallbackMessage: string): string => {
  if (status === 400) return 'The request could not be processed due to invalid input data.';
  if (status === 401) return 'Authentication required or session expired. Please sign in again.';
  if (status === 403) return 'You do not have permission to perform this action.';
  if (status === 404) return 'The requested resource could not be found.';
  if (status === 409) return 'This operation conflicts with the current record state or a duplicate submission.';
  if (status === 429) return 'Too many requests were sent. Please wait a moment and try again.';
  if (status && status >= 500) {
    return 'An internal server error occurred on the backend. Please try again later.';
  }
  return fallbackMessage;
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

export interface ApprovalCallerContext {
  isAdmin: boolean;
  isHR: boolean;
  isManager: boolean;
  currentEmployeeId?: number | null;
}

export interface DualApprovalActionState {
  isSelf: boolean;
  isPendingOrPartial: boolean;
  alreadySignedByCurrentRole: boolean;
  canAct: boolean;
  awaitingCounterpartLabel: string | null;
}

/**
 * Evaluates whether the signed-in approver can act on a pending or dual-approval
 * partially-approved leave request without triggering duplicate sign-off errors.
 */
export const getDualApprovalActionState = (
  req: LeaveRequest,
  caller: ApprovalCallerContext
): DualApprovalActionState => {
  const isSelf = Boolean(
    caller.currentEmployeeId && req.employee?.id && req.employee.id === caller.currentEmployeeId
  );
  const isPendingOrPartial = req.status === 'PENDING' || req.status === 'PARTIALLY_APPROVED';

  if (!isPendingOrPartial) {
    return {
      isSelf,
      isPendingOrPartial: false,
      alreadySignedByCurrentRole: false,
      canAct: false,
      awaitingCounterpartLabel: null,
    };
  }

  let alreadySignedByCurrentRole = false;
  let awaitingCounterpartLabel: string | null = null;

  if (req.status === 'PARTIALLY_APPROVED' && req.requiresDualApproval) {
    const managerSigned = req.managerApprovalStatus === 'APPROVED';
    const hrSigned = req.hrApprovalStatus === 'APPROVED';

    if (!managerSigned && hrSigned) {
      awaitingCounterpartLabel = 'Awaiting Manager Sign-Off';
    } else if (managerSigned && !hrSigned) {
      awaitingCounterpartLabel = 'Awaiting HR Sign-Off';
    }

    if (!caller.isAdmin) {
      const managerCanSign = Boolean(caller.isManager && !managerSigned);
      const hrCanSign = Boolean(caller.isHR && !hrSigned);
      alreadySignedByCurrentRole = !(managerCanSign || hrCanSign);
    }
  }

  return {
    isSelf,
    isPendingOrPartial: true,
    alreadySignedByCurrentRole,
    canAct: !isSelf && !alreadySignedByCurrentRole,
    awaitingCounterpartLabel,
  };
};

/**
 * Mirrors backend SecurityAuthorizationService#canViewEmployee visibility for Manager UX gating:
 * ADMIN/HR can inspect all employee records; Managers may inspect self, direct reports, or managed department members.
 */
export const canManagerViewEmployeeRecord = (
  target: Employee,
  caller: ApprovalCallerContext
): boolean => {
  if (caller.isAdmin || caller.isHR) return true;
  if (!caller.currentEmployeeId) return false;
  if (target.id === caller.currentEmployeeId) return true;
  if (caller.isManager) {
    return (
      target.managerId === caller.currentEmployeeId ||
      target.department?.managerId === caller.currentEmployeeId
    );
  }
  return false;
};

/**
 * Mirrors EmployeeResponseDTO @SensitiveData access policy:
 * Salary and raw phone are exposed only to ADMIN, HR, or the record owner.
 */
export const canViewEmployeeSensitiveFields = (
  target: Employee,
  caller: ApprovalCallerContext
): boolean => {
  if (caller.isAdmin || caller.isHR) return true;
  return Boolean(caller.currentEmployeeId && target.id === caller.currentEmployeeId);
};

export const maskPhoneForDisplay = (phone?: string | null): string => {
  if (!phone) return 'Protected';
  if (phone.length <= 4) return '••••';
  return `${'•'.repeat(Math.min(phone.length - 4, 8))}${phone.slice(-4)}`;
};

/**
 * Fetches all pages of /api/employees rather than capping dropdown pickers at page 0 (200 records).
 */
export const fetchAllEmployeesDirectory = async (): Promise<Employee[]> => {
  const firstPage = await apiClient.get<Page<Employee>>('/api/employees', {
    params: { page: 0, size: 200, sort: 'firstName,asc' },
  });
  const firstContent = firstPage.data?.content || [];
  const totalPages = firstPage.data?.totalPages ?? 1;
  if (totalPages <= 1) {
    return firstContent;
  }

  const pageRequests: Promise<Page<Employee>>[] = [];
  for (let p = 1; p < totalPages; p += 1) {
    pageRequests.push(
      apiClient
        .get<Page<Employee>>('/api/employees', {
          params: { page: p, size: 200, sort: 'firstName,asc' },
        })
        .then((res) => res.data)
    );
  }
  const restPages = await Promise.all(pageRequests);
  return [firstContent, ...restPages.map((pg) => pg?.content || [])].flat();
};
