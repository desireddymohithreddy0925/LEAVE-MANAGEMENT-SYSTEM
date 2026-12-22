# Phase 14 — Day 8: Production Security & Infrastructure Validation Report

**Date:** 2026-12-22  
**Scope:** Phase 14 Day 8 (Container image & dependency CVE review, non-root execution & network isolation verification, production CORS/CSP/Swagger/Actuator/secrets & environment configuration hardening, HTTP & proxy rate limiting, RBAC & authentication enforcement, and sensitive-data log hygiene audit)  
**Environment:** Spring Boot `4.1.4` (`prod`, `test`, `pgtest`) + React/Vite (`vite 5.4.21`) + Nginx (`nginx/nginx-unprivileged:1.30-alpine3.24`) + PostgreSQL `15-alpine` (Compose) / PostgreSQL `17` (local `pgtest`) on Java `25.0.1`  
**Git Status:** Uncommitted (`do not commit` honored; `git diff --name-only src/main/resources/db/changelog` is empty)

---

## 1. Executive Summary

Day 8 audited the production container stack, dependencies, runtime configuration, perimeter controls, and application logging against the deployed backend and production-built frontend:

1. **Dependency & Base-Image Vulnerabilities Remediated:**
   - **Backend (`pom.xml`):** Upgraded `spring-boot-starter-parent` from `4.1.0` to **`4.1.4`** (bringing Spring Framework `7.0.12`, Embedded Tomcat `11.0.30`, PostgreSQL JDBC `42.7.15`, and Jackson BOM `3.1.9` to address the `19` Trivy JAR CVEs reported against the pre-Day-8 build in GitHub Actions Run [`50830779505`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/50830779505)), and removed unused `spring-boot-starter-thymeleaf` and `thymeleaf-extras-springsecurity6` starters.
   - **Frontend Container (`frontend/Dockerfile`):** Replaced the archived `nginxinc/nginx-unprivileged:1.27-alpine` runner image (EOL Alpine `3.21.3`, `78` Trivy OS CVEs reported in Run `50830779505`) with maintained **`nginx/nginx-unprivileged:1.30-alpine3.24`**.
   - **Frontend NPM Dependencies (`frontend/package.json`):** Upgraded `react-router-dom` from `^6.26.2` to **`7.18.8`**; `npm --prefix frontend audit --omit=dev` now reports **`found 0 vulnerabilities`**.
   - *Local Limitation Note:* Because the Docker daemon is stopped on the local macOS validation host (`DOCKER_DAEMON_DOWN`), live local `docker build` / Trivy container re-scans were not executed locally and will execute in the CI `docker-security` job on push.
2. **Non-Root Container Execution & Network Isolation:**
   - [`Dockerfile`](Dockerfile) runs the Spring Boot JAR under non-root `appuser:appgroup` (`UID 10001` / `GID 10001`, `/sbin/nologin`, `--chown=appuser:appgroup`).
   - [`frontend/Dockerfile`](frontend/Dockerfile) uses `nginx/nginx-unprivileged:1.30-alpine3.24` bound to unprivileged port `8080`.
   - [`docker-compose.yml`](docker-compose.yml) isolates `db` (`postgres:15-alpine`) on `lms-internal-net` (`internal: true`, zero host port publication), places `frontend` and `app` on `lms-public-net`, enforces `security_opt: ["no-new-privileges:true"]` across `db`, `app`, and `frontend`, and fails fast on missing `DB_PASSWORD`, `JWT_SECRET`, or `ENCRYPTION_KEY`.
3. **Production CORS, CSP, Swagger, Actuator & Secrets Hardening:**
   - Externalized CORS via `AppProperties.CorsProperties` in [`SecurityConfig.java`](src/main/java/com/leave_management_system/leave_management_system/config/SecurityConfig.java): [`application-prod.yml`](src/main/resources/application-prod.yml) defaults `CORS_ALLOWED_ORIGINS` to empty (strict deny-by-default), while [`application.yml`](src/main/resources/application.yml) retains localhost patterns for local dev. Added `CORS_ALLOWED_ORIGINS=http://localhost:3000,http://127.0.0.1:3000` to `.github/workflows/ci.yml`'s `docker-compose-e2e` `.env` for same-origin Nginx-proxied `POST` requests.
   - Disabled Swagger/OpenAPI in `prod` (`springdoc.api-docs.enabled: ${SWAGGER_ENABLED:false}`, `springdoc.swagger-ui.enabled: ${SWAGGER_ENABLED:false}`) with `.denyAll()` enforcement in `SecurityConfig` when disabled.
   - Verified `prod` Actuator restricts exposure to `health,info` with `show-details: never` and blocks `env`, `metrics`, `beans`, and `mappings`.
   - Updated [`ProductionSecurityValidator.java`](src/main/java/com/leave_management_system/leave_management_system/config/ProductionSecurityValidator.java) to abort `prod` startup when `JWT_SECRET.equals(ENCRYPTION_KEY)`.
   - Externalized bootstrap admin credentials in [`DataInitializer.java`](src/main/java/com/leave_management_system/leave_management_system/config/DataInitializer.java) via `${ADMIN_EMAIL}` / `${ADMIN_PASSWORD}` (logging a `WARN` in `prod` if the default fallback password is active) and updated `.env.example`, `.env.prod.example`, and `.env.staging.example`.
   - Hardened post-login `from` redirect validation in [`Login.tsx`](frontend/src/pages/Login.tsx) (`/^\/(?![/\\])/`) against open redirects; confirmed `server_tokens off;` in [`frontend/nginx.conf`](frontend/nginx.conf) alongside CSP/security headers in [`frontend/security-headers.conf`](frontend/security-headers.conf) and `0` embedded secrets in `frontend/dist` (`verify-production-build.mjs`).
4. **Rate Limiting, Authentication & Authorization:**
   - Implemented bounded fixed-window per-IP [`RateLimitingFilter.java`](src/main/java/com/leave_management_system/leave_management_system/security/RateLimitingFilter.java) (`AUTH` vs `API` buckets, `/actuator/*` & `OPTIONS` exempt, `ClientIpResolver` anti-spoofing, `Retry-After` + `X-RateLimit-*` headers, HTTP `429` JSON response; `prod` defaults `30` auth / `300` API req per `60s`; `application-test.yml` / `application-pgtest.yml` use high test ceilings `10000`/`50000` so cached-context test suites sharing `127.0.0.1` remain protected without cross-test throttling).
   - Added Nginx edge rate limiting in [`frontend/nginx.conf`](frontend/nginx.conf) (`limit_req_zone ... rate=300r/m`, `burst=150 nodelay`, `limit_req_status 429`).
   - Verified both unit/filter behavior (`ProductionSecurityAndInfrastructureAuditIntegrationTest`: `7/7`) and real-HTTP `prod` profile behavior (`ProdProfileHttpSecurityE2ETest`: `4/4`).
5. **Log Exposure & Injection Hygiene:**
   - Created [`LogSanitizer.java`](src/main/java/com/leave_management_system/leave_management_system/security/LogSanitizer.java) (strips `\r`, `\n`, `\t`, masks `Bearer`, `Basic`, compact JWT `eyJ...`, and `password=`/`token=`/`secret=` substrings) and applied it across [`RequestLoggingFilter.java`](src/main/java/com/leave_management_system/leave_management_system/config/RequestLoggingFilter.java) and [`GlobalExceptionHandler.java`](src/main/java/com/leave_management_system/leave_management_system/exception/GlobalExceptionHandler.java).
   - Confirmed via JUnit `OutputCaptureExtension` in `ProdProfileHttpSecurityE2ETest` that raw passwords, `JWT_SECRET`, `ENCRYPTION_KEY`, JWT access tokens, refresh tokens, and cookie token values never appear in logs.

---

## 2. Container & Dependency Vulnerability Audit

| Component | Baseline Finding (CI Run `50830779505` / Pre-Day-8) | Day 8 Remediation | Post-Change Verification |
|---|---|---|---|
| **Backend Spring Boot Parent** | `4.1.0` (`19` Trivy JAR CVEs: `7` CRITICAL, `12` HIGH across Spring WebMVC `7.0.8`, Tomcat `11.0.22`, PostgreSQL `42.7.11`, Jackson `2.21.4`/`3.1.4`) | Upgraded to **`4.1.4`** (`spring-framework 7.0.12`, `tomcat-embed-core 11.0.30`, `postgresql 42.7.15`, `jackson-bom 3.1.9`); removed unused Thymeleaf starters in [`pom.xml`](pom.xml) | `./mvnw clean test` + PostgreSQL 17 suites + Postman suite pass cleanly *(CI Trivy JAR re-scan pending next git push; Docker daemon stopped locally)* |
| **Frontend Base Image** | `nginxinc/nginx-unprivileged:1.27-alpine` (archived repo; EOL Alpine `3.21.3`; `78` Trivy OS CVEs) | Updated [`frontend/Dockerfile`](frontend/Dockerfile) to **`nginx/nginx-unprivileged:1.30-alpine3.24`** | Config validated; Trivy image re-scan pending next CI build or local Docker start |
| **Frontend Runtime Deps** | `react-router-dom ^6.26.2` (`4` HIGH runtime advisories in `npm audit`) | Upgraded to **`7.18.8`** in [`frontend/package.json`](frontend/package.json) & lockfile | `npm --prefix frontend audit --omit=dev` -> **`found 0 vulnerabilities`** |

> **Pre-Existing Open Blockers Preserved (Outside Day 8 Infrastructure Scope):** `BE-SEC-001` ([`EmployeeService.java#L83`](src/main/java/com/leave_management_system/leave_management_system/service/EmployeeService.java#L83) unhashed initial password), `BE-SEC-002` (Jackson 2 `SensitiveDataSerializer` under Jackson 3 HTTP serialization), and `BE-BUG-001` (`DELETE /api/employees/{id}` retention) remain **OPEN High** defects in [`KNOWN_ISSUES_AND_RISK_REGISTER.md`](KNOWN_ISSUES_AND_RISK_REGISTER.md) scheduled for remediation prior to release sign-off.

---

## 3. Infrastructure, Configuration, Rate-Limiting & Log Evidence

### 3.1 Day 8 Unit & Startup Validation ([`ProductionSecurityAndInfrastructureAuditIntegrationTest.java`](src/test/java/com/leave_management_system/leave_management_system/security/ProductionSecurityAndInfrastructureAuditIntegrationTest.java))
`7/7` passed (`Tests run: 7, Failures: 0, Errors: 0, Skipped: 0`):
- **`rateLimitingEnforcesAuthLimitAndReturnsHeaders`**: Enforces `AUTH` cap (`2`), emits `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `Retry-After`, and JSON `429 Too Many Requests` without exception details.
- **`rateLimitingIsolatesBucketsAndExemptsHealthAndOptions`**: `AUTH` saturation does not throttle `API` routes (`/api/employees/me`), `/actuator/health`, or `OPTIONS` preflight requests.
- **`rateLimitingPreventsSpoofingAndIsolatesTrustedProxyClients`**: Direct untrusted peers cannot bypass rate limits by rotating `X-Forwarded-For`, whereas trusted proxy (`127.0.0.1`) isolates upstream clients by `X-Forwarded-For`.
- **`rateLimitingBoundsTrackedClients`**: Enforces `maxTrackedClients` eviction bound (`<= 3`).
- **`logSanitizerStripsControlCharsAndRedactsSecrets`**: Strips `\r`, `\n`, `\t` and masks `Bearer`, `Basic`, compact JWT, `password=`, `token=`, and `secret=`.
- **`corsPropertiesNormalizeEntries`**: Trims and strips blank origin patterns cleanly.
- **`prodStartupAbortsWhenJwtSecretEqualsEncryptionKey`**: Boots `LeaveManagementSystemApplication` with `--spring.profiles.active=prod` and matching `JWT_SECRET` / `ENCRYPTION_KEY`; asserts `ProductionSecurityValidator` rejects startup with `IllegalStateException: Production startup failed: JWT_SECRET and ENCRYPTION_KEY must be distinct cryptographic keys.`

### 3.2 Real-HTTP `prod`-Profile Security & Log-Hygiene E2E ([`ProdProfileHttpSecurityE2ETest.java`](src/test/java/com/leave_management_system/leave_management_system/e2e/ProdProfileHttpSecurityE2ETest.java))
`4/4` passed against live Embedded Tomcat (`RANDOM_PORT`, `prod` profile, `HttpClient`):
- **`prodCorsRejectsUntrustedAndAllowsConfiguredOrigin`**: Rejects `https://evil.example.com` and unconfigured `http://localhost:3000` (`403`, no `Access-Control-Allow-Origin`) on both `OPTIONS` and `POST`; allows configured `https://trusted.lms.example.com` (`200`, `Access-Control-Allow-Credentials: true`).
- **`prodLocksDownSwaggerAndActuator`**: Confirms `/v3/api-docs`, `/swagger-ui/index.html`, and `/swagger-ui.html` are denied for both anonymous and `ADMIN` callers; confirms `/actuator/health` returns `{"status":"UP"}` without component/DB breakdown; confirms `/actuator/env`, `/actuator/metrics`, `/actuator/beans`, and `/actuator/mappings` are blocked (`401`/`403`/`404`).
- **`realHttpAuthRateLimitTriggers429WithoutBlockingHealthOrOtherClients`**: Triggers `429` + `Retry-After` on attempt `5` when `RATE_LIMIT_AUTH_MAX_REQUESTS=4` while `/actuator/health` and separate client IPs still return `200`.
- **`realHttpRbacAndLogHygieneVerification`**: Authenticates externalized `ADMIN_EMAIL`/`ADMIN_PASSWORD` (`200`), blocks unauthenticated `/api/employees/me` (`401`), blocks `EMPLOYEE` from `/api/roles` and `/api/security-events` (`403`), exercises failed login, `HttpOnly; SameSite=Strict; Secure` cookie login (`X-Auth-Transport: cookie` + `X-Forwarded-Proto: https`), refresh rotation, logout revocation, and invalid JWT rejection, and verifies captured SLF4J/Logback output contains **zero** passwords, secret keys, JWTs, or refresh/cookie tokens.

---

## 4. Full Post-Change Verification Summary (After Final Code/Config Edit)

| Verification Command / Suite | Result | Details |
|---|---|---|
| **Non-E2E Unit & Integration Suite** (`SPRING_PROFILES_ACTIVE=test ./mvnw -o -B clean test -Dtest='!*E2ETest,!RealHttpE2EReliabilityTest'`) | **`1,251` passed, `0` failed, `1` skipped (`BUILD SUCCESS`)** | `Tests run: 1252`. Single skipped class is `DockerDeploymentHttpLoadStressTest` (local Docker daemon stopped). |
| **Real-HTTP E2E Suites** (`SPRING_PROFILES_ACTIVE=test ./mvnw -o -B test -Dtest="*E2ETest,RealHttpE2EReliabilityTest"`) | **`23/23` passed (`0` failures, `0` skipped)** | Covered `RealHttpLoadAndConcurrencyBenchmarkE2ETest` (`4`), `DualApprovalWorkflowE2ETest` (`2`), `ProdProfileHttpSecurityE2ETest` (`4`), `AuthSecurityCookieAndConcurrencyE2ETest` (`3`), `LeaveLifecycleE2ETest` (`2`), `AuthenticationAndLockoutE2ETest` (`2`), `IdempotencyAndConcurrencyE2ETest` (`3`), `RealHttpE2EReliabilityTest` (`3`). |
| **PostgreSQL 17 Suites** (`./mvnw -o -B test -Dgroups=postgres -DexcludedGroups=`) | **`63/63` passed across `8` suites (`0` failures, `0` skipped)** | Covered clean/existing migrations, backup/restore/recovery, live HTTP concurrency/load, `IdempotencyPostgresIntegrationTest` (`22`), and `RaceConditionPostgresIntegrationTest` (`13`). |
| **Live Postman / Newman HTTP Suite** (`./run-postman-tests.sh`) | **`56` requests, `102/102` assertions passed (`0` failed)** | `avg=24 ms`, `total=1943 ms`, against live Spring Boot HTTP server on `:8089`. |
| **Frontend Typecheck, Tests, Production Build & Audit** | **`0` TS errors, `76/76` Vitest (`9` files), `0` runtime CVEs** | `vite build` emitted `28` assets (`933.9 KB`); `verify:build` confirmed same-origin API config and `0` secrets; `npm --prefix frontend audit --omit=dev` -> `0 vulnerabilities`. |
| **Liquibase Immutability Check** (`git diff --name-only src/main/resources/db/changelog`) | **Clean (empty output)** | Zero historical Liquibase changesets modified. |
