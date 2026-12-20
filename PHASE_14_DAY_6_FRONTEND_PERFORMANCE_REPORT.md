# Phase 14 — Day 6: Frontend Performance & Optimization Report

**Date:** 2026-12-20  
**Scope:** Phase 14 Day 6 (Route-level lazy loading, vendor chunk splitting, unnecessary API call & re-render elimination, real-browser load & interaction telemetry, before-and-after bundle documentation)  
**Target Environment:** React 18.3 + TypeScript 5.5 + Vite 5.4 + MUI 5.16 (`frontend/dist/` via Vite preview + Spring Boot 4.1.0 `:8089`)  
**Git Status:** Uncommitted (`do not commit` honored)

---

## 1. Executive Summary — Before vs. After Metrics

| Performance Metric | Before Day 6 (Baseline) | After Day 6 (Hardened) | Measured Delta |
|---|---:|---:|---|
| **Initial Entry Chunk (`index-*.js`)** | `331.46 kB` (`72.84 kB` gzip) | **`28.89 kB` (`9.39 kB` gzip)** | **`-91.3%` raw / `-87.1%` gzip** |
| **Largest Vendor Chunk** | `vendor`: `587.65 kB` (`186.05 kB` gzip) | **`vendor-mui`: `336.40 kB` (`101.54 kB` gzip)** | **`-42.8%` raw / `-45.4%` gzip** |
| **Vite > 500 kB Chunk Warnings** | **1 warning (`vendor` 587.65 kB)** | **`0` warnings (`0` circular warnings)** | **Resolved (`KI-009`)** |
| **Route-Level Code Splitting** | `0` lazy routes (`16` pages eager) | **All `16` pages + `Unauthorized` lazy-loaded** | **Admin/Manager/Org code deferred** |
| **Cold `/login` Script Payload (Chromium)** | Monolithic ~`919.11 kB` raw / `258.89 kB` gzip | **`197.47 KB` transferred (`611.66 KB` decoded)** | **`AdminDashboard` / `ManagerDashboard` excluded** |
| **Vitest Automated Tests** | `8` files / `72` tests (`6.91s`) | **`9` files / `76` tests** (incl. perf guards) | **+4 regression tests (`76/76` pass)** |
| **Playwright Chromium Real-Browser E2E** | `4` specs (`auth`, `workflows`, `a11y`...) | **`5/5` specs passing (`59.3s`, `0` console/5xx/CSP errors)** | **Added live perf/chunk E2E spec** |

---

## 2. Route-Level Lazy Loading & Vendor Chunk Splitting

### 2.1 Route & Guard Splitting (`AppRoutes.tsx`, `ProtectedRoute.tsx`, `MainLayout.tsx`)
- Converted all 16 route page components (`Login`, `Dashboard`, `ApplyLeave`, `MyLeaves`, `Profile`, `ManagerDashboard`, `LeaveApprovals`, `EmployeeManagement`, `DepartmentManagement`, `OrgHierarchy`, `AdminDashboard`, `LeaveTypeManagement`, `LeaveBalanceManagement`, `RolesPermissions`, `Unauthorized`, `NotFound`) in [`frontend/src/routes/AppRoutes.tsx`](frontend/src/routes/AppRoutes.tsx) to `React.lazy(() => import(...))` wrapped in an outer `<Suspense fallback={<LoadingSpinner ... />}>`.
- Converted `Unauthorized` inside [`frontend/src/routes/ProtectedRoute.tsx`](frontend/src/routes/ProtectedRoute.tsx) to `React.lazy(...)` with `<Suspense>` so role-guarded routes do not statically bundle 403 views into initial shell startup.
- Wrapped `<Outlet />` inside [`frontend/src/components/layout/MainLayout.tsx`](frontend/src/components/layout/MainLayout.tsx) with a local `<Suspense fallback={<LoadingSpinner message="Loading workspace module..." minHeight="60vh" />}>` so sidebar navigation keeps the persistent `Header` and `Sidebar` chrome mounted smoothly while on-demand route chunks stream in.

### 2.2 Rollup `manualChunks` Strategy ([`frontend/vite.config.ts`](frontend/vite.config.ts))
Replaced the single monolithic `vendor` bucket (`node_modules` -> `587.65 kB`) with clean, cycle-free semantic cache groups:

| Artifact Chunk | Raw Size | Gzip Size | Responsibility |
|---|---:|---:|---|
| `vendor-react-*.js` | `161.43 kB` | `52.52 kB` | `react`, `react-dom`, `scheduler`, `react-router-dom`, `react-router`, `@remix-run/router` |
| `vendor-mui-*.js` | `336.40 kB` | `101.54 kB` | `@mui/material`, `@mui/system`, `@mui/utils`, `@mui/base`, `@mui/private-theming`, `@mui/styled-engine`, `@emotion/*`, `@popperjs/*`, `react-transition-group`, `clsx` |
| `vendor-http-*.js` | `59.15 kB` | `22.24 kB` | `axios` HTTP transport |
| `vendor-icons-*.js` | `29.56 kB` | `9.74 kB` | Deep-imported `@mui/icons-material/*` icons |
| `index-*.js` (App Entry Shell) | `28.89 kB` | `9.39 kB` | Bootstrapping, theme, `AuthContext`, `NotificationContext`, `apiClient`, `MainLayout` |
| Lazy Route Chunks (16 routes + shared modals) | `0.73 kB` – `41.68 kB` | `0.45 kB` – `10.84 kB` | Per-route UI (`Login` `6.84 kB`, `Dashboard` `19.66 kB`, `ApplyLeave` `13.93 kB`, `MyLeaves` `15.45 kB`, `LeaveApprovals` `16.00 kB`, `AdminDashboard` `20.84 kB`, `ManagerDashboard` `36.69 kB`, `LeaveBalanceManagement` `34.33 kB`, `HierarchyTreeView` `41.68 kB`) |

Production build check (`VITE_API_BASE_URL=/ npm run build && EXPECT_SAME_ORIGIN_API=true npm run verify:build`):
- `dist/` verified cleanly: **`28` artifact file(s) (`27` JS bundle(s), `913.5 KB` total)**, build time **`1.19s`–`5.93s`**, same-origin check enforced, **`0` secrets embedded**, **`0` chunk warnings**.

---

## 3. Unnecessary API Call & Re-Render Fixes

Deep inspection of all React contexts, layout components, and page `useEffect` hooks uncovered and fixed 7 concrete runtime efficiency issues (without altering business features):

1. **Toast State Re-Render & API Refetch Cascade ([`NotificationContext.tsx`](frontend/src/context/NotificationContext.tsx)):**
   - **Before:** `showNotification`, `showSuccess`, `showError`, `showInfo` and Provider `value={{ ... }}` were recreated inline on every `open`/`message`/`severity` state toggle. Any page with `useCallback(..., [showSuccess, showError])` (`Dashboard`, `ApplyLeave`, `ManagerDashboard`, `LeaveApprovals`, `OrgHierarchy`) suffered identity churn whenever a toast opened AND again 4.5s later when `Snackbar` auto-dismissed—re-triggering `useEffect` backend API fetches automatically on toast transitions and re-rendering app subscribers.
   - **Fix:** Memoized all four helpers with `useCallback(..., [])`, `handleClose` with `useCallback(..., [])`, and Provider `value` with `useMemo(...)`.
2. **Auth Context Value Identity Churn ([`AuthContext.tsx`](frontend/src/context/AuthContext.tsx)):**
   - **Before:** `login`, `logout`, `refreshProfile` and `AuthContext.Provider` `value` were reconstructed every render, plus `login()` redundantly called `setUser`/`setHasAccessToken` after `setAuthSession()` had already notified subscribers.
   - **Fix:** Wrapped `login`, `logout`, `refreshProfile` in `useCallback` and the Provider value in `useMemo`, guarding `setUser((prev) => prev ?? userData)` cleanly.
3. **Navigation Shell Prop & Drawer Stability ([`MainLayout.tsx`](frontend/src/components/layout/MainLayout.tsx), [`Header.tsx`](frontend/src/components/layout/Header.tsx), [`Sidebar.tsx`](frontend/src/components/layout/Sidebar.tsx)):**
   - Wrapped `Header` and `Sidebar` with `React.memo`, stabilized sidebar drawer toggle/close handlers via `useCallback`, and memoized role-filtered navigation arrays (`navItems`, `managementItems`, `adminItems`) via `useMemo`.
4. **`ApplyLeave` Redundant `/api/leave-types` Refetch & Overlap Debounce ([`ApplyLeave.tsx`](frontend/src/pages/ApplyLeave.tsx)):**
   - **Before:** Changing `startDate` into another year (`2026 -> 2027`) re-executed `Promise.all([GET /api/leave-types?active=true, GET /api/leave-balances/me?year=...])`, unnecessarily reloading active leave policies on date changes and without caching previously fetched balance years.
   - **Fix:** Loaded `/api/leave-types?active=true` once on mount (`leaveTypesLoadedRef`) and cached per-year balances in `balancesByYearCacheRef`, reserving full reload for explicit Retry clicks; added `150ms` debounce and stale `cancelled` cleanup on `/api/leave-requests/check-overlap`.
5. **`LeaveApprovals` Tab-Switch API Storm ([`LeaveApprovals.tsx`](frontend/src/pages/LeaveApprovals.tsx)):**
   - **Before:** `activeTab` was a direct dependency of `fetchTeamRequests`. For Managers (`!useOrganizationQueue`), clicking tabs re-fetched the unfiltered `/api/managers/me/leave-requests` endpoint repeatedly. For HR/Admin (`useOrganizationQueue`), every tab switch re-fired `3`–`4` parallel `/api/leave-requests` queries (`PENDING`, `PARTIALLY_APPROVED`, unfiltered `size=100`, plus status filter).
   - **Fix:** Cached queue state per scope (`ORG:<year>` / `MANAGER`), eliminating all redundant tab-switch API calls for Managers and between `Pending Review` / `Partially Approved` / `All Requests` for HR/Admin, while lazily fetching unvisited history statuses (`APPROVED` / `REJECTED` / `CANCELLED`) at most once per year unless explicitly refreshed or mutated.
6. **`EmployeeManagement` Duplicate Full-Directory Fetch ([`EmployeeManagement.tsx`](frontend/src/pages/EmployeeManagement.tsx)):**
   - Reused the already-fetched complete employee pool (`candidateManagersRef`) when switching `Status` filters (`ACTIVE` / `INACTIVE`) instead of repeating `fetchAllEmployeesDirectory()` (`size=200`), plus sequence cancellation (`directorySeqRef`) for rapid search/filter inputs.
7. **`MyLeaves` Stale-Response Guard ([`MyLeaves.tsx`](frontend/src/pages/MyLeaves.tsx)):**
   - Replaced closure `loading` `eslint-disable` pattern with `hasLoadedRef` + monotonic `fetchSeqRef` so overlapping page/filter responses never overwrite newer queries out of order.

---

## 4. Measured Real-Browser Page Load & Interaction Telemetry

Executed live via [`frontend/e2e/performance-audit.spec.ts`](frontend/e2e/performance-audit.spec.ts) (`npm --prefix frontend run test:e2e`) against production `frontend/dist/` (`http://127.0.0.1:4173`) backed by Spring Boot (`http://127.0.0.1:8089`):

### 4.1 Cold Route Load & Navigation Timing (`/login`)
- **DOMContentLoaded:** **`274 ms`**
- **Load Event End (`loadEventEnd`):** **`276 ms`**
- **First Contentful Paint (FCP):** **`400 ms`**
- **Initial Ready Time (Heading Visible):** **`1,323 ms`**
- **Initial Scripts Loaded (`7` files):** `index-pgsYiIwE.js`, `vendor-react-DwULWFe4.js`, `vendor-mui-CgcWUDV0.js`, `vendor-icons-D0mL_KXC.js`, `vendor-http--2_MGzuq.js`, `Login-h-vFVi4X.js`, `organizationUtils-XOrswg6g.js`
- **Cold `/login` JS Transfer / Decoded Size:** **`197.47 KB` transferred / `611.66 KB` decoded**
- **Deferred Lazy Modules Confirmed Unloaded on `/login`:** `AdminDashboard`, `ManagerDashboard`, `LeaveBalanceManagement`, `RolesPermissions`, `HierarchyTreeView`

### 4.2 Interactive Navigation, Chunk Fetch & API Efficiency Latencies
- **Dashboard Refresh + Toast Cycle (`refreshToastMs`):** **`360 ms`** — strictly **`2` API calls** (`1`x `/api/leave-balances/me` + `1`x `/api/leave-requests/me`), **`0` toast cascade refetches**.
- **Dashboard → Apply Leave (`applyNavMs`):** **`265 ms`** — switching target year to `2027` dispatched **`1`** `/api/leave-balances/me` call and **`0` redundant `/api/leave-types` requests**.
- **Apply Leave → My Leave History (`myLeavesNavMs`):** **`378 ms`**.
- **Admin → Leave Approvals (`approvalsNavMs`):** **`200 ms`** — switching across `Partially Approved`, `All Requests`, and `Pending Review` tabs triggered **`0` additional backend API calls**.
- **Leave Approvals → Admin Dashboard (`adminNavMs`):** **`526 ms`**.

*(Note: During initial E2E runs under `React.lazy`, navigating from `ManagerDashboard`—which mounts two leave summary `<table>` elements—to lazy `LeaveApprovals` exposed a cross-route table assertion race in Playwright while the async chunk resolved; [`leave-workflows.spec.ts`](frontend/e2e/leave-workflows.spec.ts) and [`responsive-a11y.spec.ts`](frontend/e2e/responsive-a11y.spec.ts) were updated to synchronize on the target page heading `h1` before querying table rows, matching Playwright best practices.)*

---

## 5. Automated & E2E Test Verification Summary

| Check Command | Scope & Outcome |
|---|---|
| `npm --prefix frontend run typecheck && npm --prefix frontend run e2e:typecheck` | **PASSED** (`0` TypeScript errors across app, Vitest, and Playwright E2E) |
| `npm --prefix frontend test` | **PASSED — `9` files, `76` tests (`29.22s`)**, including `4` new regression tests in [`FrontendPerformanceOptimizations.test.tsx`](frontend/src/test/FrontendPerformanceOptimizations.test.tsx) |
| `VITE_API_BASE_URL=/ npm --prefix frontend run build && EXPECT_SAME_ORIGIN_API=true npm --prefix frontend run verify:build` | **PASSED — `28` artifacts (`27` JS chunks, `913.5 KB` total, `0` chunk/circular warnings, `0` secrets)** |
| `JAVA_HOME=... SKIP_E2E_BUILD=true npm --prefix frontend run test:e2e` | **PASSED — `5/5` Playwright Chromium E2E specs (`59.3s`)**, `12` viewports `0` horizontal overflow, `0` WCAG violations, clean console/5xx/CSP |

---

## 6. Modified & Added Files (Uncommitted — `do not commit`)

- [`frontend/vite.config.ts`](frontend/vite.config.ts) — Cycle-free `vendor-react`, `vendor-mui`, `vendor-http`, `vendor-icons` `manualChunks` configuration.
- [`frontend/src/routes/AppRoutes.tsx`](frontend/src/routes/AppRoutes.tsx) — `React.lazy` route splitting across all 16 pages with `<Suspense>` fallback.
- [`frontend/src/routes/ProtectedRoute.tsx`](frontend/src/routes/ProtectedRoute.tsx) — Lazy-loaded `Unauthorized` page with `<Suspense>`.
- [`frontend/src/components/layout/MainLayout.tsx`](frontend/src/components/layout/MainLayout.tsx) — Nested `<Suspense>` around `<Outlet />` + `useCallback` drawer toggles.
- [`frontend/src/components/layout/Header.tsx`](frontend/src/components/layout/Header.tsx) & [`frontend/src/components/layout/Sidebar.tsx`](frontend/src/components/layout/Sidebar.tsx) — `React.memo`, `useMemo` nav definitions, `useCallback` handlers.
- [`frontend/src/context/NotificationContext.tsx`](frontend/src/context/NotificationContext.tsx) & [`frontend/src/context/AuthContext.tsx`](frontend/src/context/AuthContext.tsx) — Memoized callbacks/values preventing toast-triggered re-render and API refetch cascades.
- [`frontend/src/pages/ApplyLeave.tsx`](frontend/src/pages/ApplyLeave.tsx), [`frontend/src/pages/LeaveApprovals.tsx`](frontend/src/pages/LeaveApprovals.tsx), [`frontend/src/pages/MyLeaves.tsx`](frontend/src/pages/MyLeaves.tsx), [`frontend/src/pages/EmployeeManagement.tsx`](frontend/src/pages/EmployeeManagement.tsx) — Deduplicated API queries, added caching/debouncing/sequence guards.
- [`frontend/src/test/ProtectedRoute.test.tsx`](frontend/src/test/ProtectedRoute.test.tsx) & [`frontend/src/test/FrontendPerformanceOptimizations.test.tsx`](frontend/src/test/FrontendPerformanceOptimizations.test.tsx) — Updated async lazy assertion & added 4 regression tests for render/API optimizations.
- [`frontend/e2e/performance-audit.spec.ts`](frontend/e2e/performance-audit.spec.ts), [`frontend/e2e/leave-workflows.spec.ts`](frontend/e2e/leave-workflows.spec.ts), [`frontend/e2e/responsive-a11y.spec.ts`](frontend/e2e/responsive-a11y.spec.ts), `frontend/e2e/screenshots/*.png` — Live Chromium load/latency/chunk audit + updated E2E route-heading waits and refreshed viewport screenshots.
- [`KNOWN_ISSUES_AND_RISK_REGISTER.md`](KNOWN_ISSUES_AND_RISK_REGISTER.md) — Closed `KI-009` with measured Day 6 bundle & runtime evidence.
- [`PHASE_14_DAY_6_FRONTEND_PERFORMANCE_REPORT.md`](PHASE_14_DAY_6_FRONTEND_PERFORMANCE_REPORT.md) — This Day 6 performance engineering dossier.
