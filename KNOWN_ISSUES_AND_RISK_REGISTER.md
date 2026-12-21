# Known Issues and Risk Register
## Leave Management System (LMS) — Full-Stack Risk Assessment & Defect Dossier

**Document Classification:** Full-Stack Risk & Defect Governance Dossier  
**Release Target:** v1.0.0-RELEASE  
**Updated Date:** December 21, 2026 *(Phase 14 Day 7 Backend & API Performance Hardening)*  
**Auditor:** Full-Stack Engineering & Security Audit  
**Overall Risk Status:** 🟡 **CONDITIONAL HOLD / PHASE 14 HARDENING IN PROGRESS** (`0` Open Critical/High **Frontend** Defects; **`3` Open High Backend Security/Lifecycle Defects** `BE-SEC-001`, `BE-SEC-002`, `BE-BUG-001` Blocking Production Promotion Until Remediated)

---

## 1. Risk Governance Taxonomy & Matrix

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           PRODUCTION RISK MATRIX                            │
├─────────────────┬───────────────┬───────────────┬───────────────────────────┤
│ LIKELIHOOD      │ LOW IMPACT    │ MEDIUM IMPACT │ HIGH / CRITICAL IMPACT    │
├─────────────────┼───────────────┼───────────────┼───────────────────────────┤
│ HIGH            │ KI-007,KI-009 │ Low/Med       │ [NONE]                    │
│ MEDIUM          │ KI-002,KI-006 │ BE-CON-001    │ BE-SEC-001, BE-SEC-002,   │
│                 │               │               │ BE-BUG-001 (3 OPEN HIGH)  │
│ LOW             │ KI-001,KI-003 │ KI-004,KI-005 │ [NONE]                    │
└─────────────────┴───────────────┴───────────────┴───────────────────────────┘
```

---

## 2. Defect Inventory (Backend & Frontend — Reconciled Dec 15, 2026)

### 2.1 Open / Unresolved Defects Queue (`3` High Backend Open; `0` High Frontend Open)

| Defect ID | Area | Description & Code Evidence | Severity | Status | Mitigation / Planned Fix |
|:---:|---|---|---|:---:|---|
| **BE-SEC-001** | Backend Provisioning | [`EmployeeService.java#L83`](src/main/java/com/leave_management_system/leave_management_system/service/EmployeeService.java#L83) assigns unhashed literal `user.setPassword("ChangeMe123!")` on `POST /api/employees` without `PasswordEncoder.encode(...)`; newly provisioned users fail BCrypt login until registered via `/api/auth/register` or reset cleanly. | **High (P1)** | **OPEN** | Logged in [`ADMIN_WORKFLOW_TEST_REPORT.md`](frontend/ADMIN_WORKFLOW_TEST_REPORT.md). **Phase 14 Fix:** Encode generated temporary password / enforce secure onboarding reset flow + add HTTP regression test. |
| **BE-SEC-002** | Backend PII Serialization | [`SensitiveData.java#L3-L14`](src/main/java/com/leave_management_system/leave_management_system/security/sensitive/SensitiveData.java#L3-L14) & [`SensitiveDataSerializer.java#L3-L18`](src/main/java/com/leave_management_system/leave_management_system/security/sensitive/SensitiveDataSerializer.java#L3-L18) declare Jackson 2 `@com.fasterxml.jackson.databind.annotation.JsonSerialize` / `JsonSerializer`, ignored by Spring Boot `4.1.0` (`pom.xml#L10-L12`) Jackson 3 HTTP converter (`tools.jackson.databind`). Live `GET /api/employees` & `/api/managers/me/team` return raw `salary` and `phone` (existing test instantiates Jackson 2 `ObjectMapper` directly). | **High (P1)** | **OPEN (UI-Mitigated)** | `EmployeeManagement.tsx` & `EmployeeDetailModal.tsx` mask display client-side (`MANAGER_HR_WORKFLOW_TEST_REPORT.md`). **Phase 14 Fix:** Implement Jackson 3 `tools.jackson.databind.ValueSerializer` + real HTTP regression assertion checking raw JSON body for non-Admin roles. |
| **BE-BUG-001** | Backend Employee Delete | [`EmployeeService.java#L224-L231`](src/main/java/com/leave_management_system/leave_management_system/service/EmployeeService.java#L224-L231) calls `employeeRepository.deleteById(id)` without clearing [`User.java#L51-L52`](src/main/java/com/leave_management_system/leave_management_system/entity/User.java#L51-L52) bidirectional `@OneToOne(mappedBy = "user", cascade = CascadeType.ALL)`; `DELETE /api/employees/{id}` returns `200 OK` without deleting the DB row. | **High (P1)** | **OPEN (Workaround Active)** | Use `PATCH /api/employees/{id}/status?status=INACTIVE` (`200 INACTIVE`, verified in `ADMIN_WORKFLOW_TEST_REPORT.md`). **Phase 14 Fix:** Implement explicit unlink/soft-delete contract with PostgreSQL row-state regression test. |
| **BE-CON-001** | RBAC Seed Scope | Liquibase `014` (`role_permissions`) omits `LEAVE_VIEW_SELF`, `LEAVE_CREATE`, `LEAVE_CANCEL`, and `LEAVE_BALANCE_VIEW` for single-role `MANAGER`. | **Medium (P2)** | **KNOWN DESIGN CONSTRAINT** | Assign composite `MANAGER` + `EMPLOYEE` roles for managers requiring self-service leave; frontend handles `403` cleanly (`Dashboard.tsx`). |
| **FUNC-02** | Approval Queue Paging | [`LeaveApprovals.tsx#L122-L135`](frontend/src/pages/LeaveApprovals.tsx#L122-L135) splits HR/Admin queue by status/year query parameters, though each bucket requests `page: 0, size: 100`. | **Low (P3)** | **PARTIAL MITIGATION** | Reactive `useEffect` and status/year server filtering fixed; switch to server-driven `TablePagination` if single-status queue exceeds 100 open items. |

### 2.2 Resolved Defect Inventory (`4` Backend + `8` Frontend)

| Defect ID | Area | Description | Severity | Status |
|:---:|---|---|:---:|:---:|
| **DEF-001** | Backend Tests | Cross-test role permission state mutation in `TeamHierarchyIntegrationTest` | Critical (P0) | **RESOLVED** |
| **DEF-002** | Backend Security | Manager vertical privilege escalation on admin governance endpoints | High (P1) | **RESOLVED** |
| **DEF-003** | Mac Sandbox | Loopback TCP socket block during sandboxed E2E execution | Medium (P2) | **RESOLVED** |
| **DEF-004** | Backend Runtime | Cold JVM JIT latency spike on initial container request | Low (P3) | **RESOLVED** |
| **DEF-005** | Test Determinism | Dec 15 year-rollover failure in `LeaveRequestControllerIntegrationTest.fullLeaveRequestWorkflow_Success:208` (`404` when `getSafeWeekdayRange(10, 3)` shifted to `2027` while balance seeded `2026`) | High (P1 CI) | **RESOLVED (Dec 15)** |
| **FE-001** | API Contract | Frontend profile (`PUT /api/employees/me`), leave cancel (`DELETE`), and auth error handling mismatches | High (P1) | **RESOLVED** |
| **FE-002** | Auth Security | Access tokens moved strictly to in-memory JS RAM; single-flight 401 refresh lock prevents concurrent refresh race | High (P1) | **RESOLVED** |
| **FE-003** | Employee Workflows | Cross-year leave span rejection, next-year balance fetch alignment, and weekend-only duration guard in `ApplyLeave` | Medium (P2) | **RESOLVED** |
| **FE-004** | Dual Approval & RBAC | Manager/HR Stage 1 & Stage 2 sign-off lockouts, self-approval disablement, and cross-department employee visibility filtering | High (P1) | **RESOLVED** |
| **FE-005** | Admin Governance | Replaced silent `size=200` employee cap with `fetchAllEmployeesDirectory()`, synced role modal lookup, unlocked `SECURITY_OFFICER` access | Medium (P2) | **RESOLVED** |
| **FE-006** | Error & Double Submit | Standardized `parseApiError` timeout/5xx diagnostics and added `useRef` synchronous duplicate-submission guards | Medium (P2) | **RESOLVED** |
| **FE-007** | UI & Accessibility | Added `:focus-visible` theme outlines, skip link, semantic `<h1>` headings, keyboard `ButtonBase` controls, `<TableContainer>` wrapping, and ARIA labels across all modals/buttons | Medium (P2) | **RESOLVED** |
| **FE-008** | CI/CD & Production Env | Fixed `VITE_API_BASE_URL` empty/`/` handling in `resolveApiBaseUrl()` so production bundles omit `http://localhost:8080`, and added `verify:build` secret scanner | High (P1) | **RESOLVED** |
| **TOTAL OPEN CRITICAL/HIGH DEFECTS** | **Frontend: `0` Open / Backend: `3` Open (`BE-SEC-001`, `BE-SEC-002`, `BE-BUG-001`)** | — | — | **REMEDIATION REQUIRED** |

---

## 3. Active Managed Known Issues & Operational Risks

| Issue ID | Area | Description | Probability | Impact | Residual Risk | Mitigation / Verification Coverage |
|:---:|---|---|:---:|:---:|:---:|---|
| **KI-001** | **Container Lifecycle** | Single-container Compose recreation has a 10–25s startup window during restarts. | Low | Low | Low | Use rolling updates behind an upstream load balancer (`DEPLOYMENT_CICD_GUIDE.md` / `DEPLOYMENT.md`). |
| **KI-002** | **JVM Warmup Latency** | First request after cold Spring Boot startup incurs JIT warmup (`< 280 ms`). | Medium | Low | Low | Readiness probe `/actuator/health` warmup precedes traffic cutover. |
| **KI-003** | **iCloud Sync Conflicts** | macOS iCloud Drive sync can occasionally create duplicate `* 2.*` build artifacts in local workspaces. | Low | Low | Low | Clean stale artifacts before Maven/Vite builds; CI/Docker builds run cleanly from checked-out git trees. |
| **KI-004** | **Liquibase Lock Recovery** | Abrupt JVM termination during schema migration can leave `DATABASECHANGELOGLOCK.locked = true`. | Low | Low | Very Low | Verified end-to-end on isolated separate PostgreSQL instance in [`PostgresSeparateInstanceBackupRecoveryE2ETest`](src/test/java/com/leave_management_system/leave_management_system/database/PostgresSeparateInstanceBackupRecoveryE2ETest.java): stuck lock blocks migration acquisition with `LockException` (`crashed-pod-day5`), and SQL recovery runbook (`TROUBLESHOOTING.md` Playbook 3) restores clean `liquibase.update()` replay. |
| **KI-005** | **Refresh Token Transport (`HttpOnly` Cookie vs Cross-Domain API Clients)** | Resolved for the React SPA in Phase 14 Day 3 via `X-Auth-Transport: cookie` (`HttpOnly; SameSite=Strict; Path=/api/auth` + trusted-proxy `Secure` resolution via `AuthCookieService`), removing `lms_session_refresh_token` from Web Storage while retaining JSON-body tokens strictly for non-cookie CLI/Postman API clients without custom transport header. | Low | Low | Very Low | Browser SPA sends `withCredentials: true` + `X-Auth-Transport: cookie`; JSON `refreshToken` returns `null` to JS; `sessionStorage` stores only non-secret user UI metadata; cookie refresh/logout validate custom CSRF headers + `SameSite=Strict`; atomic single-use DB consumption blocks concurrency races (`PHASE_14_DAY_3_AUTH_SESSION_SECURITY_REPORT.md`). |
| **KI-006** | **Nginx SPA CSP & Separate-Origin Hosting** | `frontend/security-headers.conf` now enforces `Content-Security-Policy`, `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `Permissions-Policy` consistently across `/`, `/index.html`, `/assets/`, and `/healthz` (allowing Google Fonts cleanly via `fonts.googleapis.com` / `fonts.gstatic.com`), while separate-origin static/CDN hosting without Nginx proxy would still require CORS origin updates in `SecurityConfig.java`. | Low | Low | Low | Same-origin Nginx reverse proxy (`frontend/nginx.conf` + `docker-compose.yml`) serves hardened CSP with zero browser violations in Playwright; for CDN/separate-origin hosting, update `corsConfigurationSource()` + set `app.auth.cookie.same-site=None` with HTTPS TLS `Secure=true`. |
| **KI-007** | **Host Interactive DevTools & Local Docker Daemon** | On the macOS validation host, external interactive Chrome remote debugging (`DevToolsActivePort`) was disabled and Docker Desktop was stopped (`DOCKER_DAEMON_DOWN`), preventing local `docker compose up` *(headless Playwright Chromium real-browser verification against `frontend/dist/` runs cleanly locally and in CI)*. | Medium | Low | Low | Headless Chromium Playwright E2E + `@axe-core/playwright` (`4/4` specs, `12` Desktop/Tablet/Mobile screenshots, `0` critical/serious WCAG violations) executed locally against compiled `frontend/dist/` (`:4173`) + Spring Boot (`:8089`, [`PLAYWRIGHT_BROWSER_TEST_REPORT.md`](frontend/PLAYWRIGHT_BROWSER_TEST_REPORT.md)) and **passed `6/6` CI jobs in GitHub Actions Run [`49837852890`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49837852890)** (`1a0e593`), including [`Docker Compose Deployment E2E`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49837852890/job/153568794643) with live Playwright Chromium execution. |
| **KI-008** | **H2 vs PostgreSQL Dialect in Offline Default Test Command** | Default `./mvnw test` excludes `@Tag("postgres")` (`8` PostgreSQL integration/E2E classes) and executes against H2 in-memory `test` profile (`1,264` tests: `1,244` non-socket passed + `1` skipped `DockerDeploymentHttpLoadStressTest` when Docker is stopped + `19` real-HTTP E2E passed). | Low | Low | Very Low | Dedicated `.github/workflows/ci.yml` job `postgres-integration-tests` runs `./mvnw test -B -Dgroups=postgres -DexcludedGroups=` against PostgreSQL and gates `publish-image` (CI Run [`50338994497`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/50338994497) passed `7/7` jobs on `41388a8`); locally verified **`63/63`** `@Tag("postgres")` tests passing (`0` failures, `0` skipped) on PostgreSQL `17`, including separate clean instance backup/restore/recovery and live HTTP load benchmarks ([`PHASE_14_DAY_4_POSTGRESQL_INTEGRATION_REPORT.md`](PHASE_14_DAY_4_POSTGRESQL_INTEGRATION_REPORT.md), [`PHASE_14_DAY_5_BACKUP_RESTORE_RECOVERY_REPORT.md`](PHASE_14_DAY_5_BACKUP_RESTORE_RECOVERY_REPORT.md), [`PHASE_14_DAY_7_BACKEND_API_PERFORMANCE_REPORT.md`](PHASE_14_DAY_7_BACKEND_API_PERFORMANCE_REPORT.md)). |
| **KI-009** | **Vendor Bundle Chunk Size Warning (Resolved)** | Previously `dist/assets/vendor-*.js` (`587.65 kB`, gzip `186.05 kB`) exceeded the `500 kB` chunk-size threshold due to eager route & monolithic `node_modules` bundling. **Resolved in Phase 14 Day 6** via `React.lazy` across all `16` pages + `Unauthorized`, split `manualChunks` (`vendor-mui` `336.40 kB`, `vendor-react` `161.43 kB`, `vendor-http` `59.15 kB`, `vendor-icons` `29.56 kB`, entry `index` `28.89 kB`), and context/page API deduplication. | Negligible | Very Low | Resolved | Verified with `0` Vite chunk/circular warnings, `197.47 KB` cold `/login` transfer (`FCP 400 ms`), `9` Vitest files / `76` tests passing, and `5/5` Playwright Chromium E2E specs passing ([`PHASE_14_DAY_6_FRONTEND_PERFORMANCE_REPORT.md`](PHASE_14_DAY_6_FRONTEND_PERFORMANCE_REPORT.md)). |
| **KI-010** | **OSIV Connection Pinning, Hot-Path Query Multiplication & Uncached Diagnostics (Resolved)** | Previously `spring.jpa.open-in-view: true`, inverse `@OneToOne` `User -> Employee` 7-table cascades in `CustomUserDetailsService`, synchronous `authorization_audit_logs` `INSERT` on `/api/leave-balances/me`, missing `@EntityGraph`/`@BatchSize` ToOne/signoff graphs, and 12 uncached `pg_catalog` queries per `/api/audit/performance/query-diagnostics` degraded PostgreSQL 17 `p50` to `65–83 ms`. **Resolved in Phase 14 Day 7** via `open-in-view: false`, explicit `@Transactional` bounds, scalar auth/employee ID projections, `@EntityGraph` + `@BatchSize(50)`, HikariCP leak/socket timeouts, and metadata index caching. | Negligible | Very Low | Resolved | Verified under live PostgreSQL 17 TCP HTTP load (`N=120`, `12` threads): **`p50=24 ms`, `p95=79 ms`, `p99=99 ms`, `337.1 req/s`**, `8/8` concurrent submissions, `6/6` concurrent approvals, `0.012–0.035 ms` `EXPLAIN ANALYZE`, `0` leaked Hikari connections, and `0` `idle in transaction` sessions ([`PHASE_14_DAY_7_BACKEND_API_PERFORMANCE_REPORT.md`](PHASE_14_DAY_7_BACKEND_API_PERFORMANCE_REPORT.md)). |

---

## 4. Release Readiness Sign-Off

- **Open Blockers (`P0`/`P1`):** **`0` Frontend / `3` Open High Backend Defects (`BE-SEC-001`, `BE-SEC-002`, `BE-BUG-001`)** — Phase 14 hardening must resolve and add regression tests for these `3` backend defects before production deployment sign-off.
- **Verified Remote CI/CD Evidence:** GitHub Actions Workflow `CI/CD Pipeline` Run [`49837852890`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49837852890) (`1a0e593a30d71eae658df3d73174335fa5352b9b`, [`Frontend`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49837852890/job/153563069961) & [`Docker Compose Deployment E2E`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49837852890/job/153568794643) with Playwright Chromium passing `6/6` jobs) passed prior to the uncommitted Day 3 authentication/cookie/CSP hardening changes ([`PHASE_14_DAY_3_AUTH_SESSION_SECURITY_REPORT.md`](PHASE_14_DAY_3_AUTH_SESSION_SECURITY_REPORT.md)).
- **Optional Host Post-Check:** If external interactive Chrome governance screenshots are desired on macOS, launch Chrome with `--remote-debugging-port` enabled on `http://localhost:3000` (after starting Docker Desktop or `vite preview`).
