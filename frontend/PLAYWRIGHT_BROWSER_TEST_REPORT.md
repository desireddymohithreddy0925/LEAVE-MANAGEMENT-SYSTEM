# Phase 14 Day 2 — Playwright Real Browser E2E Validation Report

**Date:** December 16, 2026  
**Scope:** Real Chromium (`v160.0.8195.19` via `@playwright/test` `^1.66.0`) end-to-end validation against compiled production bundle (`frontend/dist/` served via Vite preview on `http://127.0.0.1:4173`) backed by live Spring Boot `test` profile HTTP APIs (`http://127.0.0.1:8089`) — zero mocked frontend API handlers or MockMvc shortcuts.  
**Remote CI Baseline:** [`CI/CD Pipeline` Run `49590346378`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/49590346378) (`cf6f42e250bdc41d8a18859b28003ccfde1b58dd`, `6/6` jobs passed prior to uncommitted Day 2 changes).  
**Constraint:** Changes kept uncommitted in working tree (`do not commit`).

---

## 1. Test Architecture & Anti-Secret Guardrails

| Artifact | Responsibility | Link |
|---|---|---|
| Playwright Config | Single-worker Chromium (`1440x900`), `PLAYWRIGHT_BASE_URL` override for local/Docker Nginx, list + HTML + JSON reporters (`test-results/playwright-results.json`), failure traces | [`playwright.config.ts`](./playwright.config.ts) |
| Full-Stack Production Runner | Enforces `tsc --noEmit`, `tsc -p tsconfig.e2e.json --noEmit`, `VITE_API_BASE_URL=/ npm run build`, `EXPECT_SAME_ORIGIN_API=true npm run verify:build`, ephemeral `crypto.randomBytes` Spring Boot startup (`:8089`), Vite preview on `frontend/dist/` (`:4173`), Playwright run, and process cleanup | [`run-playwright-e2e.mjs`](./scripts/run-playwright-e2e.mjs) |
| E2E Fixtures & Provisioning | Creates isolated department, active leave type, BCrypt-registered `EMPLOYEE` & `MANAGER`, manager hierarchy assignment, and 2026/2027 leave balance allocations via live Spring Boot endpoints; collects browser `pageerror`, `console.error`, and HTTP `5xx` responses | [`e2eSupport.ts`](./e2e/helpers/e2eSupport.ts) |
| Auth & Navigation Spec | Deep-link redirect restoration, 401 invalid credentials alert, in-memory-only access token check (`localStorage` empty), hard browser reload single-use `POST /api/auth/refresh` rotation + 401 replay rejection, Employee & Admin sidebar/route traversal, `403` Unauthorized UI guard, and logout session revocation | [`auth-and-navigation.spec.ts`](./e2e/auth-and-navigation.spec.ts) |
| Leave Workflow Spec | Employee Apply Leave validation (`Please provide a reason`), 2027 quota & working-day calculation (`3 Days`), detail modal inspection, pending leave cancellation (`CANCELLED`), backend live overlap conflict detection, and Manager decision queue approval (projected `20 -> 17` remaining days) + mandatory-reason rejection (`Rejection reason is mandatory.`) | [`leave-workflows.spec.ts`](./e2e/leave-workflows.spec.ts) |
| Responsive & Accessibility Spec | Validates `1440x900` Desktop, `768x1024` Tablet, and `375x812` Mobile viewports, mobile temporary drawer open/close/navigate interactions, keyboard `Tab` -> Skip Link (`:focus-visible`) -> `#main-content` & header account menu (`Enter`/`Escape`), zero horizontal overflow (`scrollWidth <= innerWidth`), `@axe-core/playwright` WCAG 2.0/2.1 A/AA scans, and captures 12 full-state screenshots | [`responsive-a11y.spec.ts`](./e2e/responsive-a11y.spec.ts) |

---

## 2. Production Build & Execution Results

Executed cleanly after all source/code edits (`npm --prefix frontend run test:e2e`):

- **TypeScript & E2E Typecheck:** `tsc --noEmit` & `tsc -p tsconfig.e2e.json --noEmit` exited `0`.
- **Production Bundle & Secret Scan:** `vite build` transformed `1157` modules in `1.73s` (`dist/index.html` `0.98 kB`, `index-o2if8BED.js` `331.36 kB`, `vendor-DqphxV5y.js` `587.65 kB`); `verify-production-build.mjs` reported:  
  `[verify:build] PASS: Verified 3 artifact file(s) (2 JS bundle(s), 898.6 KB total). Same-origin check=enforced. Zero secrets embedded.`
- **Playwright Summary (`test-results/playwright-results.json`):** **`4 passed (21.78s)`**, `0 failed`, `0 skipped`, `0 flaky`:
  1. `auth-and-navigation.spec.ts`: Unauthenticated guard, 401 alert, deep link, in-memory token isolation, hard-reload refresh rotation & replay 401, Employee navigation, `/admin` 403 block, and logout cleanup (`3.2s`)
  2. `auth-and-navigation.spec.ts`: `ADMIN` user employee, manager, HR, and admin governance route traversal (`1.4s`)
  3. `leave-workflows.spec.ts`: Employee validation/apply/inspect/cancel/overlap + Manager approval (`20 -> 17` days balance projection) & mandatory rejection validation (`7.9s`)
  4. `responsive-a11y.spec.ts`: Desktop (`1440px`), Tablet (`768px`), Mobile (`375px`), drawer toggle, keyboard `Tab`/`:focus-visible`/`Enter`/`Escape`, Axe WCAG scans, and 12 screenshots (`8.6s`)

---

## 3. Real Production Bugs Found & Fixed During Browser Testing

1. **Login Double-Navigation Race (`AuthContext.tsx` & `Login.tsx`):** Logging in directly via `/login` while `<Login />`'s `useEffect` and `handleSubmit()` navigated concurrently left `/` unrendered when `navigate(from)` fired before `/api/employees/me` settled. Updated `AuthContext.login()` to await `/api/employees/me` hydration before committing authenticated state and guarded `Login.tsx`'s effect with `isSubmittingRef.current`.
2. **WCAG 2.1 AA Contrast Deficits (`PageHeader.tsx`, `Login.tsx`, `Sidebar.tsx`, `Dashboard.tsx`, `ApplyLeave.tsx`, `MyLeaves.tsx`):** Axe real-browser contrast checks flagged light-surface text using `#B8976C` (`2.53:1`) and `#9CA3AF` (`2.73:1`). Updated those foreground hues on light surfaces (`#FFFFFF` / `#FAF9F6`) to `#785B33` (`>= 5.97:1`) and `#5A616D` (`>= 5.93:1`).
3. **Header Account Button WCAG 2.5.3 Label Mismatch (`Header.tsx`):** Replaced mismatched `aria-label` on `#account-menu-button` with an accessible visually-hidden `<span>Account menu for {displayName} </span>` preceding the avatar and visible user identity text.
4. **Sidebar List Structure & Closed Drawer Focus Leak (`Sidebar.tsx`):** Split sidebar sections into discrete labeled `<List>` elements with `<Divider />` placed outside `<ul>` (fixing Axe `only-listitems` `[role=separator]` violation seen on Manager/HR/Admin roles), wrapped nav buttons cleanly in `<ListItem>`, and removed `ModalProps={{ keepMounted: true }}` on `#mobile-navigation-drawer` to eliminate `aria-hidden-focus` after drawer dismissal.
5. **Select Floating Label Overlap (`ApplyLeave.tsx`):** Added `InputLabelProps={{ shrink: true }}` and `InputProps={{ notched: true }}` on the `Leave Type Category` `<TextField select>` so async-populated leave type names never collide with the un-shrunk label.

---

## 4. Measured Viewport Overflow, WCAG Accessibility & Screenshots

| # | Route & State | Viewport | `scrollWidth` / `bodyScrollWidth` | Axe Violations (`wcag2a/aa/21a/21aa`) | Screenshot Artifact |
|:---:|---|---|---|:---:|---|
| 1 | Login (Desktop) | `1440 x 900` | `1440px` / `1440px` | **`0`** (`none`) | [`01-login-desktop-1440.png`](./e2e/screenshots/01-login-desktop-1440.png) |
| 2 | Employee Dashboard (Desktop) | `1440 x 900` | `1440px` / `1440px` | **`0`** (`none`) | [`02-employee-dashboard-desktop-1440.png`](./e2e/screenshots/02-employee-dashboard-desktop-1440.png) |
| 3 | Apply Leave (Desktop) | `1440 x 900` | `1440px` / `1440px` | **`0`** (`none`) | [`03-apply-leave-desktop-1440.png`](./e2e/screenshots/03-apply-leave-desktop-1440.png) |
| 4 | My Leaves (Desktop) | `1440 x 900` | `1440px` / `1440px` | **`0`** (`none`) | [`04-my-leaves-desktop-1440.png`](./e2e/screenshots/04-my-leaves-desktop-1440.png) |
| 5 | Employee Dashboard (Tablet) | `768 x 1024` | `768px` / `768px` | **`0`** (`none`) | [`05-employee-dashboard-tablet-768.png`](./e2e/screenshots/05-employee-dashboard-tablet-768.png) |
| 6 | My Leaves (Tablet) | `768 x 1024` | `768px` / `768px` | — | [`06-my-leaves-tablet-768.png`](./e2e/screenshots/06-my-leaves-tablet-768.png) |
| 7 | Employee Dashboard (Mobile) | `375 x 812` | `375px` / `375px` | — | [`07-employee-dashboard-mobile-375.png`](./e2e/screenshots/07-employee-dashboard-mobile-375.png) |
| 8 | Mobile Navigation Drawer Open | `375 x 812` | `375px` / `375px` | — | [`08-mobile-drawer-open-375.png`](./e2e/screenshots/08-mobile-drawer-open-375.png) |
| 9 | My Leaves (Mobile) | `375 x 812` | `375px` / `375px` | **`0`** (`none`) | [`09-my-leaves-mobile-375.png`](./e2e/screenshots/09-my-leaves-mobile-375.png) |
| 10 | Apply Leave (Mobile) | `375 x 812` | `375px` / `375px` | — | [`10-apply-leave-mobile-375.png`](./e2e/screenshots/10-apply-leave-mobile-375.png) |
| 11 | Login (Mobile) | `375 x 812` | `375px` / `375px` | — | [`11-login-mobile-375.png`](./e2e/screenshots/11-login-mobile-375.png) |
| 12 | Manager Approvals (Desktop) | `1440 x 900` | `1440px` / `1440px` | **`0`** (`none`) | [`12-manager-approvals-desktop-1440.png`](./e2e/screenshots/12-manager-approvals-desktop-1440.png) |

---

## 5. CI/CD Pipeline Wiring ([`ci.yml`](../.github/workflows/ci.yml))

Added Playwright E2E gates to [`.github/workflows/ci.yml`](../.github/workflows/ci.yml) *(uncommitted locally per `do not commit`; validated with YAML parser and ready for CI run upon push)*:
- **`frontend-tests`**: Executes `npm run e2e:typecheck` alongside `npm run typecheck`, `npm test`, `npm run build`, and `npm run verify:build`.
- **`docker-compose-e2e`**: Installs Playwright Chromium (`npx --prefix frontend playwright install --with-deps chromium`), runs `npm --prefix frontend run test:e2e:ci` directly against the live Docker Compose PostgreSQL + Spring Boot + Nginx proxy stack (`PLAYWRIGHT_BASE_URL=http://localhost:3000`), and uploads `frontend/playwright-report/`, `frontend/e2e/screenshots/`, and `frontend/test-results/` as workflow artifacts (`if: always()`).
