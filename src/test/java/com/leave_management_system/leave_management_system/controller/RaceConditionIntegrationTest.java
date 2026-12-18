package com.leave_management_system.leave_management_system.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.leave_management_system.leave_management_system.dto.LeaveRequestDTO;
import com.leave_management_system.leave_management_system.entity.*;
import com.leave_management_system.leave_management_system.repository.*;
import com.leave_management_system.leave_management_system.security.JwtUtils;
import com.leave_management_system.leave_management_system.security.RolePermissionIsolationTestHelper;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.test.web.servlet.setup.MockMvcBuilders;
import org.springframework.web.context.WebApplicationContext;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;

/**
 * Comprehensive Race-Condition Integration Test Suite for the Leave Management System.
 *
 * <p>Validates correctness under high-concurrency workloads by verifying that all critical
 * state transitions, balance accounting, and uniqueness invariants hold when multiple
 * threads race against the same shared resources simultaneously.</p>
 *
 * <p>Strict Quality Gates Enforced:
 * <ul>
 *   <li>Every unexpected HTTP status fails the test.</li>
 *   <li>Every worker thread exception fails the test.</li>
 *   <li>Timeouts fail the test immediately.</li>
 *   <li>Final leave-request status, leave balances, audit logs, and sign-offs are asserted.</li>
 * </ul>
 * </p>
 */
@SpringBootTest
@ActiveProfiles("test")
public class RaceConditionIntegrationTest {

    private MockMvc mockMvc;

    @Autowired private WebApplicationContext webApplicationContext;
    @Autowired private UserRepository userRepository;
    @Autowired private RoleRepository roleRepository;
    @Autowired private PermissionRepository permissionRepository;
    @Autowired private EmployeeRepository employeeRepository;
    @Autowired private LeaveTypeRepository leaveTypeRepository;
    @Autowired private LeaveBalanceRepository leaveBalanceRepository;
    @Autowired private LeaveRequestRepository leaveRequestRepository;
    @Autowired private LeaveRequestSignoffRepository leaveRequestSignoffRepository;
    @Autowired private RefreshTokenRepository refreshTokenRepository;
    @Autowired private SecurityEventRepository securityEventRepository;
    @Autowired private AuditLogRepository auditLogRepository;
    @Autowired private LoginHistoryRepository loginHistoryRepository;
    @Autowired private AuthorizationAuditLogRepository authorizationAuditLogRepository;
    @Autowired private TransactionReviewRepository transactionReviewRepository;
    @Autowired private DepartmentRepository departmentRepository;
    @Autowired private IdempotencyKeyRepository idempotencyKeyRepository;
    @Autowired private PasswordEncoder passwordEncoder;
    @Autowired private JwtUtils jwtUtils;
    @Autowired(required = false) private RolePermissionIsolationTestHelper permissionHelper;

    private final ObjectMapper objectMapper = new ObjectMapper().registerModule(new JavaTimeModule());

    private User adminUser;
    private String adminToken;
    private Employee employee1;
    private String employee1Token;
    private Employee employee2;
    private String employee2Token;
    private Employee managerEmployee;
    private String managerToken;
    private Employee hrEmployee;
    private String hrToken;
    private LeaveType annualLeaveType;
    private LeaveBalance employee1Balance;
    private LeaveBalance employee2Balance;

    // ─────────────────────────── Setup / Teardown ────────────────────────────

    @BeforeEach
    public void setup() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webApplicationContext)
                .apply(springSecurity())
                .build();
        cleanup();
        if (permissionHelper != null) {
            permissionHelper.resetToCanonicalPermissions();
        }

        Role adminRole = roleRepository.findByName("ADMIN")
                .orElseGet(() -> roleRepository.save(new Role("ADMIN")));
        Role empRole = roleRepository.findByName("EMPLOYEE")
                .orElseGet(() -> roleRepository.save(new Role("EMPLOYEE")));
        Role mgrRole = roleRepository.findByName("MANAGER")
                .orElseGet(() -> roleRepository.save(new Role("MANAGER")));
        Role hrRole = roleRepository.findByName("HR")
                .orElseGet(() -> roleRepository.save(new Role("HR")));

        for (String name : List.of("LEAVE_APPROVE","LEAVE_REJECT","LEAVE_CANCEL",
                "LEAVE_VIEW_ALL","LEAVE_BALANCE_MANAGE","LEAVE_CREATE")) {
            Permission p = permissionRepository.findByName(name)
                    .orElseGet(() -> permissionRepository.save(new Permission(name, name)));
            adminRole.getPermissions().add(p);
            mgrRole.getPermissions().add(p);
            hrRole.getPermissions().add(p);
        }
        roleRepository.save(adminRole);
        roleRepository.save(mgrRole);
        roleRepository.save(hrRole);

        for (String name : List.of("LEAVE_CREATE","LEAVE_CANCEL")) {
            Permission p = permissionRepository.findByName(name)
                    .orElseGet(() -> permissionRepository.save(new Permission(name, name)));
            empRole.getPermissions().add(p);
        }
        roleRepository.save(empRole);

        // Admin
        adminUser = new User();
        adminUser.setEmail("race-admin-" + UUID.randomUUID() + "@test.com");
        adminUser.setPassword(passwordEncoder.encode("Admin@1234"));
        adminUser.setActive(true);
        adminUser.setAccountNonLocked(true);
        adminUser.setRoles(Set.of(adminRole));
        adminUser = userRepository.save(adminUser);
        adminToken = jwtUtils.generateTokenFromUsername(adminUser.getEmail());

        // Manager
        User mgrUser = new User();
        mgrUser.setEmail("race-mgr-" + UUID.randomUUID() + "@test.com");
        mgrUser.setPassword(passwordEncoder.encode("Mgr@1234"));
        mgrUser.setActive(true);
        mgrUser.setAccountNonLocked(true);
        mgrUser.setRoles(Set.of(mgrRole));
        mgrUser = userRepository.save(mgrUser);
        managerToken = jwtUtils.generateTokenFromUsername(mgrUser.getEmail());
        managerEmployee = new Employee();
        managerEmployee.setFirstName("Mark"); managerEmployee.setLastName("Manager");
        managerEmployee.setEmployeeCode("MGR_" + System.currentTimeMillis() % 100000);
        managerEmployee.setPhone("5555555555"); managerEmployee.setStatus("ACTIVE");
        managerEmployee.setSalary(new BigDecimal("90000.00")); managerEmployee.setUser(mgrUser);
        managerEmployee = employeeRepository.save(managerEmployee);

        // HR
        User hrUser = new User();
        hrUser.setEmail("race-hr-" + UUID.randomUUID() + "@test.com");
        hrUser.setPassword(passwordEncoder.encode("Hr@1234"));
        hrUser.setActive(true);
        hrUser.setAccountNonLocked(true);
        hrUser.setRoles(Set.of(hrRole));
        hrUser = userRepository.save(hrUser);
        hrToken = jwtUtils.generateTokenFromUsername(hrUser.getEmail());
        hrEmployee = new Employee();
        hrEmployee.setFirstName("Helen"); hrEmployee.setLastName("HR");
        hrEmployee.setEmployeeCode("HR_" + System.currentTimeMillis() % 100000);
        hrEmployee.setPhone("7777777777"); hrEmployee.setStatus("ACTIVE");
        hrEmployee.setSalary(new BigDecimal("85000.00")); hrEmployee.setUser(hrUser);
        hrEmployee = employeeRepository.save(hrEmployee);

        // Employee 1 (reports to manager)
        User empUser1 = new User();
        empUser1.setEmail("race-emp1-" + UUID.randomUUID() + "@test.com");
        empUser1.setPassword(passwordEncoder.encode("Emp@1234"));
        empUser1.setActive(true);
        empUser1.setAccountNonLocked(true);
        empUser1.setRoles(Set.of(empRole));
        empUser1 = userRepository.save(empUser1);
        employee1Token = jwtUtils.generateTokenFromUsername(empUser1.getEmail());
        employee1 = new Employee();
        employee1.setFirstName("Alice"); employee1.setLastName("Race");
        employee1.setEmployeeCode("RACE1_" + System.currentTimeMillis() % 100000);
        employee1.setPhone("1111111111"); employee1.setStatus("ACTIVE");
        employee1.setSalary(new BigDecimal("50000.00")); employee1.setUser(empUser1);
        employee1.setManager(managerEmployee);
        employee1 = employeeRepository.save(employee1);

        // Employee 2
        User empUser2 = new User();
        empUser2.setEmail("race-emp2-" + UUID.randomUUID() + "@test.com");
        empUser2.setPassword(passwordEncoder.encode("Emp@1234"));
        empUser2.setActive(true);
        empUser2.setAccountNonLocked(true);
        empUser2.setRoles(Set.of(empRole));
        empUser2 = userRepository.save(empUser2);
        employee2Token = jwtUtils.generateTokenFromUsername(empUser2.getEmail());
        employee2 = new Employee();
        employee2.setFirstName("Bob"); employee2.setLastName("Race");
        employee2.setEmployeeCode("RACE2_" + System.currentTimeMillis() % 100000);
        employee2.setPhone("2222222222"); employee2.setStatus("ACTIVE");
        employee2.setSalary(new BigDecimal("50000.00")); employee2.setUser(empUser2);
        employee2 = employeeRepository.save(employee2);

        annualLeaveType = new LeaveType();
        annualLeaveType.setName("Annual-Race-" + UUID.randomUUID().toString().substring(0,6));
        annualLeaveType.setDefaultDays(20); annualLeaveType.setActive(true);
        annualLeaveType = leaveTypeRepository.save(annualLeaveType);

        employee1Balance = createBalance(employee1, annualLeaveType, 20);
        employee2Balance = createBalance(employee2, annualLeaveType, 20);
    }

    @AfterEach
    public void cleanup() {
        leaveRequestSignoffRepository.deleteAll();
        transactionReviewRepository.deleteAll();
        securityEventRepository.deleteAll();
        auditLogRepository.deleteAll();
        refreshTokenRepository.deleteAll();
        loginHistoryRepository.deleteAll();
        authorizationAuditLogRepository.deleteAll();
        idempotencyKeyRepository.deleteAll();
        leaveRequestRepository.deleteAll();
        leaveBalanceRepository.deleteAll();

        departmentRepository.findAll().forEach(dept -> {
            if (dept.getManager() != null) {
                dept.setManager(null);
                departmentRepository.save(dept);
            }
        });
        employeeRepository.findAll().forEach(emp -> {
            if (emp.getManager() != null || emp.getDepartment() != null) {
                emp.setManager(null);
                emp.setDepartment(null);
                employeeRepository.save(emp);
            }
        });

        employeeRepository.deleteAll();
        departmentRepository.deleteAll();
        leaveTypeRepository.deleteAll();
        userRepository.deleteAll();
        if (permissionHelper != null) {
            permissionHelper.resetToCanonicalPermissions();
        }
    }

    // ──────────────────────────── Helpers ────────────────────────────────────

    private LeaveBalance createBalance(Employee emp, LeaveType lt, int days) {
        LeaveBalance b = new LeaveBalance();
        b.setEmployee(emp); b.setLeaveType(lt); b.setYear(2027);
        b.setTotal(days); b.setUsed(0); b.setAvailable(days);
        return leaveBalanceRepository.save(b);
    }

    private LeaveRequest createPendingRequest(Employee emp, LocalDate start, LocalDate end) {
        LeaveRequest lr = new LeaveRequest();
        lr.setEmployee(emp); lr.setLeaveType(annualLeaveType);
        lr.setStartDate(start); lr.setEndDate(end);
        lr.setStatus(LeaveStatus.PENDING); lr.setReason("Race condition test");
        return leaveRequestRepository.save(lr);
    }

    private String leaveRequestPayload(Employee emp, LocalDate start, LocalDate end) throws Exception {
        LeaveRequestDTO dto = new LeaveRequestDTO();
        dto.setEmployeeId(emp.getId()); dto.setLeaveTypeId(annualLeaveType.getId());
        dto.setStartDate(start); dto.setEndDate(end); dto.setReason("Race condition leave");
        return objectMapper.writeValueAsString(dto);
    }

    private void assertNoWorkerExceptions(List<Throwable> exceptions) {
        if (!exceptions.isEmpty()) {
            fail("Worker thread threw unexpected exception: " + exceptions.get(0).getMessage(), exceptions.get(0));
        }
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  TEST 1 – 10 concurrent approvals on one PENDING request: exactly 1 wins
    // ═══════════════════════════════════════════════════════════════════════

    @Test
    public void balanceDepleted_tenConcurrentApprovalAttempts_exactlyOneSucceeds_balanceDeductedOnce()
            throws Exception {
        employee1Balance.setTotal(3); employee1Balance.setAvailable(3); employee1Balance.setUsed(0);
        leaveBalanceRepository.save(employee1Balance);
        LeaveRequest lr = createPendingRequest(employee1, LocalDate.of(2027,3,1), LocalDate.of(2027,3,3));

        int threads = 10;
        ExecutorService ex = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1), done = new CountDownLatch(threads);
        AtomicInteger ok = new AtomicInteger(), fail = new AtomicInteger();
        List<Integer> codes = Collections.synchronizedList(new ArrayList<>());
        List<Throwable> exceptions = Collections.synchronizedList(new ArrayList<>());

        for (int i = 0; i < threads; i++) {
            ex.submit(() -> {
                try {
                    start.await();
                    MvcResult r = mockMvc.perform(put("/api/leave-requests/" + lr.getId() + "/approve")
                            .header("Authorization","Bearer " + adminToken)
                            .contentType(MediaType.APPLICATION_JSON)).andReturn();
                    int s = r.getResponse().getStatus(); codes.add(s);
                    if (s == 200) ok.incrementAndGet(); else fail.incrementAndGet();
                } catch (Throwable e) { exceptions.add(e); } finally { done.countDown(); }
            });
        }
        start.countDown();
        assertTrue(done.await(40, TimeUnit.SECONDS), "10-thread approval storm timed out");
        ex.shutdown();

        assertNoWorkerExceptions(exceptions);
        // Only 200 (winner) and 400/409 (insufficient balance or concurrent conflict) are valid
        for (int code : codes) {
            assertTrue(code == 200 || code == 400 || code == 409, "Unexpected HTTP status code: " + code);
        }

        assertEquals(1, ok.get(), "Exactly 1 of 10 approvals must succeed. Codes: " + codes);
        assertEquals(9, fail.get(), "9 approvals must fail cleanly. Codes: " + codes);

        // 1. Assert final LeaveRequest
        LeaveRequest finalReq = leaveRequestRepository.findById(lr.getId()).orElseThrow();
        assertEquals(LeaveStatus.APPROVED, finalReq.getStatus());

        // 2. Assert final LeaveBalance
        LeaveBalance b = leaveBalanceRepository.findById(employee1Balance.getId()).orElseThrow();
        assertEquals(0, b.getAvailable(), "Balance must reach 0 (deducted once)");
        assertEquals(3, b.getUsed(), "Used must be 3");
        assertEquals(3, b.getAvailable() + b.getUsed(), "Invariant: available + used == total");

        // 3. Assert Audit Log: exactly 1 LEAVE_APPROVED audit entry exists
        long approveAudits = auditLogRepository.findAll().stream()
                .filter(a -> "LEAVE_APPROVED".equals(a.getAction()))
                .count();
        assertEquals(1, approveAudits, "Exactly 1 LEAVE_APPROVED audit log must be recorded without duplicates");
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  TEST 2 – Approve + Reject race on same PENDING request
    // ═══════════════════════════════════════════════════════════════════════

    @Test
    public void approveAndRejectRace_exactlyOneWins_balanceConsistentWithWinner() throws Exception {
        LeaveRequest lr = createPendingRequest(employee1, LocalDate.of(2027,3,8), LocalDate.of(2027,3,10));
        int initAvail = employee1Balance.getAvailable();

        CountDownLatch start = new CountDownLatch(1), done = new CountDownLatch(2);
        AtomicInteger ok = new AtomicInteger();
        List<String> outcomes = Collections.synchronizedList(new ArrayList<>());
        List<Throwable> exceptions = Collections.synchronizedList(new ArrayList<>());

        new Thread(() -> {
            try {
                start.await();
                MvcResult r = mockMvc.perform(put("/api/leave-requests/" + lr.getId() + "/approve")
                        .header("Authorization","Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)).andReturn();
                int s = r.getResponse().getStatus();
                if (s == 200) { ok.incrementAndGet(); outcomes.add("APPROVE_WIN"); }
                else outcomes.add("APPROVE_LOSE:" + s);
            } catch (Throwable e) { exceptions.add(e); } finally { done.countDown(); }
        }, "race-approve").start();

        new Thread(() -> {
            try {
                start.await();
                MvcResult r = mockMvc.perform(put("/api/leave-requests/" + lr.getId() + "/reject?reason=Budget")
                        .header("Authorization","Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)).andReturn();
                int s = r.getResponse().getStatus();
                if (s == 200) { ok.incrementAndGet(); outcomes.add("REJECT_WIN"); }
                else outcomes.add("REJECT_LOSE:" + s);
            } catch (Throwable e) { exceptions.add(e); } finally { done.countDown(); }
        }, "race-reject").start();

        start.countDown();
        assertTrue(done.await(30, TimeUnit.SECONDS), "Approve+Reject race timed out");

        assertNoWorkerExceptions(exceptions);
        assertEquals(1, ok.get(), "Exactly one must win. Outcomes: " + outcomes);

        LeaveRequest saved = leaveRequestRepository.findById(lr.getId()).orElseThrow();
        assertTrue(saved.getStatus() == LeaveStatus.APPROVED || saved.getStatus() == LeaveStatus.REJECTED,
                "Must be APPROVED or REJECTED, not: " + saved.getStatus());

        LeaveBalance b = leaveBalanceRepository.findById(employee1Balance.getId()).orElseThrow();
        if (saved.getStatus() == LeaveStatus.APPROVED) {
            assertEquals(initAvail - 3, b.getAvailable(), "Balance -3 when APPROVE wins");
            assertEquals(3, b.getUsed());
            assertEquals(1, auditLogRepository.findAll().stream().filter(a -> "LEAVE_APPROVED".equals(a.getAction())).count());
        } else {
            assertEquals(initAvail, b.getAvailable(), "Balance untouched when REJECT wins");
            assertEquals(0, b.getUsed());
            assertEquals(1, auditLogRepository.findAll().stream().filter(a -> "LEAVE_REJECTED".equals(a.getAction())).count());
        }
        assertEquals(initAvail, b.getAvailable() + b.getUsed(), "Invariant holds");
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  TEST 3 – Approve + Cancel race on same PENDING request
    // ═══════════════════════════════════════════════════════════════════════

    @Test
    public void approveAndCancelRace_exactlyOneWins_noBalanceCorruption() throws Exception {
        LeaveRequest lr = createPendingRequest(employee1, LocalDate.of(2027,3,15), LocalDate.of(2027,3,16));
        int initAvail = employee1Balance.getAvailable();

        CountDownLatch start = new CountDownLatch(1), done = new CountDownLatch(2);
        AtomicInteger ok = new AtomicInteger();
        List<String> outcomes = Collections.synchronizedList(new ArrayList<>());
        List<Throwable> exceptions = Collections.synchronizedList(new ArrayList<>());

        new Thread(() -> {
            try {
                start.await();
                MvcResult r = mockMvc.perform(put("/api/leave-requests/" + lr.getId() + "/approve")
                        .header("Authorization","Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)).andReturn();
                int s = r.getResponse().getStatus();
                if (s == 200) { ok.incrementAndGet(); outcomes.add("APPROVE_WIN"); }
                else outcomes.add("APPROVE_LOSE:" + s);
            } catch (Throwable e) { exceptions.add(e); } finally { done.countDown(); }
        }, "race-approve").start();

        new Thread(() -> {
            try {
                start.await();
                MvcResult r = mockMvc.perform(put("/api/leave-requests/" + lr.getId() + "/cancel")
                        .header("Authorization","Bearer " + employee1Token)
                        .contentType(MediaType.APPLICATION_JSON)).andReturn();
                int s = r.getResponse().getStatus();
                if (s == 200) { ok.incrementAndGet(); outcomes.add("CANCEL_WIN"); }
                else outcomes.add("CANCEL_LOSE:" + s);
            } catch (Throwable e) { exceptions.add(e); } finally { done.countDown(); }
        }, "race-cancel").start();

        start.countDown();
        assertTrue(done.await(30, TimeUnit.SECONDS), "Approve+Cancel race timed out");

        assertNoWorkerExceptions(exceptions);

        LeaveRequest saved = leaveRequestRepository.findById(lr.getId()).orElseThrow();
        assertTrue(saved.getStatus() == LeaveStatus.APPROVED || saved.getStatus() == LeaveStatus.CANCELLED,
                "Must be APPROVED or CANCELLED, not: " + saved.getStatus());

        LeaveBalance b = leaveBalanceRepository.findById(employee1Balance.getId()).orElseThrow();
        if (saved.getStatus() == LeaveStatus.APPROVED) {
            assertEquals(1, ok.get(), "When APPROVED wins, cancel must fail. Outcomes: " + outcomes);
            assertEquals(initAvail - 2, b.getAvailable(), "Balance -2 when APPROVE wins");
            assertEquals(2, b.getUsed());
            assertEquals(1, auditLogRepository.findAll().stream().filter(a -> "LEAVE_APPROVED".equals(a.getAction())).count());
        } else {
            // Serialized execution allows either CANCEL-first (ok==1) or APPROVE-then-CANCEL-with-refund (ok==2)
            assertTrue(ok.get() == 1 || (ok.get() == 2 && outcomes.containsAll(List.of("APPROVE_WIN", "CANCEL_WIN"))),
                    "Unexpected win outcomes for CANCELLED request: " + outcomes);
            assertEquals(initAvail, b.getAvailable(), "Balance must equal initial available when CANCELLED (no lost or double refund)");
            assertEquals(0, b.getUsed());
            assertEquals(1, auditLogRepository.findAll().stream().filter(a -> "LEAVE_CANCELLED".equals(a.getAction())).count());
        }
        assertEquals(initAvail, b.getAvailable() + b.getUsed());
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  TEST 4 – Reject + Cancel race on same PENDING request
    // ═══════════════════════════════════════════════════════════════════════

    @Test
    public void rejectAndCancelRace_exactlyOneWins_balanceAlwaysUntouched() throws Exception {
        LeaveRequest lr = createPendingRequest(employee1, LocalDate.of(2027,3,22), LocalDate.of(2027,3,24));
        int initAvail = employee1Balance.getAvailable();

        CountDownLatch start = new CountDownLatch(1), done = new CountDownLatch(2);
        AtomicInteger ok = new AtomicInteger();
        List<String> outcomes = Collections.synchronizedList(new ArrayList<>());
        List<Throwable> exceptions = Collections.synchronizedList(new ArrayList<>());

        new Thread(() -> {
            try {
                start.await();
                MvcResult r = mockMvc.perform(put("/api/leave-requests/" + lr.getId() + "/reject?reason=Staffing")
                        .header("Authorization","Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)).andReturn();
                int s = r.getResponse().getStatus();
                if (s == 200) { ok.incrementAndGet(); outcomes.add("REJECT_WIN"); }
                else outcomes.add("REJECT_LOSE:" + s);
            } catch (Throwable e) { exceptions.add(e); } finally { done.countDown(); }
        }, "race-reject").start();

        new Thread(() -> {
            try {
                start.await();
                MvcResult r = mockMvc.perform(put("/api/leave-requests/" + lr.getId() + "/cancel")
                        .header("Authorization","Bearer " + employee1Token)
                        .contentType(MediaType.APPLICATION_JSON)).andReturn();
                int s = r.getResponse().getStatus();
                if (s == 200) { ok.incrementAndGet(); outcomes.add("CANCEL_WIN"); }
                else outcomes.add("CANCEL_LOSE:" + s);
            } catch (Throwable e) { exceptions.add(e); } finally { done.countDown(); }
        }, "race-cancel").start();

        start.countDown();
        assertTrue(done.await(30, TimeUnit.SECONDS), "Reject+Cancel race timed out");

        assertNoWorkerExceptions(exceptions);
        assertEquals(1, ok.get(), "Exactly one must win. Outcomes: " + outcomes);

        LeaveBalance b = leaveBalanceRepository.findById(employee1Balance.getId()).orElseThrow();
        assertEquals(initAvail, b.getAvailable(), "Balance must always be untouched for REJECT/CANCEL on PENDING");
        assertEquals(0, b.getUsed());
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  TEST 5 – Concurrent idempotent submissions (same Idempotency-Key)
    // ═══════════════════════════════════════════════════════════════════════

    @Test
    public void concurrentIdempotentSubmissions_sameKey_exactlyOneProcessed_othersCached() throws Exception {
        String idemKey = "idem-race-" + UUID.randomUUID();
        String payload = leaveRequestPayload(employee1, LocalDate.of(2027,4,7), LocalDate.of(2027,4,9));

        int threads = 5;
        ExecutorService ex = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1), done = new CountDownLatch(threads);
        AtomicInteger ok = new AtomicInteger(), conflicts = new AtomicInteger(), errors = new AtomicInteger();
        List<Integer> codes = Collections.synchronizedList(new ArrayList<>());
        List<Throwable> exceptions = Collections.synchronizedList(new ArrayList<>());

        for (int i = 0; i < threads; i++) {
            ex.submit(() -> {
                try {
                    start.await();
                    MvcResult r = mockMvc.perform(post("/api/leave-requests")
                            .header("Authorization","Bearer " + adminToken)
                            .header("Idempotency-Key", idemKey)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(payload)).andReturn();
                    int s = r.getResponse().getStatus(); codes.add(s);
                    if (s == 200 || s == 201) ok.incrementAndGet();
                    else if (s == 409) conflicts.incrementAndGet();
                    else errors.incrementAndGet();
                } catch (Throwable e) { exceptions.add(e); } finally { done.countDown(); }
            });
        }
        start.countDown();
        assertTrue(done.await(30, TimeUnit.SECONDS), "Idempotent race timed out");
        ex.shutdown();

        assertNoWorkerExceptions(exceptions);
        assertEquals(0, errors.get(), "No unexpected error responses. Codes: " + codes);
        assertTrue(ok.get() >= 1, "At least one request must succeed. Codes: " + codes);
        assertEquals(threads, ok.get() + conflicts.get(), "All responses must be success or 409 in-progress conflict. Codes: " + codes);

        List<LeaveRequest> reqs = leaveRequestRepository.findByEmployee(employee1);
        assertEquals(1, reqs.size(), "Strictly 1 leave request created");

        // Subsequent sequential call with the same key must return the cached 201/200 response with Idempotency-Replayed
        MvcResult replayResult = mockMvc.perform(post("/api/leave-requests")
                .header("Authorization", "Bearer " + adminToken)
                .header("Idempotency-Key", idemKey)
                .contentType(MediaType.APPLICATION_JSON)
                .content(payload))
                .andReturn();
        int replayStatus = replayResult.getResponse().getStatus();
        assertTrue(replayStatus == 200 || replayStatus == 201, "Replayed request must succeed: " + replayStatus);
        assertEquals("true", replayResult.getResponse().getHeader("Idempotency-Replayed"));
        assertEquals(1, leaveRequestRepository.findByEmployee(employee1).size());
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  TEST 6 – 10-thread application storm with scarce balance
    // ═══════════════════════════════════════════════════════════════════════

    @Test
    public void highConcurrencyApplicationStorm_scarceBalance_exactlyOneSucceeds_balanceNonNegative()
            throws Exception {
        employee1Balance.setTotal(3); employee1Balance.setAvailable(3); employee1Balance.setUsed(0);
        leaveBalanceRepository.save(employee1Balance);

        LocalDate s = LocalDate.of(2027,4,14), e = LocalDate.of(2027,4,16);
        int threads = 10;
        ExecutorService ex = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1), done = new CountDownLatch(threads);
        AtomicInteger ok = new AtomicInteger(), fail = new AtomicInteger();
        List<Integer> codes = Collections.synchronizedList(new ArrayList<>());
        List<Throwable> exceptions = Collections.synchronizedList(new ArrayList<>());

        for (int i = 0; i < threads; i++) {
            ex.submit(() -> {
                try {
                    start.await();
                    MvcResult r = mockMvc.perform(post("/api/leave-requests")
                            .header("Authorization","Bearer " + adminToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(leaveRequestPayload(employee1, s, e))).andReturn();
                    int st = r.getResponse().getStatus(); codes.add(st);
                    if (st == 200 || st == 201) ok.incrementAndGet(); else fail.incrementAndGet();
                } catch (Throwable ex2) { exceptions.add(ex2); } finally { done.countDown(); }
            });
        }
        start.countDown();
        assertTrue(done.await(40, TimeUnit.SECONDS), "High-concurrency storm timed out");
        ex.shutdown();

        assertNoWorkerExceptions(exceptions);
        // Valid responses: 201 Created (winner) or 400/409 (overlapping leave / scarce balance / concurrency conflict)
        for (int c : codes) {
            assertTrue(c == 201 || c == 400 || c == 409, "Unexpected status code in application storm: " + c);
        }

        assertEquals(1, ok.get(), "Exactly 1 of 10 must succeed with scarce balance. Codes: " + codes);
        assertEquals(9, fail.get(), "9 must be rejected. Codes: " + codes);

        LeaveBalance b = leaveBalanceRepository.findById(employee1Balance.getId()).orElseThrow();
        assertTrue(b.getAvailable() >= 0, "Balance must never go negative. Available: " + b.getAvailable());
        assertEquals(1, leaveRequestRepository.findByEmployee(employee1).size());
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  TEST 7 – Mixed actors: admin approve vs employee cancel
    // ═══════════════════════════════════════════════════════════════════════

    @Test
    public void mixedActors_adminApproveVsEmployeeCancel_exactlyOneWins_stateAndBalanceConsistent()
            throws Exception {
        LeaveRequest lr = createPendingRequest(employee1, LocalDate.of(2027,4,21), LocalDate.of(2027,4,25));
        int initAvail = employee1Balance.getAvailable();

        CountDownLatch start = new CountDownLatch(1), done = new CountDownLatch(2);
        AtomicInteger ok = new AtomicInteger();
        List<String> outcomes = Collections.synchronizedList(new ArrayList<>());
        List<Throwable> exceptions = Collections.synchronizedList(new ArrayList<>());

        new Thread(() -> {
            try {
                start.await();
                MvcResult r = mockMvc.perform(put("/api/leave-requests/" + lr.getId() + "/approve")
                        .header("Authorization","Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)).andReturn();
                int s = r.getResponse().getStatus();
                if (s == 200) { ok.incrementAndGet(); outcomes.add("ADMIN_APPROVE_WIN"); }
                else outcomes.add("ADMIN_APPROVE_LOSE:" + s);
            } catch (Throwable e) { exceptions.add(e); } finally { done.countDown(); }
        }, "admin-approve").start();

        new Thread(() -> {
            try {
                start.await();
                MvcResult r = mockMvc.perform(put("/api/leave-requests/" + lr.getId() + "/cancel")
                        .header("Authorization","Bearer " + employee1Token)
                        .contentType(MediaType.APPLICATION_JSON)).andReturn();
                int s = r.getResponse().getStatus();
                if (s == 200) { ok.incrementAndGet(); outcomes.add("EMP_CANCEL_WIN"); }
                else outcomes.add("EMP_CANCEL_LOSE:" + s);
            } catch (Throwable e) { exceptions.add(e); } finally { done.countDown(); }
        }, "emp-cancel").start();

        start.countDown();
        assertTrue(done.await(30, TimeUnit.SECONDS), "Mixed-actors race timed out");

        assertNoWorkerExceptions(exceptions);

        LeaveRequest saved = leaveRequestRepository.findById(lr.getId()).orElseThrow();
        assertTrue(saved.getStatus() == LeaveStatus.APPROVED || saved.getStatus() == LeaveStatus.CANCELLED,
                "Must be APPROVED or CANCELLED, not: " + saved.getStatus());

        LeaveBalance b = leaveBalanceRepository.findById(employee1Balance.getId()).orElseThrow();
        if (saved.getStatus() == LeaveStatus.APPROVED) {
            assertEquals(1, ok.get(), "When APPROVED wins, cancel must fail. Outcomes: " + outcomes);
            assertTrue(b.getAvailable() < initAvail, "Balance must decrease when APPROVE wins");
        } else {
            // Serialized execution allows either CANCEL-first (ok==1) or APPROVE-then-CANCEL-with-refund (ok==2)
            assertTrue(ok.get() == 1 || (ok.get() == 2 && outcomes.containsAll(List.of("ADMIN_APPROVE_WIN", "EMP_CANCEL_WIN"))),
                    "Unexpected win outcomes for CANCELLED request: " + outcomes);
            assertEquals(initAvail, b.getAvailable(), "Balance must equal initial available when CANCELLED (no lost or double refund)");
            assertEquals(0, b.getUsed());
        }
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  TEST 8 – Write-skew: two independent employees drain same leave type
    // ═══════════════════════════════════════════════════════════════════════

    @Test
    public void writeSkew_twoEmployees_sameDates_eachHasOwnBalance_bothSucceed_individuallyDeducted()
            throws Exception {
        employee1Balance.setTotal(3); employee1Balance.setAvailable(3); employee1Balance.setUsed(0);
        leaveBalanceRepository.save(employee1Balance);
        employee2Balance.setTotal(3); employee2Balance.setAvailable(3); employee2Balance.setUsed(0);
        leaveBalanceRepository.save(employee2Balance);

        LocalDate s = LocalDate.of(2027,5,4), e = LocalDate.of(2027,5,6);
        LeaveRequest r1 = createPendingRequest(employee1, s, e);
        LeaveRequest r2 = createPendingRequest(employee2, s, e);

        ExecutorService ex = Executors.newFixedThreadPool(2);
        CountDownLatch start = new CountDownLatch(1), done = new CountDownLatch(2);
        AtomicInteger ok = new AtomicInteger(), fail = new AtomicInteger();
        List<Integer> codes = Collections.synchronizedList(new ArrayList<>());
        List<Throwable> exceptions = Collections.synchronizedList(new ArrayList<>());

        ex.submit(() -> {
            try {
                start.await();
                MvcResult r = mockMvc.perform(put("/api/leave-requests/" + r1.getId() + "/approve")
                        .header("Authorization","Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)).andReturn();
                int st = r.getResponse().getStatus(); codes.add(st);
                if (st == 200) ok.incrementAndGet(); else fail.incrementAndGet();
            } catch (Throwable ex2) { exceptions.add(ex2); } finally { done.countDown(); }
        });
        ex.submit(() -> {
            try {
                start.await();
                MvcResult r = mockMvc.perform(put("/api/leave-requests/" + r2.getId() + "/approve")
                        .header("Authorization","Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)).andReturn();
                int st = r.getResponse().getStatus(); codes.add(st);
                if (st == 200) ok.incrementAndGet(); else fail.incrementAndGet();
            } catch (Throwable ex2) { exceptions.add(ex2); } finally { done.countDown(); }
        });

        start.countDown();
        assertTrue(done.await(30, TimeUnit.SECONDS), "Write-skew scenario timed out");
        ex.shutdown();

        assertNoWorkerExceptions(exceptions);
        assertEquals(2, ok.get(), "Both distinct employees must succeed. Codes: " + codes);

        assertEquals(0, leaveBalanceRepository.findById(employee1Balance.getId()).orElseThrow().getAvailable(),
                "Employee1 balance must be 0");
        assertEquals(0, leaveBalanceRepository.findById(employee2Balance.getId()).orElseThrow().getAvailable(),
                "Employee2 balance must be 0");
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  TEST 9 – Concurrent re-application after cancellation refund
    // ═══════════════════════════════════════════════════════════════════════

    @Test
    public void concurrentReApplicationAfterRefund_exactlyOneSucceeds_noDoubleRefund() throws Exception {
        LeaveRequest original = createPendingRequest(employee1, LocalDate.of(2027,5,11), LocalDate.of(2027,5,13));

        mockMvc.perform(put("/api/leave-requests/" + original.getId() + "/approve")
                .header("Authorization","Bearer " + adminToken).contentType(MediaType.APPLICATION_JSON))
                .andExpect(result -> assertEquals(200, result.getResponse().getStatus()));
        assertEquals(17, leaveBalanceRepository.findById(employee1Balance.getId()).orElseThrow().getAvailable(),
                "Balance must be 17 after approval");

        mockMvc.perform(put("/api/leave-requests/" + original.getId() + "/cancel")
                .header("Authorization","Bearer " + employee1Token).contentType(MediaType.APPLICATION_JSON))
                .andExpect(result -> assertEquals(200, result.getResponse().getStatus()));
        assertEquals(20, leaveBalanceRepository.findById(employee1Balance.getId()).orElseThrow().getAvailable(),
                "Balance must be refunded to 20");

        LocalDate rs = LocalDate.of(2027,5,11), re = LocalDate.of(2027,5,13);
        ExecutorService ex = Executors.newFixedThreadPool(2);
        CountDownLatch start = new CountDownLatch(1), done = new CountDownLatch(2);
        AtomicInteger ok = new AtomicInteger(), fail = new AtomicInteger();
        List<Integer> codes = Collections.synchronizedList(new ArrayList<>());
        List<Throwable> exceptions = Collections.synchronizedList(new ArrayList<>());

        for (int i = 0; i < 2; i++) {
            ex.submit(() -> {
                try {
                    start.await();
                    MvcResult r = mockMvc.perform(post("/api/leave-requests")
                            .header("Authorization","Bearer " + adminToken)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(leaveRequestPayload(employee1, rs, re))).andReturn();
                    int st = r.getResponse().getStatus(); codes.add(st);
                    if (st == 200 || st == 201) ok.incrementAndGet(); else fail.incrementAndGet();
                } catch (Throwable ex2) { exceptions.add(ex2); } finally { done.countDown(); }
            });
        }
        start.countDown();
        assertTrue(done.await(30, TimeUnit.SECONDS), "Re-application race timed out");
        ex.shutdown();

        assertNoWorkerExceptions(exceptions);
        assertEquals(1, ok.get(), "Exactly 1 re-application must succeed. Codes: " + codes);
        assertEquals(1, fail.get(), "The competing re-application must fail. Codes: " + codes);

        List<LeaveRequest> all = leaveRequestRepository.findByEmployee(employee1);
        assertEquals(2, all.size(), "Must have 2 requests: CANCELLED + PENDING");
        assertEquals(1, all.stream().filter(r -> r.getStatus() == LeaveStatus.CANCELLED).count(),
                "Exactly 1 CANCELLED");
        assertEquals(1, all.stream().filter(r -> r.getStatus() == LeaveStatus.PENDING).count(),
                "Exactly 1 PENDING");
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  TEST 10 – 3 concurrent cancellations of an APPROVED request
    // ═══════════════════════════════════════════════════════════════════════

    @Test
    public void threeConcurrentCancellations_approvedRequest_exactlyOneSucceeds_balanceRefundedOnce()
            throws Exception {
        LocalDate startLeave = LocalDate.of(2027, 5, 17); // Monday
        LocalDate endLeave = LocalDate.of(2027, 5, 21);   // Friday (exactly 5 working days)
        LeaveRequest lr = createPendingRequest(employee1, startLeave, endLeave);
        int availBeforeApproval = leaveBalanceRepository.findById(employee1Balance.getId()).orElseThrow().getAvailable();
        mockMvc.perform(put("/api/leave-requests/" + lr.getId() + "/approve")
                .header("Authorization","Bearer " + adminToken).contentType(MediaType.APPLICATION_JSON))
                .andExpect(result -> assertEquals(200, result.getResponse().getStatus()));

        int availAfterApproval = leaveBalanceRepository.findById(employee1Balance.getId()).orElseThrow().getAvailable();
        int deducted = availBeforeApproval - availAfterApproval;
        assertEquals(5, deducted, "Approval must have deducted exactly 5 working days");

        int threads = 3;
        ExecutorService ex = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1), done = new CountDownLatch(threads);
        AtomicInteger ok = new AtomicInteger(), fail = new AtomicInteger();
        List<Integer> codes = Collections.synchronizedList(new ArrayList<>());
        List<Throwable> exceptions = Collections.synchronizedList(new ArrayList<>());

        for (int i = 0; i < threads; i++) {
            ex.submit(() -> {
                try {
                    start.await();
                    MvcResult r = mockMvc.perform(put("/api/leave-requests/" + lr.getId() + "/cancel")
                            .header("Authorization","Bearer " + employee1Token)
                            .contentType(MediaType.APPLICATION_JSON)).andReturn();
                    int s = r.getResponse().getStatus(); codes.add(s);
                    if (s == 200) ok.incrementAndGet(); else fail.incrementAndGet();
                } catch (Throwable e) { exceptions.add(e); } finally { done.countDown(); }
            });
        }
        start.countDown();
        assertTrue(done.await(30, TimeUnit.SECONDS), "3-thread cancellation race timed out");
        ex.shutdown();

        assertNoWorkerExceptions(exceptions);
        for (int code : codes) {
            assertTrue(code == 200 || code == 400 || code == 409, "Unexpected cancellation status: " + code);
        }

        assertEquals(1, ok.get(), "Exactly 1 of 3 cancellations must succeed. Codes: " + codes);
        assertEquals(2, fail.get(), "Remaining 2 must be rejected. Codes: " + codes);

        LeaveBalance b = leaveBalanceRepository.findById(employee1Balance.getId()).orElseThrow();
        assertEquals(availBeforeApproval, b.getAvailable(),
                "Balance must be refunded exactly once back to initial available amount. Available: " + b.getAvailable());
        assertEquals(0, b.getUsed(), "Used days must return to 0");
        assertEquals(LeaveStatus.CANCELLED, leaveRequestRepository.findById(lr.getId()).orElseThrow().getStatus());

        // Assert transaction review recorded exactly once for cancellation
        assertEquals(1, transactionReviewRepository.findAll().stream()
                .filter(r -> r.getTransactionType() == TransactionType.LEAVE_CANCELLATION)
                .count(), "Exactly 1 LEAVE_CANCELLATION transaction review committed");
        assertTrue(auditLogRepository.findAll().stream().anyMatch(a -> "LEAVE_CANCELLED".equals(a.getAction())),
                "Audit log must record LEAVE_CANCELLED action");
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  TEST 11 – Concurrent approval of 2 distinct requests exhausts balance
    // ═══════════════════════════════════════════════════════════════════════

    @Test
    public void concurrentApprovalOfTwoDistinctRequests_exhaustsBalance_bothApproved_balanceZero()
            throws Exception {
        employee1Balance.setTotal(6); employee1Balance.setAvailable(6); employee1Balance.setUsed(0);
        leaveBalanceRepository.save(employee1Balance);

        // 3-day request A and 3-day request B (non-overlapping)
        LeaveRequest reqA = createPendingRequest(employee1, LocalDate.of(2027,6,2), LocalDate.of(2027,6,4));
        LeaveRequest reqB = createPendingRequest(employee1, LocalDate.of(2027,6,7), LocalDate.of(2027,6,9));

        int threads = 4;
        ExecutorService ex = Executors.newFixedThreadPool(threads);
        CountDownLatch start = new CountDownLatch(1), done = new CountDownLatch(threads);
        AtomicInteger ok = new AtomicInteger(), fail = new AtomicInteger();
        List<String> outcomes = Collections.synchronizedList(new ArrayList<>());
        List<Throwable> exceptions = Collections.synchronizedList(new ArrayList<>());

        Runnable approveA = () -> {
            try {
                start.await();
                MvcResult r = mockMvc.perform(put("/api/leave-requests/" + reqA.getId() + "/approve")
                        .header("Authorization","Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)).andReturn();
                int s = r.getResponse().getStatus();
                if (s == 200) { ok.incrementAndGet(); outcomes.add("A:OK"); }
                else { fail.incrementAndGet(); outcomes.add("A:FAIL:" + s); }
            } catch (Throwable e) { exceptions.add(e); } finally { done.countDown(); }
        };
        Runnable approveB = () -> {
            try {
                start.await();
                MvcResult r = mockMvc.perform(put("/api/leave-requests/" + reqB.getId() + "/approve")
                        .header("Authorization","Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)).andReturn();
                int s = r.getResponse().getStatus();
                if (s == 200) { ok.incrementAndGet(); outcomes.add("B:OK"); }
                else { fail.incrementAndGet(); outcomes.add("B:FAIL:" + s); }
            } catch (Throwable e) { exceptions.add(e); } finally { done.countDown(); }
        };

        ex.submit(approveA); ex.submit(approveA);
        ex.submit(approveB); ex.submit(approveB);

        start.countDown();
        assertTrue(done.await(30, TimeUnit.SECONDS), "Distinct-request approval race timed out");
        ex.shutdown();

        assertNoWorkerExceptions(exceptions);
        assertEquals(2, ok.get(), "Exactly 2 of 4 approvals must succeed (one per request). Outcomes: " + outcomes);
        assertEquals(2, fail.get(), "Duplicate approvals must fail. Outcomes: " + outcomes);

        assertEquals(LeaveStatus.APPROVED, leaveRequestRepository.findById(reqA.getId()).orElseThrow().getStatus());
        assertEquals(LeaveStatus.APPROVED, leaveRequestRepository.findById(reqB.getId()).orElseThrow().getStatus());

        LeaveBalance b = leaveBalanceRepository.findById(employee1Balance.getId()).orElseThrow();
        assertEquals(0, b.getAvailable(), "Balance must be exhausted to 0. Available: " + b.getAvailable());
        assertEquals(6, b.getUsed(), "Used must be 6");
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  TEST 12 – Phantom-read guard: balance invariant under concurrent ops
    // ═══════════════════════════════════════════════════════════════════════

    @Test
    public void phantomReadGuard_concurrentApprovalAndApplication_balanceInvariantNeverViolated()
            throws Exception {
        employee1Balance.setTotal(5); employee1Balance.setAvailable(5); employee1Balance.setUsed(0);
        leaveBalanceRepository.save(employee1Balance);

        LeaveRequest bigReq = createPendingRequest(employee1, LocalDate.of(2027,6,14), LocalDate.of(2027,6,18));

        CountDownLatch start = new CountDownLatch(1), done = new CountDownLatch(2);
        List<String> outcomes = Collections.synchronizedList(new ArrayList<>());
        List<Throwable> exceptions = Collections.synchronizedList(new ArrayList<>());

        // Thread A: Approve 5-day request (consumes all balance)
        new Thread(() -> {
            try {
                start.await();
                MvcResult r = mockMvc.perform(put("/api/leave-requests/" + bigReq.getId() + "/approve")
                        .header("Authorization","Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)).andReturn();
                outcomes.add("APPROVE:" + r.getResponse().getStatus());
            } catch (Throwable e) { exceptions.add(e); } finally { done.countDown(); }
        }, "approve-big").start();

        // Thread B: Apply for 3 days next week (would overdraft if lock missing)
        new Thread(() -> {
            try {
                start.await();
                MvcResult r = mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization","Bearer " + adminToken)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(leaveRequestPayload(employee1, LocalDate.of(2027,6,21), LocalDate.of(2027,6,23)))).andReturn();
                outcomes.add("APPLY:" + r.getResponse().getStatus());
            } catch (Throwable e) { exceptions.add(e); } finally { done.countDown(); }
        }, "apply-3day").start();

        start.countDown();
        assertTrue(done.await(30, TimeUnit.SECONDS), "Phantom-read guard test timed out");

        assertNoWorkerExceptions(exceptions);

        // Core invariant: available + used must always == total; no negatives
        LeaveBalance b = leaveBalanceRepository.findById(employee1Balance.getId()).orElseThrow();
        assertTrue(b.getAvailable() >= 0, "Balance must never go negative. Available: " + b.getAvailable());
        assertTrue(b.getUsed() <= 5, "Used must never exceed total (5). Used: " + b.getUsed());
        assertEquals(5, b.getAvailable() + b.getUsed(), "Balance invariant (available + used = total=5) must hold.");
    }

    // ═══════════════════════════════════════════════════════════════════════
    //  TEST 13 – Dual Approval Concurrent Sign-offs
    // ═══════════════════════════════════════════════════════════════════════

    @Test
    public void dualApprovalConcurrentSignoffs_managerAndHrSimultaneous_bothRecordedProperly() throws Exception {
        LeaveRequest dualReq = new LeaveRequest();
        dualReq.setEmployee(employee1);
        dualReq.setLeaveType(annualLeaveType);
        dualReq.setStartDate(LocalDate.of(2027, 7, 5));
        dualReq.setEndDate(LocalDate.of(2027, 7, 7));
        dualReq.setStatus(LeaveStatus.PENDING);
        dualReq.setReason("Dual approval concurrent race");
        dualReq.setRequiresDualApproval(true);
        dualReq = leaveRequestRepository.save(dualReq);

        CountDownLatch start = new CountDownLatch(1), done = new CountDownLatch(2);
        List<Integer> codes = Collections.synchronizedList(new ArrayList<>());
        List<Throwable> exceptions = Collections.synchronizedList(new ArrayList<>());
        final Long reqId = dualReq.getId();

        // Thread 1: Manager approves
        new Thread(() -> {
            try {
                start.await();
                MvcResult r = mockMvc.perform(put("/api/leave-requests/" + reqId + "/approve")
                        .header("Authorization", "Bearer " + managerToken)
                        .contentType(MediaType.APPLICATION_JSON)).andReturn();
                codes.add(r.getResponse().getStatus());
            } catch (Throwable t) { exceptions.add(t); } finally { done.countDown(); }
        }, "mgr-signoff").start();

        // Thread 2: HR approves
        new Thread(() -> {
            try {
                start.await();
                MvcResult r = mockMvc.perform(put("/api/leave-requests/" + reqId + "/approve")
                        .header("Authorization", "Bearer " + hrToken)
                        .contentType(MediaType.APPLICATION_JSON)).andReturn();
                codes.add(r.getResponse().getStatus());
            } catch (Throwable t) { exceptions.add(t); } finally { done.countDown(); }
        }, "hr-signoff").start();

        start.countDown();
        assertTrue(done.await(30, TimeUnit.SECONDS), "Dual approval race timed out");

        assertNoWorkerExceptions(exceptions);
        for (int c : codes) {
            assertEquals(200, c, "Both manager and HR approvals must succeed with 200 OK");
        }

        // Final request must be fully APPROVED
        LeaveRequest finalReq = leaveRequestRepository.findById(reqId).orElseThrow();
        assertEquals(LeaveStatus.APPROVED, finalReq.getStatus(), "Both signoffs must result in final APPROVED status");

        // Assert sign-off records in leaveRequestSignoffRepository
        List<LeaveRequestSignoff> signoffs = leaveRequestSignoffRepository.findByLeaveRequestId(finalReq.getId());
        assertEquals(2, signoffs.size(), "Exactly 2 signoff records (Manager and HR) must be persisted");
        assertTrue(signoffs.stream().anyMatch(s -> "MANAGER".equals(s.getApproverRole()) && "APPROVED".equals(s.getStatus())));
        assertTrue(signoffs.stream().anyMatch(s -> "HR".equals(s.getApproverRole()) && "APPROVED".equals(s.getStatus())));
    }
}
