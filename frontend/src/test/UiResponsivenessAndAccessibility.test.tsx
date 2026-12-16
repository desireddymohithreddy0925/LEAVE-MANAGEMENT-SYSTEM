import React from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { ThemeProvider } from '@mui/material';
import theme from '../theme/theme';
import { apiClient } from '../api/client';
import { NotificationProvider } from '../context/NotificationContext';
import {
  createMockAuthValue,
  createMockDepartment,
  createMockEmployee,
  createMockLeaveRequest,
  createMockLeaveType,
  MockAuthContextValue,
} from './testUtils';

let mockAuthState: MockAuthContextValue = createMockAuthValue(['EMPLOYEE']);

vi.mock('../context/AuthContext', () => ({
  useAuth: () => mockAuthState,
}));

import { MainLayout } from '../components/layout/MainLayout';
import { PageHeader } from '../components/common/PageHeader';
import { Login } from '../pages/Login';
import { NotFound } from '../pages/NotFound';
import { Unauthorized } from '../pages/Unauthorized';
import { MyLeaves } from '../pages/MyLeaves';
import { EmployeeManagement } from '../pages/EmployeeManagement';
import { RolesPermissions } from '../pages/RolesPermissions';
import {
  ApproveLeaveDialog,
  RejectLeaveDialog,
} from '../components/manager/LeaveApprovalDecisionDialogs';
import { TeamLeaveDetailModal } from '../components/manager/TeamLeaveDetailModal';
import { InitializeBalancesDialog } from '../components/admin/InitializeBalancesDialog';
import { LeaveTypeFormDialog } from '../components/admin/LeaveTypeFormDialog';
import { TeamLeaveCalendar } from '../components/manager/TeamLeaveCalendar';

const installViewportMatchMedia = (viewportWidthPx: number) => {
  Object.defineProperty(window, 'innerWidth', {
    writable: true,
    configurable: true,
    value: viewportWidthPx,
  });
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    configurable: true,
    value: vi.fn().mockImplementation((query: string) => {
      const minMatch = query.match(/\(min-width:\s*([\d.]+)px\)/);
      const maxMatch = query.match(/\(max-width:\s*([\d.]+)px\)/);
      let matches = false;
      if (minMatch && maxMatch) {
        matches =
          viewportWidthPx >= parseFloat(minMatch[1]) &&
          viewportWidthPx <= parseFloat(maxMatch[1]);
      } else if (minMatch) {
        matches = viewportWidthPx >= parseFloat(minMatch[1]);
      } else if (maxMatch) {
        matches = viewportWidthPx <= parseFloat(maxMatch[1]);
      }
      return {
        matches,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      };
    }),
  });
};

const renderWithThemeAndRouter = (ui: React.ReactElement, initialEntries: string[] = ['/dashboard']) =>
  render(
    <ThemeProvider theme={theme}>
      <MemoryRouter initialEntries={initialEntries}>
        <NotificationProvider>{ui}</NotificationProvider>
      </MemoryRouter>
    </ThemeProvider>
  );

describe('UI, Responsiveness, Keyboard Focus & Accessibility', () => {
  beforeEach(() => {
    installViewportMatchMedia(1280);
    mockAuthState = createMockAuthValue(['EMPLOYEE']);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    installViewportMatchMedia(1280);
  });

  it('configures global focus-visible outlines, responsive pagination toolbar, and table overflow styles in MUI theme', () => {
    const cssOverrides = theme.components?.MuiCssBaseline?.styleOverrides as Record<string, unknown>;
    const focusRule = cssOverrides?.[
      'button:focus-visible, a:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible, [role="button"]:focus-visible, [tabindex]:focus-visible'
    ] as Record<string, string>;

    expect(focusRule?.outline).toBe('2px solid #B8976C');
    expect(focusRule?.outlineOffset).toBe('2px');

    const buttonBaseRoot = (theme.components?.MuiButtonBase?.styleOverrides as Record<string, Record<string, Record<string, string>>>)?.root;
    expect(buttonBaseRoot?.['&.Mui-focusVisible']?.outline).toBe('2px solid #B8976C');

    const tableContainerRoot = (theme.components?.MuiTableContainer?.styleOverrides as Record<string, Record<string, string>>)?.root;
    expect(tableContainerRoot?.overflowX).toBe('auto');

    const paginationToolbar = (theme.components?.MuiTablePagination?.styleOverrides as Record<string, Record<string, string>>)?.toolbar;
    expect(paginationToolbar?.flexWrap).toBe('wrap');

    const dialogActionsRoot = (theme.components?.MuiDialogActions?.styleOverrides as Record<string, Record<string, string>>)?.root;
    expect(dialogActionsRoot?.flexWrap).toBe('wrap');
  });

  it('renders semantic landmarks, skip link, active aria-current navigation, mobile drawer state, and keyboard-accessible Header menu', async () => {
    const user = userEvent.setup();
    installViewportMatchMedia(375);

    render(
      <ThemeProvider theme={theme}>
        <MemoryRouter initialEntries={['/dashboard']}>
          <NotificationProvider>
            <Routes>
              <Route element={<MainLayout />}>
                <Route path="/dashboard" element={<div>Overview Content</div>} />
                <Route path="/apply-leave" element={<div>Apply Leave Content</div>} />
              </Route>
            </Routes>
          </NotificationProvider>
        </MemoryRouter>
      </ThemeProvider>
    );

    const skipLink = screen.getByRole('link', { name: 'Skip to main content' });
    expect(skipLink).toHaveAttribute('href', '#main-content');

    const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
    expect(nav).toBeInTheDocument();

    const main = screen.getByRole('main');
    expect(main).toHaveAttribute('id', 'main-content');
    expect(main).toHaveAttribute('tabindex', '-1');

    // Hamburger button reflects closed drawer initially and expands on click
    const hamburgerBtn = screen.getByRole('button', { name: 'Open navigation menu' });
    expect(hamburgerBtn).toHaveAttribute('aria-expanded', 'false');
    expect(hamburgerBtn).toHaveAttribute('aria-controls', 'mobile-navigation-drawer');

    await user.click(hamburgerBtn);

    // While the temporary modal drawer is open, MUI sets background inert/aria-hidden and updates the trigger's ARIA state
    await waitFor(() => {
      expect(hamburgerBtn).toHaveAttribute('aria-expanded', 'true');
      expect(hamburgerBtn).toHaveAttribute('aria-label', 'Close navigation menu');
    });

    // Mobile drawer renders accessible Overview item marked as current page
    const mobileOverview = screen.getByRole('button', { name: 'Overview' });
    expect(mobileOverview).toHaveAttribute('aria-current', 'page');

    // Selecting Apply for Leave navigates cleanly and closes mobile drawer
    const applyItem = screen.getByRole('button', { name: 'Apply for Leave' });
    await user.click(applyItem);

    await waitFor(() => {
      expect(screen.getByText('Apply Leave Content')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Open navigation menu' })).toHaveAttribute('aria-expanded', 'false');
    });

    // Header account trigger is keyboard-activatable via ButtonBase + aria-haspopup/expanded
    const accountTrigger = screen.getByRole('button', { name: /Account menu for/i });
    expect(accountTrigger).toHaveAttribute('aria-haspopup', 'true');
    expect(accountTrigger).toHaveAttribute('aria-expanded', 'false');

    accountTrigger.focus();
    expect(accountTrigger).toHaveFocus();
    await user.keyboard('{Enter}');

    await waitFor(() => {
      expect(accountTrigger).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByRole('menuitem', { name: 'My Profile' })).toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: 'Sign Out' })).toBeInTheDocument();
    });

    await user.keyboard('{Escape}');

    await waitFor(() => {
      expect(accountTrigger).toHaveAttribute('aria-expanded', 'false');
    });
  });

  it('provides semantic h1 headings across PageHeader, Login, NotFound, and Unauthorized pages', () => {
    const { unmount } = renderWithThemeAndRouter(
      <PageHeader
        category="TEST"
        title="Responsive Overview"
        action={
          <>
            <button type="button">Primary</button>
            <button type="button">Secondary</button>
          </>
        }
      />
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Responsive Overview' })).toBeInTheDocument();
    unmount();

    const loginView = renderWithThemeAndRouter(<Login />, ['/login']);
    expect(screen.getByRole('heading', { level: 1, name: 'Leave Management System' })).toBeInTheDocument();
    loginView.unmount();

    const notFoundView = renderWithThemeAndRouter(<NotFound />, ['/missing']);
    expect(screen.getByRole('heading', { level: 1, name: '404' })).toBeInTheDocument();
    notFoundView.unmount();

    renderWithThemeAndRouter(<Unauthorized allowedRoles={['ADMIN']} />, ['/unauthorized']);
    expect(screen.getByRole('heading', { level: 1, name: 'Access Authorization Restricted' })).toBeInTheDocument();
  });

  it('exposes accessible dialog titles, close button labels, and Escape/validation handling across modal dialogs', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    const request = createMockLeaveRequest('PENDING');
    vi.spyOn(apiClient, 'get').mockResolvedValue({ data: [] });

    const approveRender = renderWithThemeAndRouter(
      <ApproveLeaveDialog request={request} onClose={onClose} onSuccess={vi.fn()} onError={vi.fn()} />
    );

    const approveDialog = await screen.findByRole('dialog', { name: 'Approve Leave Request' });
    expect(approveDialog).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    approveRender.unmount();

    const rejectClose = vi.fn();
    const rejectRender = renderWithThemeAndRouter(
      <RejectLeaveDialog request={request} onClose={rejectClose} onSuccess={vi.fn()} onError={vi.fn()} />
    );
    const rejectDialog = screen.getByRole('dialog', { name: 'Reject Leave Request' });
    await user.click(within(rejectDialog).getByRole('button', { name: 'Confirm Rejection' }));
    expect(await screen.findByText(/Rejection reason is mandatory/i)).toBeInTheDocument();
    rejectRender.unmount();

    const detailRender = renderWithThemeAndRouter(
      <TeamLeaveDetailModal request={request} onClose={vi.fn()} />
    );
    expect(await screen.findByRole('dialog', { name: /Jordan Employee — Annual Leave/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'close details' })).toBeInTheDocument();
    detailRender.unmount();

    const initRender = renderWithThemeAndRouter(
      <InitializeBalancesDialog
        open
        employees={[createMockEmployee()]}
        departments={[createMockDepartment()]}
        leaveTypes={[createMockLeaveType()]}
        onClose={vi.fn()}
        onInitialized={vi.fn()}
      />
    );
    expect(screen.getByRole('dialog', { name: 'Initialize Annual Leave Balances' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close initialize leave balances dialog' })).toBeInTheDocument();
    initRender.unmount();

    renderWithThemeAndRouter(
      <LeaveTypeFormDialog open leaveType={null} onClose={vi.fn()} onSaved={vi.fn()} />
    );
    expect(screen.getByRole('dialog', { name: 'Create Leave Policy Type' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Close leave type dialog' })).toBeInTheDocument();
  });

  it('wraps data tables in horizontal scroll containers, exposes pagination and labeled action buttons in MyLeaves and EmployeeManagement', async () => {
    const user = userEvent.setup();
    installViewportMatchMedia(375);

    const emp = createMockEmployee({ id: 101, firstName: 'Avery', lastName: 'Morgan', department: createMockDepartment() });
    const req = createMockLeaveRequest('PENDING', { id: 44, employee: emp });

    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url.includes('/api/leave-requests/me')) {
        return { data: { content: [req], totalElements: 1 } };
      }
      if (url === '/api/leave-requests/44') {
        return { data: req };
      }
      if (url.includes('/api/employees')) {
        return { data: { content: [emp], totalElements: 1 } };
      }
      if (url.includes('/api/departments')) {
        return { data: [createMockDepartment()] };
      }
      return { data: [] };
    });

    const myLeavesView = renderWithThemeAndRouter(<MyLeaves />, ['/my-leaves']);

    const viewDetailsBtn = await screen.findByRole('button', { name: 'View details for leave request 44' });
    expect(viewDetailsBtn.closest('.MuiTableContainer-root')).not.toBeNull();
    expect(screen.getByRole('button', { name: 'Refresh leave requests' })).toBeInTheDocument();

    await user.click(viewDetailsBtn);
    expect(await screen.findByRole('dialog', { name: 'Annual Leave' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'close details' })).toBeInTheDocument();
    myLeavesView.unmount();

    mockAuthState = createMockAuthValue(['ADMIN']);
    renderWithThemeAndRouter(<EmployeeManagement />, ['/admin/employees']);

    expect(await screen.findByRole('button', { name: 'View details for Avery Morgan' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View reporting hierarchy for Avery Morgan' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'View leave balances for Avery Morgan' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Assign manager for Avery Morgan' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit employee Avery Morgan' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete employee Avery Morgan' })).toBeInTheDocument();

    const empTableRowButton = screen.getByRole('button', { name: 'View details for Avery Morgan' });
    expect(empTableRowButton.closest('.MuiTableContainer-root')).not.toBeNull();
  }, 30000);

  it('supports keyboard selection on TeamLeaveCalendar cells and RolesPermissions role cards with accessible labels', async () => {
    const user = userEvent.setup();
    const emp = createMockEmployee({ firstName: 'Dana', lastName: 'Brooks' });
    const leave = createMockLeaveRequest('APPROVED', { employee: emp });

    const calView = renderWithThemeAndRouter(
      <TeamLeaveCalendar leaveRequests={[leave]} teamSize={1} />
    );

    const dayCell = screen.getByRole('button', {
      name: new RegExp(`^${leave.startDate}`),
    });
    dayCell.focus();
    expect(dayCell).toHaveFocus();
    await user.keyboard(' ');
    expect(dayCell).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'previous month' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'next month' })).toBeInTheDocument();
    calView.unmount();

    mockAuthState = createMockAuthValue(['ADMIN'], {
      user: {
        id: 1,
        email: 'admin@company.com',
        active: true,
        accountNonLocked: true,
        roles: [{ id: 1, name: 'ADMIN' }],
      },
    });

    vi.spyOn(apiClient, 'get').mockImplementation(async (url: string) => {
      if (url === '/api/roles') {
        return {
          data: [
            { id: 1, name: 'ADMIN' },
            { id: 2, name: 'MANAGER' },
          ],
        };
      }
      if (url === '/api/permissions') {
        return { data: [{ id: 10, name: 'LEAVE_APPROVE' }] };
      }
      if (url.includes('/permissions')) {
        return { data: [] };
      }
      if (url === '/api/users') {
        return {
          data: {
            content: [
              {
                id: 25,
                email: 'member@company.com',
                active: true,
                accountNonLocked: true,
                failedLoginAttempts: 0,
                roles: [{ id: 2, name: 'MANAGER' }],
              },
            ],
            totalElements: 1,
          },
        };
      }
      return { data: [] };
    });

    renderWithThemeAndRouter(<RolesPermissions />, ['/admin/roles']);

    const managerRoleCard = await screen.findByRole('button', { name: 'Select role MANAGER' });
    expect(managerRoleCard).toHaveAttribute('aria-pressed', 'false');
    managerRoleCard.focus();
    await user.keyboard('{Enter}');
    expect(managerRoleCard).toHaveAttribute('aria-pressed', 'true');

    // Switch to User Account Locks tab and check Lock button ARIA label
    const userLocksTab = screen.getByRole('tab', { name: /User Account/i });
    await user.click(userLocksTab);
    expect(await screen.findByRole('button', { name: 'Lock account member@company.com' })).toBeInTheDocument();
  });
});
