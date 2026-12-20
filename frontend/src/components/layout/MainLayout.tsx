import React, { Suspense, useCallback, useState } from 'react';
import { Box, Container } from '@mui/material';
import { Outlet } from 'react-router-dom';
import Header from './Header';
import Sidebar, { SIDEBAR_WIDTH } from './Sidebar';
import LoadingSpinner from '../common/LoadingSpinner';

export const MainLayout: React.FC = () => {
  const [mobileOpen, setMobileOpen] = useState(false);

  const handleToggleSidebar = useCallback(() => {
    setMobileOpen((prev) => !prev);
  }, []);

  const handleCloseSidebar = useCallback(() => {
    setMobileOpen(false);
  }, []);

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', backgroundColor: '#FAF9F6', overflowX: 'hidden' }}>
      {/* Keyboard Skip Link */}
      <Box
        component="a"
        href="#main-content"
        sx={{
          position: 'fixed',
          top: -9999,
          left: 16,
          zIndex: 1500,
          px: 2,
          py: 1,
          borderRadius: 1.5,
          backgroundColor: '#111315',
          color: '#FAF9F6',
          border: '2px solid #C5A880',
          fontWeight: 600,
          fontSize: '0.85rem',
          textDecoration: 'none',
          '&:focus, &:focus-visible': {
            top: 12,
            outline: '2px solid #C5A880',
            outlineOffset: '2px',
          },
        }}
      >
        Skip to main content
      </Box>

      {/* Sidebar Navigation Drawer */}
      <Sidebar mobileOpen={mobileOpen} onClose={handleCloseSidebar} />

      {/* Main Content Area */}
      <Box
        sx={{
          flexGrow: 1,
          display: 'flex',
          flexDirection: 'column',
          width: { xs: '100%', md: `calc(100% - ${SIDEBAR_WIDTH}px)` },
          minWidth: 0,
          minHeight: '100vh',
        }}
      >
        {/* Top Header */}
        <Header onToggleSidebar={handleToggleSidebar} mobileOpen={mobileOpen} />

        {/* Dynamic Route View Container */}
        <Box
          id="main-content"
          component="main"
          tabIndex={-1}
          sx={{
            flexGrow: 1,
            py: { xs: 2.5, sm: 3.5 },
            px: { xs: 2, sm: 3 },
            outline: 'none',
          }}
        >
          <Container maxWidth="lg" disableGutters>
            <Suspense fallback={<LoadingSpinner message="Loading workspace module..." minHeight="60vh" />}>
              <Outlet />
            </Suspense>
          </Container>
        </Box>
      </Box>
    </Box>
  );
};

export default MainLayout;
