import React, { Suspense, lazy } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import ProtectedRoute from './ProtectedRoute';
import MainLayout from '../components/layout/MainLayout';
import LoadingSpinner from '../components/common/LoadingSpinner';

const Login = lazy(() => import('../pages/Login'));
const Dashboard = lazy(() => import('../pages/Dashboard'));
const ApplyLeave = lazy(() => import('../pages/ApplyLeave'));
const MyLeaves = lazy(() => import('../pages/MyLeaves'));
const Profile = lazy(() => import('../pages/Profile'));
const ManagerDashboard = lazy(() => import('../pages/ManagerDashboard'));
const LeaveApprovals = lazy(() => import('../pages/LeaveApprovals'));
const EmployeeManagement = lazy(() => import('../pages/EmployeeManagement'));
const DepartmentManagement = lazy(() => import('../pages/DepartmentManagement'));
const OrgHierarchy = lazy(() => import('../pages/OrgHierarchy'));
const AdminDashboard = lazy(() => import('../pages/AdminDashboard'));
const LeaveTypeManagement = lazy(() => import('../pages/LeaveTypeManagement'));
const LeaveBalanceManagement = lazy(() => import('../pages/LeaveBalanceManagement'));
const RolesPermissions = lazy(() => import('../pages/RolesPermissions'));
const Unauthorized = lazy(() => import('../pages/Unauthorized'));
const NotFound = lazy(() => import('../pages/NotFound'));

const RoleDefaultRedirect: React.FC = () => {
  const { isAdmin, isHR, isManager, isEmployee, hasRole } = useAuth();
  if (!isEmployee && !isAdmin) {
    if (isManager) return <Navigate to="/manager" replace />;
    if (isHR) return <Navigate to="/manager/approvals" replace />;
    if (hasRole('SECURITY_OFFICER')) return <Navigate to="/admin" replace />;
  }
  return <Navigate to="/dashboard" replace />;
};

export const AppRoutes: React.FC = () => {
  return (
    <Suspense fallback={<LoadingSpinner message="Loading module..." minHeight="80vh" />}>
      <Routes>
      {/* Public Authentication Route */}
      <Route path="/login" element={<Login />} />

      {/* Standalone Unauthorized Error Route */}
      <Route path="/unauthorized" element={<Unauthorized />} />

      {/* Protected Routes wrapped in MainLayout */}
      <Route
        path="/"
        element={
          <ProtectedRoute>
            <MainLayout />
          </ProtectedRoute>
        }
      >
        <Route index element={<RoleDefaultRedirect />} />
        
        {/* Core Employee & Organization Routes */}
        <Route path="dashboard" element={<Dashboard />} />
        
        <Route
          path="apply-leave"
          element={
            <ProtectedRoute allowedRoles={['EMPLOYEE', 'MANAGER', 'HR', 'ADMIN']}>
              <ApplyLeave />
            </ProtectedRoute>
          }
        />
        
        <Route
          path="my-leaves"
          element={
            <ProtectedRoute allowedRoles={['EMPLOYEE', 'MANAGER', 'HR', 'ADMIN']}>
              <MyLeaves />
            </ProtectedRoute>
          }
        />
        
        <Route
          path="profile"
          element={
            <ProtectedRoute allowedRoles={['EMPLOYEE', 'MANAGER', 'HR', 'ADMIN', 'SECURITY_OFFICER']}>
              <Profile />
            </ProtectedRoute>
          }
        />

        {/* Manager & Approval Workflow Routes */}
        <Route
          path="manager"
          element={
            <ProtectedRoute allowedRoles={['MANAGER', 'ADMIN']}>
              <ManagerDashboard />
            </ProtectedRoute>
          }
        />

        <Route
          path="manager/approvals"
          element={
            <ProtectedRoute allowedRoles={['MANAGER', 'HR', 'ADMIN']}>
              <LeaveApprovals />
            </ProtectedRoute>
          }
        />

        {/* Employee, Department & Hierarchy Modules */}
        <Route
          path="employees"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HR', 'MANAGER']}>
              <EmployeeManagement />
            </ProtectedRoute>
          }
        />

        <Route
          path="departments"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HR', 'MANAGER']}>
              <DepartmentManagement />
            </ProtectedRoute>
          }
        />

        <Route
          path="hierarchy"
          element={
            <ProtectedRoute allowedRoles={['EMPLOYEE', 'MANAGER', 'HR', 'ADMIN']}>
              <OrgHierarchy />
            </ProtectedRoute>
          }
        />

        {/* Leave Policies, Balances & Administration Modules */}
        <Route
          path="admin"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'SECURITY_OFFICER']}>
              <AdminDashboard />
            </ProtectedRoute>
          }
        />

        <Route
          path="admin/leave-types"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HR']}>
              <LeaveTypeManagement />
            </ProtectedRoute>
          }
        />

        <Route
          path="admin/leave-balances"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'HR']}>
              <LeaveBalanceManagement />
            </ProtectedRoute>
          }
        />

        <Route
          path="admin/roles-permissions"
          element={
            <ProtectedRoute allowedRoles={['ADMIN', 'SECURITY_OFFICER']}>
              <RolesPermissions />
            </ProtectedRoute>
          }
        />
      </Route>

        {/* 404 Fallback */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Suspense>
  );
};

export default AppRoutes;
