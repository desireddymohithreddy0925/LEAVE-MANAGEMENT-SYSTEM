import { expect, test } from '@playwright/test';
import {
  attachBrowserErrorCollectors,
  getAdminCredentials,
  loginThroughUi,
  logoutThroughUi,
  provisionE2eWorld,
} from './helpers/e2eSupport';

test.describe('Authentication, Token Lifecycle, Refresh & Role Navigation (Real Backend)', () => {
  test('unauthenticated guard preserves deep link, rejects invalid credentials, handles login, refresh rotation on reload, and logout cleanup', async ({
    page,
    request,
  }) => {
    const world = await provisionE2eWorld(request);
    const errors = attachBrowserErrorCollectors(page);

    // 1. Guarded route redirects unauthenticated visitor to /login & delivers hardened CSP/security headers
    const initialDocRes = await page.goto('/apply-leave?source=playwright');
    expect(initialDocRes).not.toBeNull();
    const docHeaders = initialDocRes!.headers();
    expect(docHeaders['content-security-policy']).toContain("script-src 'self'");
    expect(docHeaders['content-security-policy']).toContain("object-src 'none'");
    expect(docHeaders['x-content-type-options']).toBe('nosniff');
    expect(docHeaders['x-frame-options']).toBe('DENY');

    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('heading', { name: 'Leave Management System' })).toBeVisible();

    // 2. Invalid credentials produce explicit backend 401 alert without reload loop
    await page.locator('#email').fill(world.employee.email);
    await page.locator('#password').fill('WrongPassword!999');
    await page.getByRole('button', { name: /Sign In/i }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);

    // 3. Valid login restores original deep link destination & stores refresh token ONLY in HttpOnly cookie
    await page.locator('#password').fill(world.employee.password);
    await page.getByRole('button', { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/apply-leave\?source=playwright/);
    await expect(page.getByRole('heading', { name: 'Apply for Leave' })).toBeVisible();

    // Verify neither accessToken nor refreshToken is readable from JS Web Storage or document.cookie
    const storageSnapshot = await page.evaluate(() => ({
      localKeys: Object.keys(window.localStorage),
      refreshTokenInSessionStorage: window.sessionStorage.getItem('lms_session_refresh_token'),
      sessionUser: window.sessionStorage.getItem('lms_session_user_data'),
      documentCookie: document.cookie,
      sessionTokenLeaks: Object.entries(window.sessionStorage).filter(
        ([k, v]) => k.toLowerCase().includes('access') || k.toLowerCase().includes('refresh') || v.includes('eyJ')
      ),
    }));
    expect(storageSnapshot.localKeys).toEqual([]);
    expect(storageSnapshot.refreshTokenInSessionStorage).toBeNull();
    expect(storageSnapshot.documentCookie).not.toContain('lms_refresh_token');
    expect(storageSnapshot.sessionUser).toContain(world.employee.email);
    expect(storageSnapshot.sessionTokenLeaks).toEqual([]);

    // Playwright browser cookie jar MUST contain HttpOnly; SameSite=Strict refresh cookie scoped to /api/auth
    const cookiesAfterLogin = await page.context().cookies();
    const initialRefreshCookie = cookiesAfterLogin.find((c) => c.name === 'lms_refresh_token');
    expect(initialRefreshCookie).toBeDefined();
    expect(initialRefreshCookie!.httpOnly).toBe(true);
    expect(initialRefreshCookie!.sameSite).toBe('Strict');
    expect(initialRefreshCookie!.path).toBe('/api/auth');

    // 4. Hard browser reload rotates HttpOnly refresh cookie via live POST /api/auth/refresh & keeps session authenticated
    const refreshResponsePromise = page.waitForResponse(
      (res) => res.url().includes('/api/auth/refresh') && res.request().method() === 'POST'
    );
    await page.reload();
    const refreshRes = await refreshResponsePromise;
    expect(refreshRes.status()).toBe(200);
    await expect(page.getByRole('heading', { name: 'Apply for Leave' })).toBeVisible();

    const cookiesAfterReload = await page.context().cookies();
    const rotatedRefreshCookie = cookiesAfterReload.find((c) => c.name === 'lms_refresh_token');
    expect(rotatedRefreshCookie).toBeDefined();
    expect(rotatedRefreshCookie!.value).not.toBe(initialRefreshCookie!.value);

    // Consumed single-use refresh cookie must be rejected 401 if replayed
    const replayRes = await request.post('/api/auth/refresh', {
      headers: {
        'X-Auth-Transport': 'cookie',
        Cookie: `lms_refresh_token=${initialRefreshCookie!.value}`,
      },
      data: {},
    });
    expect(replayRes.status()).toBe(401);

    // 5. Role-based sidebar navigation across Employee self-service routes
    const nav = page.locator('nav[aria-label="Primary navigation"]');
    await nav.getByRole('button', { name: 'Overview' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole('heading', { name: new RegExp(`Welcome back, ${world.employee.firstName}`) })).toBeVisible();

    await nav.getByRole('button', { name: 'My Leave History' }).click();
    await expect(page).toHaveURL(/\/my-leaves$/);
    await expect(page.getByRole('heading', { name: 'My Leave Requests' })).toBeVisible();

    await nav.getByRole('button', { name: 'My Profile' }).click();
    await expect(page).toHaveURL(/\/profile$/);
    await expect(page.getByRole('heading', { name: /Profile/i })).toBeVisible();

    await nav.getByRole('button', { name: 'Org Hierarchy' }).click();
    await expect(page).toHaveURL(/\/hierarchy$/);
    await expect(page.getByRole('heading', { name: /Hierarchy/i })).toBeVisible();

    // 6. Unauthorized role route protection (EMPLOYEE -> /admin renders Unauthorized 403 UI)
    await page.goto('/admin');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText(/403|Access Restricted|Unauthorized|do not have permission/i).first()).toBeVisible();

    await errors.assertClean();

    // 7. Logout revokes refresh session on backend, clears HttpOnly cookie, and purges Web Storage cleanly
    await page.goto('/dashboard');
    await expect(page.locator('#main-content')).toBeVisible();
    const logoutReqPromise = page.waitForResponse(
      (res) => res.url().includes('/api/auth/logout') && res.request().method() === 'POST'
    );
    await logoutThroughUi(page);
    const logoutRes = await logoutReqPromise;
    expect(logoutRes.status()).toBe(200);

    const postLogoutStorage = await page.evaluate(() => ({
      refreshToken: window.sessionStorage.getItem('lms_session_refresh_token'),
      sessionUser: window.sessionStorage.getItem('lms_session_user_data'),
    }));
    expect(postLogoutStorage.refreshToken).toBeNull();
    expect(postLogoutStorage.sessionUser).toBeNull();

    const cookiesAfterLogout = await page.context().cookies();
    expect(cookiesAfterLogout.find((c) => c.name === 'lms_refresh_token')).toBeUndefined();

    // Post-logout refresh replay fails 401 and guarded reload redirects to /login
    const revokedRefreshRes = await request.post('/api/auth/refresh', {
      headers: {
        'X-Auth-Transport': 'cookie',
        Cookie: `lms_refresh_token=${rotatedRefreshCookie!.value}`,
      },
      data: {},
    });
    expect(revokedRefreshRes.status()).toBe(401);

    await page.goto('/dashboard');
    await expect(page).toHaveURL(/\/login/);
  });

  test('ADMIN user navigates employee, manager, HR, and admin governance routes cleanly', async ({ page }) => {
    const admin = getAdminCredentials();
    const errors = attachBrowserErrorCollectors(page);

    await loginThroughUi(page, admin.email, admin.password);
    await expect(page).toHaveURL(/\/dashboard$/);

    const nav = page.locator('nav[aria-label="Primary navigation"]');
    for (const label of [
      'Manager Dashboard',
      'Leave Approvals',
      'Employees',
      'Departments',
      'Admin Dashboard',
      'Leave Types',
      'Leave Balances',
      'Roles & Permissions',
    ]) {
      await expect(nav.getByRole('button', { name: label })).toBeVisible();
    }

    await nav.getByRole('button', { name: 'Leave Approvals' }).click();
    await expect(page).toHaveURL(/\/manager\/approvals$/);
    await expect(page.locator('#main-content')).toBeVisible();

    await nav.getByRole('button', { name: 'Admin Dashboard' }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.locator('#main-content')).toBeVisible();

    await logoutThroughUi(page);
    await errors.assertClean();
  });
});
