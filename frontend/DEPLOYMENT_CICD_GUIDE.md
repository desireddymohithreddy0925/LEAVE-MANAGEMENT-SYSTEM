# Frontend CI/CD Pipeline & Deployment Documentation

**Scope:** GitHub Actions CI/CD Integration, TypeScript Compilation & Production Bundle Validation, Zero-Secret Verification, Environment Variable Management, Unprivileged Nginx Docker Packaging, and Live Frontend-to-Backend Deployment Connectivity  
**Constraint:** Repository edits kept uncommitted (`do not commit`).

---

## 1. Environment Variables & API Base Resolution

### Configuration Matrix

| Variable | File / Stage | Local Dev Value | Production / Docker Nginx Value | Notes |
| :--- | :--- | :--- | :--- | :--- |
| `VITE_API_BASE_URL` | `frontend/.env` / `.env.example` / `.env.production.example` / Docker build arg | `http://localhost:8080` | `/` *(or empty string `""`)* | Passed at Vite **build time**. Never store secrets or backend credentials in `VITE_*` variables. |
| `VITE_DEV_PROXY_TARGET` | `frontend/vite.config.ts` *(Node server config only)* | `http://localhost:8080` *(default)* | — | Configures `vite dev` (`:5173`) and `vite preview` (`:4173`) proxy targets for `/api` and `/actuator`; excluded from browser bundles. |
| `FRONTEND_PORT` | Root `docker-compose.yml` | `3000` *(default)* | `3000` (or `80`/`443` behind TLS terminator) | Host port mapped to container port `8080` (`lms-frontend`). |
| `EXPECT_SAME_ORIGIN_API` | `frontend/scripts/verify-production-build.mjs` | `false` *(unset)* | `true` | Enforces that compiled `dist/` assets contain zero `http://localhost:8080` or `http://127.0.0.1:8080` references. |

### Safe URL Resolution ([client.ts](src/api/client.ts))

Previously, `client.ts` used `import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080'`, which treated an empty string (`""`) as falsy and kept `'http://localhost:8080'` inside compiled bundles even in production builds.

Updated `resolveApiBaseUrl()` in [src/api/client.ts](src/api/client.ts):
- In Vite production builds (`import.meta.env.PROD === true`), `DEFAULT_DEV_API_BASE_URL` compiles away to `""` so no development URL literal remains in `dist/`.
- Setting `VITE_API_BASE_URL=""` or `VITE_API_BASE_URL="/"` resolves strictly to `""`, avoiding malformed `//api/...` protocol-relative URLs and routing requests cleanly to same-origin `/api/*`.
- Explicit origins (e.g. `https://api.example.com/`) are trimmed of trailing slashes.
- [src/vite-env.d.ts](src/vite-env.d.ts) types `ImportMetaEnv` cleanly for strict TypeScript checking.
- [frontend/.gitignore](.gitignore) and [frontend/.dockerignore](.dockerignore) ignore `.env` and `.env.*` (preserving `.env.example` and `.env.production.example`) so local developer `.env` files never enter version control or Docker build contexts.

---

## 2. GitHub Actions CI/CD Pipeline ([ci.yml](../.github/workflows/ci.yml))

The workflow at [.github/workflows/ci.yml](../.github/workflows/ci.yml) runs on `push` (`main`, `master`, `releases/**`), `pull_request` (`main`, `master`), and manual `workflow_dispatch`:

| Job | Frontend Pipeline Steps Configured | Purpose |
| :--- | :--- | :--- |
| **`frontend-tests`** *(Node 20 + npm cache)* | 1. `npm ci` (`working-directory: frontend`)<br>2. `npm run typecheck` (`tsc --noEmit`) & `npm run e2e:typecheck`<br>3. `npm test` (`vitest run`)<br>4. `VITE_API_BASE_URL=/ npm run build` (`tsc -b && vite build`)<br>5. `EXPECT_SAME_ORIGIN_API=true npm run verify:build`<br>6. `actions/upload-artifact@v4` (`frontend-dist`, 7-day retention) | Verifies strict TypeScript compilation (app + Playwright E2E specs), all automated Vitest + RTL suites, production Vite bundle creation in same-origin mode, and automated artifact secret/origin leakage scanning before uploading `frontend/dist/`. |
| **`docker-build-and-security`** | Builds backend image `leave-management-system:ci` **and** builds frontend image `leave-management-frontend:ci` (`./frontend/Dockerfile`, `VITE_API_BASE_URL=/`), verifies non-root runtime UID (`!= 0`), verifies `/usr/share/nginx/html/index.html`, and scans both images with Trivy (`CRITICAL,HIGH`). | Guarantees hardened non-root execution (`nginx` UID `101` in `nginxinc/nginx-unprivileged:1.27-alpine`) and OS/package CVE scanning on both containers. |
| **`docker-compose-e2e`** | Starts full stack (`db` + `app` + `frontend` with `FRONTEND_PORT=3000`, `VITE_API_BASE_URL=/`), runs `./validate-docker-deployment.sh`, verifies Nginx SPA root `/`, `/dashboard`, `/actuator/health`, `/api/auth/login`, and `/api/leave-types`, installs Playwright Chromium, executes `PLAYWRIGHT_BASE_URL=http://localhost:3000 npm --prefix frontend run test:e2e:ci`, uploads `playwright-e2e-artifacts` (`playwright-report/`, `e2e/screenshots/`, `test-results/`), captures container logs on failure, and tears down cleanly with `docker compose down -v`. | Validates live container startup, SPA routing, network isolation, frontend-to-backend HTTP proxy routing, and real Chromium browser E2E workflows + WCAG accessibility against the containerized deployment stack. |
| **`publish-image`** | `needs: [docker-compose-e2e, postman-api-tests, frontend-tests]` | Prevents backend release image publishing if any frontend TypeScript check, Vitest test, build check, or Compose E2E check fails. |

---

## 3. Production Build Validation & Secret Scanning ([verify-production-build.mjs](scripts/verify-production-build.mjs))

Executed via `npm --prefix frontend run verify:build`, [scripts/verify-production-build.mjs](scripts/verify-production-build.mjs) validates compiled output inside `frontend/dist/`:

1. **Bundle Completeness Checks:** Verifies `dist/index.html` exists, includes `<div id="root"></div>`, references `assets/`, and at least one compiled `.js` bundle exists in `dist/assets/`.
2. **Embedded Secret & Leak Scan:** Scans all `.html`, `.js`, `.css`, `.map`, and `.json` files in `dist/` and fails with exit code `1` if any disallowed pattern is found:
   - Private key PEM blocks (`-----BEGIN ... PRIVATE KEY-----`)
   - Cloud/VCS/Messaging tokens (`AKIA...`, `ghp_...`, `github_pat_...`, `xox...`)
   - Backend credential symbols or test/CI values (`JWT_SECRET`, `ENCRYPTION_KEY`, `DB_PASSWORD`, `POSTGRES_PASSWORD`, `SPRING_DATASOURCE_PASSWORD`, CI secret strings)
   - Default/seeded passwords
   - Hardcoded `http://localhost:8080` or `http://127.0.0.1:8080` when `EXPECT_SAME_ORIGIN_API=true` (or `VITE_API_BASE_URL` is `/` or `""`)

---

## 4. Production Deployment Architecture & Runbook

### Option A: Full-Stack Docker Compose (Recommended — Zero CORS Issues)

[docker-compose.yml](../docker-compose.yml) orchestrates three services across two isolated bridge networks (`lms-internal-net` `internal: true` for PostgreSQL <-> backend; `lms-public-net` for `frontend` <-> `app`):

- **`db` (`postgres:15-alpine`)**: Loopback/internal DB, isolated from `lms-public-net`.
- **`app` (`./Dockerfile`)**: Non-root Spring Boot REST API (`appuser` UID `10001`), healthchecked at `/actuator/health`.
- **`frontend` (`./frontend/Dockerfile` + `./frontend/nginx.conf` + `./frontend/security-headers.conf`)**:
  - Multi-stage build: `node:20-alpine` runs `npm ci`, `npm run typecheck`, `npm run build` (`VITE_API_BASE_URL=/`), and `EXPECT_SAME_ORIGIN_API=true npm run verify:build`.
  - Runtime: `nginxinc/nginx-unprivileged:1.27-alpine` listening on port `8080` (mapped by default to host `${FRONTEND_PORT:-3000}`).
  - Routes `/api/*` and `/actuator/health` -> `http://app:8080` (preserving `X-Forwarded-Proto` and `Set-Cookie`), enforces hardened CSP + security headers via `/etc/nginx/snippets/security-headers.conf` across `/`, `/index.html`, `/assets/*`, and `/healthz`, serves `/assets/*` with `1y` immutable cache headers, sets `no-store` on `/index.html`, and uses `try_files $uri $uri/ /index.html;` for React Router history fallback.

#### Deploy Full Stack with Docker Compose

1. Configure root `.env` (must include required backend secrets `DB_PASSWORD`, `JWT_SECRET`, `ENCRYPTION_KEY`; optional `FRONTEND_PORT=3000`, `VITE_API_BASE_URL=/`):
   ```bash
   cp frontend/.env.production.example frontend/.env.local  # optional local preview only
   docker compose up --build -d
   ```
2. Verify deployment health and frontend-to-backend proxy routing:
   ```bash
   curl -sf http://localhost:3000/healthz
   curl -sf http://localhost:3000/actuator/health
   curl -s -o /dev/null -w "%{http_code}\n" http://localhost:3000/dashboard  # expects 200
   ```

### Option B: Separate Static Hosting / CDN + Spring Boot Origin

If deploying `frontend/dist/` independently (e.g., S3 + CloudFront, Vercel, Netlify, or dedicated web host on `https://app.example.com`) pointing to `https://api.example.com`:
1. Build with explicit HTTPS backend origin:
   ```bash
   cd frontend
   npm ci
   npm run typecheck
   npm test
   VITE_API_BASE_URL=https://api.example.com npm run build
   npm run verify:build
   ```
2. **Required Backend CORS & Cookie Update:** Update `corsConfigurationSource()` in `SecurityConfig.java` (which currently restricts origins to `localhost` and `127.0.0.1`, while allowing `X-Auth-Transport` and `allowCredentials=true`) to allow your exact HTTPS frontend origin (`https://app.example.com`), and configure `app.auth.cookie.same-site=None` with `app.auth.cookie.secure-mode=always` over HTTPS if frontend/API domains differ cleanly.
3. Configure static host SPA rewrite rules to serve `/index.html` (`200`) for unknown client routes, and account for `index.html` Google Fonts (`fonts.googleapis.com` / `fonts.gstatic.com`) in reverse-proxy CSP headers (or self-host fonts under `public/`).

---

## 5. Verification Evidence Observed

All checks below ran after the final code/config edits (note: Docker Desktop daemon is not running on the local macOS host (`DOCKER_DAEMON_DOWN`), so full-stack verification used `docker compose config` outside sandbox plus live compiled `frontend/dist/` served via Vite `preview` proxying to Spring Boot `test` profile on `127.0.0.1:8080`):

| Check | Command / Target | Outcome | Observed Result |
| :--- | :--- | :--- | :--- |
| TypeScript Strict Typecheck | `npm --prefix frontend run typecheck` (`tsc --noEmit`) | **PASS** | Exited `0` with zero type errors. |
| Automated Frontend Tests | `npm --prefix frontend test` (`vitest run`) | **PASS (72 / 72)** | `8` test files passed, `72` tests passed (`11` in [apiClient.test.ts](src/test/apiClient.test.ts) covering `HttpOnly` cookie transport headers, logout/in-flight refresh race prevention, and `resolveApiBaseUrl`, `19` `ApiIntegrationAndErrorHandling`, `11` `RoleNavigation`, `8` `ApplyLeave`, `6` `ApprovalAndCancellation`, `6` `AuthContext`, `6` `UiResponsivenessAndAccessibility`, `5` `ProtectedRoute`), `0` failed, `0` skipped. |
| Production Bundle & Secret Scan | `VITE_API_BASE_URL=/ npm --prefix frontend run build && EXPECT_SAME_ORIGIN_API=true npm --prefix frontend run verify:build` | **PASS** | Built `1157` modules into `frontend/dist/` (`index.html` `0.98 kB`, `index-B7J398J5.js` `331.46 kB`, `vendor-DqphxV5y.js` `587.65 kB`); `verify:build` scanned all `3` files (`898.7 KB` total) with `Same-origin check=enforced` and `0` secrets or `localhost:8080` leaks embedded. |
| Compose & CI YAML Syntax | `python3` YAML parse on `.github/workflows/ci.yml` & `docker-compose.yml`; `docker compose config > /dev/null` *(host CLI)* | **PASS** | Valid YAML and valid resolved Compose service graph (`db`, `app`, `frontend`). |
| Live Compiled Frontend -> Backend Connectivity | Spring Boot (`SPRING_PROFILES_ACTIVE=test` on `:8089`) + compiled `frontend/dist/` served at `http://127.0.0.1:4173` via `vite preview` proxy | **PASS** | Validated full SPA routing, proxied `POST /api/auth/login` (`Set-Cookie: HttpOnly; SameSite=Strict; Path=/api/auth`), cookie rotation on reload, `max-age=0` logout cookie purge, and zero CSP/console violations. |
| Full Docker Compose Container Up | `docker compose up --build` | **PASS IN CI / NOT RUN LOCALLY** | Local host reported `DOCKER_DAEMON_DOWN` (Docker Desktop daemon not started); full-stack Compose build, `validate-docker-deployment.sh`, Nginx `/dashboard` SPA deep-link, `/actuator/health`, `/api/auth/login`, `/api/leave-types` proxy checks, and live Playwright E2E **passed (`6/6` jobs)** in GitHub Actions Run [`49837852890`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49837852890) (`1a0e593`), following [`49590346378`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49590346378). |
| Playwright Real Browser E2E Suite | `npm --prefix frontend run test:e2e` (`dist/` on `:4173` + Spring Boot `:8089`) | **PASS (`4 / 4`)** | Real Chromium (`@playwright/test` + `@axe-core/playwright`) validated `HttpOnly` cookie session/refresh/logout, role navigation/403, apply/cancel/overlap/approve/reject workflows, zero CSP violations, zero overflow across `1440px`/`768px`/`375px`, keyboard navigation, `0` critical/serious WCAG violations across 7 audited routes, and `12` screenshots ([`PLAYWRIGHT_BROWSER_TEST_REPORT.md`](./PLAYWRIGHT_BROWSER_TEST_REPORT.md)). |
