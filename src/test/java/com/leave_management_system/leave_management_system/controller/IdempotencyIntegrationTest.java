package com.leave_management_system.leave_management_system.controller;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.leave_management_system.leave_management_system.dto.LeaveRequestDTO;
import com.leave_management_system.leave_management_system.dto.LeaveResponseDTO;
import com.leave_management_system.leave_management_system.entity.*;
import com.leave_management_system.leave_management_system.repository.*;
import com.leave_management_system.leave_management_system.security.JwtUtils;
import com.leave_management_system.leave_management_system.security.idempotency.IdempotencyFilter;
import com.leave_management_system.leave_management_system.security.idempotency.IdempotencyService;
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
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;

import org.springframework.test.annotation.DirtiesContext;
import com.leave_management_system.leave_management_system.security.RolePermissionIsolationTestHelper;
import static org.junit.jupiter.api.Assertions.*;
import static org.springframework.security.test.web.servlet.setup.SecurityMockMvcConfigurers.springSecurity;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.*;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@ActiveProfiles("test")
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
public class IdempotencyIntegrationTest {

    private MockMvc mockMvc;

    @Autowired
    private WebApplicationContext webApplicationContext;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private RoleRepository roleRepository;

    @Autowired(required = false)
    private RolePermissionIsolationTestHelper permissionHelper;

    @Autowired
    private PermissionRepository permissionRepository;

    @Autowired
    private EmployeeRepository employeeRepository;

    @Autowired
    private LeaveTypeRepository leaveTypeRepository;

    @Autowired
    private LeaveBalanceRepository leaveBalanceRepository;

    @Autowired
    private LeaveRequestRepository leaveRequestRepository;

    @Autowired
    private LeaveRequestSignoffRepository leaveRequestSignoffRepository;

    @Autowired
    private IdempotencyKeyRepository idempotencyKeyRepository;

    @Autowired
    private IdempotencyService idempotencyService;

    @Autowired
    private IdempotencyFilter idempotencyFilter;

    @Autowired
    private RefreshTokenRepository refreshTokenRepository;

    @Autowired
    private SecurityEventRepository securityEventRepository;

    @Autowired
    private AuditLogRepository auditLogRepository;

    @Autowired
    private LoginHistoryRepository loginHistoryRepository;

    @Autowired
    private AuthorizationAuditLogRepository authorizationAuditLogRepository;

    @Autowired
    private TransactionReviewRepository transactionReviewRepository;

    @Autowired
    private DepartmentRepository departmentRepository;

    @Autowired
    private PasswordEncoder passwordEncoder;

    @Autowired
    private JwtUtils jwtUtils;

    private final ObjectMapper objectMapper = new ObjectMapper().registerModule(new JavaTimeModule());

    private Employee employee1;
    private String employee1Token;

    private Employee employee2;
    private String employee2Token;

    private Employee managerEmployee;
    private String managerToken;

    private Employee noPermEmployee;
    private String noPermToken;

    private LeaveType annualLeaveType;

    @BeforeEach
    public void setup() {
        mockMvc = MockMvcBuilders.webAppContextSetup(webApplicationContext)
                .apply(springSecurity())
                .build();

        cleanup();

        // 1. Setup Permissions (Isolated per role)
        Permission pCreate = permissionRepository.findByName("LEAVE_CREATE")
                .orElseGet(() -> permissionRepository.save(new Permission("LEAVE_CREATE", "Create leave request")));
        Permission pCancel = permissionRepository.findByName("LEAVE_CANCEL")
                .orElseGet(() -> permissionRepository.save(new Permission("LEAVE_CANCEL", "Cancel leave request")));
        Permission pApprove = permissionRepository.findByName("LEAVE_APPROVE")
                .orElseGet(() -> permissionRepository.save(new Permission("LEAVE_APPROVE", "Approve leave request")));
        Permission pViewAll = permissionRepository.findByName("LEAVE_VIEW_ALL")
                .orElseGet(() -> permissionRepository.save(new Permission("LEAVE_VIEW_ALL", "View all leave requests")));

        Role empRole = roleRepository.findByName("EMPLOYEE").orElseGet(() -> roleRepository.save(new Role("EMPLOYEE")));
        empRole.getPermissions().addAll(Set.of(pCreate, pCancel));
        roleRepository.save(empRole);

        Role mgrRole = roleRepository.findByName("MANAGER").orElseGet(() -> roleRepository.save(new Role("MANAGER")));
        mgrRole.getPermissions().addAll(Set.of(pCreate, pCancel, pApprove, pViewAll));
        roleRepository.save(mgrRole);

        Role emptyRole = roleRepository.findByName("GUEST").orElseGet(() -> roleRepository.save(new Role("GUEST")));

        // 2. Setup Leave Types
        LeaveType lt = new LeaveType();
        lt.setName("Idempotency Annual " + UUID.randomUUID().toString().substring(0, 5));
        lt.setDefaultDays(30);
        lt.setActive(true);
        annualLeaveType = leaveTypeRepository.save(lt);

        // 3. Setup Employee 1
        User user1 = new User();
        user1.setEmail("idemp-emp1-" + UUID.randomUUID() + "@test.com");
        user1.setPassword(passwordEncoder.encode("Pass123!"));
        user1.setActive(true);
        user1.setAccountNonLocked(true);
        user1.setRoles(Set.of(empRole));
        User savedUser1 = userRepository.save(user1);

        Employee emp1 = new Employee();
        emp1.setFirstName("John");
        emp1.setLastName("Doe");
        emp1.setEmployeeCode("IDEMP_EMP1_" + System.currentTimeMillis() % 100000);
        emp1.setPhone("1234567890");
        emp1.setStatus("ACTIVE");
        emp1.setSalary(new BigDecimal("60000.00"));
        emp1.setUser(savedUser1);
        employee1 = employeeRepository.save(emp1);
        employee1Token = "Bearer " + jwtUtils.generateTokenFromUsername(user1.getEmail());

        // Employee 1 Leave Balances (current year and next year to prevent year rollover issues)
        int currentYear = LocalDate.now().getYear();
        for (int y = currentYear; y <= currentYear + 1; y++) {
            LeaveBalance bal1 = new LeaveBalance();
            bal1.setEmployee(employee1);
            bal1.setLeaveType(annualLeaveType);
            bal1.setYear(y);
            bal1.setTotal(30);
            bal1.setUsed(0);
            bal1.setAvailable(30);
            leaveBalanceRepository.save(bal1);
        }

        // 4. Setup Employee 2
        User user2 = new User();
        user2.setEmail("idemp-emp2-" + UUID.randomUUID() + "@test.com");
        user2.setPassword(passwordEncoder.encode("Pass123!"));
        user2.setActive(true);
        user2.setAccountNonLocked(true);
        user2.setRoles(Set.of(empRole));
        User savedUser2 = userRepository.save(user2);

        Employee emp2 = new Employee();
        emp2.setFirstName("Jane");
        emp2.setLastName("Smith");
        emp2.setEmployeeCode("IDEMP_EMP2_" + System.currentTimeMillis() % 100000);
        emp2.setPhone("0987654321");
        emp2.setStatus("ACTIVE");
        emp2.setSalary(new BigDecimal("70000.00"));
        emp2.setUser(savedUser2);
        employee2 = employeeRepository.save(emp2);
        employee2Token = "Bearer " + jwtUtils.generateTokenFromUsername(user2.getEmail());

        for (int y = currentYear; y <= currentYear + 1; y++) {
            LeaveBalance bal2 = new LeaveBalance();
            bal2.setEmployee(employee2);
            bal2.setLeaveType(annualLeaveType);
            bal2.setYear(y);
            bal2.setTotal(30);
            bal2.setUsed(0);
            bal2.setAvailable(30);
            leaveBalanceRepository.save(bal2);
        }

        // 5. Setup Manager
        User mgrUser = new User();
        mgrUser.setEmail("idemp-mgr-" + UUID.randomUUID() + "@test.com");
        mgrUser.setPassword(passwordEncoder.encode("Pass123!"));
        mgrUser.setActive(true);
        mgrUser.setAccountNonLocked(true);
        mgrUser.setRoles(Set.of(mgrRole));
        User savedMgrUser = userRepository.save(mgrUser);

        Employee mgr = new Employee();
        mgr.setFirstName("Boss");
        mgr.setLastName("Man");
        mgr.setEmployeeCode("IDEMP_MGR_" + System.currentTimeMillis() % 100000);
        mgr.setPhone("5555555555");
        mgr.setStatus("ACTIVE");
        mgr.setSalary(new BigDecimal("90000.00"));
        mgr.setUser(savedMgrUser);
        managerEmployee = employeeRepository.save(mgr);
        managerToken = "Bearer " + jwtUtils.generateTokenFromUsername(mgrUser.getEmail());

        employee1.setManager(managerEmployee);
        employee1 = employeeRepository.save(employee1);

        // 6. Setup No-Perm Employee (Guest)
        User noPermUser = new User();
        noPermUser.setEmail("idemp-noperm-" + UUID.randomUUID() + "@test.com");
        noPermUser.setPassword(passwordEncoder.encode("Pass123!"));
        noPermUser.setActive(true);
        noPermUser.setAccountNonLocked(true);
        noPermUser.setRoles(Set.of(emptyRole));
        User savedNoPermUser = userRepository.save(noPermUser);

        Employee noPerm = new Employee();
        noPerm.setFirstName("No");
        noPerm.setLastName("Perm");
        noPerm.setEmployeeCode("IDEMP_NOP_" + System.currentTimeMillis() % 100000);
        noPerm.setPhone("4444444444");
        noPerm.setStatus("ACTIVE");
        noPerm.setSalary(new BigDecimal("30000.00"));
        noPerm.setUser(savedNoPermUser);
        noPermEmployee = employeeRepository.save(noPerm);
        noPermToken = "Bearer " + jwtUtils.generateTokenFromUsername(noPermUser.getEmail());

        idempotencyFilter.setMaxBodySizeBytes(1048576L); // Reset default 1MB
    }

    @AfterEach
    public void cleanup() {
        idempotencyKeyRepository.deleteAll();
        leaveRequestSignoffRepository.deleteAll();
        leaveRequestRepository.deleteAll();
        leaveBalanceRepository.deleteAll();
        leaveTypeRepository.deleteAll();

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
        refreshTokenRepository.deleteAll();
        securityEventRepository.deleteAll();
        auditLogRepository.deleteAll();
        loginHistoryRepository.deleteAll();
        authorizationAuditLogRepository.deleteAll();
        transactionReviewRepository.deleteAll();
        userRepository.deleteAll();
        idempotencyFilter.setMaxBodySizeBytes(1048576L);
        if (permissionHelper != null) {
            permissionHelper.resetToCanonicalPermissions();
        }
    }

    private LocalDate getNextWeekday(int weeksAhead) {
        int targetYear = LocalDate.now().getYear() + 1;
        return LocalDate.of(targetYear, 3, 1)
                .with(java.time.temporal.TemporalAdjusters.nextOrSame(java.time.DayOfWeek.MONDAY))
                .plusWeeks(weeksAhead);
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 1. RESPONSE REPLAY FULL FIDELITY & REGRESSION TESTS
    // ─────────────────────────────────────────────────────────────────────────

    @Test
    public void testFirstRequestWithIdempotencyKey_SucceedsAndRecordsKey() throws Exception {
        String key = "key-first-" + UUID.randomUUID();

        LeaveRequestDTO dto = new LeaveRequestDTO();
        dto.setEmployeeId(employee1.getId());
        dto.setLeaveTypeId(annualLeaveType.getId());
        LocalDate baseStart = getNextWeekday(1);
        dto.setStartDate(baseStart);
        dto.setEndDate(baseStart.plusDays(2));
        dto.setReason("Vacation");

        MvcResult result = mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isCreated())
                .andReturn();

        assertEquals(key, result.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER));
        assertNull(result.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_REPLAYED_HEADER));

        // Verify key stored in database
        Optional<IdempotencyKey> keyOpt = idempotencyKeyRepository.findByIdempotencyKeyAndUserEmail(key, employee1.getUser().getEmail());
        assertTrue(keyOpt.isPresent());
        assertEquals("COMPLETED", keyOpt.get().getStatus());
        assertEquals(201, keyOpt.get().getResponseStatus());
        assertNotNull(keyOpt.get().getResponseBody());
        assertTrue(keyOpt.get().getResponseBody().contains("Vacation"));

        // Verify leave request in DB
        List<LeaveRequest> requests = leaveRequestRepository.findByEmployee(employee1);
        assertEquals(1, requests.size());
    }

    @Test
    public void testResponseReplay_PreservesStatusBodyContentTypeAndRelevantHeaders() throws Exception {
        String key = "key-full-fidelity-" + UUID.randomUUID();

        LeaveRequestDTO dto = new LeaveRequestDTO();
        dto.setEmployeeId(employee1.getId());
        dto.setLeaveTypeId(annualLeaveType.getId());
        LocalDate date = getNextWeekday(1);
        dto.setStartDate(date);
        dto.setEndDate(date.plusDays(2));
        dto.setReason("Full fidelity check");

        // 1. First Execution
        MvcResult firstResult = mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isCreated())
                .andReturn();

        int firstStatus = firstResult.getResponse().getStatus();
        String firstBody = firstResult.getResponse().getContentAsString();
        String firstContentType = firstResult.getResponse().getContentType();
        assertNull(firstResult.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_REPLAYED_HEADER));

        // 2. Replay execution with identical request and key
        MvcResult replayedResult = mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isCreated())
                .andReturn();

        // 3. Strict regression comparisons
        assertEquals(firstStatus, replayedResult.getResponse().getStatus(), "HTTP status must match exactly");
        assertEquals(firstBody, replayedResult.getResponse().getContentAsString(), "HTTP body must match exactly");
        assertTrue(replayedResult.getResponse().getContentType().contains("application/json"), "Content-Type must be preserved");
        assertEquals(key, replayedResult.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER));
        assertEquals("true", replayedResult.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_REPLAYED_HEADER));

        // 4. Ensure no duplicate records created in DB
        assertEquals(1, leaveRequestRepository.findByEmployee(employee1).size());
    }

    @Test
    public void testReplayingWithDifferentPayload_Returns409Conflict() throws Exception {
        String key = "key-mismatch-" + UUID.randomUUID();

        LeaveRequestDTO dto1 = new LeaveRequestDTO();
        dto1.setEmployeeId(employee1.getId());
        dto1.setLeaveTypeId(annualLeaveType.getId());
        LocalDate date1 = getNextWeekday(2);
        dto1.setStartDate(date1);
        dto1.setEndDate(date1.plusDays(2));
        dto1.setReason("Trip");

        // First execution
        mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto1)))
                .andExpect(status().isCreated());

        // Second execution with SAME key but DIFFERENT payload
        LeaveRequestDTO dto2 = new LeaveRequestDTO();
        dto2.setEmployeeId(employee1.getId());
        dto2.setLeaveTypeId(annualLeaveType.getId());
        LocalDate date2 = getNextWeekday(3);
        dto2.setStartDate(date2);
        dto2.setEndDate(date2.plusDays(2));
        dto2.setReason("Completely different reason");

        MvcResult mismatchResult = mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto2)))
                .andExpect(status().isConflict())
                .andReturn();

        String body = mismatchResult.getResponse().getContentAsString();
        assertTrue(body.contains("Idempotency key payload mismatch"));
        assertEquals(1, leaveRequestRepository.findByEmployee(employee1).size());
    }

    @Test
    public void testIdempotentApprovals_SafeRetryWithoutDoubleApprovalOrError() throws Exception {
        LeaveRequest req = new LeaveRequest();
        req.setEmployee(employee1);
        req.setLeaveType(annualLeaveType);
        LocalDate reqDate = getNextWeekday(4);
        req.setStartDate(reqDate);
        req.setEndDate(reqDate.plusDays(2));
        req.setStatus(LeaveStatus.PENDING);
        req.setReason("Need rest");
        req.setRequiresDualApproval(false);
        req = leaveRequestRepository.save(req);

        String approveKey = "key-approve-" + UUID.randomUUID();

        // First approval
        MvcResult firstApproval = mockMvc.perform(put("/api/leave-requests/" + req.getId() + "/approve")
                        .header("Authorization", managerToken)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, approveKey))
                .andExpect(status().isOk())
                .andReturn();

        assertNull(firstApproval.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_REPLAYED_HEADER));

        // Second approval retry with same key
        MvcResult secondApproval = mockMvc.perform(put("/api/leave-requests/" + req.getId() + "/approve")
                        .header("Authorization", managerToken)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, approveKey))
                .andExpect(status().isOk())
                .andReturn();

        assertEquals("true", secondApproval.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_REPLAYED_HEADER));
        assertEquals(approveKey, secondApproval.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER));

        // Verify balance deducted only once (3 working days deducted: 30 - 3 = 27)
        LeaveBalance b = leaveBalanceRepository.findByEmployeeAndLeaveTypeAndYear(employee1, annualLeaveType, reqDate.getYear()).orElseThrow();
        assertEquals(27, b.getAvailable());
        assertEquals(3, b.getUsed());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 2. FAILURE AND RETRY HANDLING TESTS
    // ─────────────────────────────────────────────────────────────────────────

    @Test
    public void testAuthenticationFailure_PermitsRetry_DoesNotLockKey() throws Exception {
        String key = "key-auth-fail-" + UUID.randomUUID();

        LeaveRequestDTO dto = new LeaveRequestDTO();
        dto.setEmployeeId(employee1.getId());
        dto.setLeaveTypeId(annualLeaveType.getId());
        LocalDate authDate = getNextWeekday(1);
        dto.setStartDate(authDate);
        dto.setEndDate(authDate.plusDays(2));
        dto.setReason("Auth retry test");

        // 1. Submit request with INVALID token -> 401 Unauthorized
        mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", "Bearer invalid.expired.token")
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isUnauthorized());

        // 2. Client refreshes token and retries with the SAME Idempotency-Key
        MvcResult retryResult = mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isCreated())
                .andReturn();

        assertEquals(key, retryResult.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER));
        assertNull(retryResult.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_REPLAYED_HEADER));

        // Exactly 1 leave request created
        assertEquals(1, leaveRequestRepository.findByEmployee(employee1).size());
    }

    @Test
    public void testAuthorizationFailure_PermitsRetry_DoesNotLockKey() throws Exception {
        String key = "key-authz-fail-" + UUID.randomUUID();

        LeaveRequestDTO dto = new LeaveRequestDTO();
        dto.setEmployeeId(employee1.getId());
        dto.setLeaveTypeId(annualLeaveType.getId());
        LocalDate authzDate = getNextWeekday(1);
        dto.setStartDate(authzDate);
        dto.setEndDate(authzDate.plusDays(2));
        dto.setReason("Authz retry test");

        // 1. Guest user without LEAVE_CREATE permission -> 403 Forbidden
        mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", noPermToken)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isForbidden());

        // 2. Authorized user submits using the SAME key -> succeeds
        MvcResult retryResult = mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isCreated())
                .andReturn();

        assertEquals(key, retryResult.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER));
        assertEquals(1, leaveRequestRepository.findByEmployee(employee1).size());
    }

    @Test
    public void testValidationFailure_PermitsRetry_CanCorrectPayload() throws Exception {
        String key = "key-val-fail-" + UUID.randomUUID();

        // Invalid payload: endDate is before startDate
        LocalDate valBase = getNextWeekday(2);
        LeaveRequestDTO invalidDto = new LeaveRequestDTO();
        invalidDto.setEmployeeId(employee1.getId());
        invalidDto.setLeaveTypeId(annualLeaveType.getId());
        invalidDto.setStartDate(valBase);
        invalidDto.setEndDate(valBase.minusDays(5)); // BEFORE start date!
        invalidDto.setReason("Invalid dates");

        // 1. Fails with 400 Bad Request
        mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(invalidDto)))
                .andExpect(status().isBadRequest());

        assertEquals(0, leaveRequestRepository.findByEmployee(employee1).size(), "No leave request created on 400");

        // 2. Client corrects the dates and retries with the SAME Idempotency-Key
        LeaveRequestDTO validDto = new LeaveRequestDTO();
        validDto.setEmployeeId(employee1.getId());
        validDto.setLeaveTypeId(annualLeaveType.getId());
        validDto.setStartDate(valBase);
        validDto.setEndDate(valBase.plusDays(2)); // Corrected!
        validDto.setReason("Corrected dates");

        mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(validDto)))
                .andExpect(status().isCreated());

        assertEquals(1, leaveRequestRepository.findByEmployee(employee1).size());
    }

    @Test
    public void testRetryingRequestCannotCreateDuplicateLeaveRequestsOrBalanceChanges() throws Exception {
        String key = "key-prevent-dup-" + UUID.randomUUID();

        LeaveRequestDTO dto = new LeaveRequestDTO();
        dto.setEmployeeId(employee1.getId());
        dto.setLeaveTypeId(annualLeaveType.getId());
        LocalDate dupDate = getNextWeekday(3);
        dto.setStartDate(dupDate);
        dto.setEndDate(dupDate.plusDays(2));
        dto.setReason("Prevent dup test");

        // Initial submission
        mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isCreated());

        // 3 consecutive retries with identical key
        for (int i = 0; i < 3; i++) {
            mockMvc.perform(post("/api/leave-requests")
                            .header("Authorization", employee1Token)
                            .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                            .contentType(MediaType.APPLICATION_JSON)
                            .content(objectMapper.writeValueAsString(dto)))
                    .andExpect(status().isCreated());
        }

        // Strict assertion: exactly 1 request created
        List<LeaveRequest> requests = leaveRequestRepository.findByEmployee(employee1);
        assertEquals(1, requests.size(), "Retries must strictly never create duplicate leave requests");
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 3. INPUT VALIDATION AND RESOURCE LIMITS TESTS
    // ─────────────────────────────────────────────────────────────────────────

    @Test
    public void testInvalidKeyFormat_Returns400BadRequest() throws Exception {
        LeaveRequestDTO dto = new LeaveRequestDTO();
        dto.setEmployeeId(employee1.getId());
        dto.setLeaveTypeId(annualLeaveType.getId());
        LocalDate badKeyDate = getNextWeekday(3);
        dto.setStartDate(badKeyDate);
        dto.setEndDate(badKeyDate.plusDays(2));
        dto.setReason("Invalid key test");

        // Key with spaces
        mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, "key with spaces")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isBadRequest());

        // Key with control/newline character
        mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, "key\nnewline")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isBadRequest());

        // Key exceeding 255 chars
        String longKey = "a".repeat(256);
        mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, longKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isBadRequest());

        // Blank key
        mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, "   ")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isBadRequest());
    }

    @Test
    public void testRequestsWithoutIdempotencyKey_BypassIdempotency() throws Exception {
        LeaveRequestDTO dto = new LeaveRequestDTO();
        dto.setEmployeeId(employee1.getId());
        dto.setLeaveTypeId(annualLeaveType.getId());
        LocalDate bypassDate = getNextWeekday(4);
        dto.setStartDate(bypassDate);
        dto.setEndDate(bypassDate.plusDays(2));
        dto.setReason("No idempotency header test");

        MvcResult result = mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isCreated())
                .andReturn();

        assertNull(result.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER));
        assertNull(result.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_REPLAYED_HEADER));

        // DB idempotency table should have 0 entries
        assertEquals(0, idempotencyKeyRepository.count());
    }

    @Test
    public void testOversizedRequestBody_Returns413PayloadTooLarge() throws Exception {
        // Configure max limit to 300 bytes
        idempotencyFilter.setMaxBodySizeBytes(300L);

        LeaveRequestDTO dto = new LeaveRequestDTO();
        dto.setEmployeeId(employee1.getId());
        dto.setLeaveTypeId(annualLeaveType.getId());
        LocalDate largeDate = getNextWeekday(4);
        dto.setStartDate(largeDate);
        dto.setEndDate(largeDate.plusDays(2));
        dto.setReason("Large text: " + "X".repeat(500)); // Will exceed 300 bytes

        mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, "key-oversized-test")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isPayloadTooLarge());

        // Reset
        idempotencyFilter.setMaxBodySizeBytes(1048576L);
    }

    @Test
    public void testGetRequests_BypassIdempotencyEvenWithHeader() throws Exception {
        mockMvc.perform(get("/api/leave-requests")
                        .header("Authorization", managerToken)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, "key-get-" + UUID.randomUUID()))
                .andExpect(status().isOk());

        assertEquals(0, idempotencyKeyRepository.count());
    }

    @Test
    public void testDifferentUsersWithSameKey_IsolatedAndIndependent() throws Exception {
        String commonKey = "shared-uuid-key";

        LocalDate diffDate = getNextWeekday(5);
        LeaveRequestDTO dto1 = new LeaveRequestDTO();
        dto1.setEmployeeId(employee1.getId());
        dto1.setLeaveTypeId(annualLeaveType.getId());
        dto1.setStartDate(diffDate);
        dto1.setEndDate(diffDate.plusDays(2));
        dto1.setReason("User 1 leave");

        LeaveRequestDTO dto2 = new LeaveRequestDTO();
        dto2.setEmployeeId(employee2.getId());
        dto2.setLeaveTypeId(annualLeaveType.getId());
        dto2.setStartDate(diffDate);
        dto2.setEndDate(diffDate.plusDays(2));
        dto2.setReason("User 2 leave");

        // User 1 uses key
        mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, commonKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto1)))
                .andExpect(status().isCreated());

        // User 2 uses the exact same key without interference
        mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee2Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, commonKey)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto2)))
                .andExpect(status().isCreated());

        // Both keys are recorded separately for user1 and user2
        assertTrue(idempotencyKeyRepository.findByIdempotencyKeyAndUserEmail(commonKey, employee1.getUser().getEmail()).isPresent());
        assertTrue(idempotencyKeyRepository.findByIdempotencyKeyAndUserEmail(commonKey, employee2.getUser().getEmail()).isPresent());
        assertEquals(2, idempotencyKeyRepository.count());
    }

    // ─────────────────────────────────────────────────────────────────────────
    // 4. EXPIRY AND CLEANUP TESTS
    // ─────────────────────────────────────────────────────────────────────────

    @Test
    public void testExpiredKeysCleanup_RemovesExpiredRecordsOnly() {
        LocalDateTime now = LocalDateTime.now();

        // 1. Expired record (expired 2 hours ago)
        IdempotencyKey expired = new IdempotencyKey(
                "key-expired-1", "user@test.com", "/api/test", "POST",
                "hash1", "COMPLETED", now.minusHours(26), now.minusHours(2)
        );
        idempotencyKeyRepository.saveAndFlush(expired);

        // 2. Active record (expires in 24 hours)
        IdempotencyKey active = new IdempotencyKey(
                "key-active-1", "user@test.com", "/api/test", "POST",
                "hash2", "COMPLETED", now, now.plusHours(24)
        );
        idempotencyKeyRepository.saveAndFlush(active);

        assertEquals(2, idempotencyKeyRepository.count());

        // 3. Run cleanup
        int deleted = idempotencyService.cleanupExpiredKeys();
        assertEquals(1, deleted, "Exactly 1 expired record should be deleted");

        // 4. Assert active remains, expired is gone
        assertEquals(1, idempotencyKeyRepository.count());
        assertTrue(idempotencyKeyRepository.findByIdempotencyKeyAndUserEmail("key-active-1", "user@test.com").isPresent());
        assertFalse(idempotencyKeyRepository.findByIdempotencyKeyAndUserEmail("key-expired-1", "user@test.com").isPresent());
    }

    @Test
    public void testKeyReuseAfterExpiry_TreatedAsFreshExecution() throws Exception {
        String key = "key-reuse-after-expiry";
        LocalDateTime now = LocalDateTime.now();

        // Create an expired record for employee1
        IdempotencyKey expired = new IdempotencyKey(
                key, employee1.getUser().getEmail(), "/api/leave-requests", "POST",
                "oldhash", "COMPLETED", now.minusHours(48), now.minusHours(24)
        );
        expired.setResponseStatus(201);
        expired.setResponseBody("{\"old\":\"body\"}");
        idempotencyKeyRepository.saveAndFlush(expired);

        LeaveRequestDTO dto = new LeaveRequestDTO();
        dto.setEmployeeId(employee1.getId());
        dto.setLeaveTypeId(annualLeaveType.getId());
        LocalDate expDate = getNextWeekday(5);
        dto.setStartDate(expDate);
        dto.setEndDate(expDate.plusDays(2));
        dto.setReason("Reuse after expiry");

        // Submitting with expired key is treated as NEW execution
        MvcResult result = mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isCreated())
                .andReturn();

        // Must NOT be marked as replayed
        assertNull(result.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_REPLAYED_HEADER));

        // Stored key must have NEW expiration in the future
        IdempotencyKey updatedKey = idempotencyKeyRepository.findByIdempotencyKeyAndUserEmail(key, employee1.getUser().getEmail()).orElseThrow();
        assertTrue(updatedKey.getExpiresAt().isAfter(LocalDateTime.now()), "New key expiration must be in the future");
        assertEquals(1, leaveRequestRepository.findByEmployee(employee1).size());
    }

    @Test
    public void testConcurrentRequestsWithSameIdempotencyKey_PreventsDoubleExecution() throws Exception {
        String key = "key-concurrent-" + UUID.randomUUID();

        LeaveRequestDTO dto = new LeaveRequestDTO();
        dto.setEmployeeId(employee1.getId());
        dto.setLeaveTypeId(annualLeaveType.getId());
        LocalDate concDate = getNextWeekday(6);
        dto.setStartDate(concDate);
        dto.setEndDate(concDate.plusDays(2));
        dto.setReason("Concurrent stress test");

        int numThreads = 4;
        ExecutorService executor = Executors.newFixedThreadPool(numThreads);
        CountDownLatch startLatch = new CountDownLatch(1);
        CountDownLatch finishLatch = new CountDownLatch(numThreads);

        AtomicInteger successCount = new AtomicInteger(0);
        AtomicInteger conflictCount = new AtomicInteger(0);
        List<Integer> statusCodes = Collections.synchronizedList(new ArrayList<>());
        List<Throwable> exceptions = Collections.synchronizedList(new ArrayList<>());

        for (int i = 0; i < numThreads; i++) {
            executor.submit(() -> {
                try {
                    startLatch.await();
                    MvcResult res = mockMvc.perform(post("/api/leave-requests")
                                    .header("Authorization", employee1Token)
                                    .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                                    .contentType(MediaType.APPLICATION_JSON)
                                    .content(objectMapper.writeValueAsString(dto)))
                            .andReturn();

                    int status = res.getResponse().getStatus();
                    statusCodes.add(status);
                    if (status == 201) {
                        successCount.incrementAndGet();
                    } else if (status == 409) {
                        conflictCount.incrementAndGet();
                    }
                } catch (Throwable t) {
                    exceptions.add(t);
                } finally {
                    finishLatch.countDown();
                }
            });
        }

        startLatch.countDown();
        finishLatch.await(10, TimeUnit.SECONDS);
        executor.shutdown();

        assertTrue(exceptions.isEmpty(), "No unexpected thread exceptions");
        List<LeaveRequest> requests = leaveRequestRepository.findByEmployee(employee1);
        assertEquals(1, requests.size(), "Strictly one leave request should be created despite concurrent calls with same key");
        assertEquals(numThreads, successCount.get() + conflictCount.get());
        assertTrue(successCount.get() >= 1, "At least one request must succeed");
    }

    @Test
    public void testExpiredInProgressKey_CannotBeDeletedByCleanup() {
        LocalDateTime now = LocalDateTime.now();

        // 1. In-progress record with past expiration (e.g. active long-running transaction)
        IdempotencyKey inProgressKey = new IdempotencyKey(
                "key-in-progress-expired", "user1@test.com", "/api/leave-requests", "POST",
                "hash1", "IN_PROGRESS", now.minusHours(2), now.minusMinutes(30)
        );
        idempotencyKeyRepository.saveAndFlush(inProgressKey);

        // 2. Completed record with past expiration
        IdempotencyKey completedExpiredKey = new IdempotencyKey(
                "key-completed-expired", "user1@test.com", "/api/leave-requests", "POST",
                "hash2", "COMPLETED", now.minusHours(48), now.minusHours(24)
        );
        idempotencyKeyRepository.saveAndFlush(completedExpiredKey);

        // 3. Trigger cleanup
        int deleted = idempotencyService.cleanupExpiredKeys();
        assertEquals(1, deleted, "Cleanup must delete only completed/failed expired records, not IN_PROGRESS");

        // 4. Assert in-progress record is safely preserved
        assertTrue(idempotencyKeyRepository.findByIdempotencyKeyAndUserEmail("key-in-progress-expired", "user1@test.com").isPresent(),
                "Active IN_PROGRESS reservation must never be deleted by cleanup");
        assertFalse(idempotencyKeyRepository.findByIdempotencyKeyAndUserEmail("key-completed-expired", "user1@test.com").isPresent(),
                "Completed expired record must be deleted");
    }

    @Test
    public void testExpiredInProgressKey_ConcurrentReuseCannotDeleteOrReplaceReservation() throws Exception {
        String key = "key-in-progress-reuse-" + UUID.randomUUID();
        LocalDateTime now = LocalDateTime.now();

        // Active in-progress reservation whose expiresAt is in the past
        IdempotencyKey inProgressKey = new IdempotencyKey(
                key, employee1.getUser().getEmail(), "/api/leave-requests", "POST",
                "active-hash", "IN_PROGRESS", now.minusSeconds(30), now.minusMinutes(10)
        );
        idempotencyKeyRepository.saveAndFlush(inProgressKey);

        LeaveRequestDTO dto = new LeaveRequestDTO();
        dto.setEmployeeId(employee1.getId());
        dto.setLeaveTypeId(annualLeaveType.getId());
        LocalDate reuseDate = getNextWeekday(7);
        dto.setStartDate(reuseDate);
        dto.setEndDate(reuseDate.plusDays(2));
        dto.setReason("Attempted concurrent reuse while in-progress");

        // Attempting to reuse this key while original operation is still in-progress returns 409 Conflict
        MvcResult result = mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isConflict())
                .andReturn();

        assertTrue(result.getResponse().getContentAsString().contains("currently in progress"),
                "Must reject concurrent reuse with 409 in-progress error");

        // The reservation was NOT replaced or deleted
        IdempotencyKey preserved = idempotencyKeyRepository
                .findByIdempotencyKeyAndUserEmail(key, employee1.getUser().getEmail()).orElseThrow();
        assertEquals("IN_PROGRESS", preserved.getStatus(), "Reservation status must remain IN_PROGRESS");
        assertEquals("active-hash", preserved.getRequestHash(), "Original reservation hash must not be overwritten");
        assertEquals(0, leaveRequestRepository.findByEmployee(employee1).size(), "No leave request created");
    }

    @Test
    public void testPostCommitFailure_RetryingWithSameKeyDoesNotDuplicateOperation() throws Exception {
        String key = "key-post-commit-" + UUID.randomUUID();

        LeaveRequestDTO dto = new LeaveRequestDTO();
        dto.setEmployeeId(employee1.getId());
        dto.setLeaveTypeId(annualLeaveType.getId());
        LocalDate nextTuesday = LocalDate.now().with(java.time.temporal.TemporalAdjusters.next(java.time.DayOfWeek.TUESDAY));
        dto.setStartDate(nextTuesday);
        dto.setEndDate(nextTuesday.plusDays(2)); // 3 working days (Tuesday - Thursday)
        dto.setReason("Post commit failure test");

        // 1. Initial request commits successfully (201 Created)
        MvcResult firstResult = mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isCreated())
                .andReturn();

        assertNull(firstResult.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_REPLAYED_HEADER));
        String originalBody = firstResult.getResponse().getContentAsString();
        assertEquals(1, leaveRequestRepository.findByEmployee(employee1).size(), "Exactly 1 leave request created");

        // Verify idempotency record is COMPLETED
        IdempotencyKey completedKey = idempotencyKeyRepository
                .findByIdempotencyKeyAndUserEmail(key, employee1.getUser().getEmail()).orElseThrow();
        assertEquals("COMPLETED", completedKey.getStatus());
        assertEquals(201, completedKey.getResponseStatus());

        // 2. Client encounters connection timeout / network drop and retries with the SAME Idempotency-Key
        MvcResult retryResult = mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isCreated())
                .andReturn();

        // 3. Retry must return exact cached response with Idempotency-Replayed header
        assertEquals("true", retryResult.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_REPLAYED_HEADER));
        assertEquals(key, retryResult.getResponse().getHeader(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER));
        assertEquals(originalBody, retryResult.getResponse().getContentAsString());

        // 4. Invariant: Strictly 1 leave request in database (no duplicate operation created)
        assertEquals(1, leaveRequestRepository.findByEmployee(employee1).size(), "Retrying after commit must not duplicate the operation");
    }

    @Test
    public void testFailureInjection_BusinessExceptionRollback_AllowsIdempotentRetry() throws Exception {
        String key = "key-fail-inject-" + UUID.randomUUID();

        // 1. Initial attempt fails due to InsufficientLeaveException (requesting more days than available balance)
        LeaveRequestDTO excessiveDto = new LeaveRequestDTO();
        excessiveDto.setEmployeeId(employee1.getId());
        excessiveDto.setLeaveTypeId(annualLeaveType.getId());
        LocalDate start = getNextWeekday(2);
        // Annual leave balance initialized to 20; requesting 30 working days causes InsufficientLeaveException (400)
        excessiveDto.setStartDate(start);
        excessiveDto.setEndDate(start.plusWeeks(6));
        excessiveDto.setReason("Failure injection excessive request");

        MvcResult firstResult = mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(excessiveDto)))
                .andExpect(status().isBadRequest())
                .andReturn();

        // Business exception rolled back transaction: 0 leave requests in database
        assertEquals(0, leaveRequestRepository.findByEmployee(employee1).size());

        // Key is marked FAILED (retryable)
        Optional<IdempotencyKey> failedKey = idempotencyKeyRepository.findByIdempotencyKeyAndUserEmail(key, employee1.getUser().getEmail());
        assertTrue(failedKey.isPresent());
        assertEquals("FAILED", failedKey.get().getStatus());

        // 2. Client retries with the SAME key and corrected valid duration
        LeaveRequestDTO correctedDto = new LeaveRequestDTO();
        correctedDto.setEmployeeId(employee1.getId());
        correctedDto.setLeaveTypeId(annualLeaveType.getId());
        correctedDto.setStartDate(start);
        correctedDto.setEndDate(start.plusDays(2)); // 3 working days
        correctedDto.setReason("Corrected retry after failure injection");

        MvcResult retryResult = mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(correctedDto)))
                .andExpect(status().isCreated())
                .andReturn();

        // Retry succeeds and records COMPLETED idempotency record
        IdempotencyKey completedKey = idempotencyKeyRepository.findByIdempotencyKeyAndUserEmail(key, employee1.getUser().getEmail()).orElseThrow();
        assertEquals("COMPLETED", completedKey.getStatus());
        assertEquals(201, completedKey.getResponseStatus());

        // Invariant: Exactly 1 leave request created
        assertEquals(1, leaveRequestRepository.findByEmployee(employee1).size());
    }

    @Test
    public void testRecoveryOfInterruptedOperation_AllowsRetryAfterTimeout() throws Exception {
        String key = "key-interrupted-recovery-" + UUID.randomUUID();
        LocalDateTime now = LocalDateTime.now();

        // Simulate an abandoned / interrupted request: server process crashed mid-flight 5 minutes ago (exceeds 120s timeout)
        IdempotencyKey interruptedKey = new IdempotencyKey(
                key, employee1.getUser().getEmail(), "/api/leave-requests", "POST",
                "interrupted-hash", "IN_PROGRESS", now.minusMinutes(5), now.plusHours(24)
        );
        idempotencyKeyRepository.saveAndFlush(interruptedKey);

        LeaveRequestDTO dto = new LeaveRequestDTO();
        dto.setEmployeeId(employee1.getId());
        dto.setLeaveTypeId(annualLeaveType.getId());
        LocalDate reqDate = getNextWeekday(4);
        dto.setStartDate(reqDate);
        dto.setEndDate(reqDate.plusDays(2));
        dto.setReason("Recovered retry after server crash");

        // Client retries with the same key
        MvcResult result = mockMvc.perform(post("/api/leave-requests")
                        .header("Authorization", employee1Token)
                        .header(IdempotencyFilter.IDEMPOTENCY_KEY_HEADER, key)
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(objectMapper.writeValueAsString(dto)))
                .andExpect(status().isCreated())
                .andReturn();

        // Interrupted key was recovered, and the new operation completed successfully
        IdempotencyKey finalKey = idempotencyKeyRepository.findByIdempotencyKeyAndUserEmail(key, employee1.getUser().getEmail()).orElseThrow();
        assertEquals("COMPLETED", finalKey.getStatus());
        assertEquals(201, finalKey.getResponseStatus());
        assertEquals(1, leaveRequestRepository.findByEmployee(employee1).size());
    }

    @Test
    public void testCleanupInterruptedKeys_RemovesStaleInProgressOnly() {
        LocalDateTime now = LocalDateTime.now();

        // 1. Interrupted record created 10 minutes ago
        IdempotencyKey stale = new IdempotencyKey(
                "key-stale-in-progress", "user@test.com", "/api/test", "POST",
                "h1", "IN_PROGRESS", now.minusMinutes(10), now.plusHours(24)
        );
        idempotencyKeyRepository.saveAndFlush(stale);

        // 2. Fresh in-progress record created 10 seconds ago
        IdempotencyKey fresh = new IdempotencyKey(
                "key-fresh-in-progress", "user@test.com", "/api/test", "POST",
                "h2", "IN_PROGRESS", now.minusSeconds(10), now.plusHours(24)
        );
        idempotencyKeyRepository.saveAndFlush(fresh);

        // Run recovery with 120s timeout
        int recovered = idempotencyService.recoverInterruptedKeys(120L);
        assertEquals(1, recovered);

        // Stale was removed; fresh remains protected
        assertFalse(idempotencyKeyRepository.findByIdempotencyKeyAndUserEmail("key-stale-in-progress", "user@test.com").isPresent());
        assertTrue(idempotencyKeyRepository.findByIdempotencyKeyAndUserEmail("key-fresh-in-progress", "user@test.com").isPresent());
    }
}
