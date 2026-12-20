import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';
import {
  attachBrowserErrorCollectors,
  captureScreenshotAndVerifyOverflow,
  getFutureWeekdayRange,
  loginThroughUi,
  logoutThroughUi,
  provisionE2eWorld,
} from './helpers/e2eSupport';

async function runAccessibilityAudit(page: import('@playwright/test').Page, routeLabel: string) {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
    .analyze();

  const seriousOrCritical = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious'
  );
  const allSummary = results.violations.map(
    (v) => `${v.impact}:${v.id}(${v.nodes.length})`
  );
  console.log(
    `[axe-a11y] ${routeLabel}: total=${results.violations.length} [${allSummary.join(', ') || 'none'}]`
  );
  expect(
    seriousOrCritical,
    `Critical/serious WCAG violations on ${routeLabel}: ${JSON.stringify(seriousOrCritical, null, 2)}`
  ).toEqual([]);
}

test.describe('Responsive Viewports, Screenshots, Overflow, Keyboard & Accessibility (Real Browser)', () => {
  test('validates Desktop (1440px), Tablet (768px), and Mobile (375px) viewports, keyboard navigation, WCAG accessibility, and screenshots', async ({
    page,
    request,
  }) => {
    const world = await provisionE2eWorld(request);
    const errors = attachBrowserErrorCollectors(page);

    // Seed one real leave request via Employee API so Dashboard & MyLeaves & ManagerApprovals show real populated rows
    const empLoginRes = await request.post('/api/auth/login', {
      data: { email: world.employee.email, password: world.employee.password },
    });
    expect(empLoginRes.ok()).toBeTruthy();
    const empAuth = (await empLoginRes.json()) as { accessToken: string };

    const week = getFutureWeekdayRange(7, 2);
    const seedLeaveRes = await request.post('/api/leave-requests', {
      headers: {
        Authorization: `Bearer ${empAuth.accessToken}`,
        'Idempotency-Key': `pw-seed-${world.tag}`,
      },
      data: {
        leaveTypeId: world.leaveTypeId,
        startDate: week.startDate,
        endDate: week.endDate,
        reason: `Playwright responsive audit record ${world.tag}`,
      },
    });
    expect(seedLeaveRes.status()).toBe(201);

    // =========================================================================
    // 1. Desktop Viewport (1440 x 900)
    // =========================================================================
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/login');
    await expect(page.getByRole('heading', { level: 1, name: 'Leave Management System' })).toBeVisible();
    await captureScreenshotAndVerifyOverflow(page, '01-login-desktop-1440');
    await runAccessibilityAudit(page, 'Login (Desktop 1440)');

    await loginThroughUi(page, world.employee.email, world.employee.password);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.locator('nav[aria-label="Primary navigation"]')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await captureScreenshotAndVerifyOverflow(page, '02-employee-dashboard-desktop-1440');
    await runAccessibilityAudit(page, 'Employee Dashboard (Desktop 1440)');

    // Keyboard navigation: from top of loaded document, Tab -> Skip Link (:focus-visible) -> #main-content, then Tab from Sidebar Sign Out -> #account-menu-button -> Enter -> Escape
    await page.reload();
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.keyboard.press('Tab');
    const skipLink = page.getByRole('link', { name: 'Skip to main content' });
    await expect(skipLink).toBeFocused();
    const skipOutline = await skipLink.evaluate((el) => getComputedStyle(el).outlineStyle);
    expect(skipOutline).not.toBe('none');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/#main-content$/);

    // Move focus to last Sidebar link and Tab forward into Header so Chromium activates :focus-visible on #account-menu-button
    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Sign Out' }).focus();
    const accountBtn = page.locator('#account-menu-button');
    let reachedAccountBtn = false;
    for (let i = 0; i < 6; i += 1) {
      await page.keyboard.press('Tab');
      if (await accountBtn.evaluate((el) => document.activeElement === el)) {
        reachedAccountBtn = true;
        break;
      }
    }
    expect(reachedAccountBtn).toBe(true);
    const accountOutline = await accountBtn.evaluate((el) => ({
      outlineStyle: getComputedStyle(el).outlineStyle,
      outlineWidth: getComputedStyle(el).outlineWidth,
      hasFocusVisible: el.matches(':focus-visible'),
    }));
    expect(accountOutline.hasFocusVisible).toBe(true);
    expect(accountOutline.outlineStyle).not.toBe('none');
    await page.keyboard.press('Enter');
    await expect(page.locator('#account-menu')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.locator('#account-menu')).toBeHidden();

    // Apply Leave (Desktop)
    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Apply for Leave' }).click();
    await expect(page).toHaveURL(/\/apply-leave$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Apply for Leave' })).toBeVisible();
    await expect(page.getByLabel(/Leave Type Category/i)).toBeEnabled();
    await captureScreenshotAndVerifyOverflow(page, '03-apply-leave-desktop-1440');
    await runAccessibilityAudit(page, 'Apply Leave (Desktop 1440)');

    // My Leaves (Desktop)
    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'My Leave History' }).click();
    await expect(page).toHaveURL(/\/my-leaves$/);
    await expect(page.getByRole('heading', { name: 'My Leave Requests' })).toBeVisible();
    await expect(page.locator('tbody tr', { hasText: world.tag })).toBeVisible();
    await captureScreenshotAndVerifyOverflow(page, '04-my-leaves-desktop-1440');
    await runAccessibilityAudit(page, 'My Leaves (Desktop 1440)');

    // =========================================================================
    // 2. Tablet Viewport (768 x 1024)
    // =========================================================================
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('/dashboard');
    await expect(page.locator('#main-content')).toBeVisible();
    const tabletHamburger = page.getByRole('button', { name: 'Open navigation menu' });
    await expect(tabletHamburger).toBeVisible();
    await captureScreenshotAndVerifyOverflow(page, '05-employee-dashboard-tablet-768');
    await runAccessibilityAudit(page, 'Employee Dashboard (Tablet 768)');

    await page.goto('/my-leaves');
    await expect(page.locator('tbody tr', { hasText: world.tag })).toBeVisible();
    await captureScreenshotAndVerifyOverflow(page, '06-my-leaves-tablet-768');

    // =========================================================================
    // 3. Mobile Viewport (375 x 812) + Mobile Drawer Interaction
    // =========================================================================
    await page.setViewportSize({ width: 375, height: 812 });
    await page.goto('/dashboard');
    await expect(page.locator('#main-content')).toBeVisible();
    await captureScreenshotAndVerifyOverflow(page, '07-employee-dashboard-mobile-375');

    const mobileHamburger = page.getByRole('button', { name: 'Open navigation menu' });
    await expect(mobileHamburger).toHaveAttribute('aria-expanded', 'false');
    await mobileHamburger.click();
    const mobileDrawer = page.locator('#mobile-navigation-drawer');
    await expect(mobileDrawer).toBeVisible();
    // MUI temporary Drawer sets aria-hidden="true" on #root while open, so assert DOM attribute directly
    await expect(page.locator('button[aria-controls="mobile-navigation-drawer"]')).toHaveAttribute(
      'aria-expanded',
      'true'
    );
    await expect(async () => {
      const box = await mobileDrawer.locator('.MuiDrawer-paper').boundingBox();
      expect(box).not.toBeNull();
      expect(Math.round(box!.x)).toBe(0);
    }).toPass();
    await captureScreenshotAndVerifyOverflow(page, '08-mobile-drawer-open-375', { fullPage: false });

    await mobileDrawer.getByRole('button', { name: 'My Leave History' }).click();
    await expect(page).toHaveURL(/\/my-leaves$/);
    await expect(mobileDrawer).toBeHidden();
    await expect(mobileDrawer).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Open navigation menu' })).toHaveAttribute(
      'aria-expanded',
      'false'
    );
    await expect(page.locator('tbody tr', { hasText: world.tag })).toBeVisible();
    await captureScreenshotAndVerifyOverflow(page, '09-my-leaves-mobile-375');
    await runAccessibilityAudit(page, 'My Leaves (Mobile 375)');

    await page.goto('/apply-leave');
    await expect(page.getByRole('heading', { level: 1, name: 'Apply for Leave' })).toBeVisible();
    await expect(page.getByLabel(/Leave Type Category/i)).toBeEnabled();
    await captureScreenshotAndVerifyOverflow(page, '10-apply-leave-mobile-375');

    // Log out from mobile and capture mobile login + manager approvals desktop screenshot
    await page.setViewportSize({ width: 375, height: 812 });
    await logoutThroughUi(page);
    await expect(page).toHaveURL(/\/login/);
    await captureScreenshotAndVerifyOverflow(page, '11-login-mobile-375');

    await page.setViewportSize({ width: 1440, height: 900 });
    await loginThroughUi(page, world.manager.email, world.manager.password);
    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Leave Approvals' }).click();
    await expect(page).toHaveURL(/\/manager\/approvals$/);
    await expect(page.getByRole('heading', { name: 'Team Leave Approvals' })).toBeVisible();
    await expect(page.locator('tbody tr', { hasText: world.tag })).toBeVisible();
    await captureScreenshotAndVerifyOverflow(page, '12-manager-approvals-desktop-1440');
    await runAccessibilityAudit(page, 'Manager Approvals (Desktop 1440)');

    await logoutThroughUi(page);
    await errors.assertClean();
  });
});
