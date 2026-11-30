export type RoleType = 'ADMIN' | 'HR' | 'MANAGER' | 'EMPLOYEE' | 'SECURITY_OFFICER';

export interface Role {
  id: number;
  name: string;
}

export interface Permission {
  id: number;
  name: string;
  description?: string;
  active: boolean;
}

export interface User {
  id: number;
  email: string;
  active: boolean;
  roles: Role[];
  accountNonLocked?: boolean;
  lastLoginAt?: string;
  lastLoginIp?: string;
  loginCount?: number;
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: User;
}

export interface TokenRefreshRequest {
  refreshToken: string;
}

export interface LoginCredentials {
  email: string;
  password: string;
}

export interface Department {
  id: number;
  name: string;
  managerId?: number;
  managerName?: string;
  active?: boolean;
}

export interface DepartmentRequest {
  name: string;
}

export interface Employee {
  id: number;
  firstName: string;
  lastName: string;
  employeeCode: string;
  email: string;
  phone?: string | null;
  status: string;
  salary?: number | null;
  department?: Department | null;
  managerId?: number | null;
  managerName?: string | null;
}

export interface EmployeeRequest {
  firstName: string;
  lastName: string;
  email: string;
  phone?: string;
  employeeCode: string;
  status: 'ACTIVE' | 'INACTIVE';
  salary: number;
  departmentId: number;
  managerId?: number | null;
}

export interface ApiErrorResponse {
  timestamp?: string;
  status: number;
  error: string;
  message: string;
  errors?: Record<string, string>;
}

export interface EmployeeProfileUpdate {
  firstName: string;
  lastName: string;
  phone?: string;
}

export interface PasswordChangeRequest {
  currentPassword: string;
  newPassword: string;
}

export interface LeaveType {
  id: number;
  name: string;
  description?: string;
  defaultDays: number;
  active: boolean;
}

export interface LeaveTypeRequest {
  name: string;
  description?: string;
  defaultDays: number;
}

export interface LeaveBalance {
  id: number;
  employee?: Employee;
  leaveType: LeaveType;
  year: number;
  total?: number;
  used?: number;
  available?: number;
  totalDays?: number;
  usedDays?: number;
  availableDays?: number;
}

export interface LeaveBalanceRequest {
  employeeId?: number;
  leaveTypeId?: number;
  year?: number;
  total?: number;
  available?: number;
}

export type LeaveStatus = 'PENDING' | 'PARTIALLY_APPROVED' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

export interface LeaveSignoff {
  id: number;
  approverRole: string;
  approverId?: number;
  approverEmail?: string;
  status: string;
  comments?: string;
  signedAt?: string;
}

export interface LeaveRequest {
  id: number;
  employee?: Employee;
  leaveType: LeaveType;
  startDate: string;
  endDate: string;
  days?: number;
  requestedDays?: number;
  reason: string;
  status: LeaveStatus;
  rejectionReason?: string;
  appliedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  requiresDualApproval?: boolean;
  managerApprovalStatus?: string;
  managerApprovedByEmail?: string;
  managerApprovedAt?: string;
  hrApprovalStatus?: string;
  hrApprovedByEmail?: string;
  hrApprovedAt?: string;
  signoffs?: LeaveSignoff[];
}

export interface Holiday {
  id: string | number;
  name: string;
  date: string;
  dayOfWeek: string;
  type: 'STATUTORY' | 'OPTIONAL' | 'COMPANY';
  description?: string;
}

export interface CreateLeaveRequestDTO {
  leaveTypeId: number;
  startDate: string;
  endDate: string;
  reason: string;
}

export interface OverlapCheckResponse {
  overlapping: boolean;
  message?: string;
}

export interface EmployeeHierarchy {
  employee: Employee;
  reportingChain: Employee[];
  directReports: Employee[];
}

export interface TeamHierarchy {
  managerId: number;
  managerName: string;
  managerEmail?: string;
  departmentName?: string;
  directReports: Employee[];
  subordinateTeams: TeamHierarchy[];
  totalTeamSize: number;
}

export interface DepartmentHierarchy {
  departmentId: number;
  departmentName: string;
  manager?: Employee | null;
  employees: Employee[];
  teams: TeamHierarchy[];
  totalEmployees: number;
}

export interface Page<T> {
  content: T[];
  totalElements: number;
  totalPages: number;
  number: number;
  size: number;
}

export interface UserAccount {
  id: number;
  email: string;
  active: boolean;
  roles: Role[];
  accountNonLocked: boolean;
  failedLoginAttempts: number;
  lockExpiresAt?: string | null;
  lastLoginAt?: string | null;
  lastLoginIp?: string | null;
  loginCount?: number;
}

export interface AuditLogEntry {
  id: number;
  userId?: number;
  userEmail?: string;
  action: string;
  entityType: string;
  entityId?: number;
  oldValue?: string | null;
  newValue?: string | null;
  ipAddress?: string | null;
  timestamp: string;
}

export interface AuthorizationAuditEntry {
  id: number;
  userId?: number;
  email?: string;
  action: string;
  resource?: string;
  permissionRequired?: string;
  decision: string;
  reason?: string;
  ipAddress?: string;
  timestamp: string;
}

export type SecurityEventSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type SecurityEventStatus = 'OPEN' | 'INVESTIGATING' | 'RESOLVED' | 'FALSE_POSITIVE';

export interface SecurityEventEntry {
  id: number;
  eventType: string;
  severity: SecurityEventSeverity;
  status: SecurityEventStatus;
  userId?: number;
  userEmail?: string;
  email?: string;
  ipAddress?: string;
  resource?: string;
  threatScore?: number;
  threatReason?: string;
  resolutionNotes?: string;
  resolvedByEmail?: string;
  resolvedAt?: string;
  details?: string;
  createdAt: string;
}

export interface SecurityEventSummary {
  totalEvents: number;
  openCount: number;
  investigatingCount: number;
  resolvedCount: number;
  falsePositiveCount: number;
  lowSeverityCount: number;
  mediumSeverityCount: number;
  highSeverityCount: number;
  criticalSeverityCount: number;
  unresolvedHighRiskCount: number;
  resolutionRatePercentage: number;
  eventsByType?: Record<string, number>;
}

export interface LoginHistoryEntry {
  id: number;
  userId?: number;
  userEmail?: string;
  loginTime: string;
  ipAddress?: string;
  userAgent?: string;
  status: string;
  failureReason?: string;
}
