# Known Issues and Risk Register
## Leave Management System (LMS) — Full-Stack Risk Assessment & Defect Dossier

**Document Classification:** Full-Stack Risk & Defect Governance Dossier  
**Release Target:** v1.0.0-RELEASE  
**Updated Date:** December 13, 2026  
**Auditor:** Full-Stack Engineering & Security Audit  
**Overall Risk Status:** 🟡 **LOW / CONTROLLED (Zero P0/P1 Application Blockers; Host Chrome DevTools & Local Docker Daemon Deferred to CI / Host Config)**

---

## 1. Risk Governance Taxonomy & Matrix

```
┌─────────────────────────────────────────────────────────────────────────────┐
│                           PRODUCTION RISK MATRIX                            │
├─────────────────┬───────────────┬───────────────┬───────────────────────────┤
│ LIKELIHOOD      │ LOW IMPACT    │ MEDIUM IMPACT │ HIGH / CRITICAL IMPACT    │
├─────────────────┼───────────────┼───────────────┼───────────────────────────┤
│ HIGH            │ Low Risk      │ Medium Risk   │ High Risk [NONE]          │
│ MEDIUM          │ Low Risk      │ Low/Med Risk  │ High Risk [NONE]          │
│ LOW             │ Negligible    │ Low Risk      │ Medium Risk [NONE]        │
└─────────────────┴───────────────┴───────────────┴───────────────────────────┘
```

---

## 2. Resolved Defect Inventory (Backend & Frontend)

| Defect ID | Area | Description | Severity | Status |
|:---:|---|---|:---:|:---:|
| **DEF-001** | Backend Tests | Cross-test role permission state mutation in `TeamHierarchyIntegrationTest` | Critical (P0) | **RESOLVED** |
| **DEF-002** | Backend Security | Manager vertical privilege escalation on admin governance endpoints | High (P1) | **RESOLVED** |
| **DEF-003** | Mac Sandbox | Loopback TCP socket block during sandboxed E2E execution | Medium (P2) | **RESOLVED** |
| **DEF-004** | Backend Runtime | Cold JVM JIT latency spike on initial container request | Low (P3) | **RESOLVED** |
| **FE-001** | API Contract | Frontend profile (`PUT /api/employees/me`), leave cancel (`DELETE`), and auth error handling mismatches | High (P1) | **RESOLVED** |
| **FE-002** | Auth Security | Access tokens moved strictly to in-memory JS RAM; single-flight 401 refresh lock prevents concurrent refresh race | High (P1) | **RESOLVED** |
| **FE-003** | Employee Workflows | Cross-year leave span rejection, next-year balance fetch alignment, and weekend-only duration guard in `ApplyLeave` | Medium (P2) | **RESOLVED** |
| **FE-004** | Dual Approval & RBAC | Manager/HR Stage 1 & Stage 2 sign-off lockouts, self-approval disablement, and cross-department employee visibility filtering | High (P1) | **RESOLVED** |
| **FE-005** | Admin Governance | Replaced silent `size=200` employee cap with `fetchAllEmployeesDirectory()`, synced role modal lookup, unlocked `SECURITY_OFFICER` access | Medium (P2) | **RESOLVED** |
| **FE-006** | Error & Double Submit | Standardized `parseApiError` timeout/5xx diagnostics and added `useRef` synchronous duplicate-submission guards | Medium (P2) | **RESOLVED** |
| **FE-007** | UI & Accessibility | Added `:focus-visible` theme outlines, skip link, semantic `<h1>` headings, keyboard `ButtonBase` controls, `<TableContainer>` wrapping, and ARIA labels across all modals/buttons | Medium (P2) | **RESOLVED** |
| **FE-008** | CI/CD & Production Env | Fixed `VITE_API_BASE_URL` empty/`/` handling in `resolveApiBaseUrl()` so production bundles omit `http://localhost:8080`, and added `verify:build` secret scanner | High (P1) | **RESOLVED** |
| **TOTAL UNRESOLVED CRITICAL/HIGH DEFECTS** | — | — | — | **0 (ZERO)** |

---

## 3. Active Managed Known Issues & Operational Risks

| Issue ID | Area | Description | Probability | Impact | Residual Risk | Mitigation / Verification Coverage |
|:---:|---|---|:---:|:---:|:---:|---|
| **KI-001** | **Container Lifecycle** | Single-container Compose recreation has a 10–25s startup window during restarts. | Low | Low | Low | Use rolling updates behind an upstream load balancer (`DEPLOYMENT_CICD_GUIDE.md` / `DEPLOYMENT.md`). |
| **KI-002** | **JVM Warmup Latency** | First request after cold Spring Boot startup incurs JIT warmup (`< 280 ms`). | Medium | Low | Low | Readiness probe `/actuator/health` warmup precedes traffic cutover. |
| **KI-003** | **iCloud Sync Conflicts** | macOS iCloud Drive sync can occasionally create duplicate `* 2.*` build artifacts in local workspaces. | Low | Low | Low | Clean stale artifacts before Maven/Vite builds; CI/Docker builds run cleanly from checked-out git trees. |
| **KI-004** | **Liquibase Lock Recovery** | Abrupt JVM termination during schema migration can leave `DATABASECHANGELOGLOCK.locked = true`. | Low | Medium | Low | Recovery runbook and validation checks documented in `TROUBLESHOOTING.md`. |
| **KI-005** | **Refresh Token Storage** | Refresh token is kept in tab-scoped `sessionStorage` (`lms_session_refresh_token`) to survive same-tab reloads because backend `/api/auth/login` & `/refresh` currently issue refresh tokens in JSON response bodies rather than `HttpOnly; Secure; SameSite` cookies (access tokens remain in JS RAM only). | Low | Medium | Medium/Low | CSP (`script-src 'self'`), strict input escaping, legacy `localStorage` scrubbing, single-use refresh rotation, and documented backend cookie migration path before contract change. |
| **KI-006** | **Separate-Origin CORS & Google Fonts CSP** | `SecurityConfig.java` whitelists `localhost` / `127.0.0.1` origins, and `index.html` loads Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`), whereas backend CSP specifies `font-src 'self'`. | Medium | Low | Low | Use the included Nginx reverse proxy (`frontend/nginx.conf` + `docker-compose.yml`) for zero-CORS same-origin deployment; for CDN/separate-origin hosting, allow the production HTTPS origin in `SecurityConfig.java` and self-host or whitelist font origins. |
| **KI-007** | **Host Chrome DevTools & Local Docker Daemon** | On the macOS validation host, Chrome remote debugging (`DevToolsActivePort`) was disabled and Docker Desktop was stopped (`DOCKER_DAEMON_DOWN`), preventing live interactive Chrome screenshots and local `docker compose up`. | High | Low | Low | Frontend UI/responsive/a11y behaviors verified via Vitest + RTL (`71/71`), Vite build + `verify:build`, `docker compose config`, and `74/74` live HTTP E2E checks (`:4173` -> `:8080`); full Docker Compose E2E & frontend Nginx proxy validation **already passed in GitHub Actions Run `49131054708`** (`6/6` jobs green on `d021a0d`). |
| **KI-008** | **H2 vs PostgreSQL Dialect in Offline Run** | Default `./mvnw test` excludes `@Tag("postgres")` (`5` integration suites) and executes against H2 in-memory `test` profile (`1,240` tests, `1` skipped `DockerDeploymentHttpLoadStressTest`). | Low | Low | Low | GitHub Actions `build-and-test` runs against PostgreSQL 15 service container and `docker-compose-e2e` validates live PostgreSQL migrations & persistence (Run `49131054708` passed); dedicated `@Tag("postgres")` suite (`57` tests) passed earlier against local PostgreSQL (`COMPLETE_TEST_EXECUTION_REPORT.md`). |
| **KI-009** | **Vendor Bundle Chunk Size Warning** | Vite reports `dist/assets/vendor-*.js` (`582.04 kB`, gzip `184.95 kB`) above the `500 kB` chunk-size advisory threshold due to eager route & `@mui/material` / `@mui/icons-material` bundling. | High | Negligible | Low | Non-blocking performance enhancement: introduce `React.lazy()` route code-splitting in `AppRoutes.tsx` in a follow-up optimization pass. |

---

## 4. Release Readiness Sign-Off

- **Unresolved Blockers (`P0`/`P1`):** `0`
- **Verified Remote CI/CD Evidence:** GitHub Actions Workflow `CI/CD Pipeline` Run `49131054708` (`d021a0d27ba8a59db02595c1cd8b50122626b885`) passed `6/6` jobs (`Build & Automated Tests`, `Frontend Typecheck, Tests & Production Build Validation`, `Docker Build & Security Audit`, `Postman Contract Testing (Newman)`, `Docker Compose Deployment E2E`, `Publish Image to GHCR`).
- **Optional Host Post-Check:** If external interactive Chrome governance screenshots are desired on macOS, launch Chrome with `--remote-debugging-port` enabled on `http://localhost:3000` (after starting Docker Desktop or `vite preview`).
