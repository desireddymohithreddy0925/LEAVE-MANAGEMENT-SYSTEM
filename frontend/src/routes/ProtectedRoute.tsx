import React, { Suspense, lazy } from 'react';
import { Navigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import LoadingSpinner from '../components/common/LoadingSpinner';
import { RoleType } from '../types';

const Unauthorized = lazy(() => import('../pages/Unauthorized'));

interface ProtectedRouteProps {
  children: React.ReactElement;
  allowedRoles?: Array<RoleType | string>;
}

export const ProtectedRoute: React.FC<ProtectedRouteProps> = ({ children, allowedRoles }) => {
  const { isAuthenticated, isLoading, hasAnyRole, suppressRedirectFrom } = useAuth();
  const location = useLocation();

  if (isLoading) {
    return <LoadingSpinner message="Verifying authentication credentials and roles..." minHeight="80vh" />;
  }

  if (!isAuthenticated) {
    return suppressRedirectFrom ? (
      <Navigate to="/login" replace />
    ) : (
      <Navigate to="/login" state={{ from: location }} replace />
    );
  }

  // If specific roles are required, verify user has at least one of them
  if (allowedRoles && allowedRoles.length > 0 && !hasAnyRole(allowedRoles)) {
    return (
      <Suspense fallback={<LoadingSpinner message="Loading authorization notice..." minHeight="60vh" />}>
        <Unauthorized allowedRoles={allowedRoles as string[]} />
      </Suspense>
    );
  }

  return children;
};

export default ProtectedRoute;
