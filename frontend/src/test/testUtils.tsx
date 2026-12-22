import React, { ReactElement } from 'react';
import { render, RenderOptions } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { NotificationProvider } from '../context/NotificationContext';
import {
  Department,
  Employee,
  LeaveBalance,
  LeaveRequest,
  LeaveStatus,
  LeaveType,
  RoleType,
  User,
} from '../types';

export interface MockAuthContextValue {
  user: User | null;
  employee: Employee | null;
  roles: RoleType[];
  isAuthenticated: boolean;
  isLoading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  suppressRedirectFrom?: boolean;
  clearSuppressRedirectFrom?: () => void;
  refreshProfile: () => Promise<void>;
  hasRole: (role: RoleType | string) => boolean;
  hasAnyRole: (requiredRoles: (RoleType | string)[]) => boolean;
  hasAllRoles: (requiredRoles: (RoleType | string)[]) => boolean;
  isAdmin: boolean;
  isHR: boolean;
  isManager: boolean;
  isEmployee: boolean;
}

const normalizeRole = (role: string): RoleType =>
  role.replace(/^ROLE_/, '').toUpperCase() as RoleType;

export const createMockUser = (
  roles: (RoleType | string)[] = ['EMPLOYEE'],
  overrides: Partial<User> = {}
): User => ({
  id: 101,
  email: 'employee@company.com',
  active: true,
  roles: roles.map((name, idx) => ({ id: idx + 1, name })),
  accountNonLocked: true,
  ...overrides,
});

export const createMockDepartment = (overrides: Partial<Department> = {}): Department => ({
  id: 1,
  name: 'Engineering',
  managerId: 10,
  managerName: 'Morgan Manager',
  active: true,
  ...overrides,
});

export const createMockEmployee = (overrides: Partial<Employee> = {}): Employee => ({
  id: 101,
  firstName: 'Jordan',
  lastName: 'Employee',
  employeeCode: 'EMP-101',
  email: 'employee@company.com',
  phone: '+1-555-0101',
  status: 'ACTIVE',
  salary: 85000,
  department: createMockDepartment(),
  managerId: 10,
  managerName: 'Morgan Manager',
  ...overrides,
});

export const createMockLeaveType = (overrides: Partial<LeaveType> = {}): LeaveType => ({
  id: 1,
  name: 'Annual Leave',
  description: 'Paid annual vacation leave',
  defaultDays: 20,
  active: true,
  ...overrides,
});

export const createMockLeaveBalance = (overrides: Partial<LeaveBalance> = {}): LeaveBalance => {
  const year = overrides.year ?? new Date().getFullYear();
  return {
    id: 500,
    leaveType: createMockLeaveType(),
    year,
    total: 20,
    used: 4,
    available: 16,
    totalDays: 20,
    usedDays: 4,
    availableDays: 16,
    ...overrides,
  };
};

export const createMockLeaveRequest = (
  status: LeaveStatus = 'PENDING',
  overrides: Partial<LeaveRequest> = {}
): LeaveRequest => {
  const { startDate, endDate } = getFutureWeekdayPairSameYear();
  return {
    id: 901,
    employee: createMockEmployee(),
    leaveType: createMockLeaveType(),
    startDate,
    endDate,
    days: 2,
    requestedDays: 2,
    reason: 'Planned family vacation',
    status,
    requiresDualApproval: false,
    ...overrides,
  };
};

export const createMockAuthValue = (
  rolesInput: (RoleType | string)[] = ['EMPLOYEE'],
  overrides: Partial<MockAuthContextValue> = {}
): MockAuthContextValue => {
  const normalizedRoles = rolesInput.map(normalizeRole);
  const user =
    overrides.user !== undefined
      ? overrides.user
      : createMockUser(normalizedRoles, { email: `${normalizedRoles[0]?.toLowerCase() || 'user'}@company.com` });
  const employee =
    overrides.employee !== undefined
      ? overrides.employee
      : user
        ? createMockEmployee({ id: user.id, email: user.email })
        : null;

  const hasRole = (role: RoleType | string) => normalizedRoles.includes(normalizeRole(role));
  const hasAnyRole = (requiredRoles: (RoleType | string)[]) =>
    requiredRoles.some((r) => hasRole(r));
  const hasAllRoles = (requiredRoles: (RoleType | string)[]) =>
    requiredRoles.every((r) => hasRole(r));

  return {
    user,
    employee,
    roles: normalizedRoles,
    isAuthenticated: overrides.isAuthenticated ?? Boolean(user),
    isLoading: overrides.isLoading ?? false,
    login: async () => undefined,
    logout: async () => undefined,
    refreshProfile: async () => undefined,
    hasRole,
    hasAnyRole,
    hasAllRoles,
    isAdmin: hasRole('ADMIN'),
    isHR: hasRole('HR'),
    isManager: hasRole('MANAGER'),
    isEmployee: hasRole('EMPLOYEE'),
    ...overrides,
  };
};

export const toLocalIso = (date: Date): string => {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
};

/**
 * Finds two future (or today+) weekdays strictly within the current calendar year.
 * Falls back cleanly near year-end by taking the earliest valid single/pair weekday in the current year.
 */
export const getFutureWeekdayPairSameYear = (): { startDate: string; endDate: string; year: number } => {
  const now = new Date();
  const currentYear = now.getFullYear();
  const startOfToday = new Date(currentYear, now.getMonth(), now.getDate());
  const weekdays: Date[] = [];

  for (let offset = 1; offset <= 21; offset++) {
    const candidate = new Date(startOfToday);
    candidate.setDate(startOfToday.getDate() + offset);
    if (candidate.getFullYear() !== currentYear) break;
    const dayOfWeek = candidate.getDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      weekdays.push(candidate);
      if (weekdays.length === 2) break;
    }
  }

  if (weekdays.length >= 2) {
    return {
      startDate: toLocalIso(weekdays[0]),
      endDate: toLocalIso(weekdays[1]),
      year: currentYear,
    };
  }

  // Fallback for Dec 30 / Dec 31: today itself or Dec 31
  const fallback = startOfToday.getDay() !== 0 && startOfToday.getDay() !== 6
    ? startOfToday
    : new Date(currentYear, 11, 31);
  return {
    startDate: toLocalIso(fallback),
    endDate: toLocalIso(fallback),
    year: currentYear,
  };
};

/**
 * Finds a future weekend-only date inside the current calendar year (Saturday..Saturday or Saturday..Sunday).
 */
export const getFutureWeekendSameYear = (): { startDate: string; endDate: string } => {
  const now = new Date();
  const currentYear = now.getFullYear();
  const startOfToday = new Date(currentYear, now.getMonth(), now.getDate());

  for (let offset = 0; offset <= 14; offset++) {
    const candidate = new Date(startOfToday);
    candidate.setDate(startOfToday.getDate() + offset);
    if (candidate.getFullYear() !== currentYear) break;
    if (candidate.getDay() === 6) {
      const sunday = new Date(candidate);
      sunday.setDate(candidate.getDate() + 1);
      return {
        startDate: toLocalIso(candidate),
        endDate: sunday.getFullYear() === currentYear ? toLocalIso(sunday) : toLocalIso(candidate),
      };
    }
    if (candidate.getDay() === 0) {
      return {
        startDate: toLocalIso(candidate),
        endDate: toLocalIso(candidate),
      };
    }
  }

  return { startDate: `${currentYear}-12-26`, endDate: `${currentYear}-12-27` };
};

/**
 * Finds the first 5-day Mon-Fri week in the next calendar year for next-year balance tests.
 */
export const getNextYearWeekdayRange = (): { startDate: string; endDate: string; year: number } => {
  const nextYear = new Date().getFullYear() + 1;
  const date = new Date(nextYear, 0, 1);
  while (date.getDay() !== 1) {
    date.setDate(date.getDate() + 1);
  }
  const friday = new Date(date);
  friday.setDate(date.getDate() + 4);
  return {
    startDate: toLocalIso(date),
    endDate: toLocalIso(friday),
    year: nextYear,
  };
};

interface RenderWithProvidersOptions extends Omit<RenderOptions, 'wrapper'> {
  initialEntries?: string[];
}

export const renderWithProviders = (
  ui: ReactElement,
  { initialEntries = ['/'], ...renderOptions }: RenderWithProvidersOptions = {}
) => {
  const Wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <MemoryRouter initialEntries={initialEntries}>
      <NotificationProvider>{children}</NotificationProvider>
    </MemoryRouter>
  );

  return render(ui, { wrapper: Wrapper, ...renderOptions });
};
