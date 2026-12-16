# Frontend Automated Test Suite Report

**Runner & Tooling:** Vitest (`^2.1.9`), React Testing Library (`^16.3.3`), `@testing-library/jest-dom` (`^6.9.1`), `@testing-library/user-event` (`^14.6.14`), and `jsdom` (`^25.0.1`).  
**Configuration:** [vite.config.ts](vite.config.ts), [tsconfig.json](tsconfig.json), [package.json](package.json), [setup.ts](src/test/setup.ts), [testUtils.tsx](src/test/testUtils.tsx).  
**Synchronized Test Progression (Phase 14 Day 1):** `45` *(6 initial suites)* -> `64` *(`+19` in `ApiIntegrationAndErrorHandling.test.tsx`, commit `342508d`)* -> `70` *(`+6` in `UiResponsivenessAndAccessibility.test.tsx`, commit `4de4988`)* -> **`71`** *(`+1` `resolveApiBaseUrl()` case in `apiClient.test.ts`, commit `742ac05`)* — verified in CI Job [`151784488750`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49326724802/job/151784488750). *(Note: Frontend Vitest tests use mocked Axios adapters and cover client behavior only; open backend bugs `BE-SEC-001`, `BE-SEC-002`, and `BE-BUG-001` are tracked in [`KNOWN_ISSUES_AND_RISK_REGISTER.md`](../KNOWN_ISSUES_AND_RISK_REGISTER.md).)*

---

## Test Inventory & Coverage Summary

| Test File | Domain Covered | Tests | Status |
| :--- | :--- | :---: | :---: |
| [apiClient.test.ts](src/test/apiClient.test.ts) | Memory access-token isolation, `sessionStorage` refresh/user metadata persistence, `Bearer` interceptor, 401 refresh rotation & retry, single-flight concurrent 401 coalescing, auth endpoint loop prevention, revoked-refresh redirect (`/login?expired=true`), transient network error preservation, infinite-retry prevention, `resolveApiBaseUrl()` env/proxy URL resolution | 10 | Passed |
| [AuthContext.test.tsx](src/test/AuthContext.test.tsx) | Unauthenticated boot check, email trimming + `ROLE_`-prefixed normalization + profile loading on login, 404 system-account handling (`SECURITY_OFFICER`), hard-reload refresh bootstrap, revoked bootstrap cleanup, `/api/auth/logout` session purge | 6 | Passed |
| [ProtectedRoute.test.tsx](src/test/ProtectedRoute.test.tsx) | Auth verification spinner during `isLoading`, unauthenticated redirect to `/login` preserving destination `state.from`, `403` Unauthorized page rendering for disallowed role (`EMPLOYEE`), permitted access for `SECURITY_OFFICER` / unrestricted authenticated routes | 5 | Passed |
| [RoleNavigation.test.tsx](src/test/RoleNavigation.test.tsx) | Tailored sidebar links per role (`EMPLOYEE`, `MANAGER`, `HR`, `ADMIN`, `SECURITY_OFFICER`), sidebar navigation click routing, `RoleDefaultRedirect` landing routes (`/` -> `/dashboard`, `/manager`, `/manager/approvals`, `/admin`) | 11 | Passed |
| [ApplyLeave.test.tsx](src/test/ApplyLeave.test.tsx) | Required field & empty leave-type validation, past dates & reversed ranges, multi-calendar-year spans & weekend-only blocking, `>500` character reason limit, overlap warning display, target-year `/api/leave-balances/me` switch & insufficient-quota alert, dual sign-off + `Idempotency-Key` POST submission and `/my-leaves` redirect | 8 | Passed |
| [ApprovalAndCancellation.test.tsx](src/test/ApprovalAndCancellation.test.tsx) | `MyLeaves` cancel button gating (`PENDING`, `PARTIALLY_APPROVED`, `APPROVED` vs hidden for `REJECTED`/`CANCELLED`), `PUT /api/leave-requests/{id}/cancel` confirmation flow & list reload, `ApproveLeaveDialog` balance projection & approval callback, `RejectLeaveDialog` mandatory trimmed reason validation, `LeaveApprovals` dual-approval stage lock (`Awaiting HR Sign-Off` for `MANAGER`), segregation-of-duties self-request disablement, `HR` second-stage approval completion | 6 | Passed |
| [ApiIntegrationAndErrorHandling.test.tsx](src/test/ApiIntegrationAndErrorHandling.test.tsx) | `parseApiError` status normalization (`400/401/403/404/409/429/500`), timeouts & network outage diagnostics, retry banners, `useRef` synchronous double-submit prevention across forms/dialogs, paginated server/client filtering (`MyLeaves`, `RolesPermissions`, `EmployeeManagement`) | 19 | Passed |
| [UiResponsivenessAndAccessibility.test.tsx](src/test/UiResponsivenessAndAccessibility.test.tsx) | Theme `:focus-visible` & responsive `TableContainer`/`TablePagination`/`DialogActions` overrides, skip link + `Primary navigation` landmark + `aria-current="page"`, mobile `375px` drawer toggle & `Header` keyboard `ButtonBase` menu, `<h1>` heading hierarchy, modal `aria-labelledby` & `Escape`/close buttons, table action `aria-label`s, keyboard `TeamLeaveCalendar` & `RolesPermissions` role selection | 6 | Passed |
| **Total** | **8 Test Suites** | **71** | **71 Passed** |

---

## Verification Commands

- TypeScript strict compilation check: `npm --prefix frontend run typecheck` (`tsc --noEmit`) & `npm --prefix frontend run e2e:typecheck` (`tsc -p tsconfig.e2e.json --noEmit`)
- Automated Vitest + RTL suite: `npm --prefix frontend test` (`vitest run` — `8` files / `71` tests)
- Production typecheck & bundle build: `VITE_API_BASE_URL=/ npm --prefix frontend run build` (`tsc -b && vite build`)
- Bundle integrity & secret scan: `EXPECT_SAME_ORIGIN_API=true npm --prefix frontend run verify:build`
- Real Chromium Playwright E2E + Axe WCAG suite (against compiled `dist/` + Spring Boot): `npm --prefix frontend run test:e2e` (`4` specs / `12` viewport screenshots; detailed in [`PLAYWRIGHT_BROWSER_TEST_REPORT.md`](./PLAYWRIGHT_BROWSER_TEST_REPORT.md))
