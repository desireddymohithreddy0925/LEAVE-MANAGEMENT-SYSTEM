import fs from 'node:fs';
import path from 'node:path';
import { APIRequestContext, expect, Page } from '@playwright/test';

export interface SeededUser {
  email: string;
  password: string;
  firstName: string;
  lastName: string;
  employeeId: number;
  userId: number;
}

export interface E2eWorld {
  tag: string;
  departmentId: number;
  departmentName: string;
  leaveTypeId: number;
  leaveTypeName: string;
  employee: SeededUser;
  manager: SeededUser;
}

export const SCREENSHOT_DIR = path.resolve(process.cwd(), 'e2e', 'screenshots');

export function getAdminCredentials(): { email: string; password: string } {
  return {
    email: process.env.E2E_ADMIN_EMAIL || 'admin@leavemanagement.com',
    password: process.env.E2E_ADMIN_PASSWORD || 'Admin@123',
  };
}

export function getFutureWeekdayRange(weekOffset: number, weekdayCount: number): {
  startDate: string;
  endDate: string;
} {
  // Anchor in mid-2027 (February) so tests stay within a single future calendar year
  const anchor = new Date(Date.UTC(2027, 1, 1 + weekOffset * 7));
  while (anchor.getUTCDay() !== 1) {
    anchor.setUTCDate(anchor.getUTCDate() + 1);
  }
  const startDate = anchor.toISOString().slice(0, 10);

  const cursor = new Date(anchor.getTime());
  let remaining = weekdayCount - 1;
  while (remaining > 0) {
    cursor.setUTCDate(cursor.getUTCDate() + 1);
    const day = cursor.getUTCDay();
    if (day !== 0 && day !== 6) {
      remaining -= 1;
    }
  }
  const endDate = cursor.toISOString().slice(0, 10);
  return { startDate, endDate };
}

export async function provisionE2eWorld(request: APIRequestContext): Promise<E2eWorld> {
  const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
  const admin = getAdminCredentials();

  const adminLoginRes = await request.post('/api/auth/login', {
    data: { email: admin.email, password: admin.password },
  });
  expect(adminLoginRes.ok(), `Admin login failed: ${adminLoginRes.status()}`).toBeTruthy();
  const adminAuth = (await adminLoginRes.json()) as { accessToken: string };
  const adminHeaders = { Authorization: `Bearer ${adminAuth.accessToken}` };

  const departmentName = `E2E Engineering ${tag}`;
  const deptRes = await request.post('/api/departments', {
    headers: adminHeaders,
    data: { name: departmentName },
  });
  expect(deptRes.status()).toBe(201);
  const dept = (await deptRes.json()) as { id: number };

  const leaveTypeName = `E2E Annual Leave ${tag}`;
  const typeRes = await request.post('/api/leave-types', {
    headers: adminHeaders,
    data: {
      name: leaveTypeName,
      description: 'Playwright real-browser leave workflow policy',
      defaultDays: 20,
    },
  });
  expect(typeRes.status()).toBe(201);
  const leaveType = (await typeRes.json()) as { id: number };

  const registerEmployee = async (roleLabel: string, firstName: string, lastName: string): Promise<SeededUser> => {
    const email = `e2e.${roleLabel}.${tag}@lms.test`;
    const password = `E2ePass!${tag}`;
    const regRes = await request.post('/api/auth/register', {
      data: {
        email,
        password,
        firstName,
        lastName,
        phone: '5550101234',
        employeeCode: `E2E-${roleLabel.toUpperCase()}-${tag.toUpperCase()}`,
      },
    });
    expect(regRes.ok(), `Register ${roleLabel} failed: ${regRes.status()}`).toBeTruthy();
    const regBody = (await regRes.json()) as {
      accessToken: string;
      user: { id: number };
    };

    const meRes = await request.get('/api/employees/me', {
      headers: { Authorization: `Bearer ${regBody.accessToken}` },
    });
    expect(meRes.ok(), `Fetch profile for ${email} failed: ${meRes.status()}`).toBeTruthy();
    const empBody = (await meRes.json()) as { id: number };

    return {
      email,
      password,
      firstName,
      lastName,
      employeeId: empBody.id,
      userId: regBody.user.id,
    };
  };

  const manager = await registerEmployee('mgr', 'Marcus', 'Vance');
  const employee = await registerEmployee('emp', 'Elena', 'Rostova');

  // Promote manager role and assign department / reporting chain
  const roleRes = await request.patch(`/api/employees/${manager.employeeId}/role?roleName=MANAGER`, {
    headers: adminHeaders,
  });
  expect(roleRes.ok(), `Assign MANAGER role failed: ${roleRes.status()}`).toBeTruthy();

  const mgrDeptRes = await request.put(
    `/api/employees/${manager.employeeId}/department?departmentId=${dept.id}`,
    { headers: adminHeaders }
  );
  expect(mgrDeptRes.ok()).toBeTruthy();

  const deptHeadRes = await request.patch(
    `/api/departments/${dept.id}/manager?managerId=${manager.employeeId}`,
    { headers: adminHeaders }
  );
  expect(deptHeadRes.ok()).toBeTruthy();

  const empDeptRes = await request.put(
    `/api/employees/${employee.employeeId}/department?departmentId=${dept.id}`,
    { headers: adminHeaders }
  );
  expect(empDeptRes.ok()).toBeTruthy();

  const empMgrRes = await request.patch(
    `/api/employees/${employee.employeeId}/manager?managerId=${manager.employeeId}`,
    { headers: adminHeaders }
  );
  expect(empMgrRes.ok()).toBeTruthy();

  // Initialize 2027 annual balance quotas for the seeded employee
  const initBalRes = await request.post(
    `/api/leave-balances/employee/${employee.employeeId}/initialize?year=2027`,
    { headers: adminHeaders }
  );
  expect(initBalRes.ok(), `Initialize 2027 balance failed: ${initBalRes.status()}`).toBeTruthy();

  return {
    tag,
    departmentId: dept.id,
    departmentName,
    leaveTypeId: leaveType.id,
    leaveTypeName,
    employee,
    manager,
  };
}

export async function loginThroughUi(page: Page, email: string, password: string): Promise<void> {
  if (!page.url().includes('/login')) {
    await page.goto('/login');
  }
  await expect(page.getByRole('heading', { name: 'Leave Management System' })).toBeVisible();
  await page.locator('#email').fill(email);
  await page.locator('#password').fill(password);
  await page.getByRole('button', { name: /Sign In/i }).click();
  await page.waitForURL((url) => !url.pathname.startsWith('/login'));
  await expect(page.locator('#main-content')).toBeVisible();
}

export async function logoutThroughUi(page: Page): Promise<void> {
  const accountBtn = page.locator('#account-menu-button');
  await expect(accountBtn).toBeVisible();
  await accountBtn.click();
  const signOutItem = page.getByRole('menuitem', { name: /Sign Out/i });
  await expect(signOutItem).toBeVisible();
  await signOutItem.click();
  await page.waitForURL((url) => url.pathname.startsWith('/login'));
}

export function attachBrowserErrorCollectors(page: Page): {
  assertClean: () => Promise<void>;
  clear: () => void;
} {
  const pageErrors: string[] = [];
  const consoleErrors: string[] = [];
  const serverErrors: string[] = [];
  const cspViolations: string[] = [];

  void page.addInitScript(() => {
    (window as unknown as { __lmsCspViolations?: string[] }).__lmsCspViolations = [];
    document.addEventListener('securitypolicyviolation', (event) => {
      (window as unknown as { __lmsCspViolations?: string[] }).__lmsCspViolations?.push(
        `${event.effectiveDirective}:${event.blockedURI || 'inline'}`
      );
    });
  });

  page.on('pageerror', (err) => {
    pageErrors.push(err.message);
  });
  page.on('console', (msg) => {
    if (msg.type() === 'error') {
      const text = msg.text();
      // Ignore expected 401/403 network logs in explicit negative auth/RBAC tests when needed
      if (!text.includes('status of 401') && !text.includes('status of 403')) {
        consoleErrors.push(text);
      }
    }
  });
  page.on('response', (res) => {
    if (res.status() >= 500) {
      serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  return {
    assertClean: async () => {
      const capturedCsp = await page.evaluate(
        () => (window as unknown as { __lmsCspViolations?: string[] }).__lmsCspViolations || []
      );
      cspViolations.push(...capturedCsp);
      expect(pageErrors, `Uncaught page errors: ${pageErrors.join(' | ')}`).toEqual([]);
      expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join(' | ')}`).toEqual([]);
      expect(serverErrors, `Unexpected 5xx HTTP responses: ${serverErrors.join(' | ')}`).toEqual([]);
      expect(cspViolations, `Unexpected CSP violations: ${cspViolations.join(' | ')}`).toEqual([]);
    },
    clear: () => {
      pageErrors.length = 0;
      consoleErrors.length = 0;
      serverErrors.length = 0;
      cspViolations.length = 0;
    },
  };
}

export async function captureScreenshotAndVerifyOverflow(
  page: Page,
  screenshotName: string,
  options?: { fullPage?: boolean }
): Promise<{ scrollWidth: number; innerWidth: number; bodyScrollWidth: number }> {
  fs.mkdirSync(SCREENSHOT_DIR, { recursive: true });
  await page.evaluate(() => document.fonts?.ready);
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    bodyScrollWidth: document.body.scrollWidth,
  }));

  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected for ${screenshotName}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`
  ).toBeLessThanOrEqual(metrics.innerWidth);
  expect(
    metrics.bodyScrollWidth,
    `Body overflow detected for ${screenshotName}: bodyScrollWidth=${metrics.bodyScrollWidth} > innerWidth=${metrics.innerWidth}`
  ).toBeLessThanOrEqual(metrics.innerWidth);

  const filePath = path.join(SCREENSHOT_DIR, `${screenshotName}.png`);
  await page.screenshot({ path: filePath, fullPage: options?.fullPage ?? true });
  console.log(
    `[playwright-metrics] ${screenshotName}: viewport=${metrics.innerWidth}px scrollWidth=${metrics.scrollWidth}px bodyScrollWidth=${metrics.bodyScrollWidth}px -> ${path.relative(process.cwd(), filePath)}`
  );
  return metrics;
}
