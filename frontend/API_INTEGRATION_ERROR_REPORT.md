# API Integration and Error-Handling Report

**Scope:** React Frontend + Spring Boot REST API Contract, Error Handling, Resiliency, Duplicate-Submit Protection, Pagination/Filtering, and Automated Test Verification  
**Verification Commands:** `npm --prefix frontend test` (`vitest run`) & `npm --prefix frontend run build` (`tsc -b && vite build`)

---

## 1. Defects Identified & Corrected

| Area | Defect Found | Fix Applied | File |
| :--- | :--- | :--- | :--- |
| Error Normalization (`400/401/403/404/409/500`, Timeouts & Network Outage) | `parseApiError` surfaced raw Axios messages (`timeout of 15000ms exceeded`, `Network Error`), HTML error pages on proxy `5xx`, and missed status-specific fallbacks for bare `400/401/404/409/500` responses | Added timeout detection (`ECONNABORTED`, `ETIMEDOUT`, `408/504`, no-response timeout messages), offline/backend-unavailable detection (`ERR_NETWORK` / missing `response`), HTML tag filtering, and clean status fallback messages (`400/401/403/404/409/429/500+`), while preserving HTTP responses whose JSON body contains `"timeout"` | [organizationUtils.ts](src/utils/organizationUtils.ts) |
| Consistent Page/Dialog Error Parsing | Multiple modules bypassed `parseApiError` with ad-hoc `axiosErr.response?.data?.message` checks, dropping timeout, network-outage, and `500` details | Standardized error extraction via `parseApiError` across login, leave application, history/cancellation, approvals, manager dashboard, decision dialogs, and employee drawer | [Login.tsx](src/pages/Login.tsx), [ApplyLeave.tsx](src/pages/ApplyLeave.tsx), [MyLeaves.tsx](src/pages/MyLeaves.tsx), [LeaveApprovals.tsx](src/pages/LeaveApprovals.tsx), [ManagerDashboard.tsx](src/pages/ManagerDashboard.tsx), [LeaveApprovalDecisionDialogs.tsx](src/components/manager/LeaveApprovalDecisionDialogs.tsx), [EmployeeLeaveDrawer.tsx](src/components/manager/EmployeeLeaveDrawer.tsx) |
| Duplicate Submission Guards | Async React state (`loading`/`submitting`/`cancelling`) alone allowed synchronous double-clicks or double-Enter submits before re-render | Added synchronous `useRef<boolean>` submission locks alongside disabled UI state in Login, Leave Cancellation confirmation, Approve/Reject decision dialogs, and Profile update/password forms (complementing `ApplyLeave`'s existing `isSubmittingRef` + `Idempotency-Key` guard) | [Login.tsx](src/pages/Login.tsx), [MyLeaves.tsx](src/pages/MyLeaves.tsx), [LeaveApprovalDecisionDialogs.tsx](src/components/manager/LeaveApprovalDecisionDialogs.tsx), [Profile.tsx](src/pages/Profile.tsx) |
| Missing Retry Action on User Lockouts | `RolesPermissions` user-accounts error alert had no `Retry` button (`SECURITY_OFFICER` accounts do not render the role-matrix alert) | Added `<Button onClick={loadUsers}>Retry</Button>` action to the `usersError` error banner | [RolesPermissions.tsx](src/pages/RolesPermissions.tsx) |
| Cross-Page Status Filtering & Pagination | When `departmentFilter === 'ALL'` and `statusFilter !== 'ALL'`, `EmployeeManagement` queried only a single `/api/employees` page (`size: 10`), hiding `INACTIVE` or filtered employees on subsequent pages | Updated `fetchDirectory` and `paginatedRows` to load the full authorized directory via `fetchAllEmployeesDirectory()` whenever `statusFilter !== 'ALL'` (or `departmentFilter !== 'ALL'`) and slice pages client-side across all matches | [EmployeeManagement.tsx](src/pages/EmployeeManagement.tsx) |

---

## 2. Error Matrix & Transport Coverage Verified

| Scenario / Status | Frontend Behavior Verified | Evidence Source |
| :--- | :--- | :--- |
| **400 Bad Request** | Extracts summary `message` and maps DTO `errors` fields (`endDate`, `startDate`, `leaveTypeId`, `leaveRequestDTO`) onto form inputs; clean fallback on empty `400` | [ApiIntegrationAndErrorHandling.test.tsx](src/test/ApiIntegrationAndErrorHandling.test.tsx), Live `POST /api/departments` (`400 Validation Failed`) |
| **401 Unauthorized** | Authentication endpoints show credential rejection without refresh loop; expired resource tokens trigger single-flight `/api/auth/refresh`, rotate tokens cleanly, or clear session and redirect to `/login?expired=true` on revoked refresh | [apiClient.test.ts](src/test/apiClient.test.ts), [ApiIntegrationAndErrorHandling.test.tsx](src/test/ApiIntegrationAndErrorHandling.test.tsx), Live `POST /api/auth/login` (`401`) & `GET /api/users` (`401`) |
| **403 Forbidden** | Protected routes render HTTP 403 `Unauthorized` page; Login displays lockout/disabled error; API errors render RBAC/permission alerts without wiping valid session | [ProtectedRoute.test.tsx](src/test/ProtectedRoute.test.tsx), [ApiIntegrationAndErrorHandling.test.tsx](src/test/ApiIntegrationAndErrorHandling.test.tsx), Live `EMPLOYEE` `GET /api/audit-logs` (`403`) |
| **404 Not Found** | Missing resources preserve session, surface parsed error details or clean `not found` fallback; `SECURITY_OFFICER` login tolerates `404` on `/api/employees/me` | [AuthContext.test.tsx](src/test/AuthContext.test.tsx), [ApiIntegrationAndErrorHandling.test.tsx](src/test/ApiIntegrationAndErrorHandling.test.tsx), Live `GET /api/employees/999999` (`404`) |
| **409 Conflict** | Displays conflict details (duplicate department/email, date overlap, idempotency payload mismatch) without losing form inputs; `Idempotency-Key` remains consistent across unchanged retries | [ApiIntegrationAndErrorHandling.test.tsx](src/test/ApiIntegrationAndErrorHandling.test.tsx), Live duplicate `POST /api/departments` (`409`) & Idempotency mismatch (`409`) |
| **500 Internal Server Error** | JSON, empty body, and HTML proxy `5xx` responses resolve to clean backend error banners with functional `Retry` actions | [ApiIntegrationAndErrorHandling.test.tsx](src/test/ApiIntegrationAndErrorHandling.test.tsx) |
| **Timeouts & Backend Outages** | Axios `ECONNABORTED` / `ETIMEDOUT` timeouts and `ERR_NETWORK` backend-unreachable errors present friendly diagnostics without triggering destructive refresh-logouts during network blips | [apiClient.test.ts](src/test/apiClient.test.ts), [ApiIntegrationAndErrorHandling.test.tsx](src/test/ApiIntegrationAndErrorHandling.test.tsx) |

---

## 3. UI Resilience, Duplicate Protection & Pagination Verification

- **Loading Indicators, Empty States & Retries:** Verified `<LoadingSpinner>` display during pending fetches, empty state views (`No leave requests submitted yet` with `Apply for Leave` CTA; `No matching leave requests found` with `Clear Filters` button), and recovery via `Retry` actions on `MyLeaves` and `RolesPermissions` (`/api/users`).
- **Duplicate Submission Prevention:** Verified synchronous double-submit blocking in `Login`, `ApplyLeave` (`isSubmittingRef` + stable `Idempotency-Key`), `MyLeaves` cancellation dialog (`isCancellingRef`), `ApproveLeaveDialog` / `RejectLeaveDialog` (`isSubmittingRef`), and `Profile` save/password actions.
- **API Pagination & Filtering:** Verified Spring Boot 0-based `page`, `size`, `sort`, `status`, `locked`, and `search` parameters across `MyLeaves`, `RolesPermissions`, and `EmployeeManagement`, including page reset back to `0` on filter changes and full-roster `INACTIVE` status visibility beyond page `0`.

---

## 4. Verification Summary

- **`npm --prefix frontend test`**: **Synchronized canonical suite: `8` test files passed, `71 / 71` tests passed** (`0` failed, `0` skipped — verified in CI Run [`49326724802`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49326724802/job/151784488750)). *(At the original Dec 10 commit `342508d`, `7` files / `64 / 64` tests ran; commit `4de4988` added `UiResponsivenessAndAccessibility.test.tsx` (`+6` -> `70`) and commit `742ac05` added `resolveApiBaseUrl` coverage in `apiClient.test.ts` (`+1` -> `71`).)*
  - [ApiIntegrationAndErrorHandling.test.tsx](src/test/ApiIntegrationAndErrorHandling.test.tsx): 19 passed
  - [RoleNavigation.test.tsx](src/test/RoleNavigation.test.tsx): 11 passed
  - [apiClient.test.ts](src/test/apiClient.test.ts): 10 passed *(`9` on Dec 10 + `1` `resolveApiBaseUrl` case in `742ac05`)*
  - [ApplyLeave.test.tsx](src/test/ApplyLeave.test.tsx): 8 passed
  - [AuthContext.test.tsx](src/test/AuthContext.test.tsx): 6 passed
  - [ApprovalAndCancellation.test.tsx](src/test/ApprovalAndCancellation.test.tsx): 6 passed
  - [UiResponsivenessAndAccessibility.test.tsx](src/test/UiResponsivenessAndAccessibility.test.tsx): 6 passed *(added Dec 11 in `4de4988`)*
  - [ProtectedRoute.test.tsx](src/test/ProtectedRoute.test.tsx): 5 passed
- **`npm --prefix frontend run build`**: `tsc -b && vite build` passed (`✓ 1157 modules transformed.`).
- **Live Spring Boot (`test` profile on `localhost:8080`) HTTP Checks:** Observed live status codes `200`, `201`, `400`, `401`, `403`, `404`, `409`, and `Idempotency-Replayed: true` matching frontend contracts. *(Interactive Chrome browser run was skipped because Chrome DevTools remote debugging `DevToolsActivePort` was not enabled on the host browser.)*
