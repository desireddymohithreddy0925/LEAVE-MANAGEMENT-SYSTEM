# Leave Management System — Frontend

React + TypeScript + Material UI Single-Page Application (SPA) for the Enterprise Leave Management System (LMS), integrated with the Spring Boot REST API backend.

For the full endpoint-by-endpoint contract matrix, DTO schema verification, environment checks, and defect register, see [API_CONTRACT_AUDIT.md](./API_CONTRACT_AUDIT.md).

---

## Architecture & Tech Stack

- **Framework**: React `18.3.1` + TypeScript `5.5.3` + Vite `5.4.2`
- **UI Library**: Material UI (`@mui/material` `5.16.7`, `@mui/icons-material` `5.16.7`, `@emotion/react`, `@emotion/styled`)
- **Routing**: React Router (`react-router-dom` `7.18.8`) + route-level `React.lazy` code splitting
- **HTTP Client**: Axios (`^1.7.7` — live `npm audit` moderate `GHSA-26pv-57r2-4g6r` tracked as `KI-013`)
- **Design System (`src/theme/theme.ts`)**: Executive Enterprise theme pairing `#FAF9F6` parchment light surfaces, `#0D0F12` / `#111315` charcoal sidebar/cards, and `#B8976C` muted gold accents with `Playfair Display`, `Inter`, and `Cinzel` fonts (`index.html`).

### Core Client & Auth Design

- **API Client (`src/api/client.ts`)**:
  - Resolves base URL via `resolveApiBaseUrl()` (`VITE_API_BASE_URL` trimmed, `/` or `""` -> `""` same-origin proxy path, `http://localhost:8080` default in dev only, never leaked into `dist/` when `import.meta.env.PROD === true`).
  - Injects `Authorization: Bearer <accessToken>` on outgoing requests.
  - Handles `401 Unauthorized` responses via a single-flight queue calling `POST /api/auth/refresh` (skipping `/api/auth/login`, `/api/auth/register`, and `/api/auth/refresh`), retrying queued requests once refreshed or purging session state cleanly on failure.
  - Supports backend idempotency (`IdempotencyFilter`), e.g. `ApplyLeave.tsx` attaches an `Idempotency-Key` header on `POST /api/leave-requests`.
- **Token Storage & Cookie Session Security (`src/context/AuthContext.tsx`, `src/api/client.ts`, `AuthCookieService.java`)**:
  - Access tokens are stored **in-memory only** (`inMemoryAccessToken` in JS RAM; never in `localStorage`, `sessionStorage`, or non-HttpOnly cookies).
  - Browser sessions use **`X-Auth-Transport: cookie`** + `withCredentials: true`, keeping single-use rotating refresh tokens strictly inside server-managed `HttpOnly; SameSite=Strict; Path=/api/auth` cookies (`+ Secure` when served over HTTPS or behind a trusted TLS proxy), so JS `document.cookie` and Web Storage never receive the refresh token.
  - Ephemeral tab-scoped `sessionStorage` retains only non-sensitive user UI summaries (`lms_session_user_data`) for reload state rehydration; legacy `localStorage` and `lms_session_refresh_token` keys are actively scrubbed on module load, login, refresh, and logout, and a `sessionGeneration` guard prevents in-flight refresh responses from resurrecting logged-out sessions.
- **Role-Based Route Guards (`src/routes/AppRoutes.tsx` & `src/routes/ProtectedRoute.tsx`)**:
  - Guards private routes by authentication state (`useAuth()`) and route-level `allowedRoles`.

---

## Implemented Modules & Integrated Backend APIs

### 1. Authentication & Error Views
| Route | Page | Backend APIs Used |
| --- | --- | --- |
| `/login` | `Login.tsx` | `POST /api/auth/login`, `GET /api/employees/me` |
| `/unauthorized` | `Unauthorized.tsx` | — |
| `*` | `NotFound.tsx` | — |

### 2. Employee Self-Service Module
| Route | Page | Allowed Roles (Frontend Guard) | Backend APIs Used |
| --- | --- | --- | --- |
| `/dashboard` | `Dashboard.tsx` | Authenticated users | `GET /api/leave-balances/me`, `GET /api/leave-requests/me?page=0&size=10`, `GET /api/leave-types?active=true`, `PUT /api/leave-requests/{id}/cancel` |
| `/apply-leave` | `ApplyLeave.tsx` | `EMPLOYEE`, `MANAGER`, `HR`, `ADMIN` | `GET /api/leave-types?active=true`, `GET /api/leave-balances/me`, `GET /api/leave-requests/check-overlap`, `POST /api/leave-requests` (`Idempotency-Key`) |
| `/my-leaves` | `MyLeaves.tsx` | `EMPLOYEE`, `MANAGER`, `HR`, `ADMIN` | `GET /api/leave-requests/me`, `GET /api/leave-requests/{id}`, `PUT /api/leave-requests/{id}/cancel` |
| `/profile` | `Profile.tsx` | `EMPLOYEE`, `MANAGER`, `HR`, `ADMIN`, `SECURITY_OFFICER` | `GET /api/employees/me`, `PUT /api/employees/me/profile`, `PUT /api/employees/me/password`, `POST /api/auth/logout` |

> **Note**: Leave cancellation uses `PUT /api/leave-requests/{id}/cancel` (the backend also accepts `PATCH` and `POST`; there is **no** `DELETE /api/leave-requests/{id}` endpoint).

### 3. Manager & Approval Workflow Module
| Route | Page / Components | Allowed Roles (Frontend Guard) | Backend APIs Used |
| --- | --- | --- | --- |
| `/manager` | `ManagerDashboard.tsx`, `TeamLeaveCalendar.tsx`, `TeamLeaveDetailModal.tsx`, `LeaveApprovalDecisionDialogs.tsx`, `EmployeeLeaveDrawer.tsx` | `MANAGER`, `ADMIN` | `GET /api/managers/me/team`, `GET /api/managers/me/leave-requests`, `GET /api/managers/me/team-hierarchy`, `GET /api/leave-requests/{id}`, `GET /api/leave-requests/{id}/signoffs`, `GET /api/leave-requests/employee/{employeeId}`, `GET /api/leave-balances/employee/{employeeId}`, `PUT /api/leave-requests/{id}/approve`, `PUT /api/leave-requests/{id}/reject` |
| `/manager/approvals` | `LeaveApprovals.tsx`, `TeamLeaveDetailModal.tsx`, `LeaveApprovalDecisionDialogs.tsx`, `EmployeeLeaveDrawer.tsx` | `MANAGER`, `HR`, `ADMIN` | `GET /api/managers/me/leave-requests` (Manager queue) or `GET /api/leave-requests` (HR/Admin organization queue), plus approval/rejection/detail APIs above |

### 4. Organization & HR Directory Module
| Route | Page / Components | Allowed Roles (Frontend Guard) | Backend APIs Used |
| --- | --- | --- | --- |
| `/employees` | `EmployeeManagement.tsx`, `EmployeeFormDialog.tsx`, `EmployeeDetailModal.tsx`, `ManagerAssignDialog.tsx` | `ADMIN`, `HR`, `MANAGER` | `GET /api/departments`, `GET /api/employees`, `GET /api/departments/{id}/employees`, `POST /api/employees`, `PUT /api/employees/{id}`, `PUT /api/employees/{id}/department`, `PATCH /api/employees/{id}/status`, `PATCH /api/employees/{id}/role`, `PATCH /api/employees/{id}/manager`, `DELETE /api/employees/{id}` |
| `/departments` | `DepartmentManagement.tsx`, `ManagerAssignDialog.tsx` | `ADMIN`, `HR`, `MANAGER` | `GET /api/departments`, `GET /api/departments/hierarchy`, `GET /api/employees`, `GET /api/departments/{id}/employees`, `POST /api/departments`, `PUT /api/departments/{id}`, `PATCH /api/departments/{id}/manager`, `DELETE /api/departments/{id}` |
| `/hierarchy` | `OrgHierarchy.tsx`, `HierarchyTreeView.tsx` | `EMPLOYEE`, `MANAGER`, `HR`, `ADMIN` | `GET /api/departments`, `GET /api/departments/hierarchy`, `GET /api/employees`, `GET /api/employees/{id}/hierarchy`, `GET /api/employees/me/hierarchy` |

### 5. Administration & Security Module
| Route | Page / Components | Allowed Roles (Frontend Guard) | Backend APIs Used |
| --- | --- | --- | --- |
| `/admin` | `AdminDashboard.tsx` | `ADMIN`, `SECURITY_OFFICER` | `GET /api/employees`, `GET /api/departments`, `GET /api/leave-types`, `GET /api/leave-balances`, `GET /api/leave-requests`, `GET /api/security-events/summary`, `GET /api/security-events`, `GET /api/audit-logs`, `GET /api/audit-logs/authorization`, `GET /api/login-history`, `GET /api/users`, `POST /api/security-events/{id}/investigate`, `POST /api/security-events/{id}/resolve`, `POST /api/security-events/{id}/false-positive`, `PUT /api/users/{id}/unlock` |
| `/admin/leave-types` | `LeaveTypeManagement.tsx`, `LeaveTypeFormDialog.tsx` | `ADMIN`, `HR` | `GET /api/leave-types`, `POST /api/leave-types`, `PUT /api/leave-types/{id}`, `PUT /api/leave-types/{id}/activate`, `PUT /api/leave-types/{id}/deactivate`, `DELETE /api/leave-types/{id}` |
| `/admin/leave-balances` | `LeaveBalanceManagement.tsx`, `LeaveBalanceFormDialog.tsx`, `InitializeBalancesDialog.tsx`, `BalanceUtilizationBar.tsx` | `ADMIN`, `HR` | `GET /api/leave-balances`, `GET /api/leave-balances/employee/{employeeId}`, `POST /api/leave-balances`, `PUT /api/leave-balances/{id}`, `DELETE /api/leave-balances/{id}`, `POST /api/leave-balances/employee/{employeeId}/initialize`, `GET /api/employees`, `GET /api/departments`, `GET /api/departments/{id}/employees`, `GET /api/leave-types` |
| `/admin/roles-permissions` | `RolesPermissions.tsx` | `ADMIN`, `SECURITY_OFFICER` | `GET /api/roles`, `GET /api/permissions`, `GET /api/roles/{roleId}/permissions`, `PUT /api/roles/{roleId}/permissions`, `GET /api/users`, `PUT /api/users/{id}/lock`, `PUT /api/users/{id}/unlock` |

---

## Setup & Environment Configuration

### Prerequisites
- Node.js `>= 18`
- Running Spring Boot Backend (default: `http://localhost:8080`)

For the full CI/CD pipeline, Docker Nginx reverse-proxy setup, environment variable matrix, and production bundle secret-verification guide, see [DEPLOYMENT_CICD_GUIDE.md](./DEPLOYMENT_CICD_GUIDE.md).

### Environment Variables

Create or inspect `frontend/.env` from `frontend/.env.example` (for local development) or `frontend/.env.production.example` (for production container builds):

```dotenv
VITE_API_BASE_URL=http://localhost:8080
```

- **API Base Resolution (`src/api/client.ts` -> `resolveApiBaseUrl`)**:
  - `VITE_API_BASE_URL=http://localhost:8080`: routes direct cross-origin requests to the local backend.
  - `VITE_API_BASE_URL=/` or `VITE_API_BASE_URL=` (and default when `import.meta.env.PROD === true`): resolves to `""` (empty string) so requests target same-origin `/api/*` paths without embedding `localhost:8080` in `dist/` bundles.
- **Development & Preview (`vite.config.ts`)**:
  - `npm run dev` serves on `http://localhost:5173` and `npm run preview` serves on `http://localhost:4173`. Both proxy `/api/*` and `/actuator/*` to `VITE_DEV_PROXY_TARGET` (default `http://localhost:8080`), supporting both cross-origin (`VITE_API_BASE_URL=http://localhost:8080`) and same-origin (`VITE_API_BASE_URL=/`) modes.
  - Direct cross-origin backend CORS in `SecurityConfig.java` allows `http(s)://localhost:[*]` and `http(s)://127.0.0.1:[*]`.
- **Production Deployment (`frontend/Dockerfile`, `frontend/nginx.conf`, root `docker-compose.yml`)**:
  - Full-stack Docker Compose includes `frontend` (`lms-frontend`, unprivileged Nginx listening on internal port `8080`, mapped by default to host `FRONTEND_PORT=3000`) serving the compiled SPA from `frontend/dist/` and reverse-proxying `/api/` and `/actuator/health` to `http://app:8080`.
  - Deploying static assets on a separate origin without Nginx reverse proxy requires updating allowed origins in `SecurityConfig.java` (`corsConfigurationSource()`).
  - `frontend/index.html` loads Google Fonts from `https://fonts.googleapis.com` and `https://fonts.gstatic.com`; if served behind a strict `font-src 'self'` CSP, either whitelist font origins or self-host the font files.

### Install, Check & Run Commands

```bash
cd frontend
npm install

# TypeScript strict compilation check (app & Playwright specs)
npm run typecheck
npm run e2e:typecheck

# Automated test suite (Vitest + React Testing Library)
npm test

- Full-stack real Chromium E2E + Axe WCAG checks (`6` specs across Desktop/Tablet/Mobile viewports, route perf, and all 5 roles including `SECURITY_OFFICER`): `npm --prefix frontend run test:e2e`

# Start development server (http://localhost:5173)
npm run dev

# Build production assets into frontend/dist (use VITE_API_BASE_URL=/ for Nginx proxy)
npm run build

# Verify bundle integrity and scan dist/ for embedded secrets
npm run verify:build

# Local preview of dist/ build with /api proxy (http://localhost:4173)
npm run preview
```
