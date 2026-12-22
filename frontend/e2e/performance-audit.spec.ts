import { expect, test } from '@playwright/test';
import {
  attachBrowserErrorCollectors,
  getAdminCredentials,
  getFutureWeekdayRange,
  loginThroughUi,
  logoutThroughUi,
  provisionE2eWorld,
} from './helpers/e2eSupport';

interface RouteTimingSummary {
  route: string;
  domContentLoadedMs: number;
  loadEventEndMs: number;
  firstContentfulPaintMs: number | null;
  loadedScriptCount: number;
  loadedScriptNames: string[];
  totalScriptTransferKb: number;
  totalScriptDecodedKb: number;
}

const collectNavigationAndResourceMetrics = async (
  page: import('@playwright/test').Page,
  route: string
): Promise<RouteTimingSummary> => {
  return page.evaluate((currentRoute) => {
    const navEntries = performance.getEntriesByType('navigation') as PerformanceNavigationTiming[];
    const nav = navEntries[0];
    const paintEntries = performance.getEntriesByType('paint');
    const fcp = paintEntries.find((entry) => entry.name === 'first-contentful-paint');
    const scriptResources = (
      performance.getEntriesByType('resource') as PerformanceResourceTiming[]
    ).filter((r) => r.initiatorType === 'script' || /\.js(\?|$)/.test(r.name));

    const totalTransfer = scriptResources.reduce((sum, r) => sum + (r.transferSize || 0), 0);
    const totalDecoded = scriptResources.reduce((sum, r) => sum + (r.decodedBodySize || 0), 0);

    return {
      route: currentRoute,
      domContentLoadedMs: nav ? Math.round(nav.domContentLoadedEventEnd) : 0,
      loadEventEndMs: nav ? Math.round(nav.loadEventEnd) : 0,
      firstContentfulPaintMs: fcp ? Math.round(fcp.startTime) : null,
      loadedScriptCount: scriptResources.length,
      loadedScriptNames: scriptResources.map((r) => r.name.split('/').pop() || r.name),
      totalScriptTransferKb: Number((totalTransfer / 1024).toFixed(2)),
      totalScriptDecodedKb: Number((totalDecoded / 1024).toFixed(2)),
    };
  }, route);
};

test.describe('Phase 14 Day 6 Frontend Performance & Lazy-Chunk Audit (Real Production UI)', () => {
  test('verifies route-level code splitting, fast page load/FCP, interactive route latencies, and zero redundant API refetches', async ({
    page,
    request,
  }) => {
    const world = await provisionE2eWorld(request);
    const errors = attachBrowserErrorCollectors(page);

    // 1. Cold /login load: must fetch only core shell + Login chunk (no Admin/Manager/Hierarchy/Balance bundles)
    const loginNavStart = Date.now();
    await page.goto('/login', { waitUntil: 'networkidle' });
    await expect(page.getByRole('heading', { name: 'Leave Management System' })).toBeVisible();
    const loginReadyMs = Date.now() - loginNavStart;

    const loginMetrics = await collectNavigationAndResourceMetrics(page, '/login');
    console.log('[perf] cold /login metrics:', JSON.stringify({ ...loginMetrics, loginReadyMs }));

    const joinedLoginScripts = loginMetrics.loadedScriptNames.join(' | ');
    expect(joinedLoginScripts).toContain('Login-');
    expect(joinedLoginScripts).toContain('vendor-react-');
    expect(joinedLoginScripts).toContain('vendor-mui-');
    expect(joinedLoginScripts).not.toContain('AdminDashboard-');
    expect(joinedLoginScripts).not.toContain('ManagerDashboard-');
    expect(joinedLoginScripts).not.toContain('LeaveBalanceManagement-');
    expect(joinedLoginScripts).not.toContain('RolesPermissions-');
    expect(joinedLoginScripts).not.toContain('HierarchyTreeView-');

    expect(loginMetrics.domContentLoadedMs).toBeLessThan(10000);
    if (loginMetrics.firstContentfulPaintMs !== null) {
      expect(loginMetrics.firstContentfulPaintMs).toBeLessThan(10000);
    }

    // 2. Employee Login -> Dashboard (on-demand Dashboard chunk loaded + anti-cascade toast check)
    let dashboardApiHits = 0;
    const dashboardApiListener = (req: import('@playwright/test').Request) => {
      if (req.url().includes('/api/leave-balances/me') || req.url().includes('/api/leave-requests/me')) {
        dashboardApiHits += 1;
      }
    };
    page.on('request', dashboardApiListener);

    await loginThroughUi(page, world.employee.email, world.employee.password);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: new RegExp(`Welcome back, ${world.employee.firstName}`) })).toBeVisible();
    await page.waitForLoadState('networkidle');

    const loadedScriptsAfterDashboard = await page.evaluate(() =>
      (performance.getEntriesByType('resource') as PerformanceResourceTiming[])
        .filter((r) => /\.js(\?|$)/.test(r.name))
        .map((r) => r.name.split('/').pop() || r.name)
    );
    expect(loadedScriptsAfterDashboard.some((n) => n.startsWith('Dashboard-'))).toBe(true);
    expect(loadedScriptsAfterDashboard.some((n) => n.startsWith('AdminDashboard-'))).toBe(false);

    // Explicit dashboard refresh should show toast without triggering duplicate background reloads
    dashboardApiHits = 0;
    const refreshStart = Date.now();
    await page.getByRole('button', { name: /Refresh/i }).click();
    await expect(page.getByText('Dashboard refreshed with latest data')).toBeVisible();
    const refreshToastMs = Date.now() - refreshStart;
    await page.waitForTimeout(300);
    expect(dashboardApiHits).toBe(2); // 1x /leave-balances/me + 1x /leave-requests/me
    page.off('request', dashboardApiListener);

    // 3. ApplyLeave interactive performance: switching startDate into 2027 must NOT refetch /api/leave-types
    let applyLeaveTypeRequests = 0;
    let applyLeaveBalanceRequests = 0;
    const applyListener = (req: import('@playwright/test').Request) => {
      if (req.url().includes('/api/leave-types')) applyLeaveTypeRequests += 1;
      if (req.url().includes('/api/leave-balances/me')) applyLeaveBalanceRequests += 1;
    };
    page.on('request', applyListener);

    const applyNavStart = Date.now();
    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Apply for Leave' }).click();
    await expect(page.getByRole('heading', { name: 'Apply for Leave' })).toBeVisible();
    await expect(page.getByLabel(/Leave Type Category/i)).toBeEnabled();
    const applyNavMs = Date.now() - applyNavStart;

    expect(applyLeaveTypeRequests).toBe(1);
    expect(applyLeaveBalanceRequests).toBe(1);

    const week2027 = getFutureWeekdayRange(2, 2);
    await page.getByLabel(/Start Date/i).fill(week2027.startDate);
    await expect(page.getByText('Calendar Year 2027')).toBeVisible();
    await page.waitForTimeout(250);
    expect(applyLeaveTypeRequests).toBe(1);
    expect(applyLeaveBalanceRequests).toBe(2);
    page.off('request', applyListener);

    // Measure MyLeaves interaction
    const myLeavesStart = Date.now();
    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'My Leave History' }).click();
    await expect(page.getByRole('heading', { name: 'My Leave Requests' })).toBeVisible();
    const myLeavesNavMs = Date.now() - myLeavesStart;

    await logoutThroughUi(page);

    // 4. Admin / Global Approval queue tab switching: must NOT repeat full queue fetches per tab click
    const admin = getAdminCredentials();
    await loginThroughUi(page, admin.email, admin.password);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');

    const approvalApiUrls: string[] = [];
    const approvalListener = (req: import('@playwright/test').Request) => {
      if (req.url().includes('/api/leave-requests')) {
        approvalApiUrls.push(req.url());
      }
    };
    page.on('request', approvalListener);

    const approvalsNavStart = Date.now();
    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Leave Approvals' }).click();
    await expect(page).toHaveURL(/\/manager\/approvals$/);
    await expect(page.getByRole('heading', { name: 'Team Leave Approvals' })).toBeVisible();
    await expect(page.getByRole('tab', { name: /^Pending Review/i })).toBeVisible();
    await page.waitForLoadState('networkidle');
    const approvalsNavMs = Date.now() - approvalsNavStart;
    const callsOnOpen = approvalApiUrls.length;
    expect(callsOnOpen).toBe(3);

    await page.getByRole('tab', { name: /^Partially Approved/i }).click();
    await page.getByRole('tab', { name: /^All Requests/i }).click();
    await page.getByRole('tab', { name: /^Pending Review/i }).click();
    await page.waitForTimeout(200);
    expect(approvalApiUrls.length).toBe(callsOnOpen);

    page.off('request', approvalListener);

    const adminNavStart = Date.now();
    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Admin Dashboard' }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    const adminNavMs = Date.now() - adminNavStart;

    console.log(
      '[perf] interactive latencies (ms):',
      JSON.stringify({
        loginReadyMs,
        refreshToastMs,
        applyNavMs,
        myLeavesNavMs,
        approvalsNavMs,
        adminNavMs,
      })
    );

    await logoutThroughUi(page);
    await errors.assertClean();
  });
});
