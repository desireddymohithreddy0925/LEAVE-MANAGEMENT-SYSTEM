# Frontend Architecture & Spring Boot API Contract Audit Report

**Audit Scope**: Every frontend page (`16`), reusable component (`19`), core plumbing module (`11`), environment configuration (`dev` and `prod`), and all `19` Spring Boot `@RestController`s (`124` backend endpoint handler methods).  
**Related Documentation**: [frontend/README.md](./README.md) (updated in this audit to reflect actual endpoints, routes, modules, theme, auth flow, and environment constraints).  
**Workspace Constraint**: Read-only code audit + documentation update only (application `.tsx`/`.java` source defects cataloged below without modifying code).

---

## 1. Executive Summary

| Metric | Audited Count | Status / Notes |
| --- | ---: | --- |
| Frontend Source Files Audited (`frontend/src/`) | 46 | 16 pages, 19 components, 11 core/context/route/type/theme modules |
| Frontend Automated Unit/Integration Test Files | 0 | `frontend/package.json` contains only `dev`, `build` (`tsc -b && vite build`), and `preview` |
| Backend `@RestController`s Inspected | 19 | `124` controller handler methods total |
| Backend Endpoints Integrated in Frontend | 63 | Mapped across 12 controllers |
| Backend Endpoints Unintegrated in Frontend | 61 | Includes 34 methods across 7 entire unintegrated controllers + 27 partial gaps on integrated controllers |
| Code / RBAC / Environment Defects Logged | 16 | Plus 6 TypeScript DTO contract mismatches/omissions (Section 5) and outdated `frontend/README.md` docs (corrected) |

### Top Risks Requiring Remediation Before Production Release
1. **Production Deployment & CORS Gap (Critical)**: `SecurityConfig.corsConfigurationSource()` hardcodes `http(s)://localhost:[*]` and `http(s)://127.0.0.1:[*]` with no env-driven `ALLOWED_ORIGINS`; `Dockerfile` and `docker-compose.yml` do not package or proxy `frontend/dist`; and `SecurityConfig.java` enforces `font-src 'self'` while `frontend/index.html` loads Google Fonts from `fonts.googleapis.com` / `fonts.gstatic.com`.
2. **RBAC Mismatch Between Liquibase Permissions and Frontend Guards (High)**:
   - `SECURITY_OFFICER` is a real backend role seeded in Liquibase migrations (`021` & `022`) with `ADMIN_VIEW`, `AUDIT_LOG_VIEW`, `SECURITY_EVENT_MANAGE`, and `USER_LOCK_MANAGE`, and `EmployeeDetailModal.tsx` allows assigning `SECURITY_OFFICER` — yet `AppRoutes.tsx` & `Sidebar.tsx` block `SECURITY_OFFICER` from `/admin`, `/admin/roles-permissions`, `/profile`, and `/apply-leave`.
   - Conversely, `/hierarchy` (`OrgHierarchy.tsx`) allows `EMPLOYEE`, even though it calls `GET /api/departments` and `GET /api/departments/hierarchy`, which require `DEPARTMENT_VIEW` (plain `EMPLOYEE` lacks `DEPARTMENT_VIEW` in Liquibase `014`).
   - Similarly, `/apply-leave` allows a `MANAGER`-only account, even though Liquibase `014` only grants `LEAVE_CREATE` and `LEAVE_CANCEL` to `ADMIN`, `HR`, and `EMPLOYEE` (requires composite `MANAGER` + `EMPLOYEE` roles to submit/cancel own leave).
3. **Dual-Approval UX Gap (`PARTIALLY_APPROVED`) & Data Truncation (High)**:
   - `LeaveApprovals.tsx` caps global HR/Admin fetches at `page=0, size=100` and filters client-side instead of delegating to `GET /api/leave-requests` server filters and `Pageable`.
   - `ManagerDashboard.tsx`, `LeaveApprovals.tsx`, and `TeamLeaveDetailModal.tsx` do not disable approve/reject controls when the caller's stage (`managerApprovalStatus` or `hrApprovalStatus`) is already `APPROVED`, causing `400 Bad Request` on duplicate clicks.
   - `MyLeaves.tsx` & `Dashboard.tsx` exclude `PARTIALLY_APPROVED` from cancellation eligibility, dashboard pending metrics, or filter tabs, and `ApplyLeave.tsx` checks next-year leave dates against current-year balance quotas.

---

## 2. Frontend Architecture & Component Review

### 2.1 Core Plumbing (`11` files)
| File | Responsibility | Audit Verdict |
| --- | --- | --- |
| `src/main.tsx` | React root mount & `<CssBaseline>` / `<ThemeProvider>` / `<ErrorBoundary>` | Verified |
| `src/App.tsx` | Composes `NotificationProvider`, `AuthProvider`, `<BrowserRouter>`, `<AppRoutes>` | Verified |
| `src/api/client.ts` | Axios instance (`VITE_API_BASE_URL \|\| 'http://localhost:8080'`), in-memory `accessToken`, tab-scoped `sessionStorage` `refreshToken` (`lms_session_refresh_token`) + `lms_session_user`, `localStorage` scrubbing on load, single-flight `POST /api/auth/refresh` queue on `401` | Functional, but `isAuthRoute` omits `/api/auth/logout`; session is lost across new browser tabs (`sessionStorage`) |
| `src/context/AuthContext.tsx` | Hydrates session on load via `POST /api/auth/refresh` + `GET /api/employees/me`; exposes `login`, `logout`, `refreshProfile`, `hasRole`, `hasAnyRole` | Verified (handles system accounts without an `Employee` row by catching `/api/employees/me` error into `employee = null`) |
| `src/context/NotificationContext.tsx` | Global Snackbar notification queue (`showSuccess`, `showError`, `showInfo`, `showWarning`) | Verified |
| `src/routes/ProtectedRoute.tsx` | Auth loading spinner, `/login` redirect preserving `state={{ from: location }}`, role gate rendering `<Unauthorized>` | Verified; works with string role names only (no permission-claim awareness) |
| `src/routes/AppRoutes.tsx` | Defines all private & public routes under `<MainLayout>` | Contains role-guard mismatches against Liquibase permissions (see Section 6) |
| `src/theme/theme.ts` | Executive Enterprise MUI palette (`#FAF9F6`, `#0D0F12`/`#111315`, `#B8976C`, `Playfair Display` / `Inter`) | Verified; previously misdocumented in `frontend/README.md` |
| `src/types/index.ts` | TypeScript interfaces for DTOs and paginated wrappers (`Page<T>`) | Contains phantom legacy fields and missing optional DTO fields (see Section 5) |
| `src/utils/organizationUtils.ts` | `parseApiError`, `formatEmployeeName`, initials/status helpers | Verified (`parseApiError` maps backend `ErrorResponseDTO` + validation `errors` map) |
| `src/vite-env.d.ts` | Vite ambient client types | Verified |

### 2.2 All Frontend Pages (`16` files)
| Page | Route | Backend APIs Called | Primary Findings |
| --- | --- | --- | --- |
| `Login.tsx` | `/login` | `POST /api/auth/login` (via `AuthContext.login`) | Drops query string/hash on redirect (`location.state?.from?.pathname`); client validation allows min length `6` while `RegisterRequestDTO`/`PasswordChangeRequestDTO` enforce `8` |
| `Dashboard.tsx` | `/dashboard` | `GET /api/leave-balances/me`, `GET /api/leave-requests/me?page=0&size=10`, `GET /api/leave-types?active=true`, `PUT /api/leave-requests/{id}/cancel` | Summary metrics compute from `page=0&size=10` only; omits `PARTIALLY_APPROVED` from pending/cancel checks; local-timezone off-by-one risk in `new Date(dateStr).setHours(0,0,0,0)` and UTC `toISOString().split('T')[0]` |
| `ApplyLeave.tsx` | `/apply-leave` | `GET /api/leave-types?active=true`, `GET /api/leave-balances/me`, `GET /api/leave-requests/check-overlap`, `POST /api/leave-requests` | Fetches balance for `currentYear` only (misleads next-year `startDate` requests); does not expose optional `requiresDualApproval` flag supported by `LeaveRequestDTO` |
| `MyLeaves.tsx` | `/my-leaves` | `GET /api/leave-requests/me`, `GET /api/leave-requests/{id}`, `PUT /api/leave-requests/{id}/cancel` | Duplicates custom `getStatusChip()` instead of `<LeaveStatusChip>`, missing `PARTIALLY_APPROVED` styling and filter tab; restricts cancel to `PENDING`; client search filters only the 10-row current page while `TablePagination` displays server `totalElements` |
| `Profile.tsx` | `/profile` | `GET /api/employees/me`, `PUT /api/employees/me/profile`, `PUT /api/employees/me/password`, `POST /api/auth/logout` | Does not integrate `GET /api/login-history/me`, `/me/summary`, or `GET /api/sensitive-data/me/export`; route guard blocks `SECURITY_OFFICER` |
| `ManagerDashboard.tsx` | `/manager` | `GET /api/managers/me/team`, `GET /api/managers/me/leave-requests`, `GET /api/managers/me/team-hierarchy` (+ child dialogs) | Silently swallows `/api/managers/me/team-hierarchy` errors; does not block duplicate approve/reject on already-signed `PARTIALLY_APPROVED` stage |
| `LeaveApprovals.tsx` | `/manager/approvals` | `GET /api/managers/me/leave-requests` OR `GET /api/leave-requests` (+ child dialogs) | Hardcodes `page: 0, size: 100` for HR/Admin queue with client-side filtering/pagination; `useEffect` has empty dependency array `[]`; does not block already-approved stage actions |
| `EmployeeManagement.tsx` | `/employees` | `GET /api/departments`, `GET /api/employees`, `GET /api/departments/{id}/employees` (+ child dialogs) | Directory/manager pre-fetch caps at `size: 200`; `DEPARTMENT` filter switches to unpaginated `/api/departments/{id}/employees` |
| `DepartmentManagement.tsx` | `/departments` | `GET /api/departments`, `GET /api/departments/hierarchy`, `GET /api/employees`, `GET /api/departments/{id}/employees`, `POST /api/departments`, `PUT /api/departments/{id}`, `DELETE /api/departments/{id}` (+ `ManagerAssignDialog`) | Silently swallows `/api/departments/hierarchy` and `/api/employees?size=200` errors via `.catch(...)` |
| `OrgHierarchy.tsx` | `/hierarchy` | `GET /api/departments`, `GET /api/departments/hierarchy`, `GET /api/employees` (+ `HierarchyTreeView`) | Allows `EMPLOYEE` via `AppRoutes` although `GET /api/departments` & `/hierarchy` require `DEPARTMENT_VIEW` (`403` for plain `EMPLOYEE`); silently catches `/api/employees` error |
| `AdminDashboard.tsx` | `/admin` | `GET /api/employees`, `GET /api/departments`, `GET /api/leave-types`, `GET /api/leave-balances`, `GET /api/leave-requests` (3 calls), `GET /api/security-events/summary`, `GET /api/security-events`, `GET /api/audit-logs`, `GET /api/audit-logs/authorization`, `GET /api/login-history`, `GET /api/users`, `POST /api/security-events/{id}/investigate`, `POST /api/security-events/{id}/resolve`, `PUT /api/users/{id}/unlock` | Route guard excludes `SECURITY_OFFICER`; `AdminDashboard` silently swallows errors on 6 audit/security queries; omits `PATCH /api/security-events/{id}/status` and `POST /api/security-events/{id}/false-positive` |
| `LeaveTypeManagement.tsx` | `/admin/leave-types` | `GET /api/leave-types`, `PUT /api/leave-types/{id}/activate\|deactivate`, `DELETE /api/leave-types/{id}` (+ `LeaveTypeFormDialog`) | Properly maps DTOs & error parsing; relies on role guard `['ADMIN', 'HR']` matching `LEAVE_TYPE_MANAGE` |
| `LeaveBalanceManagement.tsx` | `/admin/leave-balances` | `GET /api/leave-balances`, `GET /api/employees`, `GET /api/departments`, `GET /api/leave-types`, `GET /api/leave-balances/employee/{employeeId}`, `DELETE /api/leave-balances/{id}` (+ dialogs) | Employee picker dropdown capped at `size: 200`; `GET /api/leave-balances` is unpaginated on backend |
| `RolesPermissions.tsx` | `/admin/roles-permissions` | `GET /api/roles`, `GET /api/permissions`, `GET /api/roles/{roleId}/permissions`, `PUT /api/roles/{roleId}/permissions`, `GET /api/users`, `PUT /api/users/{id}/lock`, `PUT /api/users/{id}/unlock` | Route guard excludes `SECURITY_OFFICER` (who owns `USER_LOCK_MANAGE` in backend Liquibase `022`); renders literal string `"{id}"` text note in role mapping info (`line 682`) |
| `Unauthorized.tsx` | `/unauthorized` | None | Pure UI view displaying denied `allowedRoles` |
| `NotFound.tsx` | `*` | None | Pure 404 fallback UI |

### 2.3 All Reusable Components (`19` files)
| Folder | Component | APIs Triggered (Direct or Delegated) | Findings |
| --- | --- | --- | --- |
| `layout/` | `MainLayout.tsx` | None | Responsive shell hosting `Header`, `Sidebar`, and `<Outlet>` |
| `layout/` | `Header.tsx` | `logout()` (`POST /api/auth/logout` via `AuthContext`) | Displays role chip, initials, logout menu |
| `layout/` | `Sidebar.tsx` | Navigation links only | Mirrors `AppRoutes` role gating (`SECURITY_OFFICER` gets empty/blocked Admin & Self links) |
| `common/` | `ErrorBoundary.tsx` | None | React error boundary fallback |
| `common/` | `LeaveStatusChip.tsx` | None | Handles `PENDING`, `PARTIALLY_APPROVED`, `APPROVED`, `REJECTED`, `CANCELLED` (reused in `Dashboard`, `ManagerDashboard`, `LeaveApprovals`, `TeamLeaveCalendar`; ignored by `MyLeaves`) |
| `common/` | `LoadingSpinner.tsx` | None | Centered progress indicator |
| `common/` | `PageHeader.tsx` | None | Standardized section header |
| `manager/` | `TeamLeaveCalendar.tsx` | None (parent data + callbacks) | Displays team overlap calendar & delegates inspection to `EmployeeLeaveDrawer` |
| `manager/` | `TeamLeaveDetailModal.tsx` | `GET /api/leave-requests/{id}`, `GET /api/leave-requests/{id}/signoffs`, `GET /api/leave-balances/employee/{employeeId}` | Silently falls back on `/signoffs` failure; does not lock already-approved stage buttons |
| `manager/` | `LeaveApprovalDecisionDialogs.tsx` | `PUT /api/leave-requests/{id}/approve`, `PUT /api/leave-requests/{id}/reject`, `GET /api/leave-balances/employee/{employeeId}` | Cleanly handles JSON body `{ reason }` (`RejectRequestDTO`) and refreshes post-approval employee balance |
| `manager/` | `EmployeeLeaveDrawer.tsx` | `GET /api/leave-balances/employee/{employeeId}`, `GET /api/leave-requests/employee/{employeeId}` | Falls back cleanly if year query fails; displays balance utilization and leave history |
| `organization/` | `EmployeeFormDialog.tsx` | `POST /api/employees`, `PUT /api/employees/{id}` | Properly sends `EmployeeRequestDTO` (`firstName`, `lastName`, `email`, `phone`, `employeeCode`, `status`, `salary`, `departmentId`, `managerId`) |
| `organization/` | `EmployeeDetailModal.tsx` | `PUT /api/employees/{id}/department`, `PATCH /api/employees/{id}/status`, `PATCH /api/employees/{id}/role`, `DELETE /api/employees/{id}` | Hardcodes `selectedRole` initial state to `'EMPLOYEE'` rather than actual target role because `EmployeeResponseDTO` lacks `roles`; offers `SECURITY_OFFICER` even though UI routes lock it out; no self-role-change guard |
| `organization/` | `ManagerAssignDialog.tsx` | `PATCH /api/employees/{id}/manager`, `PATCH /api/departments/{id}/manager` | Uses `@RequestParam(required = false) managerId` correctly (allows unassigning manager when omitted/null) |
| `organization/` | `HierarchyTreeView.tsx` | `GET /api/employees/me/hierarchy`, `GET /api/employees/{id}/hierarchy` | Supports department tree and employee chain traversal |
| `admin/` | `LeaveTypeFormDialog.tsx` | `POST /api/leave-types`, `PUT /api/leave-types/{id}` | Properly maps `LeaveTypeRequestDTO` (`name`, `description`, `defaultDays`) |
| `admin/` | `LeaveBalanceFormDialog.tsx` | `POST /api/leave-balances`, `PUT /api/leave-balances/{id}` | Reads both `total`/`totalDays` & `available`/`availableDays` fallbacks; sends `LeaveBalanceRequestDTO` |
| `admin/` | `InitializeBalancesDialog.tsx` | `POST /api/leave-balances/employee/{employeeId}/initialize`, `GET /api/departments/{id}/employees` | Redundant ternary `defaultEmployeeId ? 'SINGLE' : 'SINGLE'` on line 70; sequential department initialization relies on <=200 loaded employees for `'SINGLE'` dropdown |
| `admin/` | `BalanceUtilizationBar.tsx` | None | Visual progress bar component |

---

## 3. Complete Frontend-to-Backend API Mapping Matrix (`63` Integrated Endpoints)

### 3.1 Authentication & User Session
| Method | Backend URL | Frontend Caller(s) | Request Params / DTO | Response DTO | Backend Security | Frontend Guard | Contract Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/auth/login` | `AuthContext.tsx:154`, `Login.tsx` | `AuthRequestDTO` (`email, password`) | `AuthResponseDTO` (`accessToken, refreshToken, user`) | `permitAll` | Public `/login` | Match (Login client validates password min `6` vs min `8` on password-create DTOs) |
| `POST` | `/api/auth/refresh` | `client.ts` (401 interceptor), `AuthContext.tsx` | `TokenRefreshRequestDTO` (`refreshToken`) | `AuthResponseDTO` | `permitAll` | Automatic | Match |
| `POST` | `/api/auth/logout` | `AuthContext.tsx:171` | `TokenRefreshRequestDTO` (`refreshToken`) | `String` | `permitAll` | Authenticated UI | Minor: `/logout` not in `isAuthRoute` exclusion list in `client.ts` |

### 3.2 Employee Self-Service & Leave Lifecycle
| Method | Backend URL | Frontend Caller(s) | Request Params / DTO | Response DTO | Backend Security | Frontend Guard | Contract Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/employees/me` | `AuthContext.tsx:97` | — | `EmployeeResponseDTO` | `isAuthenticated()` | All authenticated routes | Match |
| `PUT` | `/api/employees/me/profile` | `Profile.tsx:86` | `EmployeeProfileUpdateDTO` (`firstName, lastName, phone?`) | `EmployeeResponseDTO` | `isAuthenticated()` | `EMPLOYEE, MANAGER, HR, ADMIN` | Route guard excludes `SECURITY_OFFICER` |
| `PUT` | `/api/employees/me/password` | `Profile.tsx:122` | `PasswordChangeRequestDTO` (`currentPassword, newPassword[8..100]`) | `String` | `isAuthenticated()` | `EMPLOYEE, MANAGER, HR, ADMIN` | Route guard excludes `SECURITY_OFFICER` |
| `GET` | `/api/leave-types` | `Dashboard.tsx:96`, `ApplyLeave.tsx:78`, `LeaveTypeManagement.tsx:76`, `LeaveBalanceManagement.tsx:117`, `AdminDashboard.tsx:150` | `?active={boolean}` (optional) | `List<LeaveTypeResponseDTO>` | `isAuthenticated()` | Various | Match |
| `GET` | `/api/leave-balances/me` | `Dashboard.tsx:76`, `ApplyLeave.tsx:80,83` | `?year={int}` (optional) | `List<LeaveBalanceResponseDTO>` | `isAuthenticated()` | `EMPLOYEE, MANAGER, HR, ADMIN` | Defect: `ApplyLeave.tsx` queries `currentYear` only even when `startDate` is next year |
| `GET` | `/api/leave-requests/check-overlap` | `ApplyLeave.tsx:165` | `?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD` (backend also supports optional `employeeId`) | `OverlapCheckResponseDTO` (`overlapping, message, conflictingRequests`) | `isAuthenticated()` | `EMPLOYEE, MANAGER, HR, ADMIN` | Minor TS gap: `OverlapCheckResponse` omits `conflictingRequests` |
| `POST` | `/api/leave-requests` | `ApplyLeave.tsx:247` | `LeaveRequestDTO` + `Idempotency-Key` header | `LeaveResponseDTO` (`201`) | `LEAVE_CREATE` | `EMPLOYEE, MANAGER, HR, ADMIN` | Partial mismatch: `MANAGER`-only account lacks `LEAVE_CREATE` in Liquibase `014`; TS omits `employeeId?`, `requiresDualApproval?` |
| `GET` | `/api/leave-requests/me` | `Dashboard.tsx:87`, `MyLeaves.tsx:106` | `?status?, ?year?, Pageable` | `Page<LeaveResponseDTO>` | `isAuthenticated()` | `EMPLOYEE, MANAGER, HR, ADMIN` | Defect: `Dashboard` fetches `size=10` for summary cards; `MyLeaves` omits `PARTIALLY_APPROVED` tab and filters `searchQuery` client-side on single page |
| `GET` | `/api/leave-requests/{id}` | `MyLeaves.tsx:154`, `TeamLeaveDetailModal.tsx:78` | Path `id` | `LeaveResponseDTO` | `@securityService.canViewLeaveRequest` | Self / Approvers | Match |
| `PUT` | `/api/leave-requests/{id}/cancel` | `Dashboard.tsx:178`, `MyLeaves.tsx:170` | Path `id` (backend accepts `PUT/PATCH/POST`) | `LeaveResponseDTO` | `@securityService.canCancelLeaveRequest` | `PENDING` only in UI | Defect: UI restricts cancel to `PENDING` only; `MANAGER`-only lacks `LEAVE_CANCEL` in Liquibase `014` |

### 3.3 Manager & Approval Workflows
| Method | Backend URL | Frontend Caller(s) | Request Params / DTO | Response DTO | Backend Security | Frontend Guard | Contract Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/managers/me/team` | `ManagerDashboard.tsx:119` | — | `List<EmployeeResponseDTO>` | `LEAVE_VIEW_TEAM` | `MANAGER, ADMIN` | Match |
| `GET` | `/api/managers/me/leave-requests` | `ManagerDashboard.tsx:120`, `LeaveApprovals.tsx:105` | — | `List<LeaveResponseDTO>` | `LEAVE_VIEW_TEAM` | `MANAGER, ADMIN` | Match (note backend alias `/api/managers/me/hierarchy` unused) |
| `GET` | `/api/managers/me/team-hierarchy` | `ManagerDashboard.tsx:121` | — | `TeamHierarchyDTO` | `LEAVE_VIEW_TEAM` | `MANAGER, ADMIN` | Minor: error silently swallowed |
| `GET` | `/api/leave-requests` | `LeaveApprovals.tsx:109`, `AdminDashboard.tsx:152,155,158` | `?employeeId?, ?status?, ?startDate?, ?endDate?, ?leaveTypeId?, ?departmentId?, Pageable` | `Page<LeaveResponseDTO>` | `LEAVE_VIEW_ALL` | `HR, ADMIN` | Defect: `LeaveApprovals` hardcodes `size=100` instead of server pagination/filters |
| `GET` | `/api/leave-requests/{id}/signoffs` | `TeamLeaveDetailModal.tsx:79` | Path `id` | `List<LeaveSignoffResponseDTO>` | `@securityService.canViewLeaveRequest` | `MANAGER, HR, ADMIN` | Match |
| `GET` | `/api/leave-requests/employee/{employeeId}` | `EmployeeLeaveDrawer.tsx:52` | Path `employeeId` | `List<LeaveResponseDTO>` | `@securityService.canViewEmployee` | `MANAGER, HR, ADMIN` | Match |
| `GET` | `/api/leave-balances/employee/{employeeId}` | `LeaveBalanceManagement.tsx:156`, `EmployeeLeaveDrawer.tsx:50`, `TeamLeaveDetailModal.tsx:82`, `LeaveApprovalDecisionDialogs.tsx:114` | Path `employeeId`, `?year?` | `List<LeaveBalanceResponseDTO>` | `@securityService.canViewEmployee` | `MANAGER, HR, ADMIN` | Match |
| `PUT` | `/api/leave-requests/{id}/approve` | `LeaveApprovalDecisionDialogs.tsx:106` | Path `id` (`PUT/PATCH/POST`) | `LeaveResponseDTO` | `@securityService.canApproveLeaveRequest` | `MANAGER, HR, ADMIN` | Defect: UI allows clicking Approve again after own stage (`managerApprovalStatus` / `hrApprovalStatus`) is already `APPROVED` |
| `PUT` | `/api/leave-requests/{id}/reject` | `LeaveApprovalDecisionDialogs.tsx:320` | Body `RejectRequestDTO` (`{ reason }`) (`PUT/PATCH/POST`) | `LeaveResponseDTO` | `@securityService.canRejectLeaveRequest` | `MANAGER, HR, ADMIN` | Same stage-lock defect as approve |

### 3.4 Employees, Departments & Organization Hierarchy
| Method | Backend URL | Frontend Caller(s) | Request Params / DTO | Response DTO | Backend Security | Frontend Guard | Contract Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/employees` | `EmployeeManagement.tsx:126,153`, `DepartmentManagement.tsx`, `OrgHierarchy.tsx`, `LeaveBalanceManagement.tsx:113`, `AdminDashboard.tsx:148` | `?search?, Pageable` | `Page<EmployeeResponseDTO>` | `EMPLOYEE_VIEW` | `ADMIN, HR, MANAGER` (+ `EMPLOYEE` on `/hierarchy`!) | Defect: `/hierarchy` swallows or fails for `EMPLOYEE` lacking `EMPLOYEE_VIEW`; picker dropdowns capped at `size=200` |
| `POST` | `/api/employees` | `EmployeeFormDialog.tsx:196` | `EmployeeRequestDTO` | `EmployeeResponseDTO` (`201`) | `EMPLOYEE_CREATE` | `ADMIN, HR` (`canManageEmployees` in `EmployeeManagement.tsx:69,299`) | Match (`MANAGER` has read-only access on `/employees`) |
| `PUT` | `/api/employees/{id}` | `EmployeeFormDialog.tsx:195` | `EmployeeRequestDTO` | `EmployeeResponseDTO` | `EMPLOYEE_UPDATE` | `ADMIN, HR` | Match |
| `PUT` | `/api/employees/{id}/department` | `EmployeeDetailModal.tsx:139` | `?departmentId=` | `EmployeeResponseDTO` | `EMPLOYEE_UPDATE` | `ADMIN, HR` | Match |
| `PATCH` | `/api/employees/{id}/status` | `EmployeeDetailModal.tsx:162` | `?status=` | `EmployeeResponseDTO` | `EMPLOYEE_UPDATE` | `ADMIN, HR` | Match |
| `PATCH` | `/api/employees/{id}/manager` | `ManagerAssignDialog.tsx:95` | `?managerId?=` | `EmployeeResponseDTO` | `EMPLOYEE_UPDATE` | `ADMIN, HR` | Match |
| `PATCH` | `/api/employees/{id}/role` | `EmployeeDetailModal.tsx:186` | `?roleName=` | `EmployeeResponseDTO` | `ROLE_PERMISSION_MANAGE` | `ADMIN` / `EmployeeDetailModal` | Defect: UI dropdown defaults hardcoded to `'EMPLOYEE'` (cannot see current role); offers `SECURITY_OFFICER` despite route lockouts |
| `DELETE` | `/api/employees/{id}` | `EmployeeDetailModal.tsx:736` | Path `id` | `void` (`200`) | `EMPLOYEE_DEACTIVATE` | `ADMIN, HR` | Match |
| `GET` | `/api/employees/me/hierarchy` | `HierarchyTreeView.tsx:185` | — | `EmployeeHierarchyDTO` | `isAuthenticated()` | `/hierarchy` | Match |
| `GET` | `/api/employees/{id}/hierarchy` | `HierarchyTreeView.tsx:185` | Path `id` | `EmployeeHierarchyDTO` | `@securityService.canViewEmployee` | `/hierarchy`, `/departments`, `/employees` | Match |
| `GET` | `/api/departments` | `DepartmentManagement.tsx:131`, `EmployeeManagement.tsx:125`, `OrgHierarchy.tsx:53`, `LeaveBalanceManagement.tsx:116`, `AdminDashboard.tsx:149` | — | `List<DepartmentResponseDTO>` | `DEPARTMENT_VIEW` | `/departments`, `/employees`, `/hierarchy`, `/admin`, `/admin/leave-balances` | Defect: `EMPLOYEE` lacks `DEPARTMENT_VIEW` in Liquibase `014`, causing `403` on `/hierarchy`; TS `Department` declares phantom `active?: boolean` |
| `GET` | `/api/departments/hierarchy` | `OrgHierarchy.tsx:54`, `DepartmentManagement.tsx:132` | — | `List<DepartmentHierarchyDTO>` | `DEPARTMENT_VIEW` | `/hierarchy`, `/departments` | Defect: `403` for `EMPLOYEE` on `/hierarchy`; silently swallowed on `/departments` |
| `GET` | `/api/departments/{id}/employees` | `DepartmentManagement.tsx:208`, `EmployeeManagement.tsx:158`, `InitializeBalancesDialog.tsx:135` | Path `id` | `List<EmployeeResponseDTO>` | `DEPARTMENT_VIEW` | `ADMIN, HR, MANAGER` | Match |
| `POST` | `/api/departments` | `DepartmentManagement.tsx:253` | `DepartmentRequestDTO` (`{ name }`) | `DepartmentResponseDTO` (`201`) | `DEPARTMENT_MANAGE` | `ADMIN, HR` | Match |
| `PUT` | `/api/departments/{id}` | `DepartmentManagement.tsx:250` | `DepartmentRequestDTO` (`{ name }`) | `DepartmentResponseDTO` | `DEPARTMENT_MANAGE` | `ADMIN, HR` | Match |
| `PATCH` | `/api/departments/{id}/manager` | `ManagerAssignDialog.tsx:106` | `?managerId?=` | `DepartmentResponseDTO` | `DEPARTMENT_MANAGE` | `ADMIN, HR` | Match |
| `DELETE` | `/api/departments/{id}` | `DepartmentManagement.tsx:271` | Path `id` | `void` (`204`) | `DEPARTMENT_MANAGE` | `ADMIN, HR` | Match |

### 3.5 Leave Types, Balances, RBAC, Users & Security Governance
| Method | Backend URL | Frontend Caller(s) | Request Params / DTO | Response DTO | Backend Security | Frontend Guard | Contract Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/leave-types` | `LeaveTypeFormDialog.tsx:102` | `LeaveTypeRequestDTO` (`name, description?, defaultDays`) | `LeaveTypeResponseDTO` (`201`) | `LEAVE_TYPE_MANAGE` | `ADMIN, HR` | Match |
| `PUT` | `/api/leave-types/{id}` | `LeaveTypeFormDialog.tsx:101` | `LeaveTypeRequestDTO` | `LeaveTypeResponseDTO` | `LEAVE_TYPE_MANAGE` | `ADMIN, HR` | Match |
| `PUT` | `/api/leave-types/{id}/activate` | `LeaveTypeManagement.tsx:118` | Path `id` | `LeaveTypeResponseDTO` | `LEAVE_TYPE_MANAGE` | `ADMIN, HR` | Match |
| `PUT` | `/api/leave-types/{id}/deactivate` | `LeaveTypeManagement.tsx:118` | Path `id` | `LeaveTypeResponseDTO` | `LEAVE_TYPE_MANAGE` | `ADMIN, HR` | Match |
| `DELETE` | `/api/leave-types/{id}` | `LeaveTypeManagement.tsx:136` | Path `id` | `void` (`204`) | `LEAVE_TYPE_MANAGE` | `ADMIN, HR` | Match |
| `GET` | `/api/leave-balances` | `LeaveBalanceManagement.tsx:112`, `AdminDashboard.tsx:151` | — | `List<LeaveBalanceResponseDTO>` | `LEAVE_BALANCE_MANAGE` | `ADMIN, HR` | Match (unpaginated list on backend) |
| `POST` | `/api/leave-balances` | `LeaveBalanceFormDialog.tsx:169` | `LeaveBalanceRequestDTO` | `LeaveBalanceResponseDTO` (`201`) | `LEAVE_BALANCE_MANAGE` | `ADMIN, HR` | TS `LeaveBalance` declares legacy phantom `totalDays`/`usedDays`/`availableDays` |
| `PUT` | `/api/leave-balances/{id}` | `LeaveBalanceFormDialog.tsx:156` | `LeaveBalanceRequestDTO` | `LeaveBalanceResponseDTO` | `LEAVE_BALANCE_MANAGE` | `ADMIN, HR` | Match |
| `DELETE` | `/api/leave-balances/{id}` | `LeaveBalanceManagement.tsx:277` | Path `id` | `void` (`204`) | `LEAVE_BALANCE_MANAGE` | `ADMIN, HR` | Match |
| `POST` | `/api/leave-balances/employee/{employeeId}/initialize` | `InitializeBalancesDialog.tsx:112,153` | `?year?` | `List<LeaveBalanceResponseDTO>` | `LEAVE_BALANCE_MANAGE` | `ADMIN, HR` | Minor UI bug in `InitializeBalancesDialog.tsx:70` (`defaultEmployeeId ? 'SINGLE' : 'SINGLE'`) |
| `GET` | `/api/roles` | `RolesPermissions.tsx:120` | — | `List<RoleResponseDTO>` | `ROLE_PERMISSION_MANAGE \| hasRole('ADMIN')` | `ADMIN` | Match |
| `GET` | `/api/permissions` | `RolesPermissions.tsx:121` | — | `List<PermissionResponseDTO>` | `ROLE_PERMISSION_MANAGE \| hasRole('ADMIN')` | `ADMIN` | Match |
| `GET` | `/api/roles/{roleId}/permissions` | `RolesPermissions.tsx:130` | Path `roleId` | `List<PermissionResponseDTO>` | `ROLE_PERMISSION_MANAGE \| hasRole('ADMIN')` | `ADMIN` | Match |
| `PUT` | `/api/roles/{roleId}/permissions` | `RolesPermissions.tsx:249` | `List<Long>` | `List<PermissionResponseDTO>` | `ROLE_PERMISSION_MANAGE \| hasRole('ADMIN')` | `ADMIN` | Match |
| `GET` | `/api/users` | `AdminDashboard.tsx:185`, `RolesPermissions.tsx:173` | `?locked?, Pageable` | `Page<UserResponseDTO>` | `hasRole('ADMIN') \| SECURITY_EVENT_MANAGE \| USER_LOCK_MANAGE` | `ADMIN` | RBAC gap: `SECURITY_OFFICER` allowed in backend, blocked in frontend |
| `PUT` | `/api/users/{id}/lock` | `RolesPermissions.tsx:273` | `?reason?` (`null` body) | `UserResponseDTO` | `hasRole('ADMIN') \| SECURITY_EVENT_MANAGE \| USER_LOCK_MANAGE` | `ADMIN` | RBAC gap: `SECURITY_OFFICER` blocked in frontend |
| `PUT` | `/api/users/{id}/unlock` | `AdminDashboard.tsx:271`, `RolesPermissions.tsx:290` | Path `id` | `UserResponseDTO` | `hasRole('ADMIN') \| SECURITY_EVENT_MANAGE \| USER_LOCK_MANAGE` | `ADMIN` | RBAC gap: `SECURITY_OFFICER` blocked in frontend |
| `GET` | `/api/security-events/summary` | `AdminDashboard.tsx:161` | — | `SecurityEventSummaryDTO` | `ROLE_ADMIN \| ADMIN_VIEW \| AUDIT_LOG_VIEW \| ROLE_HR \| SECURITY_EVENT_MANAGE` | `ADMIN` | RBAC gap (`SECURITY_OFFICER`, `HR` have no route to `/admin`); error swallowed |
| `GET` | `/api/security-events` | `AdminDashboard.tsx:165` | `?eventType?, ?severity?, ?status?, ?userId?, ?email?, ?ipAddress?, ?minThreatScore?, ?startDate?, ?endDate?, Pageable` | `Page<SecurityEventResponseDTO>` | Same as summary | `ADMIN` | Error swallowed; only first 10 loaded with no server filters |
| `POST` | `/api/security-events/{id}/investigate` | `AdminDashboard.tsx:237` | `?notes?` (`null` body) | `SecurityEventResponseDTO` | `ROLE_ADMIN \| SECURITY_EVENT_MANAGE` | `ADMIN` | RBAC gap: `SECURITY_OFFICER` excluded |
| `POST` | `/api/security-events/{id}/resolve` | `AdminDashboard.tsx:254` | `?notes?` (`null` body) | `SecurityEventResponseDTO` | `ROLE_ADMIN \| SECURITY_EVENT_MANAGE` | `ADMIN` | RBAC gap: `SECURITY_OFFICER` excluded |
| `GET` | `/api/audit-logs` | `AdminDashboard.tsx:170` | `?userId?, ?action?, ?entityType?, ?entityId?, ?startDate?, ?endDate?, Pageable` | `Page<AuditLogResponseDTO>` | `ADMIN_VIEW \| ROLE_ADMIN \| AUDIT_LOG_VIEW` | `ADMIN` | Error swallowed; no dedicated full audit log view/filter UI |
| `GET` | `/api/audit-logs/authorization` | `AdminDashboard.tsx:175` | `?userId?, ?email?, ?action?, ?resource?, ?decision?, ?startDate?, ?endDate?, Pageable` | `Page<AuthorizationAuditResponseDTO>` | `ADMIN_VIEW \| ROLE_ADMIN \| AUDIT_LOG_VIEW` | `ADMIN` | Error swallowed; `AuthorizationAuditController` endpoints unintegrated |
| `GET` | `/api/login-history` | `AdminDashboard.tsx:180` | `?userId?, ?email?, ?status?, ?startDate?, ?endDate?, Pageable` | `Page<LoginHistoryResponseDTO>` | `ADMIN_VIEW \| ROLE_ADMIN \| AUDIT_LOG_VIEW` | `ADMIN` | Error swallowed |

---

## 4. Complete Inventory of Unintegrated Backend APIs (`61` Handler Methods)

### 4.1 Gaps on Partially Integrated Controllers (`27` Methods)
| Controller | Method & Path | Backend `@PreAuthorize` | Impact / Why Missing in UI |
| --- | --- | --- | --- |
| `AuthController` | `POST /api/auth/register` | `permitAll` | No self-registration page/route in frontend |
| `AuthController` | `POST /api/auth/change-password` | `isAuthenticated()` | Duplicate of `PUT /api/employees/me/password` (used by `Profile.tsx`) |
| `AuthController` | `GET /api/auth/login-history` | `isAuthenticated()` | Redundant with `/api/login-history/me` |
| `EmployeeController` | `POST /api/employees/me/change-password` | `isAuthenticated()` | Intentionally `@Deprecated` in favor of `PUT /api/employees/me/password` |
| `EmployeeController` | `GET /api/employees/{id}` | `@securityService.canViewEmployee` | Modals reuse list payload instead of fresh single-record fetch |
| `EmployeeController` | `PUT /api/employees/{id}/profile` | `@securityService.isSelf` | Redundant with `PUT /api/employees/me/profile` |
| `DepartmentController` | `GET /api/departments/{id}` | `DEPARTMENT_VIEW` | Not needed since `/api/departments` lists all |
| `DepartmentController` | `GET /api/departments/{id}/hierarchy` | `DEPARTMENT_VIEW` | UI uses full `/api/departments/hierarchy` |
| `LeaveRequestController` | `GET /api/leave-requests/status/{status}` | `LEAVE_VIEW_ALL` | Covered by `GET /api/leave-requests?status=...` |
| `LeaveTypeController` | `GET /api/leave-types/{id}` | `isAuthenticated()` | Covered by list fetch + dialog state |
| `LeaveBalanceController` | `GET /api/leave-balances/{id}` | `LEAVE_BALANCE_MANAGE` | Covered by list fetch + dialog state |
| `ManagerController` | `GET /api/managers/{id}/team` | `@securityService.canViewManagerTeam` | HR/Admin cannot drill into another manager's `/managers/{id}` team dashboard |
| `ManagerController` | `GET /api/managers/{id}/team-hierarchy` (alias `/{id}/hierarchy`) | `@securityService.canViewManagerTeam` | Covered partially by `/api/departments/hierarchy` & `/api/employees/{id}/hierarchy` |
| `RolePermissionController` | `POST /api/roles/{roleId}/permissions/{permissionId}` | `ROLE_PERMISSION_MANAGE \| hasRole('ADMIN')` | UI uses batch `PUT /api/roles/{roleId}/permissions` |
| `RolePermissionController` | `DELETE /api/roles/{roleId}/permissions/{permissionId}` | `ROLE_PERMISSION_MANAGE \| hasRole('ADMIN')` | UI uses batch `PUT /api/roles/{roleId}/permissions` |
| `UserController` | `GET /api/users/{id}` | `hasRole('ADMIN') \| SECURITY_EVENT_MANAGE \| USER_LOCK_MANAGE \| isSelfUser` | Users tab relies on paginated `/api/users` list |
| `AuditLogController` | `GET /api/audit-logs/security-events`, `GET /{id}`, `GET /entity/{entityType}/{entityId}`, `GET /transaction-reviews` | `ADMIN_VIEW \| ROLE_ADMIN \| AUDIT_LOG_VIEW` | No entity audit drill-down, detail inspector, or transaction-review feed on UI |
| `LoginHistoryController` | `GET /me`, `GET /me/summary`, `GET /user/{userId}`, `GET /user/{userId}/summary` | `isAuthenticated()` (`/me*`) / Audit perms | Users cannot view own login activity/summary in `Profile.tsx`; admins cannot inspect per-user login history |
| `SecurityEventController` | `GET /{id}`, `PATCH /{id}/status`, `POST /{id}/false-positive` | Read perms / `ROLE_ADMIN \| SECURITY_EVENT_MANAGE` | Admins/Security Officers cannot triage an incident as `FALSE_POSITIVE` or set arbitrary status |

### 4.2 Entirely Unintegrated Backend Controllers (`34` Methods across `7` Controllers)
| Controller | Base Path | Methods | Backend `@PreAuthorize` Highlights | Gap Description |
| --- | --- | ---: | --- | --- |
| `AuthorizationAuditController` | `/api/authorization-audits` | 5 | `GET` (`/`, `/summary`, `/user/{userId}`, `/{id}`) + `isAuthenticated()` (`/me`) | Authorization summary KPIs & `/me` access history unexposed |
| `TransactionReviewController` | `/api/transaction-reviews` | 9 | `ROLE_ADMIN \| ROLE_HR \| AUDIT_VIEW \| ADMIN_AUDIT_VIEW` + `isAuthenticated()` (`/me`) | Entire transaction-review & flagging compliance workflow missing from Admin/HR UI. *(Note: `AUDIT_VIEW` & `ADMIN_AUDIT_VIEW` are not seeded in Liquibase; only `ROLE_ADMIN`/`ROLE_HR` pass)* |
| `SensitiveDataController` | `/api/sensitive-data` | 6 | `isAuthenticated()` (`/mask`, `/me/export`), `ROLE_ADMIN \| ADMIN_SECURITY_VIEW`, `ROLE_ADMIN \| ADMIN_USER_MANAGE` | GDPR personal data export (`/me/export`, `/export/{employeeId}`) and anonymization UI missing. *(Note: `ADMIN_SECURITY_VIEW` & `ADMIN_USER_MANAGE` not seeded in Liquibase)* |
| `DatabaseBackupRestoreController` | `/api/audit/database/backup` | 4 | `ADMIN_VIEW \| ROLE_ADMIN \| SYSTEM_AUDIT \| hasRole('ADMIN')` (`restore` strictly `hasRole('ADMIN')`) | No operational DB backup/validate/restore UI *(Note: `SYSTEM_AUDIT` not seeded in Liquibase)* |
| `LiquibaseAuditController` | `/api/audit/liquibase` | 4 | Same ops audit authorities | No schema migration status/lock diagnostics UI |
| `PerformanceAndConnectionPoolAuditController` | `/api/audit/performance` | 3 | Same ops audit authorities | No HikariCP pool / query diagnostics UI |
| `TransactionAndIdempotencyAuditController` | `/api/audit/transactions` | 3 | Same ops audit authorities | No transaction integrity / idempotency cleanup UI |

---

## 5. Request & Response DTO Verification (`frontend/src/types/index.ts` vs Java DTOs)

| TypeScript Interface (`types/index.ts`) | Backend DTO | Status | Exact Discrepancies |
| --- | --- | --- | --- |
| `Department` (`line 46`) | `DepartmentResponseDTO` | **Mismatch** | TS declares `active?: boolean`, which does not exist in `DepartmentResponseDTO` (`id, name, managerId, managerName`) |
| `LeaveBalance` (`lines 120-122`) | `LeaveBalanceResponseDTO` | **Mismatch** | TS includes phantom legacy aliases `totalDays`, `usedDays`, `availableDays`; backend only emits `id, employee, leaveType, year, total, used, available` |
| `LeaveRequest` (`lines 151-158`) | `LeaveResponseDTO` | **Mismatch** | TS declares phantom legacy fields `days`, `createdAt`, `updatedAt`; backend only emits `requestedDays` and `appliedAt` (plus approval metadata & `signoffs`) |
| `CreateLeaveRequestDTO` (`lines 169-174`) | `LeaveRequestDTO` | **Incomplete** | Missing optional `employeeId?: number` and `requiresDualApproval?: boolean` accepted by `POST /api/leave-requests` |
| `OverlapCheckResponse` (`lines 176-179`) | `OverlapCheckResponseDTO` | **Incomplete** | Missing `conflictingRequests?: LeaveRequest[]` returned by `GET /api/leave-requests/check-overlap` |
| `User` (`lines 15-24`) | `UserResponseDTO` | **Incomplete / Duplicated** | Omits `failedLoginAttempts` & `lockExpiresAt`; `UserAccount` (`lines 214-225`) duplicates user structure instead of extending cleanly |
| `SecurityEventEntry` (`lines 256-273`) | `SecurityEventResponseDTO` | **Verified Match** | Both declare both `userEmail` and `email` along with severity, status, threatScore, resolution fields |
| `AuditLogEntry` | `AuditLogResponseDTO` | **Verify / Watch** | Backend uses `userEmail` (verified in `AuditLogResponseDTO.java:9`), not `actorEmail` |
| `EmployeeResponseDTO` vs `Employee` | `EmployeeResponseDTO` | **Structural Gap** | Backend `EmployeeResponseDTO` omits `roles` (`UserResponseDTO` holds roles); causes `EmployeeDetailModal.tsx` to fail to show an employee's current role |

---

## 6. Categorized Defect Register

| ID | Severity | Location | Defect Description | Recommended Fix |
| --- | --- | --- | --- | --- |
| **ENV-01** | **Critical** | `SecurityConfig.java:90-95` | `corsConfigurationSource()` hardcodes only `http(s)://localhost:[*]` and `http(s)://127.0.0.1:[*]`. Cross-origin production domains (or LAN dev testing via `vite --host`) fail CORS preflight (`403`). | Externalize `app.cors.allowed-origins` from env (`ALLOWED_ORIGINS`) or serve frontend same-origin via Nginx reverse proxy. |
| **ENV-02** | **Critical** | `Dockerfile`, `docker-compose.yml` | Container stack deploys only `db` (PostgreSQL) and `app` (Spring Boot); `src/main/resources/static` only contains `.gitkeep`. There is no frontend container or reverse proxy building/serving `frontend/dist`. | Add a dedicated multi-stage Nginx `frontend` service in `docker-compose.yml` (proxying `/api` to `app:8080` and serving static `dist/`) or bundle built assets. |
| **ENV-03** | **High** | `SecurityConfig.java:119`, `frontend/index.html:9-11` | Backend CSP sets `font-src 'self'`, whereas `frontend/index.html` loads Google Fonts from `https://fonts.googleapis.com` and `https://fonts.gstatic.com`. Fonts will be blocked when served under backend/matched CSP headers. | Self-host `Playfair Display` / `Inter` / `Cinzel` woff2 assets or allow Google Font origins in edge/backend CSP. |
| **RBAC-01** | **High** | `frontend/src/routes/AppRoutes.tsx:121-150`, `Sidebar.tsx:48`, `EmployeeDetailModal.tsx:64`, Liquibase `021` & `022` | `SECURITY_OFFICER` is seeded in backend Liquibase with `ADMIN_VIEW`, `AUDIT_LOG_VIEW`, `SECURITY_EVENT_MANAGE`, and `USER_LOCK_MANAGE` and can be assigned in UI, yet `/admin`, `/admin/roles-permissions`, `/profile`, and `/apply-leave` block `SECURITY_OFFICER` with `/unauthorized`. | Grant `SECURITY_OFFICER` access to `/profile` and Security/User-Lock views (or decouple Security Ops route from `LEAVE_*`/`EMPLOYEE_*` HR widgets that `SECURITY_OFFICER` lacks permissions for). |
| **RBAC-02** | **High** | `AppRoutes.tsx:111-113`, `OrgHierarchy.tsx:53-54`, Liquibase `014` | `/hierarchy` allows `EMPLOYEE`, yet unconditionally invokes `GET /api/departments` and `GET /api/departments/hierarchy` requiring `DEPARTMENT_VIEW` (plain `EMPLOYEE` lacks `DEPARTMENT_VIEW`, triggering `403`). | Either guard `/hierarchy` department calls by role/permission (falling back to `/api/employees/me/hierarchy` for `EMPLOYEE`) or restrict `/hierarchy` to roles holding `DEPARTMENT_VIEW`. |
| **RBAC-03** | **Medium** | `AppRoutes.tsx:46-66`, Liquibase `014` | A pure `MANAGER`-only account (without composite `EMPLOYEE` role) can enter `/apply-leave` (`allowedRoles` includes `MANAGER`), but Liquibase `014` only grants `LEAVE_CREATE` and `LEAVE_CANCEL` to `ADMIN`, `HR`, `EMPLOYEE`. | Keep composite `MANAGER + EMPLOYEE` assignment or align route/button checks to actual permission claims. |
| **RBAC-04** | **Medium** | `EmployeeDetailModal.tsx:87,567` | Because `EmployeeResponseDTO` excludes user roles, `selectedRole` hardcodes `'EMPLOYEE'` as initial value instead of displaying the target employee's real role; no self-demotion guard exists. | Fetch linked user roles or return `roles` on `EmployeeResponseDTO` / admin user map; prevent admin self-role-overwrite accidentally. |
| **FUNC-01** | **High** | `ApplyLeave.tsx:79-90,122-129` | Balance quota query fetches only `year=currentYear`. Selecting a `startDate` in `currentYear + 1` compares next year's request against this year's quota (`exceedsBalance`). | Re-fetch `/api/leave-balances/me?year=<selectedStartYear>` whenever `startDate` year changes. |
| **FUNC-02** | **High** | `LeaveApprovals.tsx:109-113,136-139` | Organization approval queue hardcodes `page=0, size=100` on `GET /api/leave-requests` and paginates/filters client-side, silently truncating records beyond 100. `useEffect` at lines 136–139 has `[]` deps. | Use server-side `status`, `startDate`, `endDate`, `departmentId`, `leaveTypeId`, and `Pageable` params; fix `useEffect` dependency array. |
| **FUNC-03** | **High** | `ManagerDashboard.tsx:223`, `LeaveApprovals.tsx:549`, `TeamLeaveDetailModal.tsx:110` | On `PARTIALLY_APPROVED` dual-approval leaves, `isActionable` only checks `PENDING` / `PARTIALLY_APPROVED` and keeps approve/reject enabled even if the caller's role stage (`managerApprovalStatus` or `hrApprovalStatus`) is already `APPROVED`, causing `400 Bad Request` on click. | Disable decision buttons when the active role's sign-off stage is already completed and show stage badge status. |
| **FUNC-04** | **Medium** | `Dashboard.tsx:84-87,134,153-163,863` | Dashboard fetches only `page=0&size=10` for `/api/leave-requests/me` yet renders totals as complete metrics; counts/cancels only `PENDING` (ignoring `PARTIALLY_APPROVED`); date diff parses `'YYYY-MM-DD'` as UTC via `new Date(dateStr)` before `.setHours(0,0,0,0)` and compares against UTC `toISOString().split('T')[0]`. | Parse `YYYY-MM-DD` as local date without UTC shift; include `PARTIALLY_APPROVED` cleanly; display paginated footnote or dedicated summary counts. |
| **FUNC-05** | **Medium** | `MyLeaves.tsx:129-147,217-278,582,819` | Duplicates `getStatusChip()` (omits `PARTIALLY_APPROVED` styling & filter tab); blocks cancelling `PARTIALLY_APPROVED`; `searchQuery` filters only the 10 rows of the current server page while `TablePagination` displays global `totalElements`. | Reuse `<LeaveStatusChip>`, add `PARTIALLY_APPROVED` filter + cancel support, and handle search/count consistently. |
| **FUNC-06** | **Medium** | `EmployeeManagement.tsx:126`, `DepartmentManagement.tsx:135`, `OrgHierarchy.tsx:55`, `LeaveBalanceManagement.tsx:113` | Manager/employee selector dropdowns hardcode `GET /api/employees?page=0&size=200`. Organizations exceeding 200 employees truncate picker options and silently omit staff. | Replace bounded `size=200` pre-fetch with server-backed search autocomplete (`?search=`) or paginated fetching. |
| **FUNC-07** | **Medium** | `ManagerDashboard.tsx:121`, `DepartmentManagement.tsx:132`, `OrgHierarchy.tsx`, `AdminDashboard.tsx:161-188` | Auxiliary API fetches swallow errors silently via `.catch(() => ({ data: ... }))`, hiding permission failures (`403`) or outages as empty UI tables. | Surface non-fatal warning banners when sub-panels fail to load instead of indistinguishable empty states. |
| **AUTH-01** | **Low / Medium** | `Login.tsx:50`, `api/client.ts:171-174` | `Login.tsx` redirects to `location.state?.from?.pathname`, discarding query parameters and hash from protected deep links; `client.ts` `isAuthRoute` skips `/login, /register, /refresh` but not `/logout`. | Preserve `pathname + search + hash` in post-login redirect and include `/api/auth/logout` in `isAuthRoute`. |
| **CODE-01** | **Low** | `InitializeBalancesDialog.tsx:70`, `RolesPermissions.tsx:682` | `setScope(defaultEmployeeId ? 'SINGLE' : 'SINGLE')` has identical ternary branches; `RolesPermissions.tsx:682` renders literal `{id}` string notation inside prose. | Simplify initialization default logic (`'SINGLE'`) and replace literal placeholder phrasing. |

---

## 7. Development & Production Environment Verification

| Aspect | Development Setup | Production Setup | Audit Status |
| --- | --- | --- | --- |
| **API Base URL** | `frontend/.env` & `.env.example` set `VITE_API_BASE_URL=http://localhost:8080`; fallback in `client.ts` is `'http://localhost:8080'` | Must pass build-time `VITE_API_BASE_URL` before `npm run build` (Vite bakes `import.meta.env.*` statically into `dist/`) | **Warning**: No `.env.production` template; static build-time injection not documented in root `docker-compose.yml` |
| **Dev Server & Proxy** | `vite.config.ts` sets `port: 5173`, `host: true`, no `server.proxy` | `frontend/README.md` previously implied `npm run preview` (`4173`) | **Corrected in README**: `host: true` causes LAN access (`192.168.x.x`) to fail CORS; `vite preview` is unsuitable for production |
| **Spring CORS Policy** | `SecurityConfig.java:90-95` permits `http(s)://localhost:[*]` and `http(s)://127.0.0.1:[*]` with `allowCredentials(true)` | Identical hardcoded `localhost`/`127.0.0.1` patterns across all profiles (`application-prod.yml` adds no CORS overrides) | **Blocker for Cross-Origin Prod** unless fronted by same-origin reverse proxy or env-configured `allowedOriginPatterns` |
| **Security Headers & CSP** | Spring `SecurityConfig.java:119` sets `font-src 'self'`, `script-src 'self'`, `frame-ancestors 'none'` | `frontend/index.html` fetches external stylesheets/fonts from `fonts.googleapis.com` & `fonts.gstatic.com` | **Conflict**: Blocked if served with backend CSP headers unless fonts are self-hosted or CSP updated |
| **Containerization / Serving** | Local Vite dev (`5173`) + Spring Boot (`8080`) + Postgres (`5432` via `.env.dev.example`) | `Dockerfile` & `docker-compose.yml` only build backend JAR + Postgres (`app` & `db`); `src/main/resources/static/` has only `.gitkeep` | **Missing Frontend Deployment Pipeline** |
