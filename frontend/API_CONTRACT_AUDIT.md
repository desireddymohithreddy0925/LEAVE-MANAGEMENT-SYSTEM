# Frontend Architecture & Spring Boot API Contract Audit Report

**Original Pre-Remediation Audit Date**: December 3, 2026  
**Phase 14 Day 1 Reconciliation Date**: December 15, 2026 (`HEAD` `cd25edc`)  
**Audit Scope**: Every frontend page (`16`), reusable component (`19`), core plumbing module (`11`), Vitest suite/helper (`10` files added post-Dec-3 -> **`56` total files under `frontend/src/`**), environment configuration (`dev` and `prod`), and all `19` Spring Boot `@RestController`s (`124` backend endpoint handler methods).  
**Related Documentation**: [frontend/README.md](./README.md), [FRONTEND_TEST_SUITE_REPORT.md](./FRONTEND_TEST_SUITE_REPORT.md), [DEPLOYMENT_CICD_GUIDE.md](./DEPLOYMENT_CICD_GUIDE.md), [KNOWN_ISSUES_AND_RISK_REGISTER.md](../KNOWN_ISSUES_AND_RISK_REGISTER.md).  
**Reconciliation Basis**: Verified directly against `frontend/src/**`, backend controllers/services, local Vitest (`71/71`) & production build checks, and GitHub Actions CI Run [`49326724802`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49326724802).

> **Phase 14 Day 1 Reconciliation Notice (December 15, 2026):**  
> This document originally recorded the **December 3, 2026 read-only baseline** prior to frontend remediation, automated Vitest test creation, and Docker Nginx CI/CD integration. Both the historical Dec 3 baseline figures and the **reconciled current state** are preserved below so release claims link to verifiable code, test logs, and CI runs, including `3` Open High **backend** defects surfaced during E2E testing (`BE-BUG-001`, `BE-SEC-001`, `BE-SEC-002`).

---

## 1. Executive Summary (Baseline vs Reconciled Current State)

| Metric | Dec 3 Baseline | Dec 15 Reconciled | Current Status / Evidence |
| --- | ---: | ---: | --- |
| Frontend Production Files Audited (`frontend/src/`) | 46 | 46 | `16` pages, `19` components, `11` core modules (`+10` test/helper files under `frontend/src/test/` = **`56` total files**) |
| Frontend Automated Test Suites (`vitest`) | 0 | **8 suites (`71 / 71`)** | Verified cleanly in `npm --prefix frontend test` & CI job [`151784488750`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49326724802/job/151784488750) ([`FRONTEND_TEST_SUITE_REPORT.md`](./FRONTEND_TEST_SUITE_REPORT.md)) |
| Backend `@RestController`s / Handler Methods | 19 / 124 | 19 / 124 | Re-verified against Spring Boot backend controllers |
| Backend Endpoints Integrated in Frontend | 63 | **66** | Added `GET /api/employees/{id}`, `GET /api/departments/{id}/hierarchy`, `POST /api/security-events/{id}/false-positive` |
| Backend Endpoints Unintegrated in Frontend | 61 | **58** | `24` partial gaps on integrated controllers (Section 4.1) + `34` methods across `7` ops/audit/compliance controllers (Section 4.2) |
| Frontend Audit Defects (`ENV`/`RBAC`/`FUNC`/`AUTH`/`CODE`) | 16 Open | **0 Open High FE** | `14` Resolved, `2` Mitigated / Partial (`ENV-03` font origins behind proxy vs separate CDN, `FUNC-02` `size=100` status fetch cap on `LeaveApprovals.tsx`) |
| Open Backend Defects Surfaced During Contract E2E | — | **3 High (`OPEN`)** | `BE-BUG-001` (`DELETE /api/employees/{id}` cascade), `BE-SEC-001` (`ChangeMe123!` plaintext init), `BE-SEC-002` (Jackson 2 `@SensitiveData` ignored under Jackson 3 HTTP); queued for Phase 14 hardening ([`KNOWN_ISSUES_AND_RISK_REGISTER.md`](../KNOWN_ISSUES_AND_RISK_REGISTER.md)) |

### Status of December 3 Top Risks (Reconciled)
1. **Production Deployment & CORS (`ENV-01`, `ENV-02`, `ENV-03`) — MITIGATED VIA NGINX REVERSE PROXY / OPEN FOR SEPARATE CDN ORIGINS**: `frontend/Dockerfile` (`nginxinc/nginx-unprivileged:1.27-alpine`), `frontend/nginx.conf`, root `docker-compose.yml` (`lms-frontend`), `.env.production.example`, `resolveApiBaseUrl()` in `src/api/client.ts`, and `verify-production-build.mjs` are implemented and verified in CI Run [`49326724802`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49326724802) (`docker-compose-e2e`). Same-origin proxy deployment eliminates cross-origin CORS blocks (`ENV-01`). Separate static CDN hosting (`KI-006`) still requires adding the HTTPS origin to `SecurityConfig.corsConfigurationSource()` and aligning Google Fonts CDN origins in `ENV-03`.
2. **RBAC Mismatch Between Liquibase Permissions and Frontend Guards (`RBAC-01`..`04`) — RESOLVED IN FRONTEND**:
   - `AppRoutes.tsx` & `Sidebar.tsx` now grant `SECURITY_OFFICER` access to `/admin`, `/admin/roles-permissions`, and `/profile`, while `AdminDashboard.tsx` and `RolesPermissions.tsx` isolate workforce/HR APIs when unauthorized (`AdminDashboard.tsx` also integrates `/false-positive`).
   - `OrgHierarchy.tsx` guards `canViewOrgTree = hasAnyRole(['ADMIN', 'HR', 'MANAGER'])` before calling `/api/departments` and `/api/departments/hierarchy`, so `EMPLOYEE` calls only `/api/employees/me/hierarchy` without triggering `403`.
   - `ApplyLeave.tsx`, `MyLeaves.tsx`, and `Profile.tsx` remain accessible to `MANAGER`; single-role `MANAGER` accounts without composite `EMPLOYEE` role permissions are documented as an expected Liquibase `014` RBAC constraint (`BE-CON-001`).
   - `EmployeeDetailModal.tsx` now fetches `GET /api/employees/{id}` and resolves linked account roles from `/api/users` with a self-role-overwrite guard.
3. **Dual-Approval UX Gap (`FUNC-01`..`03`) & Truncation (`FUNC-06`) — RESOLVED (WITH `FUNC-02` CAP NOTE)**:
   - `ApplyLeave.tsx` now dynamically fetches `/api/leave-balances/me?year=<selectedStartYear>` and supports `requiresDualApproval`.
   - `ManagerDashboard.tsx`, `LeaveApprovals.tsx`, and `TeamLeaveDetailModal.tsx` enforce Stage 1/2 completion lockouts and self-request segregation (`ApprovalAndCancellation.test.tsx`). `LeaveApprovals.tsx` adds `status`, `startDate`, `endDate`, and clean `useEffect` dependencies (though global HR/Admin fetches per status tab still request `page: 0, size: 100`).
   - `MyLeaves.tsx` & `Dashboard.tsx` support `PARTIALLY_APPROVED`, `LeaveStatusChip`, and UTC-safe local date parsing (`getLocalIsoDate()`); `fetchAllEmployeesDirectory()` eliminates the silent `200`-row employee picker truncation.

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

## 3. Complete Frontend-to-Backend API Mapping Matrix (`66` Integrated Handler Methods; `63` in Dec 3 Baseline + `3` Post-Dec-3 Integrations)

### 3.1 Authentication & User Session
| Method | Backend URL | Frontend Caller(s) | Request Params / DTO | Response DTO | Backend Security | Frontend Guard | Contract Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/auth/login` | `AuthContext.tsx:154`, `Login.tsx` | `AuthRequestDTO` (`email, password`) | `AuthResponseDTO` (`accessToken, refreshToken, user`) | `permitAll` | Public `/login` | Match (Login client validates password min `6` vs min `8` on password-create DTOs) |
| `POST` | `/api/auth/refresh` | `client.ts` (401 interceptor), `AuthContext.tsx` | `TokenRefreshRequestDTO` (`refreshToken`) | `AuthResponseDTO` | `permitAll` | Automatic | Match |
| `POST` | `/api/auth/logout` | `AuthContext.tsx:171` | `TokenRefreshRequestDTO` (`refreshToken`) | `String` | `permitAll` | Authenticated UI | **Match (Resolved)** (`AUTH-01`: `/api/auth/logout` excluded in `isAuthRoute` at `client.ts:214`) |

### 3.2 Employee Self-Service & Leave Lifecycle
| Method | Backend URL | Frontend Caller(s) | Request Params / DTO | Response DTO | Backend Security | Frontend Guard | Contract Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/employees/me` | `AuthContext.tsx:97` | — | `EmployeeResponseDTO` | `isAuthenticated()` | All authenticated routes | Match |
| `PUT` | `/api/employees/me/profile` | `Profile.tsx:105` | `EmployeeProfileUpdateDTO` (`firstName, lastName, phone?`) | `EmployeeResponseDTO` | `isAuthenticated()` | `EMPLOYEE, MANAGER, HR, ADMIN, SECURITY_OFFICER` | **Match (Resolved)** (`RBAC-01` unlocked) |
| `PUT` | `/api/employees/me/password` | `Profile.tsx:153` | `PasswordChangeRequestDTO` (`currentPassword, newPassword[8..100]`) | `String` | `isAuthenticated()` | `EMPLOYEE, MANAGER, HR, ADMIN, SECURITY_OFFICER` | **Match (Resolved)** (`RBAC-01` unlocked) |
| `GET` | `/api/leave-types` | `Dashboard.tsx:101`, `ApplyLeave.tsx:102`, `LeaveTypeManagement.tsx:76`, `LeaveBalanceManagement.tsx:116`, `AdminDashboard.tsx:183` | `?active={boolean}` (optional) | `List<LeaveTypeResponseDTO>` | `isAuthenticated()` | Various | Match |
| `GET` | `/api/leave-balances/me` | `Dashboard.tsx:73`, `ApplyLeave.tsx:84,88` | `?year={int}` (optional) | `List<LeaveBalanceResponseDTO>` | `isAuthenticated()` | `EMPLOYEE, MANAGER, HR, ADMIN` | **Match (Resolved)** (`FUNC-01`: re-queries selected `startDate` year in `ApplyLeave.tsx`) |
| `GET` | `/api/leave-requests/check-overlap` | `ApplyLeave.tsx:177` | `?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD` (backend also supports optional `employeeId`) | `OverlapCheckResponseDTO` (`overlapping, message, conflictingRequests`) | `isAuthenticated()` | `EMPLOYEE, MANAGER, HR, ADMIN` | **Match (Resolved)** (`OverlapCheckResponse.conflictingRequests?` added in `types/index.ts`) |
| `POST` | `/api/leave-requests` | `ApplyLeave.tsx:265` | `LeaveRequestDTO` + `Idempotency-Key` header | `LeaveResponseDTO` (`201`) | `LEAVE_CREATE` | `EMPLOYEE, MANAGER, HR, ADMIN` | **Match w/ Constraint (`BE-CON-001`)** (`CreateLeaveRequestDTO` updated; single-role `MANAGER` requires composite `EMPLOYEE` role per Liquibase `014`) |
| `GET` | `/api/leave-requests/me` | `Dashboard.tsx:89`, `MyLeaves.tsx:109` | `?status?, ?year?, Pageable` | `Page<LeaveResponseDTO>` | `isAuthenticated()` | `EMPLOYEE, MANAGER, HR, ADMIN` | **Match (Resolved)** (`FUNC-04`/`05`: `Dashboard` uses `size=50` + local dates; `MyLeaves` uses `LeaveStatusChip` + `PARTIALLY_APPROVED`) |
| `GET` | `/api/leave-requests/{id}` | `MyLeaves.tsx:155`, `TeamLeaveDetailModal.tsx:81` | Path `id` | `LeaveResponseDTO` | `@securityService.canViewLeaveRequest` | Self / Approvers | Match |
| `PUT` | `/api/leave-requests/{id}/cancel` | `Dashboard.tsx:184`, `MyLeaves.tsx:172` | Path `id` (backend accepts `PUT/PATCH/POST`) | `LeaveResponseDTO` | `@securityService.canCancelLeaveRequest` | `PENDING, PARTIALLY_APPROVED, APPROVED` | **Match (Resolved)** (`ApprovalAndCancellation.test.tsx`; single-role `MANAGER` requires `EMPLOYEE` role per `BE-CON-001`) |

### 3.3 Manager & Approval Workflows
| Method | Backend URL | Frontend Caller(s) | Request Params / DTO | Response DTO | Backend Security | Frontend Guard | Contract Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/managers/me/team` | `ManagerDashboard.tsx:122` | — | `List<EmployeeResponseDTO>` | `LEAVE_VIEW_TEAM` | `MANAGER, ADMIN` | Match *(see `BE-SEC-002`: raw `salary`/`phone` masked UI-side only)* |
| `GET` | `/api/managers/me/leave-requests` | `ManagerDashboard.tsx:123`, `LeaveApprovals.tsx:113` | — | `List<LeaveResponseDTO>` | `LEAVE_VIEW_TEAM` | `MANAGER, ADMIN` | Match (note backend alias `/api/managers/me/hierarchy` unused) |
| `GET` | `/api/managers/me/team-hierarchy` | `ManagerDashboard.tsx:124` | — | `TeamHierarchyDTO` | `LEAVE_VIEW_TEAM` | `MANAGER, ADMIN` | **Match (Resolved)** (`FUNC-07`: error banner surfaced) |
| `GET` | `/api/leave-requests` | `LeaveApprovals.tsx:122-134`, `AdminDashboard.tsx:191-209` | `?employeeId?, ?status?, ?startDate?, ?endDate?, ?leaveTypeId?, ?departmentId?, Pageable` | `Page<LeaveResponseDTO>` | `LEAVE_VIEW_ALL` | `HR, ADMIN` | **Partial (`FUNC-02`)**: passes `status`/`year` server filters & reactive deps, though per-bucket queries request `size: 100` |
| `GET` | `/api/leave-requests/{id}/signoffs` | `TeamLeaveDetailModal.tsx:82` | Path `id` | `List<LeaveSignoffResponseDTO>` | `@securityService.canViewLeaveRequest` | `MANAGER, HR, ADMIN` | Match |
| `GET` | `/api/leave-requests/employee/{employeeId}` | `EmployeeLeaveDrawer.tsx:53` | Path `employeeId` | `List<LeaveResponseDTO>` | `@securityService.canViewEmployee` | `MANAGER, HR, ADMIN` | Match |
| `GET` | `/api/leave-balances/employee/{employeeId}` | `LeaveBalanceManagement.tsx:155`, `EmployeeLeaveDrawer.tsx:47`, `TeamLeaveDetailModal.tsx:85`, `LeaveApprovalDecisionDialogs.tsx:76,118` | Path `employeeId`, `?year?` | `List<LeaveBalanceResponseDTO>` | `@securityService.canViewEmployee` | `MANAGER, HR, ADMIN` | Match |
| `PUT` | `/api/leave-requests/{id}/approve` | `LeaveApprovalDecisionDialogs.tsx:109` | Path `id` (`PUT/PATCH/POST`) | `LeaveResponseDTO` | `@securityService.canApproveLeaveRequest` | `MANAGER, HR, ADMIN` | **Match (Resolved)** (`FUNC-03`: Stage 1/2 completion lockouts & self-approval guard enforced) |
| `PUT` | `/api/leave-requests/{id}/reject` | `LeaveApprovalDecisionDialogs.tsx:330` | Body `RejectRequestDTO` (`{ reason }`) (`PUT/PATCH/POST`) | `LeaveResponseDTO` | `@securityService.canRejectLeaveRequest` | `MANAGER, HR, ADMIN` | **Match (Resolved)** (mandatory trimmed reason & stage lockouts enforced) |

### 3.4 Employees, Departments & Organization Hierarchy
| Method | Backend URL | Frontend Caller(s) | Request Params / DTO | Response DTO | Backend Security | Frontend Guard | Contract Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `GET` | `/api/employees` | `EmployeeManagement.tsx:155`, `OrgHierarchy.tsx:57`, `organizationUtils.ts:260-273`, `AdminDashboard.tsx:175` | `?search?, Pageable` | `Page<EmployeeResponseDTO>` | `EMPLOYEE_VIEW` | `ADMIN, HR, MANAGER` | **Match (Resolved)** (`RBAC-02` & `FUNC-06`: `OrgHierarchy` gated; pickers use `fetchAllEmployeesDirectory()`) |
| `GET` | `/api/employees/{id}` | `EmployeeDetailModal.tsx:127` | Path `id` | `EmployeeResponseDTO` | `@securityService.canViewEmployee` | `ADMIN, HR, MANAGER` | **Integrated Post-Dec-3** *(previously listed in Section 4.1)* |
| `POST` | `/api/employees` | `EmployeeFormDialog.tsx:196` | `EmployeeRequestDTO` | `EmployeeResponseDTO` (`201`) | `EMPLOYEE_CREATE` | `ADMIN, HR` (`canManageEmployees` in `EmployeeManagement.tsx`) | Contract Match *(Backend `BE-SEC-001`: sets plaintext `"ChangeMe123!"`)* |
| `PUT` | `/api/employees/{id}` | `EmployeeFormDialog.tsx:195` | `EmployeeRequestDTO` | `EmployeeResponseDTO` | `EMPLOYEE_UPDATE` | `ADMIN, HR` | Match |
| `PUT` | `/api/employees/{id}/department` | `EmployeeDetailModal.tsx:195` | `?departmentId=` | `EmployeeResponseDTO` | `EMPLOYEE_UPDATE` | `ADMIN, HR` | Match |
| `PATCH` | `/api/employees/{id}/status` | `EmployeeDetailModal.tsx:218` | `?status=` | `EmployeeResponseDTO` | `EMPLOYEE_UPDATE` | `ADMIN, HR` | Match |
| `PATCH` | `/api/employees/{id}/manager` | `ManagerAssignDialog.tsx:96` | `?managerId?=` | `EmployeeResponseDTO` | `EMPLOYEE_UPDATE` | `ADMIN, HR` | Match |
| `PATCH` | `/api/employees/{id}/role` | `EmployeeDetailModal.tsx:242` | `?roleName=` | `EmployeeResponseDTO` | `ROLE_PERMISSION_MANAGE` | `ADMIN` / `EmployeeDetailModal` | **Match (Resolved)** (`RBAC-04`: resolves current role via `/api/users` + self-demotion guard) |
| `DELETE` | `/api/employees/{id}` | `EmployeeDetailModal.tsx:845` | Path `id` | `void` (`200`) | `EMPLOYEE_DEACTIVATE` | `ADMIN, HR` | Contract Match (`BE-BUG-001`: backend `EmployeeService.deleteEmployee` returns `200` without deleting row due to `User` `CascadeType.ALL`) |
| `GET` | `/api/employees/me/hierarchy` | `HierarchyTreeView.tsx:202` | — | `EmployeeHierarchyDTO` | `isAuthenticated()` | `/hierarchy` | Match |
| `GET` | `/api/employees/{id}/hierarchy` | `HierarchyTreeView.tsx:203` | Path `id` | `EmployeeHierarchyDTO` | `@securityService.canViewEmployee` | `/hierarchy`, `/departments`, `/employees` | Match |
| `GET` | `/api/departments` | `DepartmentManagement.tsx:133`, `EmployeeManagement.tsx:129`, `OrgHierarchy.tsx:55`, `LeaveBalanceManagement.tsx:115`, `AdminDashboard.tsx:180` | — | `List<DepartmentResponseDTO>` | `DEPARTMENT_VIEW` | `/departments`, `/employees`, `/hierarchy` (`ADMIN/HR/MANAGER`), `/admin`, `/admin/leave-balances` | **Match (Resolved)** (`RBAC-02`: `/hierarchy` no longer invokes for `EMPLOYEE`; `Department.active?` kept as optional fallback) |
| `GET` | `/api/departments/hierarchy` | `OrgHierarchy.tsx:56`, `DepartmentManagement.tsx:134` | — | `List<DepartmentHierarchyDTO>` | `DEPARTMENT_VIEW` | `/hierarchy` (`ADMIN/HR/MANAGER`), `/departments` | **Match (Resolved)** (`RBAC-02` + `FUNC-07`) |
| `GET` | `/api/departments/{id}/hierarchy` | `DepartmentManagement.tsx:172` | Path `id` | `DepartmentHierarchyDTO` | `DEPARTMENT_VIEW` | `/departments` | **Integrated Post-Dec-3** *(previously listed in Section 4.1)* |
| `GET` | `/api/departments/{id}/employees` | `DepartmentManagement.tsx:212`, `EmployeeManagement.tsx:161`, `InitializeBalancesDialog.tsx:136` | Path `id` | `List<EmployeeResponseDTO>` | `DEPARTMENT_VIEW` | `ADMIN, HR, MANAGER` | Match |
| `POST` | `/api/departments` | `DepartmentManagement.tsx:257` | `DepartmentRequestDTO` (`{ name }`) | `DepartmentResponseDTO` (`201`) | `DEPARTMENT_MANAGE` | `ADMIN, HR` | Match |
| `PUT` | `/api/departments/{id}` | `DepartmentManagement.tsx:254` | `DepartmentRequestDTO` (`{ name }`) | `DepartmentResponseDTO` | `DEPARTMENT_MANAGE` | `ADMIN, HR` | Match |
| `PATCH` | `/api/departments/{id}/manager` | `ManagerAssignDialog.tsx:107` | `?managerId?=` | `DepartmentResponseDTO` | `DEPARTMENT_MANAGE` | `ADMIN, HR` | Match |
| `DELETE` | `/api/departments/{id}` | `DepartmentManagement.tsx:275` | Path `id` | `void` (`204`) | `DEPARTMENT_MANAGE` | `ADMIN, HR` | Match |

### 3.5 Leave Types, Balances, RBAC, Users & Security Governance
| Method | Backend URL | Frontend Caller(s) | Request Params / DTO | Response DTO | Backend Security | Frontend Guard | Contract Verdict |
| --- | --- | --- | --- | --- | --- | --- | --- |
| `POST` | `/api/leave-types` | `LeaveTypeFormDialog.tsx:102` | `LeaveTypeRequestDTO` (`name, description?, defaultDays`) | `LeaveTypeResponseDTO` (`201`) | `LEAVE_TYPE_MANAGE` | `ADMIN, HR` | Match |
| `PUT` | `/api/leave-types/{id}` | `LeaveTypeFormDialog.tsx:101` | `LeaveTypeRequestDTO` | `LeaveTypeResponseDTO` | `LEAVE_TYPE_MANAGE` | `ADMIN, HR` | Match |
| `PUT` | `/api/leave-types/{id}/activate` | `LeaveTypeManagement.tsx:118` | Path `id` | `LeaveTypeResponseDTO` | `LEAVE_TYPE_MANAGE` | `ADMIN, HR` | Match |
| `PUT` | `/api/leave-types/{id}/deactivate` | `LeaveTypeManagement.tsx:118` | Path `id` | `LeaveTypeResponseDTO` | `LEAVE_TYPE_MANAGE` | `ADMIN, HR` | Match |
| `DELETE` | `/api/leave-types/{id}` | `LeaveTypeManagement.tsx:136` | Path `id` | `void` (`204`) | `LEAVE_TYPE_MANAGE` | `ADMIN, HR` | Match |
| `GET` | `/api/leave-balances` | `LeaveBalanceManagement.tsx:113`, `AdminDashboard.tsx:186` | — | `List<LeaveBalanceResponseDTO>` | `LEAVE_BALANCE_MANAGE` | `ADMIN, HR` | Match (unpaginated list on backend) |
| `POST` | `/api/leave-balances` | `LeaveBalanceFormDialog.tsx:169` | `LeaveBalanceRequestDTO` | `LeaveBalanceResponseDTO` (`201`) | `LEAVE_BALANCE_MANAGE` | `ADMIN, HR` | Optional legacy aliases (`totalDays`/`usedDays`/`availableDays`) retained safely |
| `PUT` | `/api/leave-balances/{id}` | `LeaveBalanceFormDialog.tsx:156` | `LeaveBalanceRequestDTO` | `LeaveBalanceResponseDTO` | `LEAVE_BALANCE_MANAGE` | `ADMIN, HR` | Match |
| `DELETE` | `/api/leave-balances/{id}` | `LeaveBalanceManagement.tsx:275` | Path `id` | `void` (`204`) | `LEAVE_BALANCE_MANAGE` | `ADMIN, HR` | Match |
| `POST` | `/api/leave-balances/employee/{employeeId}/initialize` | `InitializeBalancesDialog.tsx:113,154` | `?year?` | `List<LeaveBalanceResponseDTO>` | `LEAVE_BALANCE_MANAGE` | `ADMIN, HR` | **Match (Resolved)** (`CODE-01` simplified) |
| `GET` | `/api/roles` | `RolesPermissions.tsx:129` | — | `List<RoleResponseDTO>` | `ROLE_PERMISSION_MANAGE \| hasRole('ADMIN')` | `ADMIN` | Match |
| `GET` | `/api/permissions` | `RolesPermissions.tsx:130` | — | `List<PermissionResponseDTO>` | `ROLE_PERMISSION_MANAGE \| hasRole('ADMIN')` | `ADMIN` | Match |
| `GET` | `/api/roles/{roleId}/permissions` | `RolesPermissions.tsx:139` | Path `roleId` | `List<PermissionResponseDTO>` | `ROLE_PERMISSION_MANAGE \| hasRole('ADMIN')` | `ADMIN` | Match |
| `PUT` | `/api/roles/{roleId}/permissions` | `RolesPermissions.tsx:259` | `List<Long>` | `List<PermissionResponseDTO>` | `ROLE_PERMISSION_MANAGE \| hasRole('ADMIN')` | `ADMIN` | Match |
| `GET` | `/api/users` | `AdminDashboard.tsx:250`, `RolesPermissions.tsx:182`, `EmployeeDetailModal.tsx:144` | `?locked?, Pageable` | `Page<UserResponseDTO>` | `hasRole('ADMIN') \| SECURITY_EVENT_MANAGE \| USER_LOCK_MANAGE` | `ADMIN, SECURITY_OFFICER` | **Match (Resolved)** (`RBAC-01` unlocked) |
| `PUT` | `/api/users/{id}/lock` | `RolesPermissions.tsx:282` | `?reason?` (`null` body) | `UserResponseDTO` | `hasRole('ADMIN') \| SECURITY_EVENT_MANAGE \| USER_LOCK_MANAGE` | `ADMIN, SECURITY_OFFICER` | **Match (Resolved)** (`RBAC-01` unlocked) |
| `PUT` | `/api/users/{id}/unlock` | `AdminDashboard.tsx:354`, `RolesPermissions.tsx:299` | Path `id` | `UserResponseDTO` | `hasRole('ADMIN') \| SECURITY_EVENT_MANAGE \| USER_LOCK_MANAGE` | `ADMIN, SECURITY_OFFICER` | **Match (Resolved)** (`RBAC-01` unlocked) |
| `GET` | `/api/security-events/summary` | `AdminDashboard.tsx:217` | — | `SecurityEventSummaryDTO` | `ROLE_ADMIN \| ADMIN_VIEW \| AUDIT_LOG_VIEW \| ROLE_HR \| SECURITY_EVENT_MANAGE` | `ADMIN, SECURITY_OFFICER` | **Match (Resolved)** (`RBAC-01` & `FUNC-07` warnings) |
| `GET` | `/api/security-events` | `AdminDashboard.tsx:222` | `?eventType?, ?severity?, ?status?, ?userId?, ?email?, ?ipAddress?, ?minThreatScore?, ?startDate?, ?endDate?, Pageable` | `Page<SecurityEventResponseDTO>` | Same as summary | `ADMIN, SECURITY_OFFICER` | Partial failure surfaced via `safeFetch`; top-10 summary panel |
| `POST` | `/api/security-events/{id}/investigate` | `AdminDashboard.tsx:304` | `?notes?` (`null` body) | `SecurityEventResponseDTO` | `ROLE_ADMIN \| SECURITY_EVENT_MANAGE` | `ADMIN, SECURITY_OFFICER` | Match (`RBAC-01` resolved) |
| `POST` | `/api/security-events/{id}/resolve` | `AdminDashboard.tsx:321` | `?notes?` (`null` body) | `SecurityEventResponseDTO` | `ROLE_ADMIN \| SECURITY_EVENT_MANAGE` | `ADMIN, SECURITY_OFFICER` | Match (`RBAC-01` resolved) |
| `POST` | `/api/security-events/{id}/false-positive` | `AdminDashboard.tsx:338` | `?notes?` (`null` body) | `SecurityEventResponseDTO` | `ROLE_ADMIN \| SECURITY_EVENT_MANAGE` | `ADMIN, SECURITY_OFFICER` | Integrated post-Dec-3 (`handleFalsePositiveEvent`) |
| `GET` | `/api/audit-logs` | `AdminDashboard.tsx:229` | `?userId?, ?action?, ?entityType?, ?entityId?, ?startDate?, ?endDate?, Pageable` | `Page<AuditLogResponseDTO>` | `ADMIN_VIEW \| ROLE_ADMIN \| AUDIT_LOG_VIEW` | `ADMIN, SECURITY_OFFICER` | Partial failure surfaced via `safeFetch` telemetry warnings |
| `GET` | `/api/audit-logs/authorization` | `AdminDashboard.tsx:236` | `?userId?, ?email?, ?action?, ?resource?, ?decision?, ?startDate?, ?endDate?, Pageable` | `Page<AuthorizationAuditResponseDTO>` | `ADMIN_VIEW \| ROLE_ADMIN \| AUDIT_LOG_VIEW` | `ADMIN, SECURITY_OFFICER` | Partial failure surfaced via `safeFetch` telemetry warnings |
| `GET` | `/api/login-history` | `AdminDashboard.tsx:243` | `?userId?, ?email?, ?status?, ?startDate?, ?endDate?, Pageable` | `Page<LoginHistoryResponseDTO>` | `ADMIN_VIEW \| ROLE_ADMIN \| AUDIT_LOG_VIEW` | `ADMIN, SECURITY_OFFICER` | Partial failure surfaced via `safeFetch` telemetry warnings |

*(Also newly integrated post-Dec-3 in existing sections: `GET /api/employees/{id}` in `EmployeeDetailModal.tsx:127` for fresh single-record hydration, and `GET /api/departments/{id}/hierarchy` in `DepartmentManagement.tsx:172` for per-department hierarchy drill-down.)*

---

## 4. Complete Inventory of Unintegrated Backend APIs (`58` Remaining Handler Methods; `61` in Dec 3 Baseline)

### 4.1 Gaps on Partially Integrated Controllers (`24` Remaining Methods; `3` Added to UI Post-Dec-3)
| Controller | Method & Path | Backend `@PreAuthorize` | Impact / Why Missing in UI |
| --- | --- | --- | --- |
| `AuthController` | `POST /api/auth/register` | `permitAll` | No self-registration page/route in frontend |
| `AuthController` | `POST /api/auth/change-password` | `isAuthenticated()` | Duplicate of `PUT /api/employees/me/password` (used by `Profile.tsx`) |
| `AuthController` | `GET /api/auth/login-history` | `isAuthenticated()` | Redundant with `/api/login-history/me` |
| `EmployeeController` | `POST /api/employees/me/change-password` | `isAuthenticated()` | Intentionally `@Deprecated` in favor of `PUT /api/employees/me/password` |
| `EmployeeController` | `GET /api/employees/{id}` | `@securityService.canViewEmployee` | **NOW INTEGRATED** in `EmployeeDetailModal.tsx:127` for live single-record refresh *(removed from gap count)* |
| `EmployeeController` | `PUT /api/employees/{id}/profile` | `@securityService.isSelf` | Redundant with `PUT /api/employees/me/profile` |
| `DepartmentController` | `GET /api/departments/{id}` | `DEPARTMENT_VIEW` | Not needed since `/api/departments` lists all |
| `DepartmentController` | `GET /api/departments/{id}/hierarchy` | `DEPARTMENT_VIEW` | **NOW INTEGRATED** in `DepartmentManagement.tsx:172` *(removed from gap count)* |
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
| `SecurityEventController` | `GET /{id}`, `PATCH /{id}/status` | Read perms / `ROLE_ADMIN \| SECURITY_EVENT_MANAGE` | `POST /api/security-events/{id}/false-positive` **NOW INTEGRATED** in `AdminDashboard.tsx:338`; arbitrary `PATCH /{id}/status` & detail fetch remain backend-only |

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

## 5. Request & Response DTO Verification (`frontend/src/types/index.ts` vs Java DTOs — Reconciled Dec 15)

| TypeScript Interface (`types/index.ts`) | Backend DTO | Reconciled Status | Verified Notes |
| --- | --- | --- | --- |
| `Department` (`line 46`) | `DepartmentResponseDTO` | **Optional Alias Retained** | TS keeps optional `active?: boolean` fallback (`DepartmentResponseDTO` emits `id, name, managerId, managerName`) |
| `LeaveBalance` (`lines 120-122`) | `LeaveBalanceResponseDTO` | **Optional Aliases Retained** | Canonical `total`, `used`, `available` used primarily; optional legacy aliases `totalDays`, `usedDays`, `availableDays` retained safely |
| `LeaveRequest` (`lines 151-158`) | `LeaveResponseDTO` | **Optional Aliases Retained** | Canonical `requestedDays`, `appliedAt`, approval fields, and `signoffs` used cleanly alongside optional aliases `days`, `createdAt`, `updatedAt` |
| `CreateLeaveRequestDTO` (`lines 169-176`) | `LeaveRequestDTO` | **RESOLVED** | Now includes optional `employeeId?: number` and `requiresDualApproval?: boolean` |
| `OverlapCheckResponse` (`lines 178-182`) | `OverlapCheckResponseDTO` | **RESOLVED** | Now includes `conflictingRequests?: LeaveRequest[]` |
| `User` & `UserAccount` (`lines 15-24`, `217-228`) | `UserResponseDTO` | **RESOLVED** | `UserAccount` matches `/api/users` (`accountNonLocked`, `failedLoginAttempts`, `lockExpiresAt`, `lastLoginAt`, `lastLoginIp`, `loginCount`); `/auth/login` uses lean `User` |
| `SecurityEventEntry` (`lines 256-273`) | `SecurityEventResponseDTO` | **Verified Match** | Both declare both `userEmail` and `email` along with severity, status, threatScore, resolution fields |
| `AuditLogEntry` | `AuditLogResponseDTO` | **Verified Match** | Backend `AuditLogResponseDTO.java:9` confirmed to emit `userEmail` |
| `EmployeeResponseDTO` vs `EmployeeDetailModal` | `EmployeeResponseDTO` | **Workaround Applied** | Backend `EmployeeResponseDTO` still omits `roles`; `EmployeeDetailModal.tsx:144-169` resolves linked account roles from `/api/users` *(Note: `GET /api/employees` HTTP responses expose raw `salary`/`phone` due to `BE-SEC-002`)* |

---

## 6. Categorized Defect Register (Dec 3 Baseline Reconciled as of Dec 15, 2026)

### 6.1 Original Dec 3 Frontend & Environment Defects (`ENV` / `RBAC` / `FUNC` / `AUTH` / `CODE`)

| ID | Severity | Location | Defect Description | Dec 15 Status & Verification Link |
| --- | --- | --- | --- | --- |
| **ENV-01** | Critical | `SecurityConfig.java`, `frontend/nginx.conf` | `corsConfigurationSource()` only allows `localhost`/`127.0.0.1` patterns; separate cross-origin prod hosts would fail CORS unless proxied. | **MITIGATED IN COMPOSE** (`docker-compose.yml` + `frontend/nginx.conf` + `resolveApiBaseUrl()` serve same-origin `/api/*` in CI Run [`49326724802`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49326724802); separate CDN origins remain documented in `KI-006`) |
| **ENV-02** | Critical | `frontend/Dockerfile`, `docker-compose.yml` | Original Compose stack deployed only `db` and `app`, with no containerized frontend serving `frontend/dist`. | **RESOLVED** (`lms-frontend` Nginx service added to `docker-compose.yml` and verified in CI `docker-compose-e2e`) |
| **ENV-03** | High | `SecurityConfig.java`, `frontend/index.html` | Backend CSP specifies `font-src 'self'`, while `index.html` links Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`). | **MITIGATED ON NGINX / OPEN FOR EDGE CSP** (`lms-frontend` serves static assets without backend font-src clash; Option B static hosting must allow font origins or self-host per `KI-006`) |
| **RBAC-01** | High | `AppRoutes.tsx`, `Sidebar.tsx`, `AdminDashboard.tsx`, `RolesPermissions.tsx` | `SECURITY_OFFICER` blocked from `/admin`, `/admin/roles-permissions`, and `/profile`. | **RESOLVED** (`AppRoutes.tsx`, `Sidebar.tsx`, `RoleNavigation.test.tsx` `11/11`, live E2E) |
| **RBAC-02** | High | `OrgHierarchy.tsx:28-50` | `EMPLOYEE` opening `/hierarchy` previously triggered `403` on `/api/departments` and `/hierarchy`. | **RESOLVED** (`canViewOrgTree = hasAnyRole(['ADMIN', 'HR', 'MANAGER'])` skips dept API calls for `EMPLOYEE`) |
| **RBAC-03** | Medium | `AppRoutes.tsx`, Liquibase `014` | Single-role `MANAGER` lacks `LEAVE_CREATE`, `LEAVE_CANCEL`, `LEAVE_VIEW_SELF`, `LEAVE_BALANCE_VIEW` in Liquibase `014`. | **MITIGATED / KNOWN CONSTRAINT (`BE-CON-001`)** (`Dashboard.tsx` & frontend handle `403`; managers needing self-service require composite `MANAGER` + `EMPLOYEE` roles) |
| **RBAC-04** | Medium | `EmployeeDetailModal.tsx:144-169` | Role dropdown previously defaulted to `'EMPLOYEE'` and lacked self-role-overwrite guard. | **RESOLVED** (Resolves linked role from `/api/users` and blocks self-role-overwrite; verified in `ADMIN_WORKFLOW_TEST_REPORT.md`) |
| **FUNC-01** | High | `ApplyLeave.tsx:84-90` | Quota preview previously checked `currentYear` balance only for next-year leave dates. | **RESOLVED** (Re-queries `/api/leave-balances/me?year=<selectedStartYear>`; `ApplyLeave.test.tsx` `8/8`) |
| **FUNC-02** | High | `LeaveApprovals.tsx:104-170` | HR/Admin queue previously hardcoded `page=0, size=100` with `[]` `useEffect` deps and client-only status filters. | **PARTIALLY RESOLVED** (`useEffect` now tracks `[useOrganizationQueue, activeTab, selectedYear, showSuccess]` and delegates status/year parameters, though per-bucket requests still query `size: 100`) |
| **FUNC-03** | High | `ManagerDashboard.tsx`, `LeaveApprovals.tsx`, `TeamLeaveDetailModal.tsx` | Stage 1/2 buttons previously enabled duplicate clicks on `PARTIALLY_APPROVED` leaves. | **RESOLVED** (Stage completion lockouts & self-request segregation verified in `ApprovalAndCancellation.test.tsx` `6/6`) |
| **FUNC-04** | Medium | `Dashboard.tsx:89,140,150,163` | Dashboard previously fetched `size=10`, ignored `PARTIALLY_APPROVED`, and used UTC `new Date(dateStr)` diffing. | **RESOLVED** (`size=50`, includes `PARTIALLY_APPROVED`, uses `getLocalIsoDate()` & ``T00:00:00`` local parsing) |
| **FUNC-05** | Medium | `MyLeaves.tsx:53-105` | Previously duplicated status chip, omitted `PARTIALLY_APPROVED` filter/cancel, and mixed page filter with `totalElements`. | **RESOLVED** (`LeaveStatusChip`, `PARTIALLY_APPROVED` cancel/filter, and status/year server query params verified in `ApprovalAndCancellation.test.tsx` & `ApiIntegrationAndErrorHandling.test.tsx`) |
| **FUNC-06** | Medium | `organizationUtils.ts:257-285` | Employee/manager selector dropdowns previously truncated at `size=200`. | **RESOLVED** (`fetchAllEmployeesDirectory()` paginates through all pages of `/api/employees`) |
| **FUNC-07** | Medium | `AdminDashboard.tsx`, `ManagerDashboard.tsx`, `DepartmentManagement.tsx`, `OrgHierarchy.tsx` | Auxiliary fetches previously swallowed errors silently. | **RESOLVED** (Non-fatal `safeFetch` / warning banners surface failed telemetry/directory calls cleanly) |
| **AUTH-01** | Low/Med | `Login.tsx:52-57`, `api/client.ts:211-214` | Redirect dropped query/hash on deep links; `isAuthRoute` omitted `/api/auth/logout`. | **RESOLVED** (Preserves `pathname + search + hash`; excludes `/api/auth/logout` in `apiClient.ts`) |
| **CODE-01** | Low | `InitializeBalancesDialog.tsx`, `RolesPermissions.tsx` | Redundant ternary branch & literal `"{id}"` text note. | **RESOLVED** (Fixed and verified in `ADMIN_WORKFLOW_TEST_REPORT.md`) |

### 6.2 Open High Backend Defects Surfaced Post-Dec-3 (Queued for Phase 14 Days 2+)

| Defect ID | Severity | Location | Verified Issue | Mitigation / Reference |
| --- | --- | --- | --- | --- |
| **BE-SEC-001** | **High** | `EmployeeService.java:83` | `POST /api/employees` sets literal plaintext `"ChangeMe123!"` without `PasswordEncoder.encode(...)`. | New employees cannot log in until password reset or `/api/auth/register`. Logged in [`ADMIN_WORKFLOW_TEST_REPORT.md`](./ADMIN_WORKFLOW_TEST_REPORT.md) & [`KNOWN_ISSUES_AND_RISK_REGISTER.md`](../KNOWN_ISSUES_AND_RISK_REGISTER.md). |
| **BE-SEC-002** | **High** | `SensitiveData.java:3-14`, `SensitiveDataSerializer.java:3-18` | Jackson 2 `@JsonSerialize` is ignored by Spring Boot `4.1.0` Jackson 3 HTTP converter, returning unmasked `salary` & `phone` in live JSON responses. | Frontend UI masks non-Admin display (`EmployeeManagement.tsx`, `EmployeeDetailModal.tsx`); server fix queued in Phase 14 ([`MANAGER_HR_WORKFLOW_TEST_REPORT.md`](./MANAGER_HR_WORKFLOW_TEST_REPORT.md)). |
| **BE-BUG-001** | **High** | `EmployeeService.java:224-231`, `User.java:51-52` | `DELETE /api/employees/{id}` returns `200 OK` without deleting PostgreSQL row (`@OneToOne(cascade = CascadeType.ALL)` retains managed child). | Soft-deactivate via `PATCH /api/employees/{id}/status?status=INACTIVE` works; cascade/soft-delete alignment queued for Phase 14. |

---

## 7. Development & Production Environment Verification (Reconciled Dec 15)

| Aspect | Development Setup | Production Setup | Reconciled Status |
| --- | --- | --- | --- |
| **API Base URL** | `frontend/.env` / `.env.example` sets `VITE_API_BASE_URL=http://localhost:8080` | `frontend/.env.production.example` & Docker build pass `VITE_API_BASE_URL=/`; `resolveApiBaseUrl()` outputs `""` when `PROD === true` or `/`, and `verify:build` enforces zero `localhost:8080` leaks | **VERIFIED** (`apiClient.test.ts` `10/10`, CI [`frontend-tests`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49326724802/job/151784488750)) |
| **Dev Server & Proxy** | `vite.config.ts` proxies `/api` & `/actuator` to `VITE_DEV_PROXY_TARGET` (default `http://localhost:8080`) on `:5173` (`dev`) and `:4173` (`preview`) | Unprivileged Nginx (`nginxinc/nginx-unprivileged:1.27-alpine`, `frontend/nginx.conf`) proxies `/api/*` & `/actuator/health` -> `http://app:8080` and serves SPA with `try_files` | **VERIFIED** (CI [`docker-compose-e2e`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49326724802/job/151789866634)) |
| **Spring CORS Policy** | `SecurityConfig.java` allows `http(s)://localhost:[*]` & `http(s)://127.0.0.1:[*]` with `allowCredentials(true)` | Same-origin Nginx deployment removes cross-origin CORS calls; separate CDN origins (`Option B`) must whitelist HTTPS frontend origin in `SecurityConfig.java` | **MITIGATED / DOCUMENTED** (`DEPLOYMENT_CICD_GUIDE.md`, `KI-006`) |
| **Security Headers & CSP** | Direct backend responses include `font-src 'self'`; local Vite serves fonts directly | Nginx frontend serves SPA assets directly without colliding with backend `font-src 'self'`; Option B static hosting must whitelist `fonts.googleapis.com` / `fonts.gstatic.com` or self-host | **MITIGATED / DOCUMENTED** (`KI-006`) |
| **Containerization & CI/CD** | Local `vite` + Spring Boot `test`/`dev` + PostgreSQL | Root `docker-compose.yml` runs `db` + `app` + `frontend`; `.github/workflows/ci.yml` executes 6 automated pipeline jobs cleanly (`49326724802`) | **VERIFIED IN CI** ([`49326724802`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49326724802)) |
