import { expect, test, Page } from '@playwright/test';
import {
  attachBrowserErrorCollectors,
  getAdminCredentials,
  getFutureWeekdayRange,
  loginThroughUi,
  logoutThroughUi,
} from './helpers/e2eSupport';

async function registerRoleUser(
  request: import('@playwright/test').APIRequestContext,
  adminHeaders: Record<string, string>,
  roleLabel: string,
  firstName: string,
  lastName: string,
  tag: string,
  targetRole?: 'MANAGER' | 'HR' | 'SECURITY_OFFICER'
) {
  const email = `staging.${roleLabel}.${tag}@lms.test`;
  const password = `StagingPass!${tag}`;
  const regRes = await request.post('/api/auth/register', {
    data: {
      email,
      password,
      firstName,
      lastName,
      phone: '+14155550101',
      employeeCode: `STG-${roleLabel.toUpperCase()}-${tag.toUpperCase()}`,
    },
  });
  expect(regRes.ok(), `Register ${roleLabel} failed: ${regRes.status()}`).toBeTruthy();
  const regBody = (await regRes.json()) as { accessToken: string; user: { id: number } };

  const meRes = await request.get('/api/employees/me', {
    headers: { Authorization: `Bearer ${regBody.accessToken}` },
  });
  expect(meRes.ok(), `Fetch profile for ${email} failed: ${meRes.status()}`).toBeTruthy();
  const empBody = (await meRes.json()) as { id: number };

  if (targetRole) {
    const roleRes = await request.patch(`/api/employees/${empBody.id}/role?roleName=${targetRole}`, {
      headers: adminHeaders,
    });
    expect(roleRes.ok(), `Assign ${targetRole} role failed: ${roleRes.status()}`).toBeTruthy();
  }

  return {
    email,
    password,
    firstName,
    lastName,
    employeeId: empBody.id,
    userId: regBody.user.id,
    initialToken: regBody.accessToken,
  };
}

async function locateLockButtonForUser(page: Page, email: string) {
  await expect(page.locator('tbody tr').first()).toBeVisible();
  const lockBtn = page.getByRole('button', { name: `Lock account ${email}` });
  if ((await lockBtn.count()) > 0 && (await lockBtn.first().isVisible())) {
    return lockBtn.first();
  }
  const rowsSelect = page.getByRole('combobox', { name: /Rows per page/i });
  if ((await rowsSelect.count()) > 0) {
    await rowsSelect.click();
    await Promise.all([
      page.waitForResponse(
        (res) => res.url().includes('/api/users') && res.url().includes('size=50') && res.status() === 200
      ),
      page.getByRole('option', { name: '50' }).click(),
    ]);
    await expect(rowsSelect).toHaveText('50');
    await expect(page.locator('tbody tr').first()).toBeVisible();
  }
  for (let i = 0; i < 15; i++) {
    await expect(page.locator('tbody tr').first()).toBeVisible();
    if ((await lockBtn.count()) > 0 && (await lockBtn.first().isVisible())) {
      return lockBtn.first();
    }
    const nextBtn = page.getByRole('button', { name: /Go to next page/i });
    if ((await nextBtn.count()) > 0 && (await nextBtn.isEnabled())) {
      await Promise.all([
        page.waitForResponse((res) => res.url().includes('/api/users') && res.status() === 200),
        nextBtn.click(),
      ]);
      await expect(page.locator('tbody tr').first()).toBeVisible();
    } else {
      break;
    }
  }
  return lockBtn.first();
}

test.describe('Staging Full-Stack Connectivity, All 4 Roles & Security Officer Workflows', () => {
  test('validates frontend-backend proxy, Employee, Manager, HR dual-approval, Admin, and Security Officer workflows', async ({
    page,
    request,
  }) => {
    test.setTimeout(90_000);
    const tag = `${Date.now().toString(36)}${Math.floor(Math.random() * 1000)}`;
    const errors = attachBrowserErrorCollectors(page);
    const admin = getAdminCredentials();

    // --- 0. Frontend-to-Backend Connectivity & Security Probe ---
    const rootDocRes = await page.goto('/dashboard');
    expect(rootDocRes).not.toBeNull();
    expect(rootDocRes!.status()).toBe(200);
    const docSecHeaders = rootDocRes!.headers();
    expect(docSecHeaders['content-security-policy']).toContain("script-src 'self'");
    expect(docSecHeaders['x-content-type-options']).toBe('nosniff');
    expect(docSecHeaders['x-frame-options']).toBe('DENY');
    await expect(page).toHaveURL(/\/login/);

    const healthRes = await request.get('/actuator/health');
    expect(healthRes.status()).toBe(200);
    expect(await healthRes.json()).toMatchObject({ status: 'UP' });

    if (process.env.EXPECT_SWAGGER_DISABLED === 'true') {
      const proxyDocsRes = await request.get('/v3/api-docs');
      const proxyDocsBody = await proxyDocsRes.text();
      expect(proxyDocsBody).not.toContain('"openapi"');
      if (process.env.E2E_BACKEND_URL) {
        const backendDocsRes = await request.get(`${process.env.E2E_BACKEND_URL.replace(/\/$/, '')}/v3/api-docs`);
        expect([401, 403, 404]).toContain(backendDocsRes.status());
      }
    }

    // Seed isolated Staging organization topology via real HTTP API
    const adminLoginRes = await request.post('/api/auth/login', {
      data: { email: admin.email, password: admin.password },
    });
    expect(adminLoginRes.status()).toBe(200);
    const adminAuth = (await adminLoginRes.json()) as { accessToken: string };
    const adminHeaders = { Authorization: `Bearer ${adminAuth.accessToken}` };

    const engDeptName = `Staging Engineering ${tag}`;
    const engDeptRes = await request.post('/api/departments', {
      headers: adminHeaders,
      data: { name: engDeptName },
    });
    expect(engDeptRes.status()).toBe(201);
    const engDept = (await engDeptRes.json()) as { id: number };

    const finDeptName = `Staging Finance ${tag}`;
    const finDeptRes = await request.post('/api/departments', {
      headers: adminHeaders,
      data: { name: finDeptName },
    });
    expect(finDeptRes.status()).toBe(201);
    const finDept = (await finDeptRes.json()) as { id: number };

    const leaveTypeName = `Staging Dual Leave ${tag}`;
    const typeRes = await request.post('/api/leave-types', {
      headers: adminHeaders,
      data: {
        name: leaveTypeName,
        description: 'Staging multi-stage dual approval workflow policy',
        defaultDays: 25,
      },
    });
    expect(typeRes.status()).toBe(201);
    const leaveType = (await typeRes.json()) as { id: number };

    const employee = await registerRoleUser(request, adminHeaders, 'emp', 'Elena', 'Stage', tag);
    const manager = await registerRoleUser(
      request,
      adminHeaders,
      'mgr',
      'Marcus',
      'StageMgr',
      tag,
      'MANAGER'
    );
    const hrUser = await registerRoleUser(request, adminHeaders, 'hr', 'Hannah', 'StageHr', tag, 'HR');
    const securityOfficer = await registerRoleUser(
      request,
      adminHeaders,
      'sec',
      'Soren',
      'StageSec',
      tag,
      'SECURITY_OFFICER'
    );
    const outsiderEmployee = await registerRoleUser(
      request,
      adminHeaders,
      'out',
      'Oscar',
      'FinanceEmp',
      tag
    );

    // Wire departments & reporting hierarchy + initialize 2027 leave balances
    expect(
      (await request.put(`/api/employees/${manager.employeeId}/department?departmentId=${engDept.id}`, { headers: adminHeaders })).ok()
    ).toBeTruthy();
    expect(
      (await request.patch(`/api/departments/${engDept.id}/manager?managerId=${manager.employeeId}`, { headers: adminHeaders })).ok()
    ).toBeTruthy();
    expect(
      (await request.put(`/api/employees/${employee.employeeId}/department?departmentId=${engDept.id}`, { headers: adminHeaders })).ok()
    ).toBeTruthy();
    expect(
      (await request.patch(`/api/employees/${employee.employeeId}/manager?managerId=${manager.employeeId}`, { headers: adminHeaders })).ok()
    ).toBeTruthy();
    expect(
      (await request.put(`/api/employees/${outsiderEmployee.employeeId}/department?departmentId=${finDept.id}`, { headers: adminHeaders })).ok()
    ).toBeTruthy();
    expect(
      (await request.post(`/api/leave-balances/employee/${employee.employeeId}/initialize?year=2027`, { headers: adminHeaders })).ok()
    ).toBeTruthy();

    // --- 1. EMPLOYEE Workflow: Dual-Approval Request, Profile Update & Password Change ---
    // Clear initial deep-link state cleanly and sign in as Employee
    await page.goto('/login');
    await loginThroughUi(page, employee.email, employee.password);
    await expect(page).toHaveURL(/\/dashboard$/);

    const dualWeek = getFutureWeekdayRange(7, 3); // 3 working days in 2027
    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Apply for Leave' }).click();
    await expect(page).toHaveURL(/\/apply-leave$/);

    await page.getByLabel(/Leave Type Category/i).click();
    await page.getByRole('option', { name: new RegExp(leaveTypeName) }).click();
    await page.getByLabel(/Start Date/i).fill(dualWeek.startDate);
    await page.getByLabel(/End Date/i).fill(dualWeek.endDate);
    const dualReason = `Staging dual approval leave ${tag}`;
    await page.getByLabel(/Business Reason & Context/i).fill(dualReason);
    await page.getByRole('checkbox', { name: /Require Dual Sign-Off/i }).check();
    await page.getByRole('button', { name: 'Submit Application' }).click();

    await expect(page).toHaveURL(/\/my-leaves$/);
    const empRow = page.locator('tbody tr', { hasText: dualReason });
    await expect(empRow).toBeVisible();
    await expect(empRow.getByText('Pending')).toBeVisible();
    await expect(empRow.getByText('Dual Approval')).toBeVisible();

    // Update profile (AES-GCM encrypted phone) + password change
    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'My Profile' }).click();
    await expect(page).toHaveURL(/\/profile$/);
    await page.getByRole('button', { name: 'Edit Details' }).click();
    const editDialog = page.getByRole('dialog', { name: /Edit Personal Details/i });
    await editDialog.getByLabel(/Phone Number/i).fill('+14155550199');
    await editDialog.getByRole('button', { name: 'Save Changes' }).click();
    await expect(editDialog).toBeHidden();
    await expect(page.getByText('+14155550199')).toBeVisible();

    const updatedEmpPassword = `EmpUpdated!${tag}`;
    await page.getByLabel(/^Current Password/i).fill(employee.password);
    await page.getByLabel(/^New Password/i).fill(updatedEmpPassword);
    await page.getByLabel(/^Confirm New Password/i).fill(updatedEmpPassword);
    await page.getByRole('button', { name: 'Update Password' }).click();
    await expect(page.getByText(/Password updated successfully/i)).toBeVisible();
    await expect(page).toHaveURL(/\/login$/);

    // Old password must fail 401; updated password must succeed in UI
    const oldPassRes = await request.post('/api/auth/login', {
      data: { email: employee.email, password: employee.password },
    });
    expect(oldPassRes.status()).toBe(401);

    await loginThroughUi(page, employee.email, updatedEmpPassword);
    await expect(page).toHaveURL(/\/dashboard$/);
    await logoutThroughUi(page);

    // --- 2. MANAGER Workflow: Calendar, Scope Isolation (403) & Stage 1 Dual Approval ---
    await loginThroughUi(page, manager.email, manager.password);
    await expect(page).toHaveURL(/\/manager$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    // Verify Manager cannot view unauthorized employee record outside reporting hierarchy
    const mgrLoginRes = await request.post('/api/auth/login', {
      data: { email: manager.email, password: manager.password },
    });
    expect(mgrLoginRes.status()).toBe(200);
    const mgrToken = ((await mgrLoginRes.json()) as { accessToken: string }).accessToken;
    const outsiderAccessRes = await request.get(`/api/employees/${outsiderEmployee.employeeId}`, {
      headers: { Authorization: `Bearer ${mgrToken}` },
    });
    expect(outsiderAccessRes.status()).toBe(403);

    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Leave Approvals' }).click();
    await expect(page).toHaveURL(/\/manager\/approvals$/);
    await expect(page.getByRole('heading', { name: 'Team Leave Approvals' })).toBeVisible();
    const mgrRow = page
      .locator('tbody tr', { hasText: dualReason })
      .filter({ has: page.getByRole('button', { name: 'Approve' }) });
    await expect(mgrRow).toBeVisible();
    await mgrRow.getByRole('button', { name: 'Approve' }).click();

    const mgrApproveDialog = page.getByRole('dialog', { name: 'Approve Leave Request' });
    await expect(mgrApproveDialog).toBeVisible();
    await mgrApproveDialog.getByRole('button', { name: 'Confirm Approval' }).click();
    await expect(mgrApproveDialog).toBeHidden();
    await expect(
      page.locator('tbody tr', { hasText: dualReason }).getByText('Partial Approval').first()
    ).toBeVisible();

    await logoutThroughUi(page);

    // Verify balance has NOT been deducted before Stage 2 HR sign-off
    const midBalRes = await request.get(`/api/leave-balances/employee/${employee.employeeId}?year=2027`, {
      headers: adminHeaders,
    });
    expect(midBalRes.status()).toBe(200);
    const midBalances = (await midBalRes.json()) as Array<{
      leaveType: { id: number };
      used: number;
      available: number;
    }>;
    const preHrBal = midBalances.find((b) => b.leaveType.id === leaveType.id);
    expect(preHrBal).toBeDefined();
    expect(preHrBal!.used).toBe(0);
    expect(preHrBal!.available).toBe(25);

    // --- 3. HR Workflow: Stage 2 Final Approval & Balance Deduction ---
    await loginThroughUi(page, hrUser.email, hrUser.password);
    await expect(page).toHaveURL(/\/manager\/approvals$/);
    await expect(page.getByRole('heading', { name: 'Team Leave Approvals' })).toBeVisible();
    await page.getByRole('tab', { name: /^Partially Approved/i }).click();

    const hrRow = page
      .locator('tbody tr', { hasText: dualReason })
      .filter({ has: page.getByRole('button', { name: 'Approve' }) });
    await expect(hrRow).toBeVisible();
    await hrRow.getByRole('button', { name: 'Approve' }).click();

    const hrApproveDialog = page.getByRole('dialog', { name: 'Approve Leave Request' });
    await expect(hrApproveDialog).toBeVisible();
    await hrApproveDialog.getByRole('button', { name: 'Confirm Approval' }).click();
    await expect(hrApproveDialog).toBeHidden();

    await page.getByRole('tab', { name: /^Approved/i }).click();
    await page.getByPlaceholder(/Search by employee name/i).fill(dualReason);
    await expect(page.locator('tbody tr', { hasText: dualReason }).getByText('Approved')).toBeVisible();
    await logoutThroughUi(page);

    // Confirm Stage 2 approval deducted 3 working days (25 -> 22 available)
    const postBalRes = await request.get(`/api/leave-balances/employee/${employee.employeeId}?year=2027`, {
      headers: adminHeaders,
    });
    expect(postBalRes.status()).toBe(200);
    const postBalances = (await postBalRes.json()) as Array<{
      leaveType: { id: number };
      used: number;
      available: number;
    }>;
    const finalBal = postBalances.find((b) => b.leaveType.id === leaveType.id);
    expect(finalBal).toBeDefined();
    expect(finalBal!.used).toBe(3);
    expect(finalBal!.available).toBe(22);

    // --- 4. ADMIN Workflow: Governance Modules, Roles Matrix & Account Lock/Unlock ---
    await loginThroughUi(page, admin.email, admin.password);
    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Admin Dashboard' }).click();
    await expect(page).toHaveURL(/\/admin$/);
    await expect(page.getByRole('tab', { name: /Security Events/i })).toBeVisible();

    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Departments' }).click();
    await expect(page.getByText(engDeptName).first()).toBeVisible();

    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Leave Types' }).click();
    await expect(page.getByText(leaveTypeName).first()).toBeVisible();

    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Leave Balances' }).click();
    await expect(page).toHaveURL(/\/admin\/leave-balances$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();

    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Roles & Permissions' }).click();
    await expect(page).toHaveURL(/\/admin\/roles-permissions$/);
    await expect(page.getByRole('tab', { name: /Role & Permission Matrix/i })).toBeVisible();
    await page.getByRole('tab', { name: /User Account Access & Lockouts/i }).click();

    const lockButton = await locateLockButtonForUser(page, outsiderEmployee.email);
    await lockButton.click();
    const lockDialog = page.getByRole('dialog', { name: /Lock User Account/i });
    await lockDialog.getByLabel(/Security Reason/i).fill(`Staging admin lock check ${tag}`);
    await lockDialog.getByRole('button', { name: 'Lock Account' }).click();
    await expect(lockDialog).toBeHidden();

    // Verify locked user fails auth, then unlock from UI
    const lockedLoginRes = await request.post('/api/auth/login', {
      data: { email: outsiderEmployee.email, password: outsiderEmployee.password },
    });
    expect([401, 403]).toContain(lockedLoginRes.status());

    await page.getByLabel('Lockout Filter').click();
    await page.getByRole('option', { name: 'Locked Accounts Only', exact: true }).click();
    const lockedRow = page.locator('tbody tr', { hasText: outsiderEmployee.email });
    await expect(lockedRow).toBeVisible();
    await lockedRow.getByRole('button', { name: 'Unlock' }).click();
    const unlockDialog = page.getByRole('dialog', { name: /Unlock User Account/i });
    await unlockDialog.getByRole('button', { name: 'Unlock Account' }).click();
    await expect(unlockDialog).toBeHidden();

    await logoutThroughUi(page);

    // --- 5. SECURITY_OFFICER Workflow: Dedicated Navigation, Security Telemetry, Lockout Triage & Write Isolation ---
    await loginThroughUi(page, securityOfficer.email, securityOfficer.password);
    await expect(page).toHaveURL(/\/admin$/);

    const nav = page.locator('nav[aria-label="Primary navigation"]');
    await expect(nav.getByRole('button', { name: 'Admin Dashboard' })).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Account Lockouts' })).toBeVisible();
    await expect(nav.getByRole('button', { name: 'My Profile' })).toBeVisible();
    await expect(nav.getByRole('button', { name: 'Apply for Leave' })).toBeHidden();
    await expect(nav.getByRole('button', { name: 'Leave Types' })).toBeHidden();
    await expect(nav.getByRole('button', { name: 'Employees' })).toBeHidden();

    // Inspect all 4 security/audit telemetry tabs as Security Officer
    await page.getByRole('tab', { name: 'Audit Trail' }).click();
    await expect(page.getByText(/SECURITY|USER|LEAVE/i).first()).toBeVisible();
    await page.getByRole('tab', { name: 'Authorization Decisions' }).click();
    await page.getByRole('tab', { name: 'Sign-In Activity' }).click();
    await page.getByRole('tab', { name: /Security Events/i }).click();

    await nav.getByRole('button', { name: 'Account Lockouts' }).click();
    await expect(page).toHaveURL(/\/admin\/roles-permissions$/);
    await expect(page.getByRole('tab', { name: /Role & Permission Matrix/i })).toBeHidden();
    await expect(page.getByRole('tab', { name: /User Account Access & Lockouts/i })).toBeVisible();

    // Confirm SECURITY_OFFICER cannot mutate HR/Admin business configs (403 Forbidden)
    const secLoginRes = await request.post('/api/auth/login', {
      data: { email: securityOfficer.email, password: securityOfficer.password },
    });
    expect(secLoginRes.status()).toBe(200);
    const secToken = ((await secLoginRes.json()) as { accessToken: string }).accessToken;
    const secHeaders = { Authorization: `Bearer ${secToken}` };

    expect(
      (await request.post('/api/departments', { headers: secHeaders, data: { name: `ForbiddenDept-${tag}` } })).status()
    ).toBe(403);
    expect(
      (await request.post('/api/leave-types', { headers: secHeaders, data: { name: `ForbiddenLT-${tag}`, description: 'x', defaultDays: 5 } })).status()
    ).toBe(403);
    expect(
      (await request.put('/api/roles/1/permissions', { headers: secHeaders, data: [1] })).status()
    ).toBe(403);

    await logoutThroughUi(page);
    await errors.assertClean();

    console.log(
      '[STAGING-WORKFLOW-EVIDENCE]',
      JSON.stringify({
        tag,
        engDeptId: engDept.id,
        leaveTypeId: leaveType.id,
        employeeId: employee.employeeId,
        employeeEmail: employee.email,
        employeeUpdatedPassword: updatedEmpPassword,
        dualReason,
      })
    );
  });
});
