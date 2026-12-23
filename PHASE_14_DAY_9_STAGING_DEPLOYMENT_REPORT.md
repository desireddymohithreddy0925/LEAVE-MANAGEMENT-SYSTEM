# Phase 14 Day 9 — Staging Deployment Report

**Date:** December 23, 2026  
**Target Environment:** Isolated Local Staging Stack (`SPRING_PROFILES_ACTIVE=staging`, PostgreSQL 17, Compiled `frontend/dist/`)  
**Execution Status:** **PASSED** (`6/6` Real-Browser Playwright E2E Specs Passed across all 4 core roles + `SECURITY_OFFICER`; Persistence, Restart, `pg_dump` Backup, `5/5` Rollback Safety Gate & Database Cutover Verified; `1` Genuine Pillar 4 Finding Documented as `KI-012`)  
**Commit State:** Uncommitted working tree changes *(do not commit constraint honored)*

---

## 1. Staging Topology & Configuration Hardening

Because the macOS validation host had Docker Desktop stopped (`DOCKER_DAEMON_DOWN`) and native `nginx` not installed, Staging mirrored [DEPLOYMENT.md](DEPLOYMENT.md) §5 Option B & [frontend/DEPLOYMENT_CICD_GUIDE.md](frontend/DEPLOYMENT_CICD_GUIDE.md) using isolated production build artifacts against a clean PostgreSQL 17 database (`leave_management_staging_db`, verified `0` tables pre-deploy):

| Component | Artifact / Process | Port / Binding | Hardening Applied |
|---|---|---|---|
| **Database** | PostgreSQL `17.11` (`leave_management_staging_db`) | `localhost:5432` | Dedicated empty DB (`0` tables pre-deploy) -> Liquibase ran `29` changesets (`20` tables, `DATABASECHANGELOGLOCK.locked=f`). |
| **Backend** | Fat JAR `target/leave-management-system.jar` (`72 MB`, Spring Boot `4.1.4`) | `:8085` (`LmsHikariStagingPool`) | Ephemeral `chmod 600` `/tmp/lms-staging.env`, distinct generated 256-bit `JWT_SECRET` & `ENCRYPTION_KEY`, `SWAGGER_ENABLED=false`, `RATE_LIMIT_ENABLED=true`, `CORS_ALLOWED_ORIGINS=http://127.0.0.1:4174,http://localhost:4174`, `SECURITY_TRUSTED_PROXIES=127.0.0.1,::1`. |
| **Frontend** | Production `frontend/dist/` (`28` files, `934.2 KB`, `VITE_API_BASE_URL=/`) via `vite preview` | `http://127.0.0.1:4174` | Same-origin `/api` and `/actuator` reverse-proxied to `:8085`; enforced `Content-Security-Policy` (`script-src 'self'`), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`. |

### Configuration Files Hardened
- [`src/main/resources/application-staging.yml`](src/main/resources/application-staging.yml#L35-L52): Added environment-injected CORS origin patterns (`app.security.cors.allowed-origin-patterns`), Staging rate-limiting thresholds (`60/60s` auth default, `600/60s` API), and explicit `springdoc.*.enabled: ${SWAGGER_ENABLED:false}`.
- [`.env.staging.example`](.env.staging.example#L29-L43): Aligned `SECURITY_TRUSTED_PROXIES=127.0.0.1,::1` with [`src/main/resources/application-staging.yml`](src/main/resources/application-staging.yml) and documented Staging CORS, Swagger, and rate-limit variables.
- [`frontend/src/context/NotificationContext.tsx`](frontend/src/context/NotificationContext.tsx#L64-L68): Hardened alert toast background palette (`#235A36`, `#8C2D2D`, `#785712`, `#334155`) after Playwright `@axe-core/playwright` flagged WCAG AA contrast during transient dashboard toast animations (`0` violations after fix).

---

## 2. Frontend-to-Backend Connectivity & Security Boundary Verification

Verified directly against live Staging (`http://127.0.0.1:4174` -> `http://127.0.0.1:8085`):

| Probe | Expected | Measured Result |
|---|---|---|
| SPA Root & Deep Route (`/`, `/dashboard`) | `200` + Security Headers + `/login` redirect | `SPA_ROOT=200`, `SPA_DEEP=200`, CSP `script-src 'self'`, `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY` |
| Proxied Actuator Health (`/actuator/health`) | `200` `{"groups":["liveness","readiness"],"status":"UP"}` | `POST_RESTART_HEALTH_UP` / `{"groups":["liveness","readiness"],"status":"UP"}` |
| Actuator Metrics Authz (`/actuator/metrics`) | `401` anonymous / `200` Admin JWT | `ANON_METRICS=401`, `ADMIN_METRICS=200` |
| OpenAPI / Swagger Disabled (`/v3/api-docs`) | Blocked on backend / no spec via proxy | Direct backend `:8085/v3/api-docs` = `401`; proxy `:4174/v3/api-docs` contains no `"openapi"` spec |
| CORS Boundary (`OPTIONS / POST /api/auth/login`) | Disallow evil origin / allow Staging origin | `Origin: https://evil.example.com` -> `403`; `Origin: http://127.0.0.1:4174` -> `200` (`Access-Control-Allow-Origin: http://127.0.0.1:4174`) |
| Production Bundle Integrity (`verify:build`) | Same-origin enforced, `0` secrets | `PASS: Verified 28 artifact file(s) (27 JS bundle(s), 934.2 KB total). Same-origin check=enforced. Zero secrets embedded.` |
| Rate Limiter Verification (`RateLimitingFilter`) | Enforces `429` at `60/60s` default | Single-IP burst hit `61` triggered `WARN ... Bucket: AUTH, Path: /api/auth/login, Limit: 60/60s` + login alert `"Too many login attempts"`; full CI E2E run passed with CI-parity `RATE_LIMIT_AUTH_MAX_REQUESTS=120` (matching [`.github/workflows/ci.yml`](.github/workflows/ci.yml#L369)). |

---

## 3. Full 5-Role Playwright Real-Browser E2E Certification (`6/6 Passed`)

Executed full CI E2E suite (`PLAYWRIGHT_BASE_URL=http://127.0.0.1:4174 E2E_BACKEND_URL=http://127.0.0.1:8085 EXPECT_SWAGGER_DISABLED=true npm --prefix frontend run test:e2e:ci`) against live Staging Chromium: **`6 passed (1.2m)`**:

| # | Spec | Scope & Measured Staging Result |
|---|---|---|
| 1 | `auth-and-rbac.spec.ts` (Case 1) | Invalid credentials rejection, cookie refresh rotation across `page.reload()`, logout cleanup (`2.9s` / `6.2s`). |
| 2 | `auth-and-rbac.spec.ts` (Case 2) | Super-admin multi-role navigation across Employee, Manager, HR, and Admin governance modules (`0.8s` / `3.2s`). |
| 3 | `leave-workflow.spec.ts` | End-to-end leave creation, overlap check, cancellation, and Manager approval/rejection (`9.0s` / `16.8s`). |
| 4 | `frontend-performance.spec.ts` | Route-lazy cold `/login` transfer (`204.59 KB` across `7` chunks, `FCP 224–912 ms`, `0` redundant API refetches). |
| 5 | `responsive-a11y.spec.ts` | Desktop (`1440px`), Tablet (`768px`), and Mobile (`375px`) zero horizontal overflow + **`0` `@axe-core/playwright` WCAG violations** across all views (`19.8s`). |
| 6 | [`staging-full-roles-and-connectivity.spec.ts`](frontend/e2e/staging-full-roles-and-connectivity.spec.ts) | Full isolated Staging topology (`tag=mxzsjgsu109`, `engDeptId=58`, `leaveTypeId=49`, `employeeId=125`) covering **all 4 core roles + `SECURITY_OFFICER`**: (`17.5s`) |

### Coverage Matrix in [`staging-full-roles-and-connectivity.spec.ts`](frontend/e2e/staging-full-roles-and-connectivity.spec.ts)
- **`EMPLOYEE` (`staging.emp.mxzsjgsu109@lms.test`, `employeeId=125`):** Updated phone to `+14155550199` via Profile page, rotated password to `EmpUpdated!mxzsjgsu109` (auto-logout + verified old password `401` + re-login with new password), submitted 3-day dual-approval leave (`2027-03-22` to `2027-03-24`, `"Staging dual approval leave mxzsjgsu109"`, DB request `id=49`).
- **`MANAGER` (`staging.mgr.mxzsjgsu109@lms.test`):** Verified `403` isolation on cross-department outsider employee record; executed **Stage 1 approval** (`Partial Approval`); confirmed intermediate `leave_balances.used` remained `0` (`available=25`).
- **`HR` (`staging.hr.mxzsjgsu109@lms.test`):** Executed **Stage 2 final approval** (`APPROVED`); verified PostgreSQL balance deduction `25 -> 22 available` (`used=3, version=3`) and dual `leave_request_signoffs` rows (`id=12` `MANAGER`, `id=13` `HR`).
- **`ADMIN` (`staging.admin@leavemanagement.com`):** Verified Admin Dashboard telemetry, Department & Leave Type persistence, Leave Balances, User Account Lockout pagination (`locateLockButtonForUser` switched `Rows per page: 50` cleanly), locked `outsiderEmployee` (confirming auth denial `401/403`), and unlocked cleanly.
- **`SECURITY_OFFICER` (`staging.sec.mxzsjgsu109@lms.test`):** Verified dedicated `/admin` landing, restricted sidebar navigation (`Admin Dashboard`, `Account Lockouts`, `My Profile`; `Apply for Leave`, `Leave Types`, `Employees` hidden), inspected all 4 telemetry tabs (`Security Events`, `Audit Trail`, `Authorization Decisions`, `Sign-In Activity`), confirmed `Account Lockouts` omits the Roles Matrix tab, and verified HTTP `403` enforcement on `/api/departments`, `/api/leave-types`, and `/api/roles/1/permissions`.

---

## 4. Database Persistence, Restart & Documented Rollback Cutover

### 4.1 Cold Restart Persistence
- Stopped both `:8085` (backend JAR) and `:4174` (`vite preview`), confirming `BACKEND_DOWN=000` and `FRONTEND_DOWN=000`.
- Restarted `:8085` and `:4174` cleanly against the existing PostgreSQL 17 database (`29` Liquibase changelogs, `locked=f`).
- Verified exact row parity (`users=129, employees=129, leave_balances=1225, leave_requests=49, leave_request_signoffs=13`), `POST /api/auth/login` with rotated password `EmpUpdated!mxzsjgsu109` (`200`), `GET /api/employees/me` returning `+14155550199`, `GET /api/leave-balances/me?year=2027` returning `used=3, available=22`, and **`0` leaked passwords, JWTs, or updated phones** in `/tmp/lms-staging-backend.log`.

### 4.2 Rollback Gate Drill #1 — Genuine Staging Operational Finding (`KI-012`)
- Captured clean backup: `target/backups/staging_pre_deploy_snapshot.sql` (`923,315` bytes, `6,522` lines, SHA-256 `fb676c989b86df747ea65f2802d79a1acfb3cd96b340e960ecf8af16b98f95eb`).
- Executed [`validate-rollback-recovery.sh`](validate-rollback-recovery.sh) against isolated `leave_management_rollback_staging_db`:
  - Pillar 1 (Schema): **PASSED** (`20` tables)
  - Pillar 2 (Liquibase): **PASSED** (`29` changesets, lock=`f`)
  - Pillar 3 (Constraints): **PASSED** (`25` FKs, `9` Unique)
  - Pillar 4 (Encryption `employees.phone LIKE 'ENC:%'`): **SAFETY GATE ACTIVATED (`ENC_PHONE_COUNT=0`, exit code `1`)**
- **Root Cause Observed:** [`AesGcmEncryptionConverter`](src/main/java/com/leave_management_system/leave_management_system/security/sensitive/AesGcmEncryptionConverter.java) exists and `POST /api/sensitive-data/encrypt` produces live `ENC:` AES-256-GCM ciphertexts with Staging `ENCRYPTION_KEY`, but [`Employee.java`](src/main/java/com/leave_management_system/leave_management_system/entity/Employee.java) does not annotate `phone` with `@Convert(converter = AesGcmEncryptionConverter.class)`, so normal UI registration/profile flows store plaintext in PostgreSQL. Recorded in [`KNOWN_ISSUES_AND_RISK_REGISTER.md`](KNOWN_ISSUES_AND_RISK_REGISTER.md) as **`KI-012`** (cross-referenced to `BE-SEC-002`).

### 4.3 Rollback Gate Drill #2 — Full `5/5` Safety Gate, Corruption Simulation & Database Cutover
1. Encrypted employee `id=129` phone via live Staging `POST /api/sensitive-data/encrypt` (`ENC:IFUXIs7b...`), persisted ciphertext (`enc_count=1`), verified `POST /api/sensitive-data/decrypt` returned `+14155550101`, and dumped `target/backups/staging_pre_deploy_snapshot_enc.sql` (`923,882` bytes, `6,526` lines, SHA-256 `3d01dc06892c0135c38f57d7e734c9a7a50ae76c54119ea329d5f035d1fe10de`).
2. Stopped `:8085` and simulated a failed migration/data loss on `leave_management_staging_db` (`CREATE TABLE staging_failed_migration_probe(...)`, `DELETE FROM leave_requests WHERE id = 49` + signoffs -> `dual_req_count = 0`).
3. Executed [`validate-rollback-recovery.sh`](validate-rollback-recovery.sh) into `leave_management_rollback_staging_db`:
   - `PRE_TABLE_COUNT=0` -> Restored in `0s`
   - **Pillar 1:** `20` tables **PASSED**
   - **Pillar 2:** `29` changesets, lock=`f` **PASSED**
   - **Pillar 3:** `25` FKs, `9` Unique **PASSED**
   - **Pillar 4:** `1` encrypted `ENC:` record **PASSED**
   - **Pillar 5:** `108` valid employee-department relationships **PASSED**
   - Output: `Safety Gate Status: APPROVED FOR APPLICATION CUTOVER`
4. Executed documented PostgreSQL `ALTER DATABASE ... RENAME` cutover ([`DEPLOYMENT.md`](DEPLOYMENT.md) §6.3.2 Option A) swapping `leave_management_staging_db` with `leave_management_rollback_staging_db`, restarted `:8085`:
   - `staging_failed_migration_probe` dropped (`NULL`), dual-approved leave `id=49` + signoffs (`2`) + `ENC:` record (`1`) restored, `/actuator/health` `UP`, `POST /api/sensitive-data/decrypt` returned `+14155550101`.
   - Executed post-cutover live HTTP write (`POST /api/leave-requests`, `2027-04-05` to `2027-04-06` -> persisted `id=50`, `PENDING`, `requestedDays=2`, `/api/leave-requests/me` + SQL verified).
   - Post-cutover log scan confirmed `0` password/JWT/phone leaks (`POST_CUTOVER_LOG_SECRET_OR_PII_MATCHES=0`).

---

## 5. Post-Change Test & Cleanup Verification

All temporary Staging daemons (`:8085`, `:4174`), `/tmp/lms-staging*`, snapshot dumps, screenshot churn (`frontend/e2e/screenshots/`), and temporary Staging databases (`leave_management_staging_*`, `leave_management_rollback_staging_db`) were cleaned up after verification.

| Verification Command (Executed After Final Code/Config Edit) | Scope | Result |
|---|---|---|
| `npm --prefix frontend run typecheck && npm --prefix frontend run e2e:typecheck` | App + E2E TypeScript compilation | **0 errors** |
| `npm --prefix frontend test` | Vitest + RTL (`9` files) | **`77/77` passed** |
| `VITE_API_BASE_URL=/ npm --prefix frontend run build` | Production TypeScript + Vite bundle (`1.18s`, `28` files) | **Passed (`0` warnings)** |
| `EXPECT_SAME_ORIGIN_API=true npm --prefix frontend run verify:build` | Same-origin & secret scanner | **`934.2 KB`, `0` secrets** |
| `./mvnw -o -B test -Dtest=ProductionConfigurationValidationTest,ProductionSecurityAndInfrastructureAuditIntegrationTest` | Staging/Prod YAML config & infrastructure audit | **`22/22` passed (`0` failures, `0` errors, `0` skipped; `4.581 s`)** |
