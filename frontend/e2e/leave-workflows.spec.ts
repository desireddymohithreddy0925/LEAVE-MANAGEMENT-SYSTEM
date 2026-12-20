import { expect, test } from '@playwright/test';
import {
  attachBrowserErrorCollectors,
  getFutureWeekdayRange,
  loginThroughUi,
  logoutThroughUi,
  provisionE2eWorld,
} from './helpers/e2eSupport';

test.describe('End-to-End Multi-Role Leave Workflows (Real Production UI + Spring Boot)', () => {
  test('Employee applies with validation, inspects and cancels leave; Manager approves and rejects with balance and overlap checks', async ({
    page,
    request,
  }) => {
    const world = await provisionE2eWorld(request);
    const errors = attachBrowserErrorCollectors(page);

    const cancelWeek = getFutureWeekdayRange(1, 3); // 3 working days
    const approveWeek = getFutureWeekdayRange(3, 3); // 3 working days
    const rejectWeek = getFutureWeekdayRange(5, 2); // 2 working days

    // --- 1. Employee Logs In & Validates Apply Form ---
    await loginThroughUi(page, world.employee.email, world.employee.password);
    await page.getByRole('button', { name: 'Apply for Leave' }).first().click();
    await expect(page).toHaveURL(/\/apply-leave$/);

    // Verify empty reason triggers validation without hitting backend
    await page.getByRole('button', { name: 'Submit Application' }).click();
    await expect(page.getByText(/Please provide a reason/i)).toBeVisible();

    // Select seeded Leave Type & future 2027 dates (checks dynamic 2027 balance + working-day calculator)
    await page.getByLabel(/Leave Type Category/i).click();
    await page.getByRole('option', { name: new RegExp(world.leaveTypeName) }).click();
    await page.getByLabel(/Start Date/i).fill(cancelWeek.startDate);
    await page.getByLabel(/End Date/i).fill(cancelWeek.endDate);

    await expect(page.getByText('Calendar Year 2027')).toBeVisible();
    await expect(page.getByText('3 Days')).toBeVisible();

    const cancelReason = `Family function week ${world.tag}`;
    await page.getByLabel(/Business Reason & Context/i).fill(cancelReason);
    await page.getByRole('button', { name: 'Submit Application' }).click();

    await expect(page).toHaveURL(/\/my-leaves$/);
    const cancelRow = page.locator('tbody tr', { hasText: cancelReason });
    await expect(cancelRow).toBeVisible();
    await expect(cancelRow.getByText('Pending')).toBeVisible();

    // Inspect request detail modal and then cancel the pending request
    await cancelRow.getByRole('button', { name: /View details for leave request/i }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expect(page.getByRole('dialog').getByText(cancelReason)).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();
    await expect(page.getByRole('dialog')).toBeHidden();

    await cancelRow.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.getByRole('dialog', { name: 'Cancel Leave Request' })).toBeVisible();
    await page.getByRole('button', { name: 'Confirm Cancellation' }).click();
    await expect(cancelRow.getByText('Cancelled')).toBeVisible();

    // --- 2. Employee Submits Leave #2 (to Approve) & Leave #3 (to Reject), + Verifies Live Overlap Warning ---
    const approveReason = `Annual summit leave ${world.tag}`;
    await page.getByRole('button', { name: 'New Application' }).click();
    await expect(page).toHaveURL(/\/apply-leave$/);

    await page.getByLabel(/Leave Type Category/i).click();
    await page.getByRole('option', { name: new RegExp(world.leaveTypeName) }).click();
    await page.getByLabel(/Start Date/i).fill(approveWeek.startDate);
    await page.getByLabel(/End Date/i).fill(approveWeek.endDate);
    await page.getByLabel(/Business Reason & Context/i).fill(approveReason);
    await page.getByRole('button', { name: 'Submit Application' }).click();
    await expect(page).toHaveURL(/\/my-leaves$/);
    await expect(page.locator('tbody tr', { hasText: approveReason })).toBeVisible();

    // Verify backend live overlap detection banner on Apply Leave for the same dates
    await page.getByRole('button', { name: 'New Application' }).click();
    await page.getByLabel(/Leave Type Category/i).click();
    await page.getByRole('option', { name: new RegExp(world.leaveTypeName) }).click();
    await page.getByLabel(/Start Date/i).fill(approveWeek.startDate);
    await page.getByLabel(/End Date/i).fill(approveWeek.endDate);
    await expect(page.getByText(/overlap|conflict/i).first()).toBeVisible();

    // Submit non-overlapping Leave #3 for Manager Rejection test
    const rejectReasonReq = `Conference request ${world.tag}`;
    await page.getByLabel(/Start Date/i).fill(rejectWeek.startDate);
    await page.getByLabel(/End Date/i).fill(rejectWeek.endDate);
    await page.getByLabel(/Business Reason & Context/i).fill(rejectReasonReq);
    await page.getByRole('button', { name: 'Submit Application' }).click();
    await expect(page).toHaveURL(/\/my-leaves$/);
    await expect(page.locator('tbody tr', { hasText: rejectReasonReq })).toBeVisible();

    await logoutThroughUi(page);

    // --- 3. Manager Reviews Queue: Approves #2 (Checks Balance Projection) & Rejects #3 (Validates Reason) ---
    await loginThroughUi(page, world.manager.email, world.manager.password);
    await expect(page).toHaveURL(/\/manager$/);

    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Leave Approvals' }).click();
    await expect(page).toHaveURL(/\/manager\/approvals$/);
    await expect(page.getByRole('heading', { name: 'Team Leave Approvals' })).toBeVisible();

    // Select 2027 year filter if defaulted to ALL (ALL already loads 2027) and approve #2
    const mgrApproveRow = page.locator('tbody tr', { hasText: approveReason });
    await expect(mgrApproveRow).toBeVisible();
    await mgrApproveRow.getByRole('button', { name: 'Approve' }).click();

    const approveDialog = page.getByRole('dialog', { name: 'Approve Leave Request' });
    await expect(approveDialog).toBeVisible();
    await expect(approveDialog.getByText('Current: 20 d')).toBeVisible();
    await expect(approveDialog.getByText('After Final Approval: 17 d')).toBeVisible();
    await approveDialog.getByRole('button', { name: 'Confirm Approval' }).click();
    await expect(approveDialog).toBeHidden();

    // Reject #3 after testing blank rejection-reason guard
    const mgrRejectRow = page.locator('tbody tr', { hasText: rejectReasonReq });
    await expect(mgrRejectRow).toBeVisible();
    await mgrRejectRow.getByRole('button', { name: 'Reject' }).click();

    const rejectDialog = page.getByRole('dialog', { name: 'Reject Leave Request' });
    await expect(rejectDialog).toBeVisible();
    await rejectDialog.getByLabel(/Mandatory Rejection Reason/i).fill('   ');
    await rejectDialog.getByRole('button', { name: 'Confirm Rejection' }).click();
    await expect(rejectDialog.getByText(/Rejection reason is mandatory/i)).toBeVisible();

    const managerDecisionText = `Release freeze window coverage gap ${world.tag}`;
    await rejectDialog.getByLabel(/Mandatory Rejection Reason/i).fill(managerDecisionText);
    await rejectDialog.getByRole('button', { name: 'Confirm Rejection' }).click();
    await expect(rejectDialog).toBeHidden();

    await logoutThroughUi(page);

    // --- 4. Employee Re-Authenticates & Verifies Final Approved Status, Rejection Reason, and Quota ---
    await loginThroughUi(page, world.employee.email, world.employee.password);
    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'My Leave History' }).click();
    await expect(page).toHaveURL(/\/my-leaves$/);
    await expect(page.getByRole('heading', { name: 'My Leave Requests' })).toBeVisible();

    const empApproveRow = page.locator('tbody tr', { hasText: approveReason });
    await expect(empApproveRow.getByText('Approved')).toBeVisible();

    const empRejectRow = page.locator('tbody tr', { hasText: rejectReasonReq });
    await expect(empRejectRow.getByText('Rejected')).toBeVisible();
    await empRejectRow.getByRole('button', { name: /View details for leave request/i }).click();
    await expect(page.getByRole('dialog').getByText(managerDecisionText)).toBeVisible();
    await page.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).click();

    // Verify 2027 balance for our newly seeded leave type now reflects 3 days deducted -> 17 remaining on Apply Leave
    await page.locator('nav[aria-label="Primary navigation"]').getByRole('button', { name: 'Apply for Leave' }).click();
    await page.getByLabel(/Leave Type Category/i).click();
    await page.getByRole('option', { name: new RegExp(world.leaveTypeName) }).click();
    await page.getByLabel(/Start Date/i).fill(approveWeek.startDate);
    await expect(page.getByText('Calendar Year 2027')).toBeVisible();
    await expect(page.getByRole('heading', { level: 3, name: '17' })).toBeVisible();
    await expect(page.getByText('days available of 20 total')).toBeVisible();

    await logoutThroughUi(page);
    await errors.assertClean();
  });
});
