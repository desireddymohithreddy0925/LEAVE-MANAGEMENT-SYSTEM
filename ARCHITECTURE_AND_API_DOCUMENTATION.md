# Architecture and API Documentation
## Leave Management System (LMS) — Full-Stack System Architecture & REST API Specification

**Document Classification:** System Architecture & API Blueprint  
**Release Target:** v1.0.0-RELEASE  
**Updated Date:** December 24, 2026 *(Phase 14 Day 10 Reconciliation)*  
**Auditor / Architecture Lead:** Full-Stack Engineering & Security Audit  
**Specification Standard:** OpenAPI 3.0 / Springdoc Swagger UI *(Enabled in `dev` at `http://localhost:8080/swagger-ui.html`; disabled cleanly in `prod` / `staging` unless `SWAGGER_ENABLED=true`)*

---

## 1. High-Level System Architecture

The Leave Management System is a full-stack application combining a React 18 + TypeScript + Material UI v5 Single-Page Application (`frontend/`, 16 lazy-loaded route views) with a stateless Spring Boot (`4.1.4`) REST API backend (`open-in-view: false`, HikariCP bounds) and PostgreSQL `15` / `17` persistence, unified behind an unprivileged Nginx reverse proxy container:

```
                                [Client Browser]
                                       │
                                       ▼ (HTTPS / HTTP :3000)
┌─────────────────────────────────────────────────────────────────────────────┐
│ lms-public-net                                                              │
│   ┌───────────────────────────────────────────────────────────────────────┐ │
│   │ lms-frontend (nginx/nginx-unprivileged:1.30-alpine3.24, UID 101:8080) │ │
│   │                                                                       │ │
│   │   • Serves lazy-split SPA assets (28 files, 934.2 KB, 0 secrets)     │ │
│   │   • Enforces CSP / X-Frame-Options: DENY / nosniff & edge limit_req   │ │
│   │   • Same-origin reverse proxy: /api/* & /actuator/health -> app:8080  │ │
│   └───────────────────────────────────┬───────────────────────────────────┘ │
│                                       │ (X-Forwarded-For, X-Forwarded-Proto)│
│                                       ▼                                     │
│   ┌───────────────────────────────────────────────────────────────────────┐ │
│   │ lms-backend (Spring Boot 4.1.4 on Temurin 21 JRE, UID 10001:10001)    │ │
│   │                                                                       │ │
│   │   [ClientIpResolver] -> [RateLimitingFilter] -> [IdempotencyFilter]   │ │
│   │         -> [JwtAuthenticationFilter] -> [19 REST Controllers]         │ │
│   │                                        │                              │ │
│   │   [CryptoService (AES-256-GCM)] <── [Domain Services + Pessimistic]   │ │
│   │   [Liquibase Migrations (29 PG)]       │ (HikariCP Pool, OSIV=false)  │ │
│   └────────────────────────────────────────┼────────────────────────────┘ │
└────────────────────────────────────────────┼──────────────────────────────┘
                                             │
┌────────────────────────────────────────────┼────────────────────────────────┐
│ lms-internal-net (internal: true)          ▼                                │
│   ┌───────────────────────────────────────────────────────────────────────┐ │
│   │ lms-postgres (PostgreSQL 15/17, Internal Port 5432, Isolated Network) │ │
│   │   - Row-Level Pessimistic Locking & @Version Optimistic Locking       │ │
│   │   - Persistent Volume: lms_postgres_data                              │ │
│   └───────────────────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────────────────────┘
```

### Frontend Application Architecture (`frontend/`)
- **HTTP & Env Resolution ([client.ts](frontend/src/api/client.ts))**:
  - `resolveApiBaseUrl()` resolves `VITE_API_BASE_URL` to `""` for same-origin proxy deployments (`/` or empty string in production) and `http://localhost:8080` for local cross-origin development.
  - Attaches `Authorization: Bearer <accessToken>` and `X-Auth-Transport: cookie` (`withCredentials: true`) on outgoing requests and coalesces simultaneous `401 Unauthorized` responses into a single-flight `POST /api/auth/refresh` rotation call before replaying queued callers (protected against stale refresh races by `sessionGeneration`).
- **Session Storage Security ([AuthContext.tsx](frontend/src/context/AuthContext.tsx), [`AuthCookieService.java`](src/main/java/com/leave_management_system/leave_management_system/security/AuthCookieService.java))**:
  - Short-lived JWT `accessToken` is held strictly in JavaScript RAM (never written to `localStorage` or `sessionStorage`).
  - Browser SPA flows use server-set `HttpOnly; SameSite=Strict; Path=/api/auth` rotating refresh cookies (`+ Secure` under HTTPS or trusted TLS proxies), keeping `refreshToken: null` in JSON payloads and holding strictly non-secret UI user summary metadata (`lms_session_user_data`) in `sessionStorage` while scrubbing legacy storage keys (`lms_session_refresh_token`, `localStorage`). Non-cookie CLI/Newman clients without `X-Auth-Transport: cookie` retain JSON `refreshToken` compatibility.
  - Route-level `React.lazy` splitting + semantic Vite `manualChunks` (`vendor-react`, `vendor-mui`, `vendor-http`, `vendor-icons`) eliminated chunk-size warnings (`index-*.js` reduced to `29.13 kB`).
- **UI & Access Controls ([AppRoutes.tsx](frontend/src/routes/AppRoutes.tsx), [Sidebar.tsx](frontend/src/components/layout/Sidebar.tsx))**:
  - Role-based routing and navigation across `EMPLOYEE`, `MANAGER`, `HR`, `ADMIN`, and `SECURITY_OFFICER` roles (dual-approval sign-off workflows separate `MANAGER` Stage 1 from `HR` Stage 2).
  - Global WCAG `:focus-visible` outlines, `#main-content` skip link, responsive temporary/permanent drawer navigation, `<TableContainer>` horizontal touch scrolling, and `aria-labelledby` / `aria-label` semantics.

---

## 2. Security & Request Pipeline

Every incoming HTTP request traverses a hardened security filter pipeline:

1. **Client IP Resolution (`ClientIpResolver`)**:
   - Parses `X-Forwarded-For` from right to left against `SECURITY_TRUSTED_PROXIES`, discarding untrusted forwarded headers.
2. **Idempotency Filter (`IdempotencyFilter`)**:
   - Honors `Idempotency-Key` on mutating requests (`ApplyLeave.tsx` generates a deterministic request key per submission), replaying cached responses with `Idempotency-Replayed: true` and rejecting mismatched payload retries with `409 Conflict`.
3. **JWT Authentication (`JwtAuthenticationFilter`)**:
   - Validates HS256 Bearer tokens, confirms `active == true` and unlocked status, and rejects expired/revoked credentials with `401 Unauthorized`.
4. **Method & Resource Security (`@PreAuthorize` + `SecurityAuthorizationService`)**:
   - Evaluates dynamic role permissions (`ROLE_ADMIN`, `ROLE_HR`, `ROLE_MANAGER`, `ROLE_EMPLOYEE`, `ROLE_SECURITY_OFFICER`) plus hierarchical manager/self-service record ownership checks (`@securityService.canViewEmployee(...)`, `canApproveLeaveRequest(...)`, etc.).

---

## 3. REST API Endpoint Reference (Verified Against Controllers)

All REST endpoints return standardized JSON payloads. Interactive OpenAPI documentation is served at **`http://localhost:8080/swagger-ui.html`** (`AuthController`, `EmployeeController`, `DepartmentController`, `ManagerController`, `LeaveTypeController`, `LeaveBalanceController`, `LeaveRequestController`, `RolePermissionController`, `UserController`, `SecurityEventController`, `AuditLogController`, `AuthorizationAuditController`, `LoginHistoryController`, `TransactionReviewController`, `SensitiveDataController`).

### 3.1 Authentication & User Accounts (`/api/auth`, `/api/users`)
| Method | Endpoint | Authority | Description |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/auth/register` | Public | Register a new employee user account and return access + refresh JWTs. |
| `POST` | `/api/auth/login` | Public | Authenticate email/password; enforces account lockout policy and returns JWT pair. |
| `POST` | `/api/auth/refresh` | Public | Single-use rotating refresh token exchange (`401` on replay/revoked token). |
| `POST` | `/api/auth/logout` | Public / Token Body | Invalidates supplied `refreshToken` and closes active session. |
| `POST` | `/api/auth/change-password` | `isAuthenticated()` | Change password cleanly via auth endpoint and revoke refresh tokens. |
| `GET` | `/api/auth/login-history` | `isAuthenticated()` | Paginated login attempts for currently authenticated user. |
| `GET` | `/api/users` | `ADMIN` / `SECURITY_EVENT_MANAGE` / `USER_LOCK_MANAGE` | Paginated user list with optional `?locked=true\|false` filter. |
| `PUT` | `/api/users/{id}/lock` | `ADMIN` / `SECURITY_EVENT_MANAGE` / `USER_LOCK_MANAGE` | Lock user account with optional security reason (`?reason=...`). |
| `PUT` | `/api/users/{id}/unlock` | `ADMIN` / `SECURITY_EVENT_MANAGE` / `USER_LOCK_MANAGE` | Unlock user account and clear failed-attempt counters. |

### 3.2 Employees, Profiles & Managers (`/api/employees`, `/api/managers`)
| Method | Endpoint | Authority | Description |
| :--- | :--- | :--- | :--- |
| `GET` | `/api/employees` | `EMPLOYEE_VIEW` | Paginated employee directory with optional `?search=` filter *(note `BE-SEC-002`: Jackson 2 `@SensitiveData` currently bypassed by Spring Boot `4.1.0` Jackson 3 HTTP converter — masked UI-side only; Phase 14 fix queued)*. |
| `POST` | `/api/employees` | `EMPLOYEE_CREATE` | Provision a new employee and assign initial department *(note `BE-SEC-001`: `EmployeeService.java:83` currently sets literal `"ChangeMe123!"` without encoding; Phase 14 fix queued)*. |
| `GET` | `/api/employees/{id}` | Scoped (`EMPLOYEE_VIEW` / manager / self) | Inspect specific employee record. |
| `PUT` | `/api/employees/{id}` | `EMPLOYEE_UPDATE` | Update full administrative employee profile/salary/department. |
| `PATCH` | `/api/employees/{id}/status` | `EMPLOYEE_UPDATE` | Toggle employee status (`?status=ACTIVE\|INACTIVE`). |
| `PUT` | `/api/employees/{id}/department` | `EMPLOYEE_UPDATE` | Transfer employee department (`?departmentId=...`). |
| `PATCH` | `/api/employees/{id}/manager` | `EMPLOYEE_UPDATE` | Assign reporting manager (`?managerId=...`, cycle-checked). |
| `PATCH` | `/api/employees/{id}/role` | `ROLE_PERMISSION_MANAGE` | Change employee role (`?roleName=ADMIN\|HR\|MANAGER\|EMPLOYEE\|SECURITY_OFFICER`). |
| `DELETE` | `/api/employees/{id}` | `EMPLOYEE_DEACTIVATE` | Delete employee endpoint *(note `BE-BUG-001`: currently returns `200` without deleting row due to `User.java:51-52` `CascadeType.ALL`; use `PATCH /api/employees/{id}/status?status=INACTIVE` until Phase 14 fix)*. |
| `GET` | `/api/employees/me` | `isAuthenticated()` | Retrieve authenticated user's employee profile (`404` tolerated for non-employee system accounts). |
| `PUT` | `/api/employees/me/profile` | `isAuthenticated()` | Update permitted self-service fields (`firstName`, `lastName`, `phone`). |
| `PUT` | `/api/employees/me/password` | `isAuthenticated()` | Canonical password update endpoint used by `Profile.tsx` (also `POST /api/employees/me/change-password`). |
| `GET` | `/api/employees/me/hierarchy` | `isAuthenticated()` | Retrieve self reporting chain upward and direct reports downward. |
| `GET` | `/api/employees/{id}/hierarchy` | `@securityService.canViewEmployee` | Retrieve employee reporting hierarchy chain (manager/department scoped). |
| `GET` | `/api/managers/me/team` | `LEAVE_VIEW_TEAM` | Direct/scoped team members reporting to authenticated manager. |
| `GET` | `/api/managers/me/team-hierarchy` | `LEAVE_VIEW_TEAM` | Full hierarchical team reporting tree for authenticated manager (alias: `/me/hierarchy`). |
| `GET` | `/api/managers/me/leave-requests` | `LEAVE_VIEW_TEAM` | Paginated team leave requests scoped to authenticated manager. |
| `GET` | `/api/managers/{id}/team` | `@securityService.canViewManagerTeam` | Direct team members of manager ID (strictly manager-isolated). |

### 3.3 Departments, Leave Types, Leave Balances & Leave Requests
| Method | Endpoint | Authority | Description |
| :--- | :--- | :--- | :--- |
| `GET` / `POST` | `/api/departments` | `DEPARTMENT_VIEW` / `DEPARTMENT_MANAGE` | List or create organizational departments. |
| `GET` / `PUT` / `DELETE` | `/api/departments/{id}` | `DEPARTMENT_VIEW` / `DEPARTMENT_MANAGE` | Inspect, update, or remove empty departments. |
| `GET` | `/api/departments/{id}/employees` | `DEPARTMENT_VIEW` | List employees assigned to department ID. |
| `PATCH` | `/api/departments/{id}/manager` | `DEPARTMENT_MANAGE` | Assign or clear department head (`?managerId=...`). |
| `GET` | `/api/departments/hierarchy` | `DEPARTMENT_VIEW` | Organizational tree across all departments (per-dept: `GET /api/departments/{id}/hierarchy`). |
| `GET` | `/api/leave-types` | `isAuthenticated()` | List configured leave categories (`?active=true` supported). |
| `POST` / `PUT` / `DELETE` | `/api/leave-types` & `/{id}` | `LEAVE_TYPE_MANAGE` | Create, update, or delete unused leave categories; toggle via `PUT /api/leave-types/{id}/activate\|deactivate`. |
| `GET` | `/api/leave-balances/me` | `isAuthenticated()` | Current user's leave quotas (supports `?year=YYYY`). |
| `GET` / `POST` / `PUT` / `DELETE` | `/api/leave-balances` & `/{id}` | `LEAVE_BALANCE_MANAGE` | Organization balance administration (per-employee: `GET /api/leave-balances/employee/{id}`). |
| `POST` | `/api/leave-balances/employee/{id}/initialize` | `LEAVE_BALANCE_MANAGE` | Initialize annual quotas for all active leave types (`?year=YYYY`). |
| `POST` | `/api/leave-requests` | `LEAVE_CREATE` | Submit leave application (validates dates, working days, balance, overlap, optional `requiresDualApproval`, `Idempotency-Key`). |
| `GET` | `/api/leave-requests/check-overlap` | `isAuthenticated()` | Pre-submission overlap verification (`?startDate=...&endDate=...`) returning `{ overlapping, message, conflictingRequests }`. |
| `GET` | `/api/leave-requests/me` | `isAuthenticated()` | Paginated leave history for signed-in employee (`?page=&size=&status=`). |
| `GET` | `/api/leave-requests` | `LEAVE_VIEW_ALL` | Organization-wide leave request queue for HR / Admin. |
| `GET` | `/api/leave-requests/{id}` & `/employee/{employeeId}` | `@securityService.canViewLeaveRequest\|canViewEmployee` | Single leave request details & audit signoffs (`GET /api/leave-requests/{id}/signoffs`). |
| `PUT` | `/api/leave-requests/{id}/approve` | `@securityService.canApproveLeaveRequest` | Approve single-stage (`APPROVED`) or dual-approval Stage 1/2 (`PARTIALLY_APPROVED` -> `APPROVED`; `PATCH`/`POST` also mapped). |
| `PUT` | `/api/leave-requests/{id}/reject` | `@securityService.canRejectLeaveRequest` | Reject request with mandatory non-empty `reason` (`PATCH`/`POST` also mapped). |
| `PUT` | `/api/leave-requests/{id}/cancel` | `@securityService.canCancelLeaveRequest` | Cancel request and restore deducted balance when previously approved (`PATCH`/`POST` also mapped). |

### 3.4 Roles, Permissions, Security Telemetry & Governance Audits
| Method | Endpoint | Authority | Description |
| :--- | :--- | :--- | :--- |
| `GET` / `PUT` | `/api/roles`, `/api/permissions`, `/api/roles/{roleId}/permissions` | Role / permission admin authorities | Manage dynamic RBAC role-permission mappings. |
| `GET` | `/api/security-events`, `/summary`, `/{id}` | `ROLE_ADMIN` / `ADMIN_VIEW` / `AUDIT_LOG_VIEW` / `ROLE_HR` / `SECURITY_EVENT_MANAGE` | Query security incident summaries and threat telemetry. |
| `POST` / `PATCH` | `/api/security-events/{id}/investigate\|resolve\|false-positive\|status` | `ROLE_ADMIN` / `SECURITY_EVENT_MANAGE` | Triage and mitigate security incidents. |
| `GET` | `/api/audit-logs`, `/authorization`, `/security-events` | Governance audit authorities | Query entity audit trails, authorization decisions, and transaction reviews (`/api/transaction-reviews`). |
| `GET` | `/api/login-history` | Security / Audit view authorities | Inspect organization-wide login attempt telemetry. |
| `GET` | `/actuator/health` | Public (Sanitized) | Returns `{"status":"UP"}` without exposing internal infrastructure details under `prod` profile. |

---

## 4. Centralized Error Response Model

All API errors return standardized JSON payloads matching `ErrorResponseDTO` and are normalized client-side via `parseApiError()` in [organizationUtils.ts](frontend/src/utils/organizationUtils.ts):

```json
{
  "timestamp": "2026-12-13T15:50:12.123Z",
  "status": 403,
  "error": "Forbidden",
  "message": "Access denied: insufficient permission or unauthorized data scope",
  "path": "/api/employees/10"
}
```

Status semantics validated across frontend and backend:
- **`400 Bad Request`**: Bean validation errors (`errors` field map), blank rejection reason, duplicate stage approval, invalid balance math.
- **`401 Unauthorized`**: Expired/invalid JWT, revoked refresh token, locked account, unauthenticated probe.
- **`403 Forbidden`**: Role missing permission or cross-department / cross-employee data isolation boundary violation.
- **`404 Not Found`**: Missing entity record (including expected `404` on `/api/employees/me` for non-employee `SECURITY_OFFICER` system accounts).
- **`409 Conflict`**: Overlapping leave dates, non-empty department delete, duplicate email/balance, or idempotency payload mismatch.
