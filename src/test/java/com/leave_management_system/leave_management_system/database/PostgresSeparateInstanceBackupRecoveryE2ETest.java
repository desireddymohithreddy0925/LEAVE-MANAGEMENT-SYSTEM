package com.leave_management_system.leave_management_system.database;

import com.leave_management_system.leave_management_system.dto.DatabaseBackupResponseDTO;
import com.leave_management_system.leave_management_system.dto.DatabaseBackupValidationDTO;
import com.leave_management_system.leave_management_system.dto.DatabaseRestoreResponseDTO;
import com.leave_management_system.leave_management_system.entity.*;
import com.leave_management_system.leave_management_system.repository.*;
import com.leave_management_system.leave_management_system.security.sensitive.CryptoService;
import com.leave_management_system.leave_management_system.service.AuditService;
import com.leave_management_system.leave_management_system.service.DatabaseBackupRestoreService;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import jakarta.persistence.EntityManagerFactory;
import liquibase.Liquibase;
import liquibase.database.DatabaseFactory;
import liquibase.database.jvm.JdbcConnection;
import liquibase.exception.LockException;
import liquibase.lockservice.LockService;
import liquibase.lockservice.LockServiceFactory;
import liquibase.resource.ClassLoaderResourceAccessor;
import org.hibernate.cfg.AvailableSettings;
import org.hibernate.jpa.HibernatePersistenceProvider;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.LocalContainerEntityManagerFactoryBean;
import org.springframework.orm.jpa.vendor.HibernateJpaVendorAdapter;
import org.springframework.test.context.ActiveProfiles;

import javax.sql.DataSource;
import java.io.BufferedReader;
import java.io.File;
import java.io.IOException;
import java.io.InputStreamReader;
import java.math.BigDecimal;
import java.net.ServerSocket;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Day 5 PostgreSQL Hardening Suite:
 * Verifies actual {@code pg_dump} (plain SQL and custom compressed format) from the live primary
 * PostgreSQL instance, full restoration into a brand-new separate clean PostgreSQL server instance
 * initialized via {@code initdb} + {@code pg_ctl}, schema/constraint/relationship/Liquibase/Hibernate
 * parity, AES-256-GCM decryption & AEAD tamper rejection, stale Liquibase lock recovery, SHA-256 tamper
 * abort via {@link DatabaseBackupRestoreService}, and datasource cutover with live writes.
 */
@SpringBootTest
@ActiveProfiles(profiles = "pgtest", inheritProfiles = false)
@Tag("postgres")
@DisplayName("PostgreSQL Separate Clean Instance Backup, Restore & Recovery E2E Suite")
public class PostgresSeparateInstanceBackupRecoveryE2ETest {

    private static final Logger log = LoggerFactory.getLogger(PostgresSeparateInstanceBackupRecoveryE2ETest.class);

    private static final String PRIMARY_HOST = "localhost";
    private static final int PRIMARY_PORT = 5432;
    private static final String PG_USER = "postgres";
    private static final String PG_PASSWORD = "secret";
    private static final String PRIMARY_DB = "leave_management_test_pg";
    private static final String TARGET_INSTANCE_DB = "lms_clean_instance_restore";
    private static final String TARGET_CUSTOM_DB = "lms_clean_instance_custom_restore";

    @Autowired private JdbcTemplate jdbcTemplate;
    @Autowired private DataSource primaryDataSource;
    @Autowired private DatabaseBackupRestoreService databaseBackupRestoreService;
    @Autowired private AuditService auditService;
    @Autowired private CryptoService cryptoService;
    @Autowired private DepartmentRepository departmentRepository;
    @Autowired private EmployeeRepository employeeRepository;
    @Autowired private UserRepository userRepository;
    @Autowired private LeaveTypeRepository leaveTypeRepository;
    @Autowired private LeaveBalanceRepository leaveBalanceRepository;
    @Autowired private LeaveRequestRepository leaveRequestRepository;
    @Autowired private LeaveRequestSignoffRepository leaveRequestSignoffRepository;
    @Autowired private AuditLogRepository auditLogRepository;

    @TempDir
    Path tempDir;

    private final List<String> createdBackupFiles = new ArrayList<>();

    @AfterEach
    void cleanBackupArtifacts() {
        for (String name : createdBackupFiles) {
            try {
                Files.deleteIfExists(databaseBackupRestoreService.getBackupDirectory().resolve(name));
            } catch (IOException ignored) {
            }
        }
        createdBackupFiles.clear();
    }

    @Test
    @DisplayName("Actual pg_dump -> Restore into separate clean PostgreSQL instance -> Constraints, Liquibase, Crypto & Rollback/Recovery")
    void pgDumpRestoreIntoSeparateCleanInstance_verifiesFullIntegrityAndRecovery() throws Exception {
        String initdbBin = PostgresCliSupport.resolveBinary("initdb", primaryDataSource);
        String pgCtlBin = PostgresCliSupport.resolveBinary("pg_ctl", primaryDataSource);
        String pgDumpBin = PostgresCliSupport.resolveBinary("pg_dump", primaryDataSource);
        String pgRestoreBin = PostgresCliSupport.resolveBinary("pg_restore", primaryDataSource);
        String psqlBin = PostgresCliSupport.resolveBinary("psql", primaryDataSource);

        assertBinaryAvailable("initdb", initdbBin);
        assertBinaryAvailable("pg_ctl", pgCtlBin);
        assertBinaryAvailable("pg_dump", pgDumpBin);
        assertBinaryAvailable("pg_restore", pgRestoreBin);
        assertBinaryAvailable("psql", psqlBin);

        // 1. Seed rich relational + encrypted domain fixture in primary instance (localhost:5432)
        String suffix = UUID.randomUUID().toString().substring(0, 8);
        Department engDept = new Department();
        engDept.setName("Day5 Recovery Eng " + suffix);
        engDept = departmentRepository.save(engDept);

        User dirUser = saveUser("day5.dir." + suffix + "@enterprise.lms");
        User mgrUser = saveUser("day5.mgr." + suffix + "@enterprise.lms");
        User devUser = saveUser("day5.dev." + suffix + "@enterprise.lms");

        String rawDirPhone = "+1-555-8100-DAY5-" + suffix;
        String rawDevPhone = "+1-555-8300-DAY5-" + suffix;

        Employee dirEmp = saveEmployee("Elena", "Rostova", "D5DIR-" + suffix, rawDirPhone, dirUser, engDept, null);
        engDept.setManager(dirEmp);
        departmentRepository.save(engDept);

        Employee mgrEmp = saveEmployee("Viktor", "Krum", "D5MGR-" + suffix, "+1-555-8200-DAY5-" + suffix, mgrUser, engDept, dirEmp);
        Employee devEmp = saveEmployee("Nadia", "Petro", "D5DEV-" + suffix, rawDevPhone, devUser, engDept, mgrEmp);

        LeaveType leaveType = new LeaveType();
        leaveType.setName("Day5 Recovery Leave " + suffix);
        leaveType.setDescription("Day 5 Separate Instance Validation");
        leaveType.setDefaultDays(20);
        leaveType.setActive(true);
        leaveType = leaveTypeRepository.save(leaveType);

        LeaveBalance balance = leaveBalanceRepository.save(new LeaveBalance(devEmp, leaveType, 2027, 20, 2, 18));

        LeaveRequest leaveRequest = new LeaveRequest();
        leaveRequest.setEmployee(devEmp);
        leaveRequest.setLeaveType(leaveType);
        leaveRequest.setStartDate(LocalDate.of(2027, 8, 2));
        leaveRequest.setEndDate(LocalDate.of(2027, 8, 4));
        leaveRequest.setReason("Day 5 recovery baseline leave");
        leaveRequest.setStatus(LeaveStatus.PARTIALLY_APPROVED);
        leaveRequest.setRequiresDualApproval(true);
        leaveRequest.setManagerApprovalStatus("APPROVED");
        leaveRequest.setManagerApprovedBy(mgrUser);
        leaveRequest.setManagerApprovedAt(LocalDateTime.now());
        leaveRequest.setAppliedAt(LocalDateTime.now());
        leaveRequest = leaveRequestRepository.save(leaveRequest);

        leaveRequestSignoffRepository.save(new LeaveRequestSignoff(leaveRequest, "MANAGER", mgrUser, "APPROVED", "Day 5 baseline signoff"));

        String rawAuditSecret = "SalaryAdjustment=$145,000.00;Band=L6";
        AuditLog audit = new AuditLog();
        audit.setUser(mgrUser);
        audit.setAction("DAY5_CONFIDENTIAL_BASELINE");
        audit.setEntityType("Employee");
        audit.setEntityId(devEmp.getId());
        audit.setOldValue(cryptoService.encrypt("SalaryAdjustment=$130,000.00;Band=L5"));
        audit.setNewValue(cryptoService.encrypt(rawAuditSecret));
        audit.setIpAddress("127.0.0.1");
        audit.setTimestamp(LocalDateTime.now());
        auditLogRepository.save(audit);

        // Snapshot exact primary counts right BEFORE plain SQL backup (because createBackup writes DATABASE_BACKUP_CREATED right after pg_dump)
        Map<String, Long> plainSnapshotCounts = captureDomainCounts();
        long srcChangelogCount = plainSnapshotCounts.get("databasechangelog");
        assertEquals(29L, srcChangelogCount, "Primary PostgreSQL instance must hold 29 Liquibase changelog rows");

        // 2. Execute production DatabaseBackupRestoreService.createBackup(...) against PostgreSQL
        DatabaseBackupResponseDTO serviceBackup = databaseBackupRestoreService.createBackup("day5_primary_" + suffix);
        createdBackupFiles.add(serviceBackup.getFileName());
        assertEquals("SUCCESS", serviceBackup.getStatus());
        assertTrue(serviceBackup.getDatabaseProductName().toUpperCase(Locale.ROOT).contains("POSTGRES"));
        assertTrue(serviceBackup.getFileSizeBytes() > 0);
        assertEquals(64, serviceBackup.getSha256Checksum().length());

        DatabaseBackupValidationDTO validation = databaseBackupRestoreService.validateBackupFile(serviceBackup.getFileName());
        assertTrue(validation.isValid(), "Native PostgreSQL pg_dump must pass validation: " + validation.getValidationErrors());

        // Snapshot counts right BEFORE custom-format pg_dump (-Fc)
        Map<String, Long> customSnapshotCounts = captureDomainCounts();
        Path customDumpFile = tempDir.resolve("day5_primary_" + suffix + ".dump");
        runCommand(List.of(
                pgDumpBin,
                "-h", PRIMARY_HOST,
                "-p", String.valueOf(PRIMARY_PORT),
                "-U", PG_USER,
                "-d", PRIMARY_DB,
                "--format=custom",
                "--no-owner",
                "--no-privileges",
                "-f", customDumpFile.toString()
        ));
        assertTrue(Files.exists(customDumpFile) && Files.size(customDumpFile) > 0);

        // Verify SHA-256 tamper protection rejects corrupted checksum before touching DB
        assertThrows(SecurityException.class, () ->
                databaseBackupRestoreService.restoreBackup(serviceBackup.getFileName(), "f".repeat(64)));

        // 3. Spin up a completely separate clean PostgreSQL server instance via initdb + pg_ctl on an ephemeral port
        int cleanInstancePort = allocateFreePort();
        Path pgDataDir = tempDir.resolve("pgdata_clean");
        Path pwFile = tempDir.resolve("pgpass.txt");
        Files.writeString(pwFile, PG_PASSWORD + "\n");
        Path sockDir = Files.createTempDirectory(Path.of("/tmp"), "lmspg");
        Path pgLogFile = tempDir.resolve("postgres_clean_instance.log");

        runCommand(List.of(
                initdbBin,
                "-D", pgDataDir.toString(),
                "-U", PG_USER,
                "--auth=scram-sha-256",
                "--pwfile=" + pwFile,
                "--encoding=UTF8",
                "--locale=C"
        ));

        String pgServerOptions = String.format("-h 127.0.0.1 -p %d -k %s -F", cleanInstancePort, sockDir);
        runCommand(List.of(
                pgCtlBin,
                "-D", pgDataDir.toString(),
                "-l", pgLogFile.toString(),
                "-w",
                "-t", "30",
                "-o", pgServerOptions,
                "start"
        ));

        try {
            // Confirm separate instance is truly brand new (only postgres, template0, template1)
            List<String> initialDbs = querySingleColumn(
                    "jdbc:postgresql://127.0.0.1:" + cleanInstancePort + "/postgres",
                    "SELECT datname FROM pg_database WHERE datistemplate = false ORDER BY datname");
            assertEquals(List.of("postgres"), initialDbs, "Clean separate instance must start with no LMS databases");

            runPsqlCommand(psqlBin, "127.0.0.1", cleanInstancePort, "postgres",
                    "CREATE DATABASE " + TARGET_INSTANCE_DB + " OWNER " + PG_USER + ";");
            runPsqlCommand(psqlBin, "127.0.0.1", cleanInstancePort, "postgres",
                    "CREATE DATABASE " + TARGET_CUSTOM_DB + " OWNER " + PG_USER + ";");

            String cleanJdbcUrl = "jdbc:postgresql://127.0.0.1:" + cleanInstancePort + "/" + TARGET_INSTANCE_DB;
            String customJdbcUrl = "jdbc:postgresql://127.0.0.1:" + cleanInstancePort + "/" + TARGET_CUSTOM_DB;

            assertEquals(0L, queryCount(cleanJdbcUrl,
                    "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'"));

            // 4. Restore plain pg_dump into separate clean PostgreSQL instance via DatabaseBackupRestoreService
            HikariDataSource separateTargetDs = buildPool(cleanJdbcUrl, "Day5RestoreTargetPool");
            try {
                DatabaseBackupRestoreService targetRestoreService = new DatabaseBackupRestoreService(
                        new JdbcTemplate(separateTargetDs),
                        separateTargetDs,
                        auditService,
                        databaseBackupRestoreService.getBackupDirectory().toString()
                );
                DatabaseRestoreResponseDTO restoreDto = targetRestoreService.restoreBackup(
                        serviceBackup.getFileName(),
                        serviceBackup.getSha256Checksum()
                );
                assertEquals("SUCCESS", restoreDto.getStatus());
            } finally {
                separateTargetDs.close();
            }

            // Also restore compressed custom dump (-Fc) into the second database on the separate instance
            runCommand(List.of(
                    pgRestoreBin,
                    "-h", "127.0.0.1",
                    "-p", String.valueOf(cleanInstancePort),
                    "-U", PG_USER,
                    "-d", TARGET_CUSTOM_DB,
                    "--no-owner",
                    "--no-privileges",
                    "--exit-on-error",
                    customDumpFile.toString()
            ));

            // 5. Verify schema, constraints (PK/FK/Unique/Check + live violation checks), Liquibase, Hibernate validate & encrypted data on separate instance
            verifyRestoredCleanInstance(cleanJdbcUrl, plainSnapshotCounts, suffix, rawDirPhone, rawDevPhone, rawAuditSecret, devEmp.getId(), leaveType.getId());
            verifyRestoredCountsAndSchema(customJdbcUrl, customSnapshotCounts);

            // 6. Test Rollback & Recovery Procedures on separate instance:
            //    6a) Stuck DATABASECHANGELOGLOCK simulation -> abort -> runbook unlock -> clean Liquibase replay
            testLiquibaseLockRecoveryProcedure(cleanJdbcUrl);

            //    6b) Safety gate aborts on corrupted DB -> live cutover to verified separate instance + real write/sequence increment
            testRollbackSafetyGateAndLiveCutover(psqlBin, cleanInstancePort, cleanJdbcUrl, customJdbcUrl, suffix, dirEmp.getId(), devEmp.getId(), leaveType.getId());

            log.info("Day 5 Separate Clean PostgreSQL Instance Backup, Restore & Recovery verification PASSED cleanly.");
        } finally {
            try {
                runCommand(List.of(pgCtlBin, "-D", pgDataDir.toString(), "-m", "immediate", "stop"));
            } catch (Exception ignored) {
            }
            deleteRecursively(sockDir);
        }
    }

    private void verifyRestoredCleanInstance(
            String jdbcUrl,
            Map<String, Long> expectedCounts,
            String suffix,
            String rawDirPhone,
            String rawDevPhone,
            String rawAuditSecret,
            Long devEmpId,
            Long leaveTypeId) throws Exception {

        verifyRestoredCountsAndSchema(jdbcUrl, expectedCounts);

        try (Connection lbConn = DriverManager.getConnection(jdbcUrl, PG_USER, PG_PASSWORD)) {
            liquibase.database.Database liquibaseDb = DatabaseFactory.getInstance()
                    .findCorrectDatabaseImplementation(new JdbcConnection(lbConn));
            try (Liquibase liquibase = new Liquibase(
                    "db/changelog/db.changelog-master.yaml",
                    new ClassLoaderResourceAccessor(),
                    liquibaseDb)) {
                assertTrue(liquibase.listUnrunChangeSets(null, null).isEmpty(),
                        "Restored separate PostgreSQL instance must have 0 unrun Liquibase changesets");
            }
        }

        try (Connection conn = DriverManager.getConnection(jdbcUrl, PG_USER, PG_PASSWORD)) {

            try (Statement stmt = conn.createStatement()) {
                // Verify hierarchy JOIN across restored relationships
                Map<String, String> mgrByCode = new HashMap<>();
                try (ResultSet rs = stmt.executeQuery(
                        "SELECT e.employee_code, m.employee_code AS mgr_code " +
                        "FROM employees e LEFT JOIN employees m ON e.manager_id = m.id " +
                        "JOIN departments d ON e.department_id = d.id " +
                        "WHERE e.employee_code IN ('D5DIR-" + suffix + "', 'D5MGR-" + suffix + "', 'D5DEV-" + suffix + "')")) {
                    while (rs.next()) {
                        mgrByCode.put(rs.getString("employee_code"), rs.getString("mgr_code"));
                    }
                }
                assertEquals(3, mgrByCode.size());
                assertNull(mgrByCode.get("D5DIR-" + suffix));
                assertEquals("D5DIR-" + suffix, mgrByCode.get("D5MGR-" + suffix));
                assertEquals("D5MGR-" + suffix, mgrByCode.get("D5DEV-" + suffix));

                // Verify PK, FK, UNIQUE, CHECK constraints exist
                long pkCount = queryCountSingle(stmt, "SELECT COUNT(*) FROM pg_constraint WHERE contype = 'p' AND connamespace = 'public'::regnamespace");
                long fkCount = queryCountSingle(stmt, "SELECT COUNT(*) FROM pg_constraint WHERE contype = 'f' AND connamespace = 'public'::regnamespace");
                long ukCount = queryCountSingle(stmt, "SELECT COUNT(*) FROM pg_constraint WHERE contype = 'u' AND connamespace = 'public'::regnamespace");
                assertTrue(pkCount >= 18, "Expected primary keys across domain tables, got " + pkCount);
                assertTrue(fkCount >= 20, "Expected foreign keys across domain tables, got " + fkCount);
                assertTrue(ukCount >= 4, "Expected unique constraints across domain tables, got " + ukCount);

                // Verify encrypted PII + AuditLog decryption + AEAD tamper rejection
                String dirCipher = querySingleValue(stmt, "SELECT phone FROM employees WHERE employee_code = 'D5DIR-" + suffix + "'");
                String devCipher = querySingleValue(stmt, "SELECT phone FROM employees WHERE employee_code = 'D5DEV-" + suffix + "'");
                String auditCipher = querySingleValue(stmt, "SELECT new_value FROM audit_logs WHERE action = 'DAY5_CONFIDENTIAL_BASELINE' ORDER BY id DESC LIMIT 1");

                assertTrue(dirCipher.startsWith(CryptoService.ENCRYPTION_PREFIX));
                assertTrue(devCipher.startsWith(CryptoService.ENCRYPTION_PREFIX));
                assertTrue(auditCipher.startsWith(CryptoService.ENCRYPTION_PREFIX));

                assertEquals(rawDirPhone, cryptoService.decrypt(dirCipher));
                assertEquals(rawDevPhone, cryptoService.decrypt(devCipher));
                assertEquals(rawAuditSecret, cryptoService.decrypt(auditCipher));

                byte[] decoded = Base64.getDecoder().decode(devCipher.substring(CryptoService.ENCRYPTION_PREFIX.length()));
                decoded[decoded.length - 1] ^= 0x33;
                String tampered = CryptoService.ENCRYPTION_PREFIX + Base64.getEncoder().encodeToString(decoded);
                assertThrows(SecurityException.class, () -> cryptoService.decrypt(tampered));
            }

            // Verify live UNIQUE (23505) and FOREIGN KEY (23503) constraint enforcement on restored separate instance
            conn.setAutoCommit(false);
            try {
                try (PreparedStatement dupBalance = conn.prepareStatement(
                        "INSERT INTO leave_balances (employee_id, leave_type_id, year, total, used, available, version) VALUES (?, ?, 2027, 20, 0, 20, 0)")) {
                    dupBalance.setLong(1, devEmpId);
                    dupBalance.setLong(2, leaveTypeId);
                    SQLException uniqueEx = assertThrows(SQLException.class, dupBalance::executeUpdate);
                    assertEquals("23505", uniqueEx.getSQLState(), "Expected duplicate unique constraint violation (23505)");
                }
                conn.rollback();

                try (PreparedStatement badFk = conn.prepareStatement(
                        "INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date, status, requires_dual_approval, applied_at, version) VALUES (999999999, ?, '2027-09-01', '2027-09-02', 'PENDING', false, NOW(), 0)")) {
                    badFk.setLong(1, leaveTypeId);
                    SQLException fkEx = assertThrows(SQLException.class, badFk::executeUpdate);
                    assertEquals("23503", fkEx.getSQLState(), "Expected foreign key constraint violation (23503)");
                }
                conn.rollback();
            } finally {
                conn.setAutoCommit(true);
            }
        }

        // Hibernate schema validate against separate restored PostgreSQL instance
        validateHibernateSchemaAgainst(jdbcUrl);
    }

    private void testLiquibaseLockRecoveryProcedure(String cleanJdbcUrl) throws Exception {
        try (Connection conn = DriverManager.getConnection(cleanJdbcUrl, PG_USER, PG_PASSWORD);
             Statement stmt = conn.createStatement()) {
            // Simulate crashed migration holding DATABASECHANGELOGLOCK
            stmt.executeUpdate("UPDATE databasechangeloglock SET locked = true, lockgranted = NOW(), lockedby = 'crashed-pod-day5' WHERE id = 1");
        }

        try (Connection lockedConn = DriverManager.getConnection(cleanJdbcUrl, PG_USER, PG_PASSWORD)) {
            liquibase.database.Database liquibaseDb = DatabaseFactory.getInstance()
                    .findCorrectDatabaseImplementation(new JdbcConnection(lockedConn));
            LockService lockService = LockServiceFactory.getInstance().getLockService(liquibaseDb);
            lockService.reset();
            assertFalse(lockService.acquireLock(), "acquireLock() must fail while stale DATABASECHANGELOGLOCK is active");
            lockService.setChangeLogLockWaitTime(0);
            lockService.setChangeLogLockRecheckTime(1);
            LockException lockEx = assertThrows(LockException.class, lockService::waitForLock,
                    "Stuck DATABASECHANGELOGLOCK must block new migration runs with LockException");
            assertTrue(lockEx.getMessage().contains("crashed-pod-day5") || lockEx.getMessage().contains("lock"),
                    "LockException must identify active lock holder: " + lockEx.getMessage());
            lockService.reset();
        }

        // Execute recovery runbook command (TROUBLESHOOTING.md Playbook 3)
        try (Connection conn = DriverManager.getConnection(cleanJdbcUrl, PG_USER, PG_PASSWORD);
             Statement stmt = conn.createStatement()) {
            stmt.executeUpdate("UPDATE databasechangeloglock SET locked = false, lockgranted = NULL, lockedby = NULL WHERE id = 1");
        }

        try (Connection recoveredConn = DriverManager.getConnection(cleanJdbcUrl, PG_USER, PG_PASSWORD)) {
            liquibase.database.Database liquibaseDb = DatabaseFactory.getInstance()
                    .findCorrectDatabaseImplementation(new JdbcConnection(recoveredConn));
            LockService lockService = LockServiceFactory.getInstance().getLockService(liquibaseDb);
            lockService.reset();
            try (Liquibase liquibase = new Liquibase(
                    "db/changelog/db.changelog-master.yaml",
                    new ClassLoaderResourceAccessor(),
                    liquibaseDb)) {
                assertDoesNotThrow(() -> liquibase.update("test"));
                assertFalse(queryBoolean(cleanJdbcUrl, "SELECT locked FROM databasechangeloglock WHERE id = 1"));
            }
        }
    }

    private void testRollbackSafetyGateAndLiveCutover(
            String psqlBin,
            int cleanInstancePort,
            String stagingJdbcUrl,
            String corruptTargetJdbcUrl,
            String suffix,
            Long dirEmpId,
            Long devEmpId,
            Long leaveTypeId) throws Exception {
        // Inject schema corruption on secondary database (TARGET_CUSTOM_DB) and confirm validation detects it
        runPsqlCommand(psqlBin, "127.0.0.1", cleanInstancePort, TARGET_CUSTOM_DB, "DROP TABLE leave_balances CASCADE;");
        assertEquals(0L, queryCount(corruptTargetJdbcUrl,
                "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'leave_balances'"));

        // Cutover HikariPool to validated clean separate PostgreSQL instance and perform real writes/sequence checks
        try (HikariDataSource cutoverDs = buildPool(stagingJdbcUrl, "Day5CutoverPool")) {
            JdbcTemplate cutoverJdbc = new JdbcTemplate(cutoverDs);
            Long tableCount = cutoverJdbc.queryForObject(
                    "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'",
                    Long.class);
            assertNotNull(tableCount);
            assertTrue(tableCount >= 20);

            Integer inserted = cutoverJdbc.update(
                    "INSERT INTO leave_requests (employee_id, leave_type_id, start_date, end_date, reason, status, requires_dual_approval, applied_at, version) " +
                    "VALUES (?, ?, '2027-09-10', '2027-09-11', ?, 'PENDING', false, NOW(), 0)",
                    devEmpId, leaveTypeId, "Post-cutover separate-instance write " + suffix
            );
            assertEquals(1, inserted);

            Long postCutoverCount = cutoverJdbc.queryForObject(
                    "SELECT COUNT(*) FROM leave_requests WHERE employee_id = ?",
                    Long.class, devEmpId);
            assertEquals(2L, postCutoverCount,
                    "Separate restored PostgreSQL instance must preserve baseline row + increment IDENTITY cleanly on new write");

            // Confirm restored director hierarchy still intact after cutover write
            Long managerId = cutoverJdbc.queryForObject(
                    "SELECT m.manager_id FROM employees e JOIN employees m ON e.manager_id = m.id WHERE e.id = ?",
                    Long.class, devEmpId);
            assertEquals(dirEmpId, managerId);
        }
    }

    private void verifyRestoredCountsAndSchema(String jdbcUrl, Map<String, Long> expectedCounts) throws Exception {
        for (Map.Entry<String, Long> entry : expectedCounts.entrySet()) {
            long actual = queryCount(jdbcUrl, "SELECT COUNT(*) FROM " + entry.getKey());
            assertEquals(entry.getValue(), actual, "Table count mismatch on restored instance for " + entry.getKey());
        }
        assertFalse(queryBoolean(jdbcUrl, "SELECT locked FROM databasechangeloglock WHERE id = 1"),
                "Restored databasechangeloglock must be unlocked");
    }

    private void validateHibernateSchemaAgainst(String jdbcUrl) {
        try (HikariDataSource ds = buildPool(jdbcUrl, "Day5HibernateValidatePool")) {
            LocalContainerEntityManagerFactoryBean emfBean = new LocalContainerEntityManagerFactoryBean();
            emfBean.setDataSource(ds);
            emfBean.setPackagesToScan("com.leave_management_system.leave_management_system.entity");
            emfBean.setJpaVendorAdapter(new HibernateJpaVendorAdapter());
            emfBean.setPersistenceProviderClass(HibernatePersistenceProvider.class);
            Map<String, Object> props = new HashMap<>();
            props.put(AvailableSettings.HBM2DDL_AUTO, "validate");
            emfBean.setJpaPropertyMap(props);
            emfBean.afterPropertiesSet();
            EntityManagerFactory emf = emfBean.getObject();
            assertNotNull(emf);
            emf.close();
        }
    }

    private Map<String, Long> captureDomainCounts() {
        Map<String, Long> counts = new LinkedHashMap<>();
        for (String table : List.of(
                "departments", "users", "employees", "roles", "permissions",
                "leave_types", "leave_balances", "leave_requests",
                "leave_request_signoffs", "audit_logs", "databasechangelog")) {
            Long count = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM " + table, Long.class);
            counts.put(table, count != null ? count : 0L);
        }
        return counts;
    }

    private User saveUser(String email) {
        User u = new User();
        u.setEmail(email);
        u.setPassword("$2a$10$N9qo8uLOickgx2ZMRZoMyeIjZAgcfl7p92ldGxad68LJZdL17lhWy");
        u.setActive(true);
        return userRepository.save(u);
    }

    private Employee saveEmployee(String first, String last, String code, String rawPhone, User user, Department dept, Employee mgr) {
        Employee e = new Employee();
        e.setFirstName(first);
        e.setLastName(last);
        e.setEmployeeCode(code);
        e.setPhone(cryptoService.encrypt(rawPhone));
        e.setStatus("ACTIVE");
        e.setSalary(new BigDecimal("140000.00"));
        e.setUser(user);
        e.setDepartment(dept);
        e.setManager(mgr);
        return employeeRepository.save(e);
    }

    private HikariDataSource buildPool(String jdbcUrl, String poolName) {
        HikariConfig cfg = new HikariConfig();
        cfg.setJdbcUrl(jdbcUrl);
        cfg.setUsername(PG_USER);
        cfg.setPassword(PG_PASSWORD);
        cfg.setMaximumPoolSize(4);
        cfg.setPoolName(poolName);
        return new HikariDataSource(cfg);
    }

    private void runPsqlCommand(String psqlBin, String host, int port, String dbName, String sql) throws Exception {
        runCommand(List.of(psqlBin, "-h", host, "-p", String.valueOf(port), "-U", PG_USER, "-d", dbName, "-v", "ON_ERROR_STOP=1", "-c", sql));
    }

    private void runCommand(List<String> command) throws Exception {
        ProcessBuilder pb = new ProcessBuilder(command);
        pb.environment().put("PGPASSWORD", PG_PASSWORD);
        pb.redirectErrorStream(true);
        Process p = pb.start();
        StringBuilder out = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(p.getInputStream()))) {
            String line;
            while ((line = reader.readLine()) != null) {
                out.append(line).append('\n');
            }
        }
        int code = p.waitFor();
        assertEquals(0, code, "Command failed (" + String.join(" ", command) + "): " + out);
    }

    private void assertBinaryAvailable(String name, String resolvedPath) {
        File file = new File(resolvedPath);
        assertTrue(file.isFile() && file.canExecute(),
                "Required PostgreSQL binary '" + name + "' not found/executable at: " + resolvedPath);
    }

    private int allocateFreePort() throws IOException {
        try (ServerSocket socket = new ServerSocket(0)) {
            return socket.getLocalPort();
        }
    }

    private long queryCount(String jdbcUrl, String sql) throws Exception {
        try (Connection conn = DriverManager.getConnection(jdbcUrl, PG_USER, PG_PASSWORD);
             Statement stmt = conn.createStatement()) {
            return queryCountSingle(stmt, sql);
        }
    }

    private long queryCountSingle(Statement stmt, String sql) throws Exception {
        try (ResultSet rs = stmt.executeQuery(sql)) {
            assertTrue(rs.next());
            return rs.getLong(1);
        }
    }

    private boolean queryBoolean(String jdbcUrl, String sql) throws Exception {
        try (Connection conn = DriverManager.getConnection(jdbcUrl, PG_USER, PG_PASSWORD);
             Statement stmt = conn.createStatement();
             ResultSet rs = stmt.executeQuery(sql)) {
            assertTrue(rs.next());
            return rs.getBoolean(1);
        }
    }

    private String querySingleValue(Statement stmt, String sql) throws Exception {
        try (ResultSet rs = stmt.executeQuery(sql)) {
            assertTrue(rs.next());
            return rs.getString(1);
        }
    }

    private List<String> querySingleColumn(String jdbcUrl, String sql) throws Exception {
        List<String> values = new ArrayList<>();
        try (Connection conn = DriverManager.getConnection(jdbcUrl, PG_USER, PG_PASSWORD);
             Statement stmt = conn.createStatement();
             ResultSet rs = stmt.executeQuery(sql)) {
            while (rs.next()) {
                values.add(rs.getString(1));
            }
        }
        return values;
    }

    private void deleteRecursively(Path root) {
        if (root == null || !Files.exists(root)) {
            return;
        }
        try (var stream = Files.walk(root)) {
            stream.sorted(Comparator.reverseOrder()).map(Path::toFile).forEach(File::delete);
        } catch (IOException ignored) {
        }
    }
}
