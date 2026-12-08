import React, { useCallback, useEffect, useState } from 'react';
import { Alert, Box, Card, Tab, Tabs, TextField, MenuItem, Grid, Typography, Stack, Button, CircularProgress } from '@mui/material';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import apiClient from '../api/client';
import { useAuth } from '../context/AuthContext';
import { Department, DepartmentHierarchy, Employee } from '../types';
import { fetchAllEmployeesDirectory, parseApiError } from '../utils/organizationUtils';
import { useNotification } from '../context/NotificationContext';
import PageHeader from '../components/common/PageHeader';
import EmployeeDetailModal, {
  DeleteEmployeeDialog,
} from '../components/organization/EmployeeDetailModal';
import EmployeeFormDialog from '../components/organization/EmployeeFormDialog';
import ManagerAssignDialog, {
  ManagerAssignmentTarget,
} from '../components/organization/ManagerAssignDialog';
import {
  EmployeeHierarchyPanel,
  OrganizationHierarchyExplorer,
} from '../components/organization/HierarchyTreeView';

type HierarchyTab = 'MY_CHAIN' | 'ORG_TREE';

export const OrgHierarchy: React.FC = () => {
  const { employee: currentEmployee, isAdmin, isHR, hasAnyRole } = useAuth();
  const { showError } = useNotification();

  const canViewOrgTree = hasAnyRole(['ADMIN', 'HR', 'MANAGER']);
  const canManage = isAdmin || isHR;

  const [activeTab, setActiveTab] = useState<HierarchyTab>('MY_CHAIN');
  const [focusedEmployeeId, setFocusedEmployeeId] = useState<number | 'me'>(
    currentEmployee?.id || 'me'
  );
  const [departments, setDepartments] = useState<Department[]>([]);
  const [hierarchies, setHierarchies] = useState<DepartmentHierarchy[]>([]);
  const [candidateManagers, setCandidateManagers] = useState<Employee[]>([]);
  const [selectedDeptId, setSelectedDeptId] = useState<number | 'ALL'>('ALL');
  const [loadingOrg, setLoadingOrg] = useState<boolean>(false);
  const [directoryWarning, setDirectoryWarning] = useState<string | null>(null);

  // Interactive modals when clicking members inside Org Tree (for privileged roles)
  const [detailEmployee, setDetailEmployee] = useState<Employee | null>(null);
  const [editEmployee, setEditEmployee] = useState<Employee | null>(null);
  const [empFormOpen, setEmpFormOpen] = useState<boolean>(false);
  const [assignTarget, setAssignTarget] = useState<ManagerAssignmentTarget>(null);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);

  const loadOrgHierarchy = useCallback(async () => {
    if (!canViewOrgTree) return;
    setLoadingOrg(true);
    setDirectoryWarning(null);
    try {
      const [deptRes, treeRes, allEmployees] = await Promise.all([
        apiClient.get<Department[]>('/api/departments'),
        apiClient.get<DepartmentHierarchy[]>('/api/departments/hierarchy'),
        fetchAllEmployeesDirectory().catch((empErr) => {
          const parsed = parseApiError(empErr, 'Unable to load full employee directory for manager actions.');
          setDirectoryWarning(parsed.message);
          return [] as Employee[];
        }),
      ]);
      setDepartments(deptRes.data || []);
      setHierarchies(treeRes.data || []);
      setCandidateManagers(allEmployees);
    } catch (err) {
      const parsed = parseApiError(err, 'Unable to load organizational hierarchy.');
      showError(parsed.message);
    } finally {
      setLoadingOrg(false);
    }
  }, [canViewOrgTree, showError]);

  useEffect(() => {
    if (canViewOrgTree) {
      loadOrgHierarchy();
    }
  }, [canViewOrgTree, loadOrgHierarchy]);

  useEffect(() => {
    // System admin without an associated Employee record lands cleanly on Organization Tree
    if (canViewOrgTree && !currentEmployee?.id && activeTab === 'MY_CHAIN') {
      setActiveTab('ORG_TREE');
    }
  }, [canViewOrgTree, currentEmployee, activeTab]);

  return (
    <Box>
      <PageHeader
        category="ORGANIZATIONAL STRUCTURE"
        title="Organization Hierarchy"
        subtitle="Explore reporting chains, direct team spans, and corporate department structures."
        action={
          canViewOrgTree ? (
            <Button
              variant="outlined"
              size="small"
              startIcon={loadingOrg ? <CircularProgress size={14} /> : <RefreshOutlinedIcon />}
              onClick={loadOrgHierarchy}
              disabled={loadingOrg}
              sx={{ borderColor: '#D6CFC2', color: '#111315' }}
            >
              Refresh Tree
            </Button>
          ) : undefined
        }
      />

      {directoryWarning && (
        <Alert severity="warning" sx={{ mb: 2.5, borderRadius: '8px' }}>
          {directoryWarning}
        </Alert>
      )}

      <Card
        elevation={0}
        sx={{
          border: '1px solid #EAE6DF',
          borderRadius: '12px',
          overflow: 'hidden',
          backgroundColor: '#FFFFFF',
        }}
      >
        <Box sx={{ borderBottom: '1px solid #EAE6DF', px: 2.5, backgroundColor: '#FAF9F6' }}>
          <Tabs
            value={activeTab}
            onChange={(_e, val: HierarchyTab) => setActiveTab(val)}
            sx={{
              '& .MuiTab-root': {
                textTransform: 'none',
                fontWeight: 600,
                fontSize: '0.9rem',
                color: '#6B7280',
              },
              '& .Mui-selected': { color: '#111315' },
              '& .MuiTabs-indicator': { backgroundColor: '#B8976C', height: 2.5 },
            }}
          >
            {(currentEmployee?.id || focusedEmployeeId !== 'me') && (
              <Tab
                label={
                  focusedEmployeeId !== 'me' && focusedEmployeeId !== currentEmployee?.id
                    ? 'Employee Reporting Chain'
                    : 'My Reporting Line'
                }
                value="MY_CHAIN"
              />
            )}
            {canViewOrgTree && <Tab label="Department & Team Trees" value="ORG_TREE" />}
          </Tabs>
        </Box>

        {activeTab === 'MY_CHAIN' && (
          <Box sx={{ p: 3, backgroundColor: '#FAF9F6' }}>
            <EmployeeHierarchyPanel
              initialTarget={focusedEmployeeId}
              onInspectProfile={canViewOrgTree ? (emp) => setDetailEmployee(emp) : undefined}
            />
          </Box>
        )}

        {activeTab === 'ORG_TREE' && canViewOrgTree && (
          <Box sx={{ p: 3, backgroundColor: '#FAF9F6' }}>
            <Box
              sx={{
                p: 2.25,
                mb: 2.5,
                backgroundColor: '#FFFFFF',
                border: '1px solid #EAE6DF',
                borderRadius: '10px',
              }}
            >
              <Grid container spacing={2} alignItems="center">
                <Grid item xs={12} md={5}>
                  <TextField
                    select
                    fullWidth
                    size="small"
                    label="Filter Department"
                    value={String(selectedDeptId)}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedDeptId(val === 'ALL' ? 'ALL' : Number(val));
                    }}
                  >
                    <MenuItem value="ALL">All Departments</MenuItem>
                    {departments.map((d) => (
                      <MenuItem key={d.id} value={String(d.id)}>
                        {d.name}
                      </MenuItem>
                    ))}
                  </TextField>
                </Grid>
                <Grid item xs={12} md={7}>
                  <Stack>
                    <Typography variant="body2" sx={{ color: '#4B5563' }}>
                      Inspect cross-department reporting spans and manager-to-team hierarchies.
                    </Typography>
                  </Stack>
                </Grid>
              </Grid>
            </Box>

            <OrganizationHierarchyExplorer
              hierarchies={hierarchies}
              loading={loadingOrg}
              canManageDepartments={canManage}
              selectedDepartmentId={selectedDeptId}
              onAssignDepartmentManager={(deptId) => {
                const match = departments.find((d) => d.id === deptId);
                if (match) setAssignTarget({ type: 'department', department: match });
              }}
              onSelectEmployeeById={(empId) => {
                const match =
                  candidateManagers.find((e) => e.id === empId) ||
                  hierarchies
                    .flatMap((h) => h.employees || [])
                    .find((e) => e.id === empId);
                if (match) setDetailEmployee(match);
              }}
            />
          </Box>
        )}
      </Card>

      {canViewOrgTree && (
        <>
          <EmployeeDetailModal
            employee={detailEmployee}
            departments={departments}
            onClose={() => setDetailEmployee(null)}
            onEdit={(emp) => {
              setEditEmployee(emp);
              setEmpFormOpen(true);
            }}
            onAssignManager={(emp) => setAssignTarget({ type: 'employee', employee: emp })}
            onViewHierarchy={(emp) => {
              setFocusedEmployeeId(emp.id);
              setActiveTab('MY_CHAIN');
            }}
            onDeleteRequest={(emp) => setDeleteTarget(emp)}
            onEmployeeUpdated={loadOrgHierarchy}
          />

          {canManage && (
            <>
              <EmployeeFormDialog
                open={empFormOpen}
                employee={editEmployee}
                departments={departments}
                candidateManagers={candidateManagers}
                onClose={() => {
                  setEmpFormOpen(false);
                  setEditEmployee(null);
                }}
                onSaved={loadOrgHierarchy}
              />

              <ManagerAssignDialog
                target={assignTarget}
                candidateManagers={candidateManagers}
                onClose={() => setAssignTarget(null)}
                onAssigned={loadOrgHierarchy}
              />

              <DeleteEmployeeDialog
                employee={deleteTarget}
                onClose={() => setDeleteTarget(null)}
                onDeleted={loadOrgHierarchy}
              />
            </>
          )}
        </>
      )}
    </Box>
  );
};

export default OrgHierarchy;
