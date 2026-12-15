# Manager & HR Module End-to-End Validation Report

**Validation Scope**: Manager Dashboard, Team Leave Requests & Approvals, Single & Dual-Approval (`PARTIALLY_APPROVED`) Workflows, Rejection Reason Validation, Team Leave Calendar, Employee & Department Visibility, Unauthorized Cross-Team Record Isolation, and Sensitive Field Masking against the live Spring Boot (`4.1.0`) + PostgreSQL (`leave_management_db`) backend (`http://localhost:8080`) and React + Vite (`http://localhost:5173`) frontend.  
**Repository Constraint**: Changes restricted to `frontend/` source + test report (`do not commit`).  

---

## 1. Executive Summary & Environment Status

| Check / Layer | Command / Target | Outcome | Details Observed |
| --- | --- | --- | --- |
| Frontend TypeScript & Production Build | `npm --prefix frontend run build` (`tsc -b && vite build`) | **PASS** | `1157` modules transformed; `0` TypeScript/Vite errors; built in `1.78s` (`dist/assets/index-D4e8b_D8.js`, `dist/assets/vendor-Bip4Lv2F.js`). |
| Live Multi-Team API + PostgreSQL E2E Suite | `scratch/verify_manager_hr_e2e.py` against `:8080` + follow-up edge checks | **PASS (12/12)** | `10/10` structured suite checks + `2/2` extra dual-approval checks (partial-then-reject `#11` and Admin override `#12`), zero unexpected errors. |
| Cross-Team Manager Isolation (`403` Probes) | `10` Sales-team endpoints queried as Engineering Manager (`mgr.eng`) | **PASS (10/10)** | Every unauthorized endpoint returned `HTTP 403 Forbidden`. |
| Backend Integration Tests (Maven) | `./mvnw -o test -Dtest=RbacAndEndpointAuthorizationAuditIntegrationTest,DualConcurrentApprovalIntegrationTest,ManagerControllerIntegrationTest,DepartmentControllerIntegrationTest,SensitiveDataProtectionIntegrationTest` | **PASS (71/71 Maven backend)** | `RbacAndEndpointAuthorizationAuditIntegrationTest` (`12`), `ManagerControllerIntegrationTest` (`16`), `SensitiveDataProtectionIntegrationTest` (`13`), `DualConcurrentApprovalIntegrationTest` (`8`), `DepartmentControllerIntegrationTest` (`22`) — `0` failures, `0` errors, `0` skipped. *(Note: This `71/71` is the targeted 5-class backend Maven subset, distinct from the `8`-file / `71/71` Vitest frontend suite.)* |
| Interactive Chrome DevTools Browser UI Walkthrough | `browser` subagent at `http://localhost:5173` | **BLOCKED** | `mcp_chrome_devtools_list_pages` failed immediately: `ENOENT: no such file or directory, open '/Users/desireddymohithreddy/Library/Application Support/Google/Chrome/DevToolsActivePort'` (`chrome://inspect/#remote-debugging` disabled on host). No live Chrome screenshots could be captured. |

---

## 2. Frontend Fixes Applied

| File | Symbol / Area | Root Cause Fixed |
| --- | --- | --- |
| `frontend/src/utils/organizationUtils.ts` | `getDualApprovalActionState`, `canManagerViewEmployeeRecord`, `canViewEmployeeSensitiveFields`, `maskPhoneForDisplay` | Centralized dual-approval stage lock computation (`PARTIALLY_APPROVED`), manager team/department visibility checks mirroring `SecurityAuthorizationService#canViewEmployee`, and client-side phone/salary redaction helpers. |
| `frontend/src/pages/ManagerDashboard.tsx` | `decisionState`, `hierarchyWarning` | Disabled duplicate Approve/Reject controls and rendered counterpart stage `Chip` (`Awaiting HR Sign-Off` / `Awaiting Manager Sign-Off`) when caller's role stage already signed off; replaced hardcoded `PARTIALLY_APPROVED` toast and surfaced `/api/managers/me/team-hierarchy` errors via `hierarchyWarning`. |
| `frontend/src/pages/LeaveApprovals.tsx` | `ApprovalTabFilter`, `fetchTeamRequests`, `handleApproveSuccess`, `dualState` | Added `PARTIALLY_APPROVED` tab/count; updated org queue loading (`PENDING` + `PARTIALLY_APPROVED` + recent + active status tab queries) so active items are not truncated past page size `100`; replaced stale `requests.length` callback dependency with `hasLoadedRef`; locked duplicate stage actions via `dualState.alreadySignedByCurrentRole` badge. |
| `frontend/src/components/manager/TeamLeaveDetailModal.tsx` | `decisionState`, `useAuth()` | Wired `getDualApprovalActionState` into detail modal so duplicate Approve/Reject actions stay disabled with clear counterpart stage guidance. |
| `frontend/src/pages/ApplyLeave.tsx` | `requiresDualApproval` | Added optional dual sign-off toggle forwarding `{ requiresDualApproval: true }` to `POST /api/leave-requests`. |
| `frontend/src/pages/EmployeeManagement.tsx` | `canManagerViewEmployeeRecord`, `canViewEmployeeSensitiveFields`, `maskPhoneForDisplay` | Gated out-of-scope employee row inspection / hierarchy dropdown candidates for `MANAGER` callers and enforced client-side `Protected` salary badge + masked phone rendering for non-HR/Admin non-owners. |
| `frontend/src/components/organization/EmployeeDetailModal.tsx` | `canInspectPrivateRecord`, `canViewEmployeeSensitiveFields`, `maskPhoneForDisplay` | Guarded `/api/employees/{id}` fetch and `View Hierarchy` / `Leave & Balances` actions for out-of-scope manager selections and masked non-owner `phone`/`salary`. |
| `frontend/src/pages/DepartmentManagement.tsx` | `hierarchyWarning` | Surfaced `/api/departments/hierarchy` failures in UI alert banner instead of silently ignoring errors. |
| `frontend/src/pages/Login.tsx`, `frontend/src/routes/AppRoutes.tsx`, `frontend/src/pages/Dashboard.tsx` | `from`, `RoleDefaultRedirect`, `loadDashboardData` | Routed pure single-role `MANAGER` logins to `/manager` and pure `HR` logins to `/manager/approvals` (avoiding `403` errors on `/api/leave-requests/me` & `/api/leave-balances/me`, which Liquibase `014` omits from `MANAGER`), and handled `403` gracefully if `/dashboard` is visited directly. |

---

## 3. Seeded Multi-Team Test Fixtures (`leave_management_db`)

Seeded via REST API (`scratch/seed_manager_hr_e2e.py` + Jan 2027 UI fixture script):

- **Departments (`3`)**: `Engineering` (`id=1`, manager `#3`), `Sales` (`id=2`, manager `#4`), `Human Resources` (`id=3`, manager `#5`).
- **Role-Isolated Accounts**:
  - `mgr.eng@leavemanagement.com` (`id=3`, `Vikram Mehta`, single role `MANAGER`, Engineering manager).
  - `mgr.sales@leavemanagement.com` (`id=4`, `Neha Kulkarni`, single role `MANAGER`, Sales manager).
  - `hr.ops@leavemanagement.com` (`id=5`, `Ananya Kapoor`, single role `HR`).
  - `priya.nair@leavemanagement.com` (`id=6`, `Priya Nair`, `EMPLOYEE`, Engineering, manager `#3`, salary `85000.00`, phone `+919876543205`).
  - `aarav.sharma@leavemanagement.com` (`id=2`, `Aarav Sharma`, `EMPLOYEE`, Engineering, manager `#3`, salary `88000.00`).
  - `emp.sales@leavemanagement.com` (`id=7`, `Rohan Verma`, `EMPLOYEE`, Sales, manager `#4`, salary `78000.00`, phone `+919876543203`).

---

## 4. End-to-End Test Results (API + PostgreSQL + Component Verification)

### 4.1 Manager Dashboard, Team Queue & Calendar (`ManagerDashboard.tsx`, `TeamLeaveCalendar.tsx`)

| Scenario | Endpoints & Inputs | Observed Result | Status |
| --- | --- | --- | --- |
| Team roster scoping | `GET /api/managers/me/team` as `mgr.eng` | HTTP `200`; returned Engineering reports `[2, 6]` (`Aarav`, `Priya`), excluding Sales employee `#7`. | **PASS** |
| Team leave queue scoping | `GET /api/managers/me/leave-requests` as `mgr.eng` | HTTP `200`; returned Engineering leaves `[1, 2, 3, 4, 5, 6]`, excluding Sales `#7` and Manager self request `#8`. | **PASS** |
| Manager reporting hierarchy | `GET /api/managers/me/team-hierarchy` as `mgr.eng` | HTTP `200`; `managerId=3`, `directReports=[2, 6]`, `totalTeamSize=2`. | **PASS** |
| Team calendar data compatibility | `TeamLeaveCalendar.tsx` grid & status filtering | `formatIsoDate` uses local `YYYY-MM-DD`; `isPendingStatus` matches both `PENDING` and `PARTIALLY_APPROVED`; approved (`#1`, `#3`, `#5`, `#6`) and pending events match `startDate <= cell.iso <= endDate`. | **PASS (Static + Live Data)** |

### 4.2 Single Approval, Rejection Validation & Dual Approval Workflow

| Scenario | Requests & Actors | Observed HTTP & PostgreSQL Balance Effects | Status |
| --- | --- | --- | --- |
| Single-stage approval & quota deduction | Request `#3` (`Priya`, Annual `2026-12-09..10`, `2` days) -> `PUT /approve` as `mgr.eng` | HTTP `200`, `status="APPROVED"`; `Priya` 2026 Annual balance updated `used: 0 -> 2`, `available: 20 -> 18`. | **PASS** |
| Rejection reason validation (`RejectRequestDTO`) | Request `#4` (`Priya`, Casual `2026-12-16`) -> `PUT /reject` with `""`, `"   "`, `"A"*501`, valid string as `mgr.eng` | Empty `""`: HTTP `400`; Whitespace `"   "`: HTTP `400`; `501` chars: HTTP `400`; Valid `"Critical production deployment blackout..."`: HTTP `200`, `status="REJECTED"`, `rejectionReason` persisted, Casual `available` unchanged (`5`). | **PASS** |
| Dual approval Order A (`Manager -> HR`) | Request `#5` (`Priya`, Annual `2026-12-21..22`, `requiresDualApproval=true`) | `mgr.eng` `PUT /approve` -> HTTP `200` (`status="PARTIALLY_APPROVED"`, `managerApprovalStatus="APPROVED"`, `hrApprovalStatus="PENDING"`, mid `available=18`, `signoffs` len `1`); duplicate `mgr.eng` `PUT /approve` -> HTTP `400` (`"Manager has already approved this leave request"`); `hr.ops` `PUT /approve` -> HTTP `200` (`status="APPROVED"`, `signoffs` len `2`, final `available=16`). | **PASS** |
| Dual approval Order B (`HR -> Manager`) | Request `#6` (`Priya`, Sick `2026-12-28..29`, `requiresDualApproval=true`) | `hr.ops` `PUT /approve` -> HTTP `200` (`status="PARTIALLY_APPROVED"`); duplicate `hr.ops` -> HTTP `400` (`"HR has already approved this leave request"`); `mgr.eng` `PUT /approve` -> HTTP `200` (`status="APPROVED"`, Sick `available: 10 -> 8`). | **PASS** |
| Dual approval partial-stage rejection | Request `#11` (`Priya`, Annual `2027-01-19..20`, `requiresDualApproval=true`) | `mgr.eng` `PUT /approve` -> `PARTIALLY_APPROVED`; `hr.ops` `PUT /reject` (`"HR rejecting partially approved leave due to audit blackout"`) -> `status="REJECTED"`, `2027` Annual `available` remained `20` (un-deducted). | **PASS** |
| Admin direct dual-approval override | Request `#12` (`Priya`, Annual `2027-02-02..03`, `requiresDualApproval=true`) | Single `PUT /approve` by `admin` -> `status="APPROVED"`, `2027` Annual `available: 20 -> 18`. | **PASS** |
| Segregation of duties (self-approval) | Request `#8` (`mgr.eng` own request `2026-12-30`) | `mgr.eng` `PUT /approve` -> HTTP `403`; `PUT /reject` -> HTTP `403`. | **PASS** |

### 4.3 HR Global Queue, Employee/Department Visibility & Unauthorized Access Isolation

| Check | Actor / Endpoint | Observed Result | Status |
| --- | --- | --- | --- |
| HR organization-wide leave queue & filters | `hr.ops` -> `GET /api/leave-requests?page=0&size=50&sort=appliedAt,desc` & `?status=APPROVED&startDate=2026-12-01&endDate=2026-12-31` | HTTP `200`; sees cross-department Sales request `#7` and Dec approved set (`4` records). | **PASS** |
| Department hierarchy visibility | `mgr.eng` -> `GET /api/departments/hierarchy` | HTTP `200`; returns all `3` departments (`Engineering`, `Sales`, `Human Resources`). | **PASS** |
| Authorized Engineering report inspection | `mgr.eng` -> `GET /api/employees/6` & `/api/employees/6/hierarchy` | HTTP `200` for direct report `Priya Nair`. | **PASS** |
| Unauthorized cross-team Sales `GET /employees/{id}` | `mgr.eng` -> `GET /api/employees/7` | HTTP `403 Forbidden` | **PASS** |
| Unauthorized Sales hierarchy probe | `mgr.eng` -> `GET /api/employees/7/hierarchy` | HTTP `403 Forbidden` | **PASS** |
| Unauthorized Sales balance probe | `mgr.eng` -> `GET /api/leave-balances/employee/7` | HTTP `403 Forbidden` | **PASS** |
| Unauthorized Sales leave history probe | `mgr.eng` -> `GET /api/leave-requests/employee/7` | HTTP `403 Forbidden` | **PASS** |
| Unauthorized Sales leave request detail probe | `mgr.eng` -> `GET /api/leave-requests/7` | HTTP `403 Forbidden` | **PASS** |
| Unauthorized Sales leave approval probe | `mgr.eng` -> `PUT /api/leave-requests/7/approve` | HTTP `403 Forbidden` | **PASS** |
| Unauthorized Sales leave rejection probe | `mgr.eng` -> `PUT /api/leave-requests/7/reject` | HTTP `403 Forbidden` | **PASS** |
| Unauthorized peer manager team probe | `mgr.eng` -> `GET /api/managers/4/team` | HTTP `403 Forbidden` | **PASS** |
| Unauthorized peer manager hierarchy probe | `mgr.eng` -> `GET /api/managers/4/team-hierarchy` | HTTP `403 Forbidden` | **PASS** |
| Unauthorized organization-wide queue probe | `mgr.eng` -> `GET /api/leave-requests?page=0&size=20` | HTTP `403 Forbidden` | **PASS** |

---

## 5. Identified Security / Architecture Findings & Risks

1. **Backend `@SensitiveData` Not Invoked by Spring Boot 4.1.0 Jackson 3 HTTP Serialization (`BE-SEC-002` — High Backend Finding + Frontend Mitigation Applied, see [Risk Register](../KNOWN_ISSUES_AND_RISK_REGISTER.md))**:
   - **Observed Behavior**: `GET /api/employees?size=50` as pure `MANAGER` (`mgr.eng@leavemanagement.com`) returned unmasked `"salary": 78000.0` and `"phone": "+919876543203"` even for cross-department employee `Rohan Verma` (`id=7`), and `GET /api/managers/me/team` + `GET /api/employees/6` returned `Priya`'s raw `"salary": 85000.0` and `"phone": "+919876543205"`.
   - **Verified Root Cause**: [pom.xml](../pom.xml#L10-L13) targets `spring-boot-starter-parent:4.1.0`, whose Web MVC HTTP converter uses Jackson 3 (`tools.jackson.databind`), whereas [SensitiveData.java](../src/main/java/com/leave_management_system/leave_management_system/security/sensitive/SensitiveData.java#L3-L14) and [SensitiveDataSerializer.java](../src/main/java/com/leave_management_system/leave_management_system/security/sensitive/SensitiveDataSerializer.java#L3-L18) declare Jackson 2 `@com.fasterxml.jackson.databind.annotation.JsonSerialize` / `JsonSerializer`. `SensitiveDataProtectionIntegrationTest#fieldLevelSecurity_EmployeeResponseDTO_ConcealsSalaryFromNonAdmin` instantiates `new com.fasterxml.jackson.databind.ObjectMapper()` directly (`PASS`), masking the gap on live Spring MVC HTTP responses.
   - **Frontend Mitigation Applied**: `EmployeeManagement.tsx` and `EmployeeDetailModal.tsx` enforce `canViewEmployeeSensitiveFields` and `maskPhoneForDisplay` so `MANAGER` UI screens render `Protected` compensation badges and masked phone digits rather than exposing raw values.
   - **Recommended Backend Fix (Not Applied Under Frontend Scope)**: Add a Jackson 3 `tools.jackson.databind.ValueSerializer<Object>` (`ContextualSerializer` / `@tools.jackson.databind.annotation.JsonSerialize`) alongside Jackson 2 on `@SensitiveData`, and add a `MockMvc` test calling `GET /api/employees/{id}` as `MANAGER` asserting `"$.salary"` is `null` and `"$.phone"` is masked.
2. **Backend Permission Matrix Gap Between `MANAGER` Single Role & Self-Service Routes (`Medium` Design Constraint)**:
   - Liquibase `014-add-permissions.yaml` grants `MANAGER` only `EMPLOYEE_VIEW`, `DEPARTMENT_VIEW`, `LEAVE_VIEW_TEAM`, `LEAVE_APPROVE`, `LEAVE_REJECT` (omitting `LEAVE_VIEW_SELF`, `LEAVE_CREATE`, `LEAVE_CANCEL`, `LEAVE_BALANCE_VIEW`). Pure `MANAGER` accounts promoted via single-role assignment (`EmployeeService.changeRole`) cannot submit their own leaves (`POST /api/leave-requests` returns `HTTP 403`) unless assigned composite `[MANAGER, EMPLOYEE]` roles or handled by HR/Admin on their behalf. Post-login routing (`RoleDefaultRedirect`) and `Dashboard.tsx` (`403` fallback) prevent dashboard error toasts for pure `MANAGER`/`HR` accounts.
3. **Interactive Chrome Browser Execution Pending Remote Debugging (`Environment Block`)**:
   - Browser DevTools automation remained blocked on missing `/Users/desireddymohithreddy/Library/Application Support/Google/Chrome/DevToolsActivePort`. Once remote debugging is enabled (`chrome://inspect/#remote-debugging`), re-run interactive UI verification against `http://localhost:5173` (note remaining live pending fixtures `#7` Sales request and `#8` Manager self-request; seed new pending Engineering leaves via `Priya` before approving/rejecting in UI).
