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

    // 1. Guarded route redirects unauthenticated visitor to /login
    await page.goto('/apply-leave?source=playwright');
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByRole('heading', { name: 'Leave Management System' })).toBeVisible();

    // 2. Invalid credentials produce explicit backend 401 alert without reload loop
    await page.locator('#email').fill(world.employee.email);
    await page.locator('#password').fill('WrongPassword!999');
    await page.getByRole('button', { name: /Sign In/i }).click();
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page).toHaveURL(/\/login/);

    // 3. Valid login restores original deep link destination & stores tokens securely
    await page.locator('#password').fill(world.employee.password);
    await page.getByRole('button', { name: /Sign In/i }).click();
    await expect(page).toHaveURL(/\/apply-leave\?source=playwright/);
    await expect(page.getByRole('heading', { name: 'Apply for Leave' })).toBeVisible();

    // Verify access token is never stored in Web Storage; refresh token resides only in sessionStorage
    const storageSnapshot = await page.evaluate(() => ({
      localKeys: Object.keys(window.localStorage),
      refreshToken: window.sessionStorage.getItem('lms_session_refresh_token'),
      sessionUser: window.sessionStorage.getItem('lms_session_user_data'),
      sessionAccessLeaks: Object.entries(window.sessionStorage).filter(
        ([k, v]) => k.toLowerCase().includes('access') || (k === 'lms_session_user_data' && v.includes('eyJ'))
      ),
    }));
    expect(storageSnapshot.localKeys).toEqual([]);
    expect(storageSnapshot.refreshToken).toBeTruthy();
    expect(storageSnapshot.sessionUser).toContain(world.employee.email);
    expect(storageSnapshot.sessionAccessLeaks).toEqual([]);

    // 4. Hard browser reload rotates refresh token via live POST /api/auth/refresh & keeps session authenticated
    const initialRefreshToken = storageSnapshot.refreshToken as string;
    const refreshResponsePromise = page.waitForResponse(
      (res) => res.url().includes('/api/auth/refresh') && res.request().method() === 'POST'
    );
    await page.reload();
    const refreshRes = await refreshResponsePromise;
    expect(refreshRes.status()).toBe(200);
    await expect(page.getByRole('heading', { name: 'Apply for Leave' })).toBeVisible();

    const rotatedRefreshToken = await page.evaluate(() =>
      window.sessionStorage.getItem('lms_session_refresh_token')
    );
    expect(rotatedRefreshToken).toBeTruthy();
    expect(rotatedRefreshToken).not.toBe(initialRefreshToken);

    // Consumed single-use refresh token must be rejected if replayed
    const replayRes = await request.post('/api/auth/refresh', {
      data: { refreshToken: initialRefreshToken },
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

    errors.assertClean();

    // 7. Logout revokes refresh session on backend and clears Web Storage cleanly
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

    // Post-logout refresh replay fails 401 and guarded reload redirects to /login
    const revokedRefreshRes = await request.post('/api/auth/refresh', {
      data: { refreshToken: rotatedRefreshToken },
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
    errors.assertClean();
  });
});
