# Frontend Automated Test Suite Report

**Runner & Tooling:** Vitest (`^2.1.9`), React Testing Library (`^16.3.3`), `@testing-library/jest-dom` (`^6.9.1`), `@testing-library/user-event` (`^14.6.14`), and `jsdom` (`^25.0.1`).  
**Configuration:** [vite.config.ts](vite.config.ts), [tsconfig.json](tsconfig.json), [package.json](package.json), [setup.ts](src/test/setup.ts), [testUtils.tsx](src/test/testUtils.tsx).

---

## Test Inventory & Coverage Summary

| Test File | Domain Covered | Tests | Status |
| :--- | :--- | :---: | :---: |
| [apiClient.test.ts](src/test/apiClient.test.ts) | Memory access-token isolation, `sessionStorage` refresh/user metadata persistence, `Bearer` interceptor, 401 refresh rotation & retry, single-flight concurrent 401 coalescing, auth endpoint loop prevention, revoked-refresh redirect (`/login?expired=true`), transient network error preservation | 9 | Passed |
| [AuthContext.test.tsx](src/test/AuthContext.test.tsx) | Unauthenticated boot check, email trimming + `ROLE_`-prefixed normalization + profile loading on login, 404 system-account handling (`SECURITY_OFFICER`), hard-reload refresh bootstrap, revoked bootstrap cleanup, `/api/auth/logout` session purge | 6 | Passed |
| [ProtectedRoute.test.tsx](src/test/ProtectedRoute.test.tsx) | Auth verification spinner during `isLoading`, unauthenticated redirect to `/login` preserving destination `state.from`, `403` Unauthorized page rendering for disallowed role (`EMPLOYEE`), permitted access for `SECURITY_OFFICER` / unrestricted authenticated routes | 5 | Passed |
| [RoleNavigation.test.tsx](src/test/RoleNavigation.test.tsx) | Tailored sidebar links per role (`EMPLOYEE`, `MANAGER`, `HR`, `ADMIN`, `SECURITY_OFFICER`), sidebar navigation click routing, `RoleDefaultRedirect` landing routes (`/` -> `/dashboard`, `/manager`, `/manager/approvals`, `/admin`) | 11 | Passed |
| [ApplyLeave.test.tsx](src/test/ApplyLeave.test.tsx) | Required field & empty leave-type validation, past dates & reversed ranges, multi-calendar-year spans & weekend-only blocking, `>500` character reason limit, overlap warning display, target-year `/api/leave-balances/me` switch & insufficient-quota alert, dual sign-off + `Idempotency-Key` POST submission and `/my-leaves` redirect | 8 | Passed |
| [ApprovalAndCancellation.test.tsx](src/test/ApprovalAndCancellation.test.tsx) | `MyLeaves` cancel button gating (`PENDING`, `PARTIALLY_APPROVED`, `APPROVED` vs hidden for `REJECTED`/`CANCELLED`), `PUT /api/leave-requests/{id}/cancel` confirmation flow & list reload, `ApproveLeaveDialog` balance projection & approval callback, `RejectLeaveDialog` mandatory trimmed reason validation, `LeaveApprovals` dual-approval stage lock (`Awaiting HR Sign-Off` for `MANAGER`), segregation-of-duties self-request disablement, `HR` second-stage approval completion | 6 | Passed |
| **Total** | **6 Test Suites** | **45** | **45 Passed** |

---

## Verification Commands

- Test execution: `npm --prefix frontend test` (`vitest run`)
- Production typecheck & bundle build: `npm --prefix frontend run build` (`tsc -b && vite build`)
