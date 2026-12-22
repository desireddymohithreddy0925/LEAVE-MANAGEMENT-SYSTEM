import React, { useCallback, useMemo } from 'react';
import {
  Drawer,
  List,
  ListItem,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Toolbar,
  Box,
  Typography,
  Divider,
  Chip,
} from '@mui/material';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import EventAvailableOutlinedIcon from '@mui/icons-material/EventAvailableOutlined';
import HistoryOutlinedIcon from '@mui/icons-material/HistoryOutlined';
import PersonOutlineOutlinedIcon from '@mui/icons-material/PersonOutlineOutlined';
import LogoutOutlinedIcon from '@mui/icons-material/LogoutOutlined';
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined';
import SupervisorAccountOutlinedIcon from '@mui/icons-material/SupervisorAccountOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import PeopleOutlineOutlinedIcon from '@mui/icons-material/PeopleOutlineOutlined';
import BusinessOutlinedIcon from '@mui/icons-material/BusinessOutlined';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import CategoryOutlinedIcon from '@mui/icons-material/CategoryOutlined';
import AccountBalanceWalletOutlinedIcon from '@mui/icons-material/AccountBalanceWalletOutlined';
import SecurityOutlinedIcon from '@mui/icons-material/SecurityOutlined';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';

export const SIDEBAR_WIDTH = 250;

interface SidebarProps {
  mobileOpen: boolean;
  onClose: () => void;
}

export const Sidebar: React.FC<SidebarProps> = React.memo(({ mobileOpen, onClose }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const { user, roles, hasAnyRole, logout } = useAuth();

  const canAccessManager = hasAnyRole(['MANAGER', 'ADMIN']);
  const canApproveLeaves = hasAnyRole(['MANAGER', 'HR', 'ADMIN']);
  const canViewOrganization = hasAnyRole(['ADMIN', 'HR', 'MANAGER']);
  const canManageLeaveConfig = hasAnyRole(['ADMIN', 'HR']);
  const isAdminUser = hasAnyRole(['ADMIN']);
  const canAccessSecurityGovernance = hasAnyRole(['ADMIN', 'SECURITY_OFFICER']);
  const isSecurityOnlyUser =
    hasAnyRole(['SECURITY_OFFICER']) && !hasAnyRole(['ADMIN', 'HR', 'MANAGER', 'EMPLOYEE']);

  const navItems = useMemo(
    () =>
      isSecurityOnlyUser
        ? [{ text: 'My Profile', path: '/profile', icon: <PersonOutlineOutlinedIcon /> }]
        : [
            { text: 'Overview', path: '/dashboard', icon: <DashboardOutlinedIcon /> },
            { text: 'Apply for Leave', path: '/apply-leave', icon: <EventAvailableOutlinedIcon /> },
            { text: 'My Leave History', path: '/my-leaves', icon: <HistoryOutlinedIcon /> },
            { text: 'My Profile', path: '/profile', icon: <PersonOutlineOutlinedIcon /> },
            { text: 'Org Hierarchy', path: '/hierarchy', icon: <AccountTreeOutlinedIcon /> },
          ],
    [isSecurityOnlyUser]
  );

  const managementItems = useMemo(
    () => [
      ...(canAccessManager
        ? [{ text: 'Manager Dashboard', path: '/manager', icon: <SupervisorAccountOutlinedIcon /> }]
        : []),
      ...(canApproveLeaves
        ? [{ text: 'Leave Approvals', path: '/manager/approvals', icon: <FactCheckOutlinedIcon /> }]
        : []),
      ...(canViewOrganization
        ? [
            { text: 'Employees', path: '/employees', icon: <PeopleOutlineOutlinedIcon /> },
            { text: 'Departments', path: '/departments', icon: <BusinessOutlinedIcon /> },
          ]
        : []),
    ],
    [canAccessManager, canApproveLeaves, canViewOrganization]
  );

  const adminItems = useMemo(
    () => [
      ...(canAccessSecurityGovernance
        ? [{ text: 'Admin Dashboard', path: '/admin', icon: <ShieldOutlinedIcon /> }]
        : []),
      ...(canManageLeaveConfig
        ? [
            { text: 'Leave Types', path: '/admin/leave-types', icon: <CategoryOutlinedIcon /> },
            {
              text: 'Leave Balances',
              path: '/admin/leave-balances',
              icon: <AccountBalanceWalletOutlinedIcon />,
            },
          ]
        : []),
      ...(canAccessSecurityGovernance
        ? [
            {
              text: isAdminUser ? 'Roles & Permissions' : 'Account Lockouts',
              path: '/admin/roles-permissions',
              icon: <SecurityOutlinedIcon />,
            },
          ]
        : []),
    ],
    [canAccessSecurityGovernance, canManageLeaveConfig, isAdminUser]
  );

  const handleNavigation = useCallback(
    (path: string) => {
      navigate(path);
      onClose();
    },
    [navigate, onClose]
  );

  const handleLogout = useCallback(async () => {
    await logout();
    navigate('/login', { replace: true, state: null });
    onClose();
  }, [logout, navigate, onClose]);

  const renderNavItem = (item: { text: string; path: string; icon: React.ReactNode }) => {
    const isSelected = location.pathname === item.path;
    return (
      <ListItem key={item.text} disablePadding sx={{ display: 'block' }}>
        <ListItemButton
          selected={isSelected}
          aria-current={isSelected ? 'page' : undefined}
          onClick={() => handleNavigation(item.path)}
          sx={{
            mb: 0.75,
            borderRadius: '6px',
            position: 'relative',
            backgroundColor: isSelected ? 'rgba(184, 151, 108, 0.12)' : 'transparent',
            color: isSelected ? '#16181B' : '#4B5563',
            fontWeight: isSelected ? 600 : 400,
            borderLeft: isSelected ? '3px solid #B8976C' : '3px solid transparent',
            transition: 'all 0.2s ease',
            '&:hover': {
              backgroundColor: isSelected ? 'rgba(184, 151, 108, 0.16)' : 'rgba(17, 19, 21, 0.04)',
              color: '#16181B',
            },
          }}
        >
          <ListItemIcon
            sx={{
              color: isSelected ? '#785B33' : '#5A616D',
              minWidth: 40,
            }}
          >
            {item.icon}
          </ListItemIcon>
          <ListItemText
            primary={item.text}
            primaryTypographyProps={{
              fontSize: '0.885rem',
              fontWeight: isSelected ? 600 : 500,
            }}
          />
        </ListItemButton>
      </ListItem>
    );
  };

  const primaryRole = roles[0] || 'EMPLOYEE';

  const drawerContent = (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        backgroundColor: '#FAF9F6', // Porcelain alabaster
        borderRight: '1px solid #EAE6DF',
      }}
    >
      {/* Brand Header */}
      <Toolbar sx={{ px: 3, minHeight: '64px !important' }}>
        <Typography
          variant="subtitle2"
          sx={{
            fontWeight: 700,
            color: '#785B33',
            letterSpacing: '0.14em',
            textTransform: 'uppercase',
            fontSize: '0.725rem',
          }}
        >
          Navigation Menu
        </Typography>
      </Toolbar>

      <Divider sx={{ borderColor: '#EAE6DF' }} />

      {/* Main Navigation Sections */}
      <Box sx={{ px: 1.5, py: 2.5, flexGrow: 1, overflowY: 'auto' }}>
        <List disablePadding aria-label="General navigation">
          {navItems.map(renderNavItem)}
        </List>

        {[
          { id: 'management', label: 'Management', items: managementItems },
          { id: 'administration', label: 'Administration', items: adminItems },
        ]
          .filter((section) => section.items.length > 0)
          .map((section) => (
            <Box key={section.id}>
              <Divider sx={{ my: 1.5, borderColor: '#EAE6DF' }} />
              <Typography
                id={`nav-section-${section.id}`}
                variant="caption"
                sx={{
                  px: 1.5,
                  pb: 0.75,
                  display: 'block',
                  color: '#785B33',
                  fontWeight: 700,
                  fontSize: '0.675rem',
                  letterSpacing: '0.12em',
                  textTransform: 'uppercase',
                }}
              >
                {section.label}
              </Typography>
              <List disablePadding aria-labelledby={`nav-section-${section.id}`}>
                {section.items.map(renderNavItem)}
              </List>
            </Box>
          ))}
      </Box>

      <Divider sx={{ borderColor: '#EAE6DF' }} />

      {/* Bottom Session Info & Sign Out */}
      <Box sx={{ p: 2 }}>
        <Box
          sx={{
            backgroundColor: '#FFFFFF',
            border: '1px solid #EAE6DF',
            borderRadius: 1.5,
            p: 1.5,
            mb: 1.5,
          }}
        >
          <Typography
            variant="caption"
            sx={{
              color: '#6B7280',
              fontWeight: 600,
              fontSize: '0.675rem',
              letterSpacing: '0.08em',
              display: 'block',
              mb: 0.5,
            }}
          >
            ACTIVE ACCOUNT ROLE
          </Typography>
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
            <Chip
              icon={<AdminPanelSettingsOutlinedIcon style={{ fontSize: 14 }} />}
              label={primaryRole}
              size="small"
              sx={{
                backgroundColor: '#111315',
                color: '#FAF9F6',
                fontWeight: 600,
                fontSize: '0.7rem',
                height: 22,
              }}
            />
          </Box>
          <Typography
            variant="caption"
            noWrap
            sx={{
              color: '#4B5563',
              display: 'block',
              mt: 0.75,
              fontSize: '0.725rem',
            }}
          >
            {user?.email || 'Authenticated User'}
          </Typography>
        </Box>

        <ListItemButton
          onClick={handleLogout}
          sx={{
            borderRadius: '6px',
            color: '#8C2D2D',
            '&:hover': {
              backgroundColor: '#FAF0F0',
            },
          }}
        >
          <ListItemIcon sx={{ color: '#8C2D2D', minWidth: 36 }}>
            <LogoutOutlinedIcon fontSize="small" />
          </ListItemIcon>
          <ListItemText
            primary="Sign Out"
            primaryTypographyProps={{
              fontSize: '0.885rem',
              fontWeight: 500,
            }}
          />
        </ListItemButton>
      </Box>
    </Box>
  );

  return (
    <Box
      component="nav"
      sx={{ width: { md: SIDEBAR_WIDTH }, flexShrink: { md: 0 } }}
      aria-label="Primary navigation"
    >
      {/* Mobile Drawer */}
      <Drawer
        id="mobile-navigation-drawer"
        variant="temporary"
        open={mobileOpen}
        onClose={onClose}
        PaperProps={{ 'aria-label': 'Mobile navigation menu' }}
        sx={{
          display: { xs: 'block', md: 'none' },
          '& .MuiDrawer-paper': {
            boxSizing: 'border-box',
            width: SIDEBAR_WIDTH,
          },
        }}
      >
        {drawerContent}
      </Drawer>

      {/* Desktop Persistent Drawer */}
      <Drawer
        variant="permanent"
        sx={{
          display: { xs: 'none', md: 'block' },
          '& .MuiDrawer-paper': {
            boxSizing: 'border-box',
            width: SIDEBAR_WIDTH,
          },
        }}
        open
      >
        {drawerContent}
      </Drawer>
    </Box>
  );
});

export default Sidebar;
