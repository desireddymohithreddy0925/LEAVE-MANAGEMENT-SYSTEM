import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Box,
  Card,
  Typography,
  Stack,
  Chip,
  Avatar,
  CircularProgress,
  Alert,
  Button,
  IconButton,
  Grid,
  Collapse,
  Divider,
  Tooltip,
} from '@mui/material';
import AccountTreeOutlinedIcon from '@mui/icons-material/AccountTreeOutlined';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import BusinessOutlinedIcon from '@mui/icons-material/BusinessOutlined';
import SupervisorAccountOutlinedIcon from '@mui/icons-material/SupervisorAccountOutlined';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import RefreshOutlinedIcon from '@mui/icons-material/RefreshOutlined';
import RestartAltOutlinedIcon from '@mui/icons-material/RestartAltOutlined';
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined';
import PersonOutlineOutlinedIcon from '@mui/icons-material/PersonOutlineOutlined';
import apiClient from '../../api/client';
import { DepartmentHierarchy, Employee, EmployeeHierarchy, TeamHierarchy } from '../../types';
import { formatEmployeeName, getEmployeeInitials, parseApiError } from '../../utils/organizationUtils';

interface EmployeeNodeCardProps {
  employee: Employee;
  variant: 'ancestor' | 'focused' | 'report';
  subtitle?: string;
  onClick?: () => void;
}

const EmployeeNodeCard: React.FC<EmployeeNodeCardProps> = ({
  employee,
  variant,
  subtitle,
  onClick,
}) => {
  const isFocused = variant === 'focused';
  const isActive = employee.status === 'ACTIVE';

  return (
    <Box
      onClick={onClick}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
      aria-label={onClick ? `Focus hierarchy on ${formatEmployeeName(employee)}` : undefined}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      sx={{
        p: 2,
        borderRadius: '10px',
        backgroundColor: isFocused ? '#111315' : '#FFFFFF',
        color: isFocused ? '#FAF9F6' : '#181A1D',
        border: isFocused ? '1.5px solid #B8976C' : '1px solid #EAE6DF',
        boxShadow: isFocused
          ? '0 10px 28px rgba(17, 19, 21, 0.14)'
          : '0 2px 8px rgba(17, 19, 21, 0.03)',
        cursor: onClick ? 'pointer' : 'default',
        transition: 'all 0.18s ease',
        '&:hover': onClick
          ? {
              borderColor: '#B8976C',
              transform: 'translateY(-1px)',
              boxShadow: '0 6px 18px rgba(17, 19, 21, 0.08)',
            }
          : undefined,
        '&:focus-visible': onClick
          ? {
              outline: '2px solid #B8976C',
              outlineOffset: '2px',
            }
          : undefined,
      }}
    >
      <Stack direction="row" spacing={1.5} alignItems="center" justifyContent="space-between">
        <Stack direction="row" spacing={1.5} alignItems="center" sx={{ minWidth: 0 }}>
          <Avatar
            sx={{
              width: isFocused ? 42 : 36,
              height: isFocused ? 42 : 36,
              fontSize: '0.85rem',
              fontWeight: 600,
              backgroundColor: isFocused ? '#B8976C' : '#F4F1EA',
              color: isFocused ? '#111315' : '#181A1D',
              border: isFocused ? 'none' : '1px solid #E5DEC9',
            }}
          >
            {getEmployeeInitials(employee)}
          </Avatar>
          <Box sx={{ minWidth: 0 }}>
            <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
              <Typography
                variant="subtitle2"
                sx={{
                  fontWeight: 600,
                  color: isFocused ? '#FAF9F6' : '#181A1D',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                }}
              >
                {formatEmployeeName(employee)}
              </Typography>
              <Chip
                size="small"
                label={employee.employeeCode}
                sx={{
                  height: 20,
                  fontSize: '0.68rem',
                  fontWeight: 600,
                  backgroundColor: isFocused ? 'rgba(255,255,255,0.12)' : '#F3F4F6',
                  color: isFocused ? '#E5D3B3' : '#4B5563',
                }}
              />
            </Stack>
            <Typography
              variant="caption"
              sx={{
                color: isFocused ? '#D1D5DB' : '#6B7280',
                display: 'block',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {subtitle || employee.email}
            </Typography>
          </Box>
        </Stack>

        <Stack direction="row" spacing={0.75} alignItems="center" flexShrink={0}>
          {employee.department?.name && (
            <Chip
              size="small"
              label={employee.department.name}
              sx={{
                height: 22,
                fontSize: '0.7rem',
                backgroundColor: isFocused ? 'rgba(184, 151, 108, 0.2)' : '#FAF9F6',
                color: isFocused ? '#F4E3B8' : '#52525B',
                border: isFocused ? '1px solid rgba(184, 151, 108, 0.45)' : '1px solid #EAE6DF',
              }}
            />
          )}
          <Chip
            size="small"
            label={employee.status}
            sx={{
              height: 22,
              fontSize: '0.68rem',
              fontWeight: 600,
              backgroundColor: isActive ? '#EBF5EE' : '#F3F4F6',
              color: isActive ? '#235A36' : '#4B5563',
            }}
          />
        </Stack>
      </Stack>
    </Box>
  );
};

interface EmployeeHierarchyPanelProps {
  /** Numeric employee ID or 'me' for current authenticated employee's own reporting tree */
  initialTarget: number | 'me';
  onInspectProfile?: (employee: Employee) => void;
}

export const EmployeeHierarchyPanel: React.FC<EmployeeHierarchyPanelProps> = ({
  initialTarget,
  onInspectProfile,
}) => {
  const [activeTarget, setActiveTarget] = useState<number | 'me'>(initialTarget);
  const [hierarchy, setHierarchy] = useState<EmployeeHierarchy | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    setActiveTarget(initialTarget);
  }, [initialTarget]);

  const loadHierarchy = useCallback(async (target: number | 'me') => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const url =
        target === 'me'
          ? '/api/employees/me/hierarchy'
          : `/api/employees/${target}/hierarchy`;
      const res = await apiClient.get<EmployeeHierarchy>(url);
      setHierarchy(res.data);
    } catch (err) {
      const parsed = parseApiError(err, 'Unable to load reporting hierarchy.');
      setErrorMsg(parsed.message);
      setHierarchy(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadHierarchy(activeTarget);
  }, [activeTarget, loadHierarchy]);

  // Backend returns reportingChain from immediate manager upward -> reverse for top-down visualization
  const topDownChain = useMemo(() => {
    if (!hierarchy?.reportingChain) return [];
    return [...hierarchy.reportingChain].reverse();
  }, [hierarchy]);

  if (loading) {
    return (
      <Box sx={{ py: 6, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.5 }}>
        <CircularProgress size={28} sx={{ color: '#B8976C' }} />
        <Typography variant="body2" sx={{ color: '#6B7280' }}>
          Mapping reporting lines...
        </Typography>
      </Box>
    );
  }

  if (errorMsg) {
    return (
      <Alert
        severity="error"
        action={
          <Button color="inherit" size="small" onClick={() => loadHierarchy(activeTarget)}>
            Retry
          </Button>
        }
        sx={{ borderRadius: '8px' }}
      >
        {errorMsg}
      </Alert>
    );
  }

  if (!hierarchy) {
    return null;
  }

  const focusedEmp = hierarchy.employee;
  const directReports = hierarchy.directReports || [];
  const isNavigatedAway = activeTarget !== initialTarget;

  return (
    <Box>
      <Stack
        direction={{ xs: 'column', sm: 'row' }}
        justifyContent="space-between"
        alignItems={{ xs: 'flex-start', sm: 'center' }}
        spacing={1.5}
        sx={{ mb: 2.5 }}
      >
        <Stack direction="row" spacing={1} alignItems="center">
          <AccountTreeOutlinedIcon sx={{ color: '#B8976C' }} />
          <Typography variant="subtitle1" sx={{ fontWeight: 600, color: '#181A1D' }}>
            Reporting Chain & Direct Span
          </Typography>
          <Chip
            size="small"
            label={`${topDownChain.length} Above · ${directReports.length} Direct`}
            sx={{
              backgroundColor: '#F4F1EA',
              color: '#8C6E45',
              fontWeight: 600,
              fontSize: '0.72rem',
            }}
          />
        </Stack>

        <Stack direction="row" spacing={1}>
          {isNavigatedAway && (
            <Button
              size="small"
              variant="outlined"
              startIcon={<RestartAltOutlinedIcon />}
              onClick={() => setActiveTarget(initialTarget)}
              sx={{ borderColor: '#D6CFC2', color: '#4B5563' }}
            >
              Reset Focus
            </Button>
          )}
          {onInspectProfile && (
            <Button
              size="small"
              variant="outlined"
              startIcon={<PersonOutlineOutlinedIcon />}
              onClick={() => onInspectProfile(focusedEmp)}
              sx={{ borderColor: '#D6CFC2', color: '#111315' }}
            >
              Open Profile
            </Button>
          )}
          <Tooltip title="Refresh hierarchy">
            <IconButton
              size="small"
              onClick={() => loadHierarchy(activeTarget)}
              aria-label="Refresh reporting hierarchy"
            >
              <RefreshOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        </Stack>
      </Stack>

      <Typography variant="caption" sx={{ color: '#6B7280', display: 'block', mb: 2 }}>
        Click any supervisor or direct report node to refocus the organizational chain.
      </Typography>

      {/* Upward Reporting Chain */}
      <Box sx={{ maxWidth: 680, mx: 'auto' }}>
        {topDownChain.length === 0 ? (
          <Box
            sx={{
              p: 1.5,
              mb: 1.5,
              borderRadius: '8px',
              border: '1px dashed #D6CFC2',
              backgroundColor: '#FFFFFF',
              textAlign: 'center',
            }}
          >
            <Typography variant="caption" sx={{ color: '#6B7280', fontWeight: 500 }}>
              Top of Reporting Line — No higher manager assigned
            </Typography>
          </Box>
        ) : (
          topDownChain.map((ancestor, idx) => (
            <React.Fragment key={ancestor.id}>
              <Box sx={{ position: 'relative' }}>
                <Typography
                  variant="caption"
                  sx={{
                    color: '#8C6E45',
                    fontWeight: 700,
                    letterSpacing: '0.06em',
                    textTransform: 'uppercase',
                    fontSize: '0.66rem',
                    mb: 0.5,
                    display: 'block',
                  }}
                >
                  {idx === 0
                    ? 'Top Executive / Root Manager'
                    : `Reporting Tier ${idx + 1}`}
                </Typography>
                <EmployeeNodeCard
                  employee={ancestor}
                  variant="ancestor"
                  subtitle={`${ancestor.email}${
                    ancestor.department?.name ? ` · ${ancestor.department.name}` : ''
                  }`}
                  onClick={() => setActiveTarget(ancestor.id)}
                />
              </Box>
              <Box sx={{ display: 'flex', justifyContent: 'center', py: 0.75 }}>
                <Stack alignItems="center" spacing={0}>
                  <Box sx={{ width: '2px', height: 10, backgroundColor: '#B8976C' }} />
                  <ArrowDownwardIcon sx={{ fontSize: 16, color: '#B8976C' }} />
                </Stack>
              </Box>
            </React.Fragment>
          ))
        )}

        {/* Focused Employee */}
        <Box>
          <Typography
            variant="caption"
            sx={{
              color: '#111315',
              fontWeight: 700,
              letterSpacing: '0.08em',
              textTransform: 'uppercase',
              fontSize: '0.68rem',
              mb: 0.5,
              display: 'block',
            }}
          >
            Focused Employee
          </Typography>
          <EmployeeNodeCard
            employee={focusedEmp}
            variant="focused"
            subtitle={`${focusedEmp.email}${
              focusedEmp.managerName ? ` · Reports to ${focusedEmp.managerName}` : ''
            }`}
          />
        </Box>

        {/* Connector to Direct Reports */}
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 1 }}>
          <Stack alignItems="center">
            <Box sx={{ width: '2px', height: 14, backgroundColor: '#B8976C' }} />
            <ArrowDownwardIcon sx={{ fontSize: 16, color: '#B8976C' }} />
          </Stack>
        </Box>

        {/* Direct Reports */}
        <Box
          sx={{
            p: 2.25,
            borderRadius: '10px',
            backgroundColor: '#FFFFFF',
            border: '1px solid #EAE6DF',
          }}
        >
          <Stack direction="row" justifyContent="space-between" alignItems="center" sx={{ mb: 1.5 }}>
            <Typography
              variant="overline"
              sx={{ color: '#8C6E45', fontWeight: 700, letterSpacing: '0.09em' }}
            >
              Direct Reports ({directReports.length})
            </Typography>
          </Stack>

          {directReports.length === 0 ? (
            <Typography variant="body2" sx={{ color: '#6B7280', fontStyle: 'italic' }}>
              Individual contributor — no employees currently report directly to{' '}
              {formatEmployeeName(focusedEmp)}.
            </Typography>
          ) : (
            <Grid container spacing={1.5}>
              {directReports.map((report) => (
                <Grid item xs={12} sm={6} key={report.id}>
                  <EmployeeNodeCard
                    employee={report}
                    variant="report"
                    onClick={() => setActiveTarget(report.id)}
                  />
                </Grid>
              ))}
            </Grid>
          )}
        </Box>
      </Box>
    </Box>
  );
};

/* ---------- Recursive Team & Department Hierarchy Visualization ---------- */

const collectEmployeesInTeam = (team: TeamHierarchy, ids: Set<number>, visitedManagers: Set<number>) => {
  if (!team || visitedManagers.has(team.managerId)) return;
  visitedManagers.add(team.managerId);
  ids.add(team.managerId);
  (team.directReports || []).forEach((emp) => ids.add(emp.id));
  (team.subordinateTeams || []).forEach((sub) =>
    collectEmployeesInTeam(sub, ids, visitedManagers)
  );
};

interface RecursiveTeamBranchProps {
  team: TeamHierarchy;
  depth?: number;
  onSelectEmployeeId?: (employeeId: number) => void;
}

const RecursiveTeamBranch: React.FC<RecursiveTeamBranchProps> = ({
  team,
  depth = 0,
  onSelectEmployeeId,
}) => {
  const [expanded, setExpanded] = useState(depth < 2);
  const subManagerIds = useMemo(
    () => new Set((team.subordinateTeams || []).map((t) => t.managerId)),
    [team.subordinateTeams]
  );

  // Separate leaf direct reports from subordinate managers (who render as nested branches below)
  const leafReports = useMemo(
    () => (team.directReports || []).filter((emp) => !subManagerIds.has(emp.id)),
    [team.directReports, subManagerIds]
  );

  return (
    <Box
      sx={{
        ml: depth > 0 ? { xs: 1.5, sm: 3 } : 0,
        pl: depth > 0 ? 2 : 0,
        borderLeft: depth > 0 ? '2px solid #E5D3B3' : 'none',
        mt: depth > 0 ? 1.5 : 0,
      }}
    >
      <Box
        sx={{
          p: 1.75,
          borderRadius: '8px',
          backgroundColor: depth === 0 ? '#FAF9F6' : '#FFFFFF',
          border: '1px solid #EAE6DF',
        }}
      >
        <Stack direction="row" alignItems="center" justifyContent="space-between" spacing={1}>
          <Stack
            direction="row"
            spacing={1.25}
            alignItems="center"
            onClick={() => onSelectEmployeeId && onSelectEmployeeId(team.managerId)}
            sx={{ cursor: onSelectEmployeeId ? 'pointer' : 'default', minWidth: 0 }}
          >
            <Avatar
              sx={{
                width: 32,
                height: 32,
                fontSize: '0.78rem',
                fontWeight: 600,
                backgroundColor: '#111315',
                color: '#FAF9F6',
              }}
            >
              {team.managerName
                ?.split(' ')
                .map((n) => n.charAt(0))
                .join('')
                .slice(0, 2)
                .toUpperCase() || 'M'}
            </Avatar>
            <Box sx={{ minWidth: 0 }}>
              <Stack direction="row" spacing={1} alignItems="center" flexWrap="wrap">
                <Typography variant="subtitle2" sx={{ fontWeight: 600, color: '#181A1D' }}>
                  {team.managerName}
                </Typography>
                <Chip
                  size="small"
                  label={depth === 0 ? 'Team Lead / Head' : 'Sub-Team Lead'}
                  sx={{
                    height: 19,
                    fontSize: '0.66rem',
                    fontWeight: 600,
                    backgroundColor: '#FDF8EB',
                    color: '#8C6B1C',
                    border: '1px solid #F4E3B8',
                  }}
                />
              </Stack>
              {team.managerEmail && (
                <Typography variant="caption" sx={{ color: '#6B7280', display: 'block' }}>
                  {team.managerEmail}
                </Typography>
              )}
            </Box>
          </Stack>

          <Stack direction="row" spacing={1} alignItems="center">
            <Chip
              size="small"
              label={`${team.totalTeamSize} ${team.totalTeamSize === 1 ? 'report' : 'reports'}`}
              sx={{
                height: 22,
                fontSize: '0.7rem',
                backgroundColor: '#FFFFFF',
                border: '1px solid #EAE6DF',
                color: '#4B5563',
              }}
            />
            {(leafReports.length > 0 || (team.subordinateTeams || []).length > 0) && (
              <IconButton
                size="small"
                onClick={() => setExpanded((prev) => !prev)}
                aria-label={expanded ? 'Collapse subordinate teams' : 'Expand subordinate teams'}
                aria-expanded={expanded}
              >
                {expanded ? <ExpandLessIcon fontSize="small" /> : <ExpandMoreIcon fontSize="small" />}
              </IconButton>
            )}
          </Stack>
        </Stack>

        <Collapse in={expanded} unmountOnExit>
          {leafReports.length > 0 && (
            <Stack
              direction="row"
              spacing={1}
              flexWrap="wrap"
              useFlexGap
              sx={{ mt: 1.5, pt: 1.25, borderTop: '1px dashed #EAE6DF' }}
            >
              {leafReports.map((emp) => (
                <Chip
                  key={emp.id}
                  avatar={<Avatar sx={{ fontSize: '0.65rem' }}>{getEmployeeInitials(emp)}</Avatar>}
                  label={`${formatEmployeeName(emp)} · ${emp.employeeCode}`}
                  onClick={onSelectEmployeeId ? () => onSelectEmployeeId(emp.id) : undefined}
                  size="small"
                  sx={{
                    backgroundColor: '#FFFFFF',
                    border: '1px solid #EAE6DF',
                    color: '#181A1D',
                    '&:hover': onSelectEmployeeId
                      ? { borderColor: '#B8976C', backgroundColor: '#FAF9F6' }
                      : undefined,
                  }}
                />
              ))}
            </Stack>
          )}

          {(team.subordinateTeams || []).map((subTeam) => (
            <RecursiveTeamBranch
              key={`${team.managerId}-${subTeam.managerId}`}
              team={subTeam}
              depth={depth + 1}
              onSelectEmployeeId={onSelectEmployeeId}
            />
          ))}
        </Collapse>
      </Box>
    </Box>
  );
};

interface OrganizationHierarchyExplorerProps {
  hierarchies: DepartmentHierarchy[];
  loading?: boolean;
  canManageDepartments?: boolean;
  selectedDepartmentId?: number | 'ALL';
  onAssignDepartmentManager?: (departmentId: number) => void;
  onSelectEmployee?: (employee: Employee) => void;
  onSelectEmployeeById?: (employeeId: number) => void;
}

export const OrganizationHierarchyExplorer: React.FC<OrganizationHierarchyExplorerProps> = ({
  hierarchies,
  loading = false,
  canManageDepartments = false,
  selectedDepartmentId = 'ALL',
  onAssignDepartmentManager,
  onSelectEmployee,
  onSelectEmployeeById,
}) => {
  const visibleHierarchies = useMemo(() => {
    if (selectedDepartmentId === 'ALL') return hierarchies;
    return hierarchies.filter((h) => h.departmentId === selectedDepartmentId);
  }, [hierarchies, selectedDepartmentId]);

  const handleEmployeeIdClick = (employeeId: number) => {
    if (onSelectEmployeeById) {
      onSelectEmployeeById(employeeId);
      return;
    }
    if (onSelectEmployee) {
      for (const dept of hierarchies) {
        const match =
          dept.employees?.find((e) => e.id === employeeId) ||
          (dept.manager?.id === employeeId ? dept.manager : undefined);
        if (match) {
          onSelectEmployee(match);
          return;
        }
      }
    }
  };

  if (loading) {
    return (
      <Box sx={{ py: 6, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1.5 }}>
        <CircularProgress size={28} sx={{ color: '#B8976C' }} />
        <Typography variant="body2" sx={{ color: '#6B7280' }}>
          Building organizational tree...
        </Typography>
      </Box>
    );
  }

  if (visibleHierarchies.length === 0) {
    return (
      <Card
        elevation={0}
        sx={{ p: 4, border: '1px solid #EAE6DF', borderRadius: '10px', textAlign: 'center' }}
      >
        <Typography variant="body1" sx={{ fontWeight: 600, color: '#181A1D', mb: 0.5 }}>
          No Department Hierarchies Found
        </Typography>
        <Typography variant="body2" sx={{ color: '#6B7280' }}>
          Create departments and assign department managers to visualize organizational reporting trees.
        </Typography>
      </Card>
    );
  }

  return (
    <Stack spacing={2.5}>
      {visibleHierarchies.map((dept) => {
        const coveredEmployeeIds = new Set<number>();
        const visited = new Set<number>();
        (dept.teams || []).forEach((team) =>
          collectEmployeesInTeam(team, coveredEmployeeIds, visited)
        );
        const additionalMembers = (dept.employees || []).filter(
          (emp) => !coveredEmployeeIds.has(emp.id)
        );

        return (
          <Card
            key={dept.departmentId}
            elevation={0}
            sx={{
              border: '1px solid #EAE6DF',
              borderRadius: '12px',
              overflow: 'hidden',
              backgroundColor: '#FFFFFF',
            }}
          >
            {/* Department Header Strip */}
            <Box
              sx={{
                px: 2.5,
                py: 2,
                backgroundColor: '#111315',
                color: '#FAF9F6',
                display: 'flex',
                flexDirection: { xs: 'column', sm: 'row' },
                alignItems: { xs: 'flex-start', sm: 'center' },
                justifyContent: 'space-between',
                gap: 1.5,
              }}
            >
              <Stack direction="row" spacing={1.5} alignItems="center">
                <Box
                  sx={{
                    width: 36,
                    height: 36,
                    borderRadius: '8px',
                    backgroundColor: 'rgba(184, 151, 108, 0.16)',
                    border: '1px solid rgba(184, 151, 108, 0.35)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: '#C8A882',
                  }}
                >
                  <BusinessOutlinedIcon fontSize="small" />
                </Box>
                <Box>
                  <Typography
                    variant="h6"
                    sx={{
                      color: '#FAF9F6',
                      fontFamily: '"Playfair Display", Georgia, serif',
                      fontSize: '1.08rem',
                      lineHeight: 1.2,
                    }}
                  >
                    {dept.departmentName}
                  </Typography>
                  <Typography variant="caption" sx={{ color: '#9CA3AF' }}>
                    {dept.manager
                      ? `Department Head: ${formatEmployeeName(dept.manager)} (${dept.manager.employeeCode})`
                      : 'No Department Head Assigned'}
                  </Typography>
                </Box>
              </Stack>

              <Stack direction="row" spacing={1} alignItems="center">
                <Chip
                  size="small"
                  icon={<GroupsOutlinedIcon sx={{ fontSize: '15px !important', color: '#C8A882 !important' }} />}
                  label={`${dept.totalEmployees} ${dept.totalEmployees === 1 ? 'Member' : 'Members'}`}
                  sx={{
                    backgroundColor: 'rgba(255,255,255,0.08)',
                    color: '#FAF9F6',
                    border: '1px solid rgba(255,255,255,0.16)',
                    fontWeight: 500,
                  }}
                />
                {canManageDepartments && onAssignDepartmentManager && (
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<SupervisorAccountOutlinedIcon />}
                    onClick={() => onAssignDepartmentManager(dept.departmentId)}
                    sx={{
                      borderColor: 'rgba(184, 151, 108, 0.5)',
                      color: '#E5D3B3',
                      fontSize: '0.75rem',
                      '&:hover': {
                        borderColor: '#C8A882',
                        backgroundColor: 'rgba(184, 151, 108, 0.14)',
                      },
                    }}
                  >
                    {dept.manager ? 'Change Head' : 'Assign Head'}
                  </Button>
                )}
              </Stack>
            </Box>

            {/* Tree Body */}
            <Box sx={{ p: 2.5 }}>
              {(dept.teams || []).length > 0 ? (
                <Stack spacing={1.5}>
                  {dept.teams.map((team) => (
                    <RecursiveTeamBranch
                      key={`${dept.departmentId}-${team.managerId}`}
                      team={team}
                      depth={0}
                      onSelectEmployeeId={handleEmployeeIdClick}
                    />
                  ))}
                </Stack>
              ) : (
                <Alert
                  severity="info"
                  sx={{
                    borderRadius: '8px',
                    backgroundColor: '#FAF9F6',
                    color: '#4B5563',
                    border: '1px solid #EAE6DF',
                  }}
                >
                  No active management reporting tree under this department yet. Assign a department
                  manager to establish top-level team leadership.
                </Alert>
              )}

              {additionalMembers.length > 0 && (
                <>
                  <Divider sx={{ my: 2, borderColor: '#EAE6DF' }} />
                  <Typography
                    variant="caption"
                    sx={{
                      color: '#6B7280',
                      fontWeight: 700,
                      letterSpacing: '0.07em',
                      textTransform: 'uppercase',
                      display: 'block',
                      mb: 1,
                    }}
                  >
                    Independent / Cross-Reporting Department Members ({additionalMembers.length})
                  </Typography>
                  <Stack direction="row" spacing={1} flexWrap="wrap" useFlexGap>
                    {additionalMembers.map((emp) => (
                      <Chip
                        key={emp.id}
                        avatar={<Avatar sx={{ fontSize: '0.68rem' }}>{getEmployeeInitials(emp)}</Avatar>}
                        label={`${formatEmployeeName(emp)} (${emp.employeeCode})${
                          emp.managerName ? ` · Mgr: ${emp.managerName}` : ''
                        }`}
                        size="small"
                        onClick={() => handleEmployeeIdClick(emp.id)}
                        sx={{
                          backgroundColor: '#FAF9F6',
                          border: '1px solid #EAE6DF',
                          color: '#181A1D',
                          '&:hover': { borderColor: '#B8976C' },
                        }}
                      />
                    ))}
                  </Stack>
                </>
              )}
            </Box>
          </Card>
        );
      })}
    </Stack>
  );
};
