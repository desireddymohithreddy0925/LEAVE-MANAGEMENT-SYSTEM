package com.leave_management_system.leave_management_system.e2e;

import com.jayway.jsonpath.JsonPath;
import com.leave_management_system.leave_management_system.dto.DepartmentRequestDTO;
import com.leave_management_system.leave_management_system.dto.LeaveBalanceRequestDTO;
import com.leave_management_system.leave_management_system.dto.LeaveRequestDTO;
import com.leave_management_system.leave_management_system.dto.LeaveResponseDTO;
import com.leave_management_system.leave_management_system.dto.LeaveTypeRequestDTO;
import com.leave_management_system.leave_management_system.entity.LeaveBalance;
import com.leave_management_system.leave_management_system.entity.LeaveRequest;
import com.leave_management_system.leave_management_system.entity.LeaveRequestSignoff;
import com.leave_management_system.leave_management_system.entity.LeaveStatus;
import com.leave_management_system.leave_management_system.entity.Permission;
import com.leave_management_system.leave_management_system.entity.Role;
import com.leave_management_system.leave_management_system.entity.User;
import com.leave_management_system.leave_management_system.repository.LeaveRequestSignoffRepository;
import com.leave_management_system.leave_management_system.service.LeaveRequestService;
import com.zaxxer.hikari.HikariDataSource;
import com.zaxxer.hikari.HikariPoolMXBean;
import jakarta.persistence.EntityManagerFactory;
import org.hibernate.SessionFactory;
import org.hibernate.stat.Statistics;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.context.SecurityContextHolder;

import javax.sql.DataSource;
import java.net.http.HttpResponse;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.*;

/**
 * Phase 14 Day 7 Real-HTTP Performance, Concurrency, and Database Pool Benchmark Suite.
 * <p>
 * Exercises real TCP HTTP/1.1 requests against embedded Tomcat (RANDOM_PORT) + HikariCP
 * without MockMvc fallback, capturing p50/p95/p99 wire latencies, concurrent submission/approval
 * race invariants, OSIV connection release, and Hibernate EntityGraph/BatchSize query counts.
 */
@DisplayName("Phase 14 Day 7 Real-HTTP Load, Concurrency & Query Optimization Benchmark E2E")
public class RealHttpLoadAndConcurrencyBenchmarkE2ETest extends BaseE2ETest {

    private static final Logger log = LoggerFactory.getLogger(RealHttpLoadAndConcurrencyBenchmarkE2ETest.class);

    @Autowired
    private DataSource dataSource;

    @Autowired
    private EntityManagerFactory entityManagerFactory;

    @Autowired
    private LeaveRequestService leaveRequestService;

    @Autowired
    private LeaveRequestSignoffRepository signoffRepository;

    private String adminToken;
    private String managerToken;
    private String hrToken;
    private Long departmentId;
    private Long leaveTypeId;
    private Long managerEmpId;
    private int targetYear;
    private LocalDate baseWeekMonday;

    @BeforeEach
    void setupBenchmarkEnvironment() throws Exception {
        clearRecordedHttpEvidence();

        Permission pLeaveCreate = getOrCreatePermission("LEAVE_CREATE", "Create leave request");
        Permission pLeaveApprove = getOrCreatePermission("LEAVE_APPROVE", "Approve leave request");
        Permission pLeaveCancel = getOrCreatePermission("LEAVE_CANCEL", "Cancel leave request");
        Permission pLeaveView = getOrCreatePermission("LEAVE_VIEW", "View leave requests");
        Permission pLeaveViewAll = getOrCreatePermission("LEAVE_VIEW_ALL", "View all leave requests");
        Permission pLeaveViewTeam = getOrCreatePermission("LEAVE_VIEW_TEAM", "View team leave requests");
        Permission pLeaveBalManage = getOrCreatePermission("LEAVE_BALANCE_MANAGE", "Manage leave balances");
        Permission pLeaveBalView = getOrCreatePermission("LEAVE_BALANCE_VIEW", "View leave balances");
        Permission pDeptManage = getOrCreatePermission("DEPARTMENT_MANAGE", "Manage departments");
        Permission pDeptView = getOrCreatePermission("DEPARTMENT_VIEW", "View departments");
        Permission pEmpView = getOrCreatePermission("EMPLOYEE_VIEW", "View employees");
        Permission pEmpUpdate = getOrCreatePermission("EMPLOYEE_UPDATE", "Update employees");
        Permission pLeaveTypeManage = getOrCreatePermission("LEAVE_TYPE_MANAGE", "Manage leave types");
        Permission pLeaveTypeView = getOrCreatePermission("LEAVE_TYPE_VIEW", "View leave types");
        Permission pAdminView = getOrCreatePermission("ADMIN_VIEW", "Admin telemetry view");
        Permission pSystemAudit = getOrCreatePermission("SYSTEM_AUDIT", "System performance audit");

        Role adminRole = roleRepository.findByName("ADMIN").orElseGet(() -> roleRepository.save(new Role("ADMIN")));
        adminRole.getPermissions().addAll(Set.of(
                pLeaveCreate, pLeaveApprove, pLeaveCancel, pLeaveView, pLeaveViewAll, pLeaveViewTeam,
                pLeaveBalManage, pLeaveBalView, pDeptManage, pDeptView,
                pEmpView, pEmpUpdate, pLeaveTypeManage, pLeaveTypeView, pAdminView, pSystemAudit
        ));
        roleRepository.save(adminRole);

        Role hrRole = roleRepository.findByName("HR").orElseGet(() -> roleRepository.save(new Role("HR")));
        hrRole.getPermissions().addAll(Set.of(
                pLeaveCreate, pLeaveApprove, pLeaveCancel, pLeaveView, pLeaveViewAll,
                pLeaveBalManage, pLeaveBalView, pDeptView, pEmpView, pLeaveTypeView
        ));
        roleRepository.save(hrRole);

        Role mgrRole = roleRepository.findByName("MANAGER").orElseGet(() -> roleRepository.save(new Role("MANAGER")));
        mgrRole.getPermissions().addAll(Set.of(
                pLeaveCreate, pLeaveApprove, pLeaveCancel, pLeaveView, pLeaveViewTeam,
                pLeaveBalView, pDeptView, pEmpView, pLeaveTypeView
        ));
        roleRepository.save(mgrRole);

        Role empRole = roleRepository.findByName("EMPLOYEE").orElseGet(() -> roleRepository.save(new Role("EMPLOYEE")));
        empRole.getPermissions().addAll(Set.of(pLeaveCreate, pLeaveCancel, pLeaveView, pLeaveBalView, pDeptView, pLeaveTypeView));
        roleRepository.save(empRole);

        String tag = UUID.randomUUID().toString().substring(0, 8);
        baseWeekMonday = getNextMonday(LocalDate.now().plusWeeks(3));
        targetYear = baseWeekMonday.getYear();

        String adminEmail = "perf.admin." + tag + "@bench.test";
        registerUserOverHttp(adminEmail, "AdminBench123!", "Perf", "Admin");
        elevateUserRole(adminEmail, "ADMIN");
        adminToken = loginUserOverHttp(adminEmail, "AdminBench123!").getAccessToken();

        DepartmentRequestDTO deptDto = new DepartmentRequestDTO();
        deptDto.setName("Perf Engineering " + tag);
        HttpResponse<String> deptResp = post("/api/departments", deptDto, adminToken);
        assertEquals(201, deptResp.statusCode());
        departmentId = JsonPath.parse(deptResp.body()).read("$.id", Long.class);

        LeaveTypeRequestDTO typeDto = new LeaveTypeRequestDTO();
        typeDto.setName("Benchmark Leave " + tag);
        typeDto.setDescription("Day 7 benchmark leave category");
        typeDto.setDefaultDays(30);
        HttpResponse<String> typeResp = post("/api/leave-types", typeDto, adminToken);
        assertEquals(201, typeResp.statusCode());
        leaveTypeId = JsonPath.parse(typeResp.body()).read("$.id", Long.class);

        String mgrEmail = "perf.mgr." + tag + "@bench.test";
        registerUserOverHttp(mgrEmail, "MgrBench123!", "Perf", "Manager");
        elevateUserRole(mgrEmail, "MANAGER");
        managerToken = loginUserOverHttp(mgrEmail, "MgrBench123!").getAccessToken();
        managerEmpId = employeeRepository.findByUserEmail(mgrEmail).orElseThrow().getId();
        assertEquals(200, put("/api/employees/" + managerEmpId + "/department?departmentId=" + departmentId, null, adminToken).statusCode());
        assertEquals(200, patch("/api/departments/" + departmentId + "/manager?managerId=" + managerEmpId, null, adminToken).statusCode());

        String hrEmail = "perf.hr." + tag + "@bench.test";
        registerUserOverHttp(hrEmail, "HrBench123!", "Perf", "HR");
        elevateUserRole(hrEmail, "HR");
        hrToken = loginUserOverHttp(hrEmail, "HrBench123!").getAccessToken();
    }

    private record SeededEmployee(Long empId, String token) {}

    private SeededEmployee provisionActiveEmployeeWithBalance(String prefix, int availableDays) throws Exception {
        String tag = UUID.randomUUID().toString().substring(0, 8);
        String email = prefix + "." + tag + "@bench.test";
        registerUserOverHttp(email, "EmpBench123!", "Staff", prefix);
        String empToken = loginUserOverHttp(email, "EmpBench123!").getAccessToken();
        Long empId = employeeRepository.findByUserEmail(email).orElseThrow().getId();

        assertEquals(200, put("/api/employees/" + empId + "/department?departmentId=" + departmentId, null, adminToken).statusCode());
        assertEquals(200, patch("/api/employees/" + empId + "/manager?managerId=" + managerEmpId, null, adminToken).statusCode());

        LeaveBalanceRequestDTO balDto = new LeaveBalanceRequestDTO();
        balDto.setEmployeeId(empId);
        balDto.setLeaveTypeId(leaveTypeId);
        balDto.setYear(targetYear);
        balDto.setTotal(availableDays);
        balDto.setAvailable(availableDays);
        assertEquals(201, post("/api/leave-balances", balDto, adminToken).statusCode());

        return new SeededEmployee(empId, empToken);
    }

    private static long percentile(List<Long> sortedLatenciesMs, double percentile) {
        if (sortedLatenciesMs.isEmpty()) return 0L;
        int idx = Math.max(0, (int) Math.ceil(sortedLatenciesMs.size() * percentile) - 1);
        return sortedLatenciesMs.get(Math.min(idx, sortedLatenciesMs.size() - 1));
    }

    @Test
    @DisplayName("1. Realistic Mixed Read HTTP Load Test (N=160, 16 concurrent clients): p50/p95/p99 & pool safety")
    void measureRealisticMixedHttpLoadAndLatencyPercentiles() throws Exception {
        SeededEmployee emp = provisionActiveEmployeeWithBalance("readmix", 25);

        // Seed 5 leave history records so /api/leave-requests/me returns realistic payloads
        for (int i = 0; i < 5; i++) {
            LocalDate start = baseWeekMonday.plusWeeks(i);
            LeaveRequestDTO dto = new LeaveRequestDTO();
            dto.setLeaveTypeId(leaveTypeId);
            dto.setStartDate(start);
            dto.setEndDate(start.plusDays(1));
            dto.setReason("Benchmark seed leave #" + i);
            assertEquals(201, post("/api/leave-requests", dto, emp.token()).statusCode());
        }

        // Warmup JVM JIT, Tomcat connection pool, HikariCP prepared statements
        String[] empEndpoints = {
                "/api/departments",
                "/api/leave-types?active=true",
                "/api/leave-balances/me?year=" + targetYear,
                "/api/leave-requests/me?page=0&size=20"
        };
        String[] adminEndpoints = {
                "/api/audit/performance/pool-status",
                "/api/audit/performance/system-summary"
        };

        for (int w = 0; w < 36; w++) {
            String path = (w % 6 == 0) ? adminEndpoints[w % adminEndpoints.length] : empEndpoints[w % empEndpoints.length];
            String tok = (w % 6 == 0) ? adminToken : emp.token();
            assertEquals(200, get(path, tok).statusCode());
        }

        int totalRequests = 160;
        int concurrency = 16;
        ExecutorService executor = Executors.newFixedThreadPool(concurrency);
        CountDownLatch startGate = new CountDownLatch(1);
        CountDownLatch doneGate = new CountDownLatch(totalRequests);

        List<Long> latenciesMs = Collections.synchronizedList(new ArrayList<>(totalRequests));
        AtomicInteger successCount = new AtomicInteger(0);
        AtomicInteger failureCount = new AtomicInteger(0);

        for (int i = 0; i < totalRequests; i++) {
            final int idx = i;
            executor.submit(() -> {
                try {
                    startGate.await();
                    String path = (idx % 6 == 0)
                            ? adminEndpoints[(idx / 6) % adminEndpoints.length]
                            : empEndpoints[idx % empEndpoints.length];
                    String token = (idx % 6 == 0) ? adminToken : emp.token();

                    long t0 = System.nanoTime();
                    HttpResponse<String> resp = get(path, token);
                    long elapsedMs = (System.nanoTime() - t0) / 1_000_000L;
                    latenciesMs.add(elapsedMs);

                    if (resp.statusCode() == 200) {
                        successCount.incrementAndGet();
                    } else {
                        failureCount.incrementAndGet();
                    }
                } catch (Exception e) {
                    failureCount.incrementAndGet();
                } finally {
                    doneGate.countDown();
                }
            });
        }

        long suiteStart = System.nanoTime();
        startGate.countDown();
        assertTrue(doneGate.await(30, TimeUnit.SECONDS), "HTTP load burst must finish within 30s");
        long totalDurationMs = Math.max(1L, (System.nanoTime() - suiteStart) / 1_000_000L);
        executor.shutdown();

        assertEquals(totalRequests, successCount.get(), "100% of mixed read HTTP calls must return 200 OK");
        assertEquals(0, failureCount.get(), "Zero HTTP failures allowed under concurrent read load");

        Collections.sort(latenciesMs);
        long p50 = percentile(latenciesMs, 0.50);
        long p95 = percentile(latenciesMs, 0.95);
        long p99 = percentile(latenciesMs, 0.99);
        long min = latenciesMs.get(0);
        long max = latenciesMs.get(latenciesMs.size() - 1);
        double avg = latenciesMs.stream().mapToLong(Long::longValue).average().orElse(0.0);
        double rps = (totalRequests * 1000.0) / totalDurationMs;

        log.info("[DAY7-HTTP-READ-LOAD] N={}, concurrency={}, elapsed={}ms, rps={}/s, min={}ms, avg={}ms, p50={}ms, p95={}ms, p99={}ms, max={}ms",
                totalRequests, concurrency, totalDurationMs, String.format(Locale.ROOT, "%.1f", rps),
                min, String.format(Locale.ROOT, "%.2f", avg), p50, p95, p99, max);

        assertThat(p50).as("Mixed read p50 latency <= 50ms").isLessThanOrEqualTo(50L);
        assertThat(p95).as("Mixed read p95 latency <= 150ms").isLessThanOrEqualTo(150L);
        assertThat(p99).as("Mixed read p99 latency <= 250ms").isLessThanOrEqualTo(250L);

        // Verify HikariCP pool recovered with zero waiting/leaked threads under OSIV=false
        HttpResponse<String> poolResp = get("/api/audit/performance/pool-status", adminToken);
        assertEquals(200, poolResp.statusCode());
        int awaiting = JsonPath.parse(poolResp.body()).read("$.threadsAwaitingConnection", Integer.class);
        assertEquals(0, awaiting, "HikariCP must have zero waiting threads after load burst");
    }

    @Test
    @DisplayName("2. Concurrent Employee Leave Submissions (Valid Burst + Same-Employee Overlap Contention) Over Real HTTP")
    void testConcurrentEmployeeLeaveSubmissionsAndOverlapContentionOverHttp() throws Exception {
        // Phase A: 10 distinct active employees apply simultaneously over HTTP
        int parallelApplicants = 10;
        List<SeededEmployee> cohort = new ArrayList<>();
        for (int i = 0; i < parallelApplicants; i++) {
            cohort.add(provisionActiveEmployeeWithBalance("submit" + i, 20));
        }

        // Warmup 1 call so Hibernate write plan & HTTP connection reuse are ready
        LeaveRequestDTO warmup = new LeaveRequestDTO();
        warmup.setLeaveTypeId(leaveTypeId);
        warmup.setStartDate(baseWeekMonday);
        warmup.setEndDate(baseWeekMonday.plusDays(1));
        warmup.setReason("Warmup leave");
        assertEquals(201, post("/api/leave-requests", warmup, cohort.get(0).token()).statusCode());

        ExecutorService execA = Executors.newFixedThreadPool(parallelApplicants);
        CountDownLatch gateA = new CountDownLatch(1);
        CountDownLatch doneA = new CountDownLatch(parallelApplicants);
        List<Long> writeLatencies = Collections.synchronizedList(new ArrayList<>(parallelApplicants));
        AtomicInteger createdCount = new AtomicInteger(0);
        AtomicInteger serverErrorCount = new AtomicInteger(0);

        for (int i = 0; i < parallelApplicants; i++) {
            final SeededEmployee applicant = cohort.get(i);
            final LocalDate start = baseWeekMonday.plusWeeks(2 + i);
            execA.submit(() -> {
                try {
                    gateA.await();
                    LeaveRequestDTO dto = new LeaveRequestDTO();
                    dto.setLeaveTypeId(leaveTypeId);
                    dto.setStartDate(start);
                    dto.setEndDate(start.plusDays(2));
                    dto.setReason("Concurrent cohort leave submission");
                    long t0 = System.nanoTime();
                    HttpResponse<String> resp = post("/api/leave-requests", dto, applicant.token());
                    writeLatencies.add((System.nanoTime() - t0) / 1_000_000L);
                    if (resp.statusCode() == 201) {
                        createdCount.incrementAndGet();
                    } else if (resp.statusCode() >= 500) {
                        serverErrorCount.incrementAndGet();
                    }
                } catch (Exception e) {
                    serverErrorCount.incrementAndGet();
                } finally {
                    doneA.countDown();
                }
            });
        }

        gateA.countDown();
        assertTrue(doneA.await(20, TimeUnit.SECONDS));
        execA.shutdown();

        assertEquals(parallelApplicants, createdCount.get(), "All 10 distinct employees' concurrent submissions must succeed (201 Created)");
        assertEquals(0, serverErrorCount.get(), "Zero 5xx errors allowed under concurrent submissions");

        Collections.sort(writeLatencies);
        long writeP50 = percentile(writeLatencies, 0.50);
        long writeP95 = percentile(writeLatencies, 0.95);
        long writeP99 = percentile(writeLatencies, 0.99);
        log.info("[DAY7-CONCURRENT-SUBMISSIONS] N={}, created={}/{}, p50={}ms, p95={}ms, p99={}ms",
                parallelApplicants, createdCount.get(), parallelApplicants, writeP50, writeP95, writeP99);
        assertThat(writeP95).as("Concurrent leave write p95 <= 250ms").isLessThanOrEqualTo(250L);

        // Phase B: Single employee storms 12 identical overlapping date requests concurrently -> exactly 1 succeeds
        SeededEmployee racingEmp = provisionActiveEmployeeWithBalance("raceoverlap", 20);
        int contentionThreads = 12;
        ExecutorService execB = Executors.newFixedThreadPool(contentionThreads);
        CountDownLatch gateB = new CountDownLatch(1);
        CountDownLatch doneB = new CountDownLatch(contentionThreads);
        AtomicInteger win201 = new AtomicInteger(0);
        AtomicInteger cleanReject4xx = new AtomicInteger(0);
        AtomicInteger unexpectedErr = new AtomicInteger(0);

        LocalDate overlapStart = baseWeekMonday.plusWeeks(16);
        for (int i = 0; i < contentionThreads; i++) {
            final int threadIdx = i;
            execB.submit(() -> {
                try {
                    gateB.await();
                    LeaveRequestDTO dto = new LeaveRequestDTO();
                    dto.setLeaveTypeId(leaveTypeId);
                    dto.setStartDate(overlapStart);
                    dto.setEndDate(overlapStart.plusDays(2));
                    dto.setReason("Simultaneous overlapping submission attempt #" + threadIdx);
                    HttpResponse<String> resp = post("/api/leave-requests", dto, racingEmp.token());
                    if (resp.statusCode() == 201) {
                        win201.incrementAndGet();
                    } else if (resp.statusCode() == 400 || resp.statusCode() == 409) {
                        cleanReject4xx.incrementAndGet();
                    } else {
                        unexpectedErr.incrementAndGet();
                    }
                } catch (Exception e) {
                    unexpectedErr.incrementAndGet();
                } finally {
                    doneB.countDown();
                }
            });
        }

        gateB.countDown();
        assertTrue(doneB.await(20, TimeUnit.SECONDS));
        execB.shutdown();

        log.info("[DAY7-OVERLAP-CONTENTION] threads={}, winners(201)={}, rejected(4xx)={}, errors={}",
                contentionThreads, win201.get(), cleanReject4xx.get(), unexpectedErr.get());
        assertEquals(1, win201.get(), "Exactly ONE concurrent overlapping leave submission must win (pessimistic employee lock)");
        assertEquals(contentionThreads - 1, cleanReject4xx.get(), "Remaining overlapping requests must fail cleanly with 400/409");
        assertEquals(0, unexpectedErr.get(), "Zero 5xx/unhandled exceptions under concurrent overlap storm");
    }

    @Test
    @DisplayName("3. Concurrent Leave Approvals & Single-Request Double-Deduction Race Over Real HTTP")
    void testConcurrentLeaveApprovalsAndContentionOverHttp() throws Exception {
        // Phase A: Manager approves 8 distinct pending requests concurrently
        int batchCount = 8;
        List<SeededEmployee> employees = new ArrayList<>();
        List<Long> requestIds = new ArrayList<>();

        for (int i = 0; i < batchCount; i++) {
            SeededEmployee emp = provisionActiveEmployeeWithBalance("apbatch" + i, 15);
            employees.add(emp);
            LeaveRequestDTO dto = new LeaveRequestDTO();
            dto.setLeaveTypeId(leaveTypeId);
            LocalDate start = baseWeekMonday.plusWeeks(1 + i);
            dto.setStartDate(start);
            dto.setEndDate(start.plusDays(1)); // 2 working days
            dto.setReason("Concurrent manager approval batch #" + i);
            HttpResponse<String> created = post("/api/leave-requests", dto, emp.token());
            assertEquals(201, created.statusCode());
            requestIds.add(JsonPath.parse(created.body()).read("$.id", Long.class));
        }

        ExecutorService execA = Executors.newFixedThreadPool(batchCount);
        CountDownLatch gateA = new CountDownLatch(1);
        CountDownLatch doneA = new CountDownLatch(batchCount);
        List<Long> approveLatencies = Collections.synchronizedList(new ArrayList<>(batchCount));
        AtomicInteger approvedOk = new AtomicInteger(0);
        AtomicInteger approveErr = new AtomicInteger(0);

        for (Long reqId : requestIds) {
            execA.submit(() -> {
                try {
                    gateA.await();
                    long t0 = System.nanoTime();
                    HttpResponse<String> resp = put("/api/leave-requests/" + reqId + "/approve", null, managerToken);
                    approveLatencies.add((System.nanoTime() - t0) / 1_000_000L);
                    if (resp.statusCode() == 200) {
                        approvedOk.incrementAndGet();
                    } else {
                        approveErr.incrementAndGet();
                    }
                } catch (Exception e) {
                    approveErr.incrementAndGet();
                } finally {
                    doneA.countDown();
                }
            });
        }

        gateA.countDown();
        assertTrue(doneA.await(20, TimeUnit.SECONDS));
        execA.shutdown();

        assertEquals(batchCount, approvedOk.get(), "All 8 distinct team leave approvals must succeed concurrently");
        assertEquals(0, approveErr.get(), "Zero failures allowed approving distinct pending requests concurrently");

        for (SeededEmployee emp : employees) {
            LeaveBalance bal = leaveBalanceRepository
                    .findByEmployeeAndLeaveTypeAndYear(employeeRepository.findById(emp.empId()).orElseThrow(),
                            leaveTypeRepository.findById(leaveTypeId).orElseThrow(), targetYear)
                    .orElseThrow();
            assertEquals(2, bal.getUsed());
            assertEquals(13, bal.getAvailable());
        }

        Collections.sort(approveLatencies);
        long appP50 = percentile(approveLatencies, 0.50);
        long appP95 = percentile(approveLatencies, 0.95);
        long appP99 = percentile(approveLatencies, 0.99);
        log.info("[DAY7-CONCURRENT-APPROVALS] N={}, approved={}/{}, p50={}ms, p95={}ms, p99={}ms",
                batchCount, approvedOk.get(), batchCount, appP50, appP95, appP99);
        assertThat(appP95).as("Concurrent distinct approval p95 <= 250ms").isLessThanOrEqualTo(250L);

        // Phase B: 12 concurrent Manager/HR/Admin approval threads racing on ONE single pending leave request
        SeededEmployee stormEmp = provisionActiveEmployeeWithBalance("appstorm", 10);
        LeaveRequestDTO stormDto = new LeaveRequestDTO();
        stormDto.setLeaveTypeId(leaveTypeId);
        LocalDate stormStart = baseWeekMonday.plusWeeks(12);
        stormDto.setStartDate(stormStart);
        stormDto.setEndDate(stormStart.plusDays(2)); // 3 working days
        stormDto.setReason("Single-target concurrent approval storm");
        HttpResponse<String> stormResp = post("/api/leave-requests", stormDto, stormEmp.token());
        assertEquals(201, stormResp.statusCode());
        Long stormReqId = JsonPath.parse(stormResp.body()).read("$.id", Long.class);

        int stormThreads = 12;
        ExecutorService execB = Executors.newFixedThreadPool(stormThreads);
        CountDownLatch gateB = new CountDownLatch(1);
        CountDownLatch doneB = new CountDownLatch(stormThreads);
        AtomicInteger stormWin200 = new AtomicInteger(0);
        AtomicInteger stormReject4xx = new AtomicInteger(0);
        AtomicInteger stormServerErr = new AtomicInteger(0);

        for (int i = 0; i < stormThreads; i++) {
            final String actorTok = (i % 3 == 0) ? managerToken : (i % 3 == 1 ? hrToken : adminToken);
            execB.submit(() -> {
                try {
                    gateB.await();
                    HttpResponse<String> resp = put("/api/leave-requests/" + stormReqId + "/approve", null, actorTok);
                    if (resp.statusCode() == 200) {
                        stormWin200.incrementAndGet();
                    } else if (resp.statusCode() == 400 || resp.statusCode() == 409) {
                        stormReject4xx.incrementAndGet();
                    } else {
                        stormServerErr.incrementAndGet();
                    }
                } catch (Exception e) {
                    stormServerErr.incrementAndGet();
                } finally {
                    doneB.countDown();
                }
            });
        }

        gateB.countDown();
        assertTrue(doneB.await(20, TimeUnit.SECONDS));
        execB.shutdown();

        log.info("[DAY7-APPROVAL-STORM] threads={}, winners(200)={}, rejected(4xx)={}, 5xx={}",
                stormThreads, stormWin200.get(), stormReject4xx.get(), stormServerErr.get());
        assertEquals(1, stormWin200.get(), "Exactly ONE approval thread must win and deduct balance");
        assertEquals(stormThreads - 1, stormReject4xx.get(), "Subsequent concurrent approvers must receive 400/409");
        assertEquals(0, stormServerErr.get(), "Zero 5xx errors under concurrent single-request approval storm");

        LeaveBalance finalStormBal = leaveBalanceRepository
                .findByEmployeeAndLeaveTypeAndYear(employeeRepository.findById(stormEmp.empId()).orElseThrow(),
                        leaveTypeRepository.findById(leaveTypeId).orElseThrow(), targetYear)
                .orElseThrow();
        assertEquals(3, finalStormBal.getUsed(), "Balance must be deducted exactly once (3 days)");
        assertEquals(7, finalStormBal.getAvailable(), "Available balance must equal 7");
    }

    @Test
    @DisplayName("4. Hibernate N+1 EntityGraph/BatchSize Query Count & Zero OSIV Connection Leak Audit")
    void verifyEntityGraphAndBatchSizeQueryCountsAndZeroOsivLeaks() throws Exception {
        int recordCount = 12;
        SeededEmployee emp = provisionActiveEmployeeWithBalance("nplus1", 30);
        User mgrUser = employeeRepository.findById(managerEmpId).orElseThrow().getUser();

        for (int i = 0; i < recordCount; i++) {
            LeaveRequest lr = new LeaveRequest();
            lr.setEmployee(employeeRepository.findById(emp.empId()).orElseThrow());
            lr.setLeaveType(leaveTypeRepository.findById(leaveTypeId).orElseThrow());
            LocalDate d = baseWeekMonday.plusWeeks(1 + i);
            lr.setStartDate(d);
            lr.setEndDate(d);
            lr.setReason("Query count verification #" + i);
            lr.setStatus(LeaveStatus.APPROVED);
            lr.setManagerApprovedBy(mgrUser);
            LeaveRequest saved = leaveRequestRepository.saveAndFlush(lr);
            signoffRepository.saveAndFlush(new LeaveRequestSignoff(saved, "MANAGER", mgrUser, "APPROVED", "OK"));
        }

        SessionFactory sf = entityManagerFactory.unwrap(SessionFactory.class);
        Statistics stats = sf.getStatistics();
        stats.setStatisticsEnabled(true);
        try {
            SecurityContextHolder.getContext().setAuthentication(
                    new UsernamePasswordAuthenticationToken(
                            mgrUser.getEmail(),
                            null,
                            List.of(new SimpleGrantedAuthority("ROLE_MANAGER"),
                                    new SimpleGrantedAuthority("LEAVE_VIEW_TEAM"),
                                    new SimpleGrantedAuthority("ROLE_ADMIN"),
                                    new SimpleGrantedAuthority("LEAVE_VIEW_ALL"))));

            stats.clear();
            List<LeaveResponseDTO> teamResults = leaveRequestService.getTeamLeaveRequests(managerEmpId);
            long teamStatements = stats.getPrepareStatementCount();
            assertThat(teamResults).hasSizeGreaterThanOrEqualTo(recordCount);
            log.info("[DAY7-QUERY-AUDIT] getTeamLeaveRequests (N={} rows with signoffs + approvers + dept): {} SQL statements executed",
                    teamResults.size(), teamStatements);
            // With @EntityGraph ToOne joins + @BatchSize(50) on signoffs: constant <= 6 statements instead of N+1 (>= 25+)
            assertThat(teamStatements).as("EntityGraph + BatchSize must eliminate N+1 SQL explosion").isLessThanOrEqualTo(6L);

            stats.clear();
            Page<LeaveResponseDTO> myPage = leaveRequestService.getMyLeaveRequests(
                    emp.empId(), null, null, PageRequest.of(0, recordCount));
            long pageStatements = stats.getPrepareStatementCount();
            assertEquals(recordCount, myPage.getContent().size());
            log.info("[DAY7-QUERY-AUDIT] getMyLeaveRequests (page size={} with signoffs): {} SQL statements executed",
                    recordCount, pageStatements);
            assertThat(pageStatements).as("Paginated @EntityGraph + @BatchSize must stay bounded (<= 6 SQL statements)")
                    .isLessThanOrEqualTo(6L);
        } finally {
            SecurityContextHolder.clearContext();
            stats.setStatisticsEnabled(false);
        }

        if (dataSource instanceof HikariDataSource hikari) {
            HikariPoolMXBean pool = hikari.getHikariPoolMXBean();
            assertNotNull(pool);
            assertEquals(0, pool.getActiveConnections(), "OSIV=false must leave 0 active leased DB connections outside transactions");
            assertEquals(0, pool.getThreadsAwaitingConnection(), "No threads awaiting DB connections");
        }
    }
}
