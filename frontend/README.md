# Leave Management System — Frontend

React + TypeScript + Material UI Single-Page Application (SPA) for the Enterprise Leave Management System (LMS), integrated with the Spring Boot REST API backend.

For the full endpoint-by-endpoint contract matrix, DTO schema verification, environment checks, and defect register, see [API_CONTRACT_AUDIT.md](./API_CONTRACT_AUDIT.md).

---

## Architecture & Tech Stack

- **Framework**: React `18.3.1` + TypeScript `5.5.3` + Vite `5.4.2`
- **UI Library**: Material UI (`@mui/material` `5.16.7`, `@mui/icons-material` `5.16.7`, `@emotion/react`, `@emotion/styled`)
- **Routing**: React Router (`react-router-dom` `6.26.2`)
- **HTTP Client**: Axios (`1.7.7`)
- **Design System (`src/theme/theme.ts`)**: Executive Enterprise theme pairing `#FAF9F6` parchment light surfaces, `#0D0F12` / `#111315` charcoal sidebar/cards, and `#B8976C` muted gold accents with `Playfair Display`, `Inter`, and `Cinzel` fonts (`index.html`).

### Core Client & Auth Design

- **API Client (`src/api/client.ts`)**:
  - Resolves base URL from `import.meta.env.VITE_API_BASE_URL || 'http://localhost:8080'`.
  - Injects `Authorization: Bearer <accessToken>` on outgoing requests.
  - Handles `401 Unauthorized` responses via a single-flight queue calling `POST /api/auth/refresh` (skipping `/api/auth/login`, `/api/auth/register`, and `/api/auth/refresh`), retrying queued requests once refreshed or purging session state cleanly on failure.
  - Supports backend idempotency (`IdempotencyFilter`), e.g. `ApplyLeave.tsx` attaches an `Idempotency-Key` header on `POST /api/leave-requests`.
- **Token Storage (`src/context/AuthContext.tsx` & `src/api/client.ts`)**:
  - Access tokens are stored **in-memory only** (never in `localStorage` or `sessionStorage`).
  - Refresh tokens (`lms_session_refresh_token`) and non-sensitive user session summaries (`lms_session_user`) are kept in tab-scoped `sessionStorage` to rehydrate sessions across same-tab reloads.
  - Any legacy `localStorage` auth keys (`lms_access_token`, `lms_refresh_token`, `lms_user`, `accessToken`, `refreshToken`, `token`, `user`) are actively scrubbed on module load.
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
| `/profile` | `Profile.tsx` | `EMPLOYEE`, `MANAGER`, `HR`, `ADMIN` | `GET /api/employees/me`, `PUT /api/employees/me/profile`, `PUT /api/employees/me/password`, `POST /api/auth/logout` |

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
| `/admin` | `AdminDashboard.tsx` | `ADMIN` | `GET /api/employees`, `GET /api/departments`, `GET /api/leave-types`, `GET /api/leave-balances`, `GET /api/leave-requests`, `GET /api/security-events/summary`, `GET /api/security-events`, `GET /api/audit-logs`, `GET /api/audit-logs/authorization`, `GET /api/login-history`, `GET /api/users`, `POST /api/security-events/{id}/investigate`, `POST /api/security-events/{id}/resolve`, `PUT /api/users/{id}/unlock` |
| `/admin/leave-types` | `LeaveTypeManagement.tsx`, `LeaveTypeFormDialog.tsx` | `ADMIN`, `HR` | `GET /api/leave-types`, `POST /api/leave-types`, `PUT /api/leave-types/{id}`, `PUT /api/leave-types/{id}/activate`, `PUT /api/leave-types/{id}/deactivate`, `DELETE /api/leave-types/{id}` |
| `/admin/leave-balances` | `LeaveBalanceManagement.tsx`, `LeaveBalanceFormDialog.tsx`, `InitializeBalancesDialog.tsx`, `BalanceUtilizationBar.tsx` | `ADMIN`, `HR` | `GET /api/leave-balances`, `GET /api/leave-balances/employee/{employeeId}`, `POST /api/leave-balances`, `PUT /api/leave-balances/{id}`, `DELETE /api/leave-balances/{id}`, `POST /api/leave-balances/employee/{employeeId}/initialize`, `GET /api/employees`, `GET /api/departments`, `GET /api/departments/{id}/employees`, `GET /api/leave-types` |
| `/admin/roles-permissions` | `RolesPermissions.tsx` | `ADMIN` | `GET /api/roles`, `GET /api/permissions`, `GET /api/roles/{roleId}/permissions`, `PUT /api/roles/{roleId}/permissions`, `GET /api/users`, `PUT /api/users/{id}/lock`, `PUT /api/users/{id}/unlock` |

---

## Setup & Environment Configuration

### Prerequisites
- Node.js `>= 18`
- Running Spring Boot Backend (default: `http://localhost:8080`)

### Environment Variables

Create or inspect `frontend/.env` from `frontend/.env.example`:

```dotenv
VITE_API_BASE_URL=http://localhost:8080
```

- **Development (`vite.config.ts`)**:
  - `npm run dev` serves on `http://localhost:5173` (`host: true`, `strictPort: false`).
  - There is no Vite dev `/api` proxy configured; requests go cross-origin to `VITE_API_BASE_URL`.
  - Backend CORS in `SecurityConfig.java` allows `http(s)://localhost:[*]` and `http(s)://127.0.0.1:[*]`. Accessing the Vite dev server via a LAN IP (`192.168.x.x:5173`) will be rejected by backend CORS unless CORS patterns or a Vite proxy are added.
- **Production Considerations**:
  - Running the compiled SPA from `frontend/dist` (`npm run build`) on a separate origin requires configuring backend CORS in `SecurityConfig.java` for the production origin, or serving the SPA behind a same-origin reverse proxy (e.g., Nginx routing `/` to static `dist/` and `/api` to the Spring Boot service). Currently `Dockerfile` and `docker-compose.yml` only build and run PostgreSQL (`db`) and the Spring Boot backend (`app`).
  - `frontend/index.html` loads fonts from `https://fonts.googleapis.com` and `https://fonts.gstatic.com`. If deployed behind or served under backend security headers (`SecurityConfig.java` CSP specifies `font-src 'self'`), external Google Fonts must either be whitelisted in CSP or self-hosted.

### Install & Run Commands

```bash
cd frontend
npm install

# Start development server (http://localhost:5173)
npm run dev

# Type-check and build production assets into frontend/dist
npm run build

# Local preview of dist/ build only (not a production web server)
npm run preview
```
