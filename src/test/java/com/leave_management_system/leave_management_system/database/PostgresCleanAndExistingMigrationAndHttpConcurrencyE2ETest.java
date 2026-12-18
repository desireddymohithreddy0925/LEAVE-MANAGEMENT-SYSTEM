package com.leave_management_system.leave_management_system.database;

import com.jayway.jsonpath.JsonPath;
import com.leave_management_system.leave_management_system.dto.DepartmentRequestDTO;
import com.leave_management_system.leave_management_system.dto.LeaveBalanceRequestDTO;
import com.leave_management_system.leave_management_system.dto.LeaveRequestDTO;
import com.leave_management_system.leave_management_system.dto.LeaveTypeRequestDTO;
import com.leave_management_system.leave_management_system.dto.LiquibaseAuditReportDTO;
import com.leave_management_system.leave_management_system.e2e.BaseE2ETest;
import com.leave_management_system.leave_management_system.entity.LeaveBalance;
import com.leave_management_system.leave_management_system.entity.LeaveRequest;
import com.leave_management_system.leave_management_system.entity.LeaveRequestSignoff;
import com.leave_management_system.leave_management_system.entity.LeaveStatus;
import com.leave_management_system.leave_management_system.entity.Permission;
import com.leave_management_system.leave_management_system.entity.Role;
import com.leave_management_system.leave_management_system.service.LiquibaseMigrationAuditService;
import com.zaxxer.hikari.HikariConfig;
import com.zaxxer.hikari.HikariDataSource;
import jakarta.persistence.EntityManagerFactory;
import liquibase.Contexts;
import liquibase.LabelExpression;
import liquibase.Liquibase;
import liquibase.changelog.ChangeSet;
import liquibase.database.Database;
import liquibase.database.DatabaseFactory;
import liquibase.database.jvm.JdbcConnection;
import liquibase.resource.ClassLoaderResourceAccessor;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Tag;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.orm.jpa.LocalContainerEntityManagerFactoryBean;
import org.springframework.orm.jpa.vendor.HibernateJpaVendorAdapter;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;

import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.security.MessageDigest;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.PreparedStatement;
import java.sql.ResultSet;
import java.sql.Statement;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HexFormat;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Properties;
import java.util.Set;
import java.util.UUID;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Phase 14 Day 4 PostgreSQL Production Hardening Suite:
 * 1. Verifies Liquibase migrations against a completely clean PostgreSQL database and validates Hibernate schema parity.
 * 2. Verifies incremental upgrade on an existing populated pre-023/legacy bit(1) PostgreSQL database plus idempotent replay.
 * 3. Verifies immutable SHA-256 checksums for all historical Liquibase changelog files alongside live audit status.
 * 4. Executes real-HTTP concurrency, locking, dual-approval, and idempotency races against PostgreSQL + Tomcat OSIV.
 */
@ActiveProfiles(profiles = "pgtest", inheritProfiles = false)
@Tag("postgres")
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
@DisplayName("PostgreSQL Clean/Existing Migrations, Immutability & Real-HTTP Concurrency E2E Suite")
public class PostgresCleanAndExistingMigrationAndHttpConcurrencyE2ETest extends BaseE2ETest {

    private static final String CHANGELOG_PATH = "db/changelog/db.changelog-master.yaml";

    /**
     * Exact SHA-256 hashes of every historical Liquibase file in the repository.
     * Any unauthorized modification to a historical migration file breaks this invariant.
     */
    private static final Map<String, String> HISTORICAL_CHANGELOG_SHA256 = createExpectedChangelogHashes();

    private static Map<String, String> createExpectedChangelogHashes() {
        Map<String, String> map = new LinkedHashMap<>();
        map.put("src/main/resources/db/changelog/db.changelog-master.yaml", "eafda857ebbea40c07c9165aa549b1c42389757d4d2afc0906a08cc504385e92");
        map.put("src/main/resources/db/changelog/changes/004-create-leave-types.yaml", "1ee3c6ca010fb78eb66606aed398c28ace9c0f8499650748e0c3fb94523b8cb2");
        map.put("src/main/resources/db/changelog/changes/005-create-leave-balances.yaml", "fc2b639fe97c90b75c7b5d583769a3f70c2c782e9ad24e12b916072bcf15f24f");
        map.put("src/main/resources/db/changelog/changes/006-update-leave-requests.yaml", "7fbc34323a47c05aba9d17c1b40c1963c5f72419d0baf644a45fc1b5b5d8aacd");
        map.put("src/main/resources/db/changelog/changes/007-add-active-to-leave-types.yaml", "41c5ab431386fc98f4a6c26d2f7503532672ea08e3e394ecf9236ba2e4bf102a");
        map.put("src/main/resources/db/changelog/changes/008-add-rejection-reason-to-leave-requests.yaml", "3f6746c101c3b02a1fd3ac9e2b0849d763d71282703f78656e59cb4cf4deafbf");
        map.put("src/main/resources/db/changelog/changes/009-add-missing-constraints.yaml", "16151b741c899002db9bd65e9a5a1b4a368e0f8119739a961b268dd4af7969e7");
        map.put("src/main/resources/db/changelog/changes/010-setup-security-tables.yaml", "469f4320615b521ff2b461488977a9b495cd931723e5068ebdc5477c4509ea4c");
        map.put("src/main/resources/db/changelog/changes/011-setup-tokens-and-audit.yaml", "daff9630a951dff67babbf0bab17279498ee24ba3dbb9d1abeb043f367ac7080");
        map.put("src/main/resources/db/changelog/changes/012-modify-employees-and-constraints.yaml", "82e35cbb1688186d989ebfab1f193e76c4de94ad6f6aadf50068091a944ab011");
        map.put("src/main/resources/db/changelog/changes/013-add-version-columns.yaml", "84efa16caa192ff52c671e15a330f434175f5a9f45746b24adbe2bd0501794dd");
        map.put("src/main/resources/db/changelog/changes/014-add-permissions.yaml", "fef058b21643ca3f9bded86aa6e8263448f31939c70cc394c6dd6a0367c6e70e");
        map.put("src/main/resources/db/changelog/changes/015-modify-rejection-reason-length.yaml", "3af999ee4a2cf7f5bc7bc9de9210e47060a39257df8524059dcf2f79dc3b9e04");
        map.put("src/main/resources/db/changelog/changes/016-add-audit-log-indexes.yaml", "8fb8bac3da1b591b7c34ceb227bd9c8d4b9ffa2dc5ae08dd21079781d49c3708");
        map.put("src/main/resources/db/changelog/changes/017-add-login-tracking.yaml", "2cf1d342d6876070ec800ae48f8b253dd48c4b4e5a201369b8c59e1756bec7da");
        map.put("src/main/resources/db/changelog/changes/018-add-authorization-auditing.yaml", "9f1e2f375de6873e889a4a81c7b79458f38597e01dbe0e03899b16d8e19f2a8b");
        map.put("src/main/resources/db/changelog/changes/019-add-transaction-review.yaml", "0ffdd8c23698c6a54b85c9fbb9569dba00349e46cd23a9b85bcf5d7a2d7119e4");
        map.put("src/main/resources/db/changelog/changes/020-add-security-events.yaml", "bd96b60bb32869e477262c80ef1eff6b0bd92326854c92108d7fbfa77d42772d");
        map.put("src/main/resources/db/changelog/changes/021-add-security-management-permissions.yaml", "84dd3b50c38232ac1f5d52962d0933b753b24635d109379f07c45ebee198e184");
        map.put("src/main/resources/db/changelog/changes/022-add-user-account-locking.yaml", "3e66783c7b3e9fb492f2731cead7469fd56f965f89738a9a2ac69fe1b67ca756");
        map.put("src/main/resources/db/changelog/changes/023-add-multi-approver-signoff.yaml", "c4616b8b2905d9c571a5c9dd9b8f70171bc3b41ab4786f2e5d069945c5538201");
        map.put("src/main/resources/db/changelog/changes/024-add-idempotency-keys.yaml", "82ad72fd1f5a162e22a7b90cca2d38d1e65920303489e7e2fbc51872c4c19b2c");
        map.put("src/main/resources/db/changelog/changes/025-add-idempotency-response-headers.yaml", "42eab516400b7d1cd5e85e341d77990161aac49dd787896ee3260f68da0d4b2a");
        map.put("src/main/resources/db/changelog/changes/026-convert-bit-columns-to-boolean.yaml", "026ed11bb4515b6954358cc2564f4bc062ec8336954758334c6098980f7aeac8");
        return Collections.unmodifiableMap(map);
    }

    @Value("${spring.datasource.url}")
    private String datasourceUrl;

    @Value("${spring.datasource.username}")
    private String pgUsername;

    @Value("${spring.datasource.password}")
    private String pgPassword;

    @Autowired
    private EntityManagerFactory entityManagerFactory;

    @Autowired
    private JdbcTemplate jdbcTemplate;

    @Autowired
    private LiquibaseMigrationAuditService liquibaseMigrationAuditService;

    @Autowired
    private com.leave_management_system.leave_management_system.repository.LeaveRequestSignoffRepository leaveRequestSignoffRepository;

    @Autowired
    private com.leave_management_system.leave_management_system.repository.TransactionReviewRepository transactionReviewRepository;

    @Autowired
    private com.leave_management_system.leave_management_system.repository.AuthorizationAuditLogRepository authorizationAuditLogRepository;

    @Autowired
    private com.leave_management_system.leave_management_system.repository.SecurityEventRepository securityEventRepository;

    @Autowired
    private com.leave_management_system.leave_management_system.repository.AuditLogRepository auditLogRepository;

    @Autowired
    private com.leave_management_system.leave_management_system.repository.LoginHistoryRepository loginHistoryRepository;

    @Autowired
    private com.leave_management_system.leave_management_system.repository.RefreshTokenRepository refreshTokenRepository;

    @Autowired
    private com.leave_management_system.leave_management_system.repository.IdempotencyKeyRepository idempotencyKeyRepository;

    private String adminToken;
    private String managerToken;
    private String hrToken;
    private String employeeToken;
    private Long employeeId;
    private Long leaveTypeId;

    @BeforeEach
    void initSuitePermissions() {
        cleanAllDependentTables();
        if (rolePermissionIsolationTestHelper != null) {
            rolePermissionIsolationTestHelper.resetToCanonicalPermissions();
        }

        Permission pLeaveCreate = getOrCreatePermission("LEAVE_CREATE", "Create leave request");
        Permission pLeaveApprove = getOrCreatePermission("LEAVE_APPROVE", "Approve leave request");
        Permission pLeaveReject = getOrCreatePermission("LEAVE_REJECT", "Reject leave request");
        Permission pLeaveCancel = getOrCreatePermission("LEAVE_CANCEL", "Cancel leave request");
        Permission pLeaveViewTeam = getOrCreatePermission("LEAVE_VIEW_TEAM", "View team leave requests");
        Permission pLeaveViewAll = getOrCreatePermission("LEAVE_VIEW_ALL", "View all leave requests");
        Permission pLeaveBalManage = getOrCreatePermission("LEAVE_BALANCE_MANAGE", "Manage leave balances");
        Permission pLeaveBalView = getOrCreatePermission("LEAVE_BALANCE_VIEW", "View leave balances");
        Permission pDeptManage = getOrCreatePermission("DEPARTMENT_MANAGE", "Manage departments");
        Permission pDeptView = getOrCreatePermission("DEPARTMENT_VIEW", "View departments");
        Permission pEmpView = getOrCreatePermission("EMPLOYEE_VIEW", "View employee profiles");
        Permission pEmpUpdate = getOrCreatePermission("EMPLOYEE_UPDATE", "Update employee profiles");
        Permission pLeaveTypeManage = getOrCreatePermission("LEAVE_TYPE_MANAGE", "Manage leave types");
        Permission pLeaveTypeView = getOrCreatePermission("LEAVE_TYPE_VIEW", "View leave types");

        Role adminRole = roleRepository.findByName("ADMIN").orElseGet(() -> roleRepository.save(new Role("ADMIN")));
        adminRole.getPermissions().addAll(Set.of(
                pLeaveCreate, pLeaveApprove, pLeaveReject, pLeaveCancel, pLeaveViewTeam, pLeaveViewAll,
                pLeaveBalManage, pLeaveBalView, pDeptManage, pDeptView, pEmpView, pEmpUpdate,
                pLeaveTypeManage, pLeaveTypeView
        ));
        roleRepository.save(adminRole);

        Role managerRole = roleRepository.findByName("MANAGER").orElseGet(() -> roleRepository.save(new Role("MANAGER")));
        managerRole.getPermissions().addAll(Set.of(
                pLeaveCreate, pLeaveApprove, pLeaveReject, pLeaveCancel, pLeaveViewTeam,
                pLeaveBalView, pDeptView, pEmpView
        ));
        roleRepository.save(managerRole);

        Role hrRole = roleRepository.findByName("HR").orElseGet(() -> roleRepository.save(new Role("HR")));
        hrRole.getPermissions().addAll(Set.of(
                pLeaveCreate, pLeaveApprove, pLeaveReject, pLeaveCancel, pLeaveViewAll,
                pLeaveBalManage, pLeaveBalView, pDeptView, pEmpView
        ));
        roleRepository.save(hrRole);

        Role employeeRole = roleRepository.findByName("EMPLOYEE").orElseGet(() -> roleRepository.save(new Role("EMPLOYEE")));
        employeeRole.getPermissions().addAll(Set.of(pLeaveCreate, pLeaveCancel, pLeaveBalView, pDeptView));
        roleRepository.save(employeeRole);
    }

    @AfterEach
    @Override
    public void tearDownE2E() {
        cleanAllDependentTables();
    }

    private void cleanAllDependentTables() {
        leaveRequestSignoffRepository.deleteAll();
        transactionReviewRepository.deleteAll();
        authorizationAuditLogRepository.deleteAll();
        securityEventRepository.deleteAll();
        auditLogRepository.deleteAll();
        loginHistoryRepository.deleteAll();
        refreshTokenRepository.deleteAll();
        idempotencyKeyRepository.deleteAll();
        super.tearDownE2E();
        userRepository.deleteAll();
        clearRecordedHttpEvidence();
    }

    private String basePostgresUrlWithoutDb() {
        int lastSlash = datasourceUrl.lastIndexOf('/');
        int queryStart = datasourceUrl.indexOf('?', lastSlash);
        return queryStart > 0 ? datasourceUrl.substring(0, lastSlash + 1) : datasourceUrl.substring(0, lastSlash + 1);
    }

    private void createEmptyDatabase(String dbName) throws Exception {
        try (Connection conn = DriverManager.getConnection(basePostgresUrlWithoutDb() + "postgres", pgUsername, pgPassword);
             Statement stmt = conn.createStatement()) {
            stmt.execute("DROP DATABASE IF EXISTS " + dbName);
            stmt.execute("CREATE DATABASE " + dbName + " OWNER " + pgUsername);
        }
    }

    private void dropDatabaseSafely(String dbName) {
        try (Connection conn = DriverManager.getConnection(basePostgresUrlWithoutDb() + "postgres", pgUsername, pgPassword);
             Statement stmt = conn.createStatement()) {
            stmt.execute("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = '" + dbName + "' AND pid <> pg_backend_pid()");
            stmt.execute("DROP DATABASE IF EXISTS " + dbName);
        } catch (Exception ignored) {
        }
    }

    private void assertHibernateValidatePasses(String targetDbUrl) {
        HikariConfig hikariConfig = new HikariConfig();
        hikariConfig.setJdbcUrl(targetDbUrl);
        hikariConfig.setUsername(pgUsername);
        hikariConfig.setPassword(pgPassword);
        hikariConfig.setDriverClassName("org.postgresql.Driver");
        hikariConfig.setMaximumPoolSize(4);

        try (HikariDataSource ds = new HikariDataSource(hikariConfig)) {
            LocalContainerEntityManagerFactoryBean emfBean = new LocalContainerEntityManagerFactoryBean();
            emfBean.setDataSource(ds);
            emfBean.setPackagesToScan("com.leave_management_system.leave_management_system.entity");
            emfBean.setJpaVendorAdapter(new HibernateJpaVendorAdapter());

            Properties props = new Properties();
            entityManagerFactory.getProperties().forEach((k, v) -> {
                if (k != null && v != null && k.startsWith("hibernate.")
                        && !k.equals("hibernate.connection.datasource")
                        && !k.equals("hibernate.hbm2ddl.auto")) {
                    props.put(k, v);
                }
            });
            props.put("hibernate.hbm2ddl.auto", "validate");
            props.put("hibernate.dialect", "org.hibernate.dialect.PostgreSQLDialect");
            emfBean.setJpaProperties(props);
            emfBean.afterPropertiesSet();
            try {
                assertNotNull(emfBean.getObject(), "Validated EntityManagerFactory must initialize cleanly");
            } finally {
                emfBean.destroy();
            }
        }
    }

    @Test
    @DisplayName("Clean PostgreSQL DB: Liquibase executes full changelog from 0 tables and passes Hibernate validate")
    void cleanDatabaseMigration_runsAllChangesetsAndPassesHibernateValidate() throws Exception {
        String cleanDb = "lms_mig_clean_" + UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        String cleanJdbcUrl = basePostgresUrlWithoutDb() + cleanDb;
        createEmptyDatabase(cleanDb);

        try {
            try (Connection conn = DriverManager.getConnection(cleanJdbcUrl, pgUsername, pgPassword);
                 Statement stmt = conn.createStatement()) {
                try (ResultSet preRs = stmt.executeQuery(
                        "SELECT COUNT(*) FROM information_schema.tables WHERE table_schema = 'public'")) {
                    assertTrue(preRs.next());
                    assertEquals(0, preRs.getInt(1), "Clean PostgreSQL database must start with 0 tables");
                }

                Database database = DatabaseFactory.getInstance().findCorrectDatabaseImplementation(new JdbcConnection(conn));
                try (ClassLoaderResourceAccessor accessor = new ClassLoaderResourceAccessor();
                     Liquibase liquibase = new Liquibase(CHANGELOG_PATH, accessor, database)) {
                    liquibase.update(new Contexts("test"), new LabelExpression());

                    List<ChangeSet> unrunAfterFirst = liquibase.listUnrunChangeSets(new Contexts("test"), new LabelExpression());
                    assertTrue(unrunAfterFirst.isEmpty(), "Expected 0 unrun changesets on clean PostgreSQL DB");
                    liquibase.validate();

                    // Re-running update immediately must remain a no-op
                    int beforeReplayCount;
                    try (ResultSet countRs = stmt.executeQuery("SELECT COUNT(*) FROM databasechangelog")) {
                        assertTrue(countRs.next());
                        beforeReplayCount = countRs.getInt(1);
                    }
                    assertEquals(29, beforeReplayCount, "Expected 29 PostgreSQL-applicable Liquibase entries (30 minus 1 H2-only changeset)");

                    liquibase.update(new Contexts("test"), new LabelExpression());

                    try (ResultSet countAfterRs = stmt.executeQuery("SELECT COUNT(*) FROM databasechangelog")) {
                        assertTrue(countAfterRs.next());
                        assertEquals(beforeReplayCount, countAfterRs.getInt(1));
                    }
                }
            }

            // Liquibase.close() closes the connection passed to JdbcConnection, so query on a fresh JDBC connection
            try (Connection verifyConn = DriverManager.getConnection(cleanJdbcUrl, pgUsername, pgPassword);
                 Statement verifyStmt = verifyConn.createStatement()) {
                try (ResultSet h2CountRs = verifyStmt.executeQuery(
                        "SELECT COUNT(*) FROM databasechangelog WHERE id = '026-convert-bit-columns-to-boolean-h2'")) {
                    assertTrue(h2CountRs.next());
                    assertEquals(0, h2CountRs.getInt(1), "H2-only changeset must never run on PostgreSQL");
                }
                try (ResultSet nullMd5Rs = verifyStmt.executeQuery("SELECT COUNT(*) FROM databasechangelog WHERE md5sum IS NULL")) {
                    assertTrue(nullMd5Rs.next());
                    assertEquals(0, nullMd5Rs.getInt(1), "All executed changesets must have non-null md5sum");
                }
                try (ResultSet lockRs = verifyStmt.executeQuery("SELECT locked FROM databasechangeloglock WHERE id = 1")) {
                    assertTrue(lockRs.next());
                    assertFalse(lockRs.getBoolean(1), "Liquibase lock must be released after migration");
                }
                for (String[] col : List.of(
                        new String[]{"leave_types", "active"},
                        new String[]{"users", "active"},
                        new String[]{"refresh_tokens", "revoked"})) {
                    try (PreparedStatement ps = verifyConn.prepareStatement(
                            "SELECT data_type FROM information_schema.columns WHERE table_schema = 'public' AND table_name = ? AND column_name = ?")) {
                        ps.setString(1, col[0]);
                        ps.setString(2, col[1]);
                        try (ResultSet colRs = ps.executeQuery()) {
                            assertTrue(colRs.next(), col[0] + "." + col[1] + " must exist");
                            assertEquals("boolean", colRs.getString(1).toLowerCase(),
                                    col[0] + "." + col[1] + " must be PostgreSQL boolean");
                        }
                    }
                }
            }

            assertHibernateValidatePasses(cleanJdbcUrl);
        } finally {
            dropDatabaseSafely(cleanDb);
        }
    }

    @Test
    @DisplayName("Existing PostgreSQL DB: Upgrades populated legacy bit(1) pre-023 database through 026 without data loss and replays idempotently")
    void existingDatabaseMigration_upgradesLegacyBitSchemaAndPreservesRowsAndReplaysIdempotently() throws Exception {
        String existingDb = "lms_mig_existing_" + UUID.randomUUID().toString().replace("-", "").substring(0, 8);
        String existingJdbcUrl = basePostgresUrlWithoutDb() + existingDb;
        createEmptyDatabase(existingDb);

        try {
            try (Connection conn = DriverManager.getConnection(existingJdbcUrl, pgUsername, pgPassword);
                 Statement stmt = conn.createStatement()) {
                Database database = DatabaseFactory.getInstance().findCorrectDatabaseImplementation(new JdbcConnection(conn));
                try (ClassLoaderResourceAccessor accessor = new ClassLoaderResourceAccessor();
                     Liquibase liquibase = new Liquibase(CHANGELOG_PATH, accessor, database)) {
                    // 1. Apply partial historical migrations 1..22 (stops right after 022-add-user-account-locking)
                    liquibase.update(22, new Contexts("test"), new LabelExpression());

                    try (ResultSet csRs = stmt.executeQuery(
                            "SELECT COUNT(*), SUM(CASE WHEN id = '022-add-user-account-locking' THEN 1 ELSE 0 END) FROM databasechangelog")) {
                        assertTrue(csRs.next());
                        assertEquals(22, csRs.getInt(1), "Expected 22 baseline changesets before upgrade");
                        assertEquals(1, csRs.getInt(2), "Expected changeset 022-add-user-account-locking in baseline");
                    }

                    // 2. Downgrade boolean columns back to historical BIT(1) to verify real forward-only 026 bit conversion on an existing DB
                    stmt.execute("ALTER TABLE leave_types ALTER COLUMN active DROP DEFAULT");
                    stmt.execute("ALTER TABLE leave_types ALTER COLUMN active TYPE bit(1) USING CASE WHEN active THEN B'1' ELSE B'0' END");
                    stmt.execute("ALTER TABLE users ALTER COLUMN active DROP DEFAULT");
                    stmt.execute("ALTER TABLE users ALTER COLUMN active TYPE bit(1) USING CASE WHEN active THEN B'1' ELSE B'0' END");
                    stmt.execute("ALTER TABLE refresh_tokens ALTER COLUMN revoked DROP DEFAULT");
                    stmt.execute("ALTER TABLE refresh_tokens ALTER COLUMN revoked TYPE bit(1) USING CASE WHEN revoked THEN B'1' ELSE B'0' END");

                    // 3. Populate existing domain rows prior to upgrading from 022 -> 026
                    stmt.execute("INSERT INTO leave_types (name, default_days, active) VALUES ('LegacyActivePTO', 20, B'1'), ('LegacyArchivedPTO', 5, B'0')");
                    stmt.execute("INSERT INTO users (email, password, active, failed_login_attempts, account_non_locked) VALUES " +
                            "('legacy.active@lms.test', '$2a$10$hash1', B'1', 0, true), " +
                            "('legacy.inactive@lms.test', '$2a$10$hash2', B'0', 2, true)");
                    stmt.execute("INSERT INTO refresh_tokens (user_id, token_hash, expires_at, revoked) " +
                            "SELECT id, 'hash_active_tok', NOW() + INTERVAL '7 days', B'0' FROM users WHERE email = 'legacy.active@lms.test'");
                    stmt.execute("INSERT INTO refresh_tokens (user_id, token_hash, expires_at, revoked) " +
                            "SELECT id, 'hash_revoked_tok', NOW() + INTERVAL '7 days', B'1' FROM users WHERE email = 'legacy.inactive@lms.test'");
                    stmt.execute("INSERT INTO departments (name) VALUES ('Legacy Core Engineering')");
                    stmt.execute("INSERT INTO employees (first_name, last_name, employee_code, status, salary, department_id, user_id) " +
                            "SELECT 'Ada', 'Lovelace', 'LEG-001', 'ACTIVE', 140000.00, d.id, u.id " +
                            "FROM departments d, users u WHERE d.name = 'Legacy Core Engineering' AND u.email = 'legacy.active@lms.test'");

                    // 4. Execute forward Liquibase migration (023..026) onto existing populated DB
                    liquibase.update(new Contexts("test"), new LabelExpression());

                    // Verify conversion changesets executed (not skipped) and converted bit(1) -> boolean
                    try (ResultSet convRs = stmt.executeQuery(
                            "SELECT id, exectype FROM databasechangelog WHERE id IN (" +
                                    "'026-convert-leave-types-active-to-boolean-postgresql'," +
                                    "'026-convert-users-active-to-boolean-postgresql'," +
                                    "'026-convert-tokens-revoked-to-boolean-postgresql')")) {
                        int convertedCount = 0;
                        while (convRs.next()) {
                            assertEquals("EXECUTED", convRs.getString("exectype"),
                                    "Legacy bit column upgrade changeset must execute on existing pre-026 schema: " + convRs.getString("id"));
                            convertedCount++;
                        }
                        assertEquals(3, convertedCount, "All 3 PostgreSQL bit->boolean upgrade changesets must execute");
                    }

                    // 5. Verify existing data fidelity preserved across upgrade
                    try (ResultSet userRs = stmt.executeQuery(
                            "SELECT email, active FROM users WHERE email IN ('legacy.active@lms.test', 'legacy.inactive@lms.test') ORDER BY email")) {
                        assertTrue(userRs.next());
                        assertTrue(userRs.getBoolean("active"), "Active legacy user must remain active=true after upgrade");
                        assertTrue(userRs.next());
                        assertFalse(userRs.getBoolean("active"), "Inactive legacy user must remain active=false after upgrade");
                    }
                    try (ResultSet ltRs = stmt.executeQuery(
                            "SELECT name, active FROM leave_types WHERE name IN ('LegacyActivePTO', 'LegacyArchivedPTO') ORDER BY name")) {
                        assertTrue(ltRs.next());
                        assertTrue(ltRs.getBoolean("active"));
                        assertTrue(ltRs.next());
                        assertFalse(ltRs.getBoolean("active"));
                    }
                    try (ResultSet rtRs = stmt.executeQuery(
                            "SELECT token_hash, revoked FROM refresh_tokens ORDER BY token_hash")) {
                        assertTrue(rtRs.next());
                        assertFalse(rtRs.getBoolean("revoked"), "hash_active_tok must remain revoked=false");
                        assertTrue(rtRs.next());
                        assertTrue(rtRs.getBoolean("revoked"), "hash_revoked_tok must remain revoked=true");
                    }

                    // 6. Verify second Liquibase run on upgraded existing DB is strictly idempotent
                    int upgradedTotal;
                    try (ResultSet totalRs = stmt.executeQuery("SELECT COUNT(*) FROM databasechangelog")) {
                        assertTrue(totalRs.next());
                        upgradedTotal = totalRs.getInt(1);
                    }
                    assertEquals(29, upgradedTotal);

                    liquibase.update(new Contexts("test"), new LabelExpression());
                    liquibase.validate();

                    try (ResultSet replayTotalRs = stmt.executeQuery("SELECT COUNT(*) FROM databasechangelog")) {
                        assertTrue(replayTotalRs.next());
                        assertEquals(upgradedTotal, replayTotalRs.getInt(1), "Idempotent re-run must add 0 changesets");
                    }
                }
            }

            assertHibernateValidatePasses(existingJdbcUrl);
        } finally {
            dropDatabaseSafely(existingDb);
        }
    }

    @Test
    @DisplayName("Historical Liquibase Changesets: All YAML digests and database changelog audit remain immutable")
    void historicalLiquibaseChangesets_remainImmutable_checksumAndShaVerified() throws Exception {
        MessageDigest sha256 = MessageDigest.getInstance("SHA-256");
        for (Map.Entry<String, String> entry : HISTORICAL_CHANGELOG_SHA256.entrySet()) {
            Path p = Paths.get(entry.getKey());
            assertTrue(Files.exists(p), "Historical changelog file missing: " + entry.getKey());
            byte[] bytes = Files.readAllBytes(p);
            String actualHash = HexFormat.of().formatHex(sha256.digest(bytes));
            assertEquals(entry.getValue(), actualHash,
                    "Historical Liquibase file modified! Immutability violated for: " + entry.getKey());
        }

        LiquibaseAuditReportDTO auditReport = liquibaseMigrationAuditService.auditMigrationStatus();
        assertNotNull(auditReport);
        assertEquals("HEALTHY", auditReport.getOverallStatus(), "Live PostgreSQL Liquibase audit status must be HEALTHY");
        assertTrue(auditReport.isAllChecksumsPresent(), "All executed PostgreSQL changesets must have checksums");
        assertFalse(auditReport.isChecksumDriftDetected(), "Zero checksum drift allowed on historical changesets");
        assertEquals(0, auditReport.getUnrunChangesetsCount(), "Expected 0 unrun changesets on PostgreSQL");
        assertFalse(auditReport.getLockStatus().isLocked(), "DATABASECHANGELOGLOCK must remain unlocked");

        Integer activeCount = jdbcTemplate.queryForObject("SELECT COUNT(*) FROM databasechangelog", Integer.class);
        assertEquals(29, activeCount, "Expected 29 executed/mark_ran PostgreSQL changelog rows");
    }

    private void seedRealHttpConcurrencyUsersAndLeaveBalance(int availableDays) throws Exception {
        String ts = UUID.randomUUID().toString().replace("-", "").substring(0, 8);

        String adminEmail = "pg.admin." + ts + "@test.com";
        registerUserOverHttp(adminEmail, "AdminPass123!", "Pg", "Admin");
        elevateUserRole(adminEmail, "ADMIN");
        adminToken = loginUserOverHttp(adminEmail, "AdminPass123!").getAccessToken();

        DepartmentRequestDTO deptDto = new DepartmentRequestDTO();
        deptDto.setName("PG Hardening Eng " + ts);
        HttpResponse<String> deptResp = post("/api/departments", deptDto, adminToken);
        assertEquals(201, deptResp.statusCode());
        Long departmentId = JsonPath.parse(deptResp.body()).read("$.id", Long.class);

        LeaveTypeRequestDTO ltDto = new LeaveTypeRequestDTO();
        ltDto.setName("PG Concurrency Leave " + ts);
        ltDto.setDefaultDays(availableDays);
        HttpResponse<String> ltResp = post("/api/leave-types", ltDto, adminToken);
        assertEquals(201, ltResp.statusCode());
        leaveTypeId = JsonPath.parse(ltResp.body()).read("$.id", Long.class);

        String mgrEmail = "pg.mgr." + ts + "@test.com";
        registerUserOverHttp(mgrEmail, "MgrPass123!", "Pg", "Manager");
        elevateUserRole(mgrEmail, "MANAGER");
        managerToken = loginUserOverHttp(mgrEmail, "MgrPass123!").getAccessToken();
        Long managerEmpId = employeeRepository.findByUserEmail(mgrEmail).orElseThrow().getId();
        assertEquals(200, put("/api/employees/" + managerEmpId + "/department?departmentId=" + departmentId, null, adminToken).statusCode());
        assertEquals(200, patch("/api/departments/" + departmentId + "/manager?managerId=" + managerEmpId, null, adminToken).statusCode());

        String hrEmail = "pg.hr." + ts + "@test.com";
        registerUserOverHttp(hrEmail, "HrPass123!", "Pg", "HR");
        elevateUserRole(hrEmail, "HR");
        hrToken = loginUserOverHttp(hrEmail, "HrPass123!").getAccessToken();
        Long hrEmpId = employeeRepository.findByUserEmail(hrEmail).orElseThrow().getId();
        assertEquals(200, put("/api/employees/" + hrEmpId + "/department?departmentId=" + departmentId, null, adminToken).statusCode());

        String empEmail = "pg.emp." + ts + "@test.com";
        registerUserOverHttp(empEmail, "EmpPass123!", "Pg", "Staff");
        employeeToken = loginUserOverHttp(empEmail, "EmpPass123!").getAccessToken();
        employeeId = employeeRepository.findByUserEmail(empEmail).orElseThrow().getId();
        assertEquals(200, put("/api/employees/" + employeeId + "/department?departmentId=" + departmentId, null, adminToken).statusCode());
        assertEquals(200, patch("/api/employees/" + employeeId + "/manager?managerId=" + managerEmpId, null, adminToken).statusCode());

        LocalDate baseMonday = getNextMonday(LocalDate.of(LocalDate.now().getYear() + 1, 3, 1));
        LeaveBalanceRequestDTO balDto = new LeaveBalanceRequestDTO();
        balDto.setEmployeeId(employeeId);
        balDto.setLeaveTypeId(leaveTypeId);
        balDto.setYear(baseMonday.getYear());
        balDto.setTotal(availableDays);
        balDto.setAvailable(availableDays);
        HttpResponse<String> balResp = post("/api/leave-balances", balDto, adminToken);
        assertEquals(201, balResp.statusCode());
    }

    @Test
    @DisplayName("Real HTTP on PostgreSQL: Validates concurrent dual approvals, row locking, and Idempotency-Key integrity")
    void realHttpOnPostgres_concurrentDualApprovalLockingAndIdempotency_strictInvariantsHold() throws Exception {
        seedRealHttpConcurrencyUsersAndLeaveBalance(12);
        int targetYear = LocalDate.now().getYear() + 1;
        LocalDate week1Mon = getNextMonday(LocalDate.of(targetYear, 3, 1));

        // 1. Concurrent Dual Approval Race (Manager + HR simultaneous HTTP PUT under live Tomcat OSIV)
        LeaveRequestDTO dualDto = new LeaveRequestDTO();
        dualDto.setLeaveTypeId(leaveTypeId);
        dualDto.setStartDate(week1Mon);
        dualDto.setEndDate(week1Mon.plusDays(2)); // 3 working days
        dualDto.setReason("Real HTTP dual approval race");
        dualDto.setRequiresDualApproval(true);

        HttpResponse<String> createdDual = post("/api/leave-requests", dualDto, employeeToken);
        assertEquals(201, createdDual.statusCode());
        Long dualLeaveId = JsonPath.parse(createdDual.body()).read("$.id", Long.class);

        ExecutorService dualExec = Executors.newFixedThreadPool(2);
        CountDownLatch dualStart = new CountDownLatch(1);
        CountDownLatch dualDone = new CountDownLatch(2);
        List<Integer> dualCodes = Collections.synchronizedList(new ArrayList<>());
        List<Throwable> dualErrors = Collections.synchronizedList(new ArrayList<>());

        dualExec.submit(() -> {
            try {
                dualStart.await();
                dualCodes.add(put("/api/leave-requests/" + dualLeaveId + "/approve", null, managerToken).statusCode());
            } catch (Throwable t) {
                dualErrors.add(t);
            } finally {
                dualDone.countDown();
            }
        });
        dualExec.submit(() -> {
            try {
                dualStart.await();
                dualCodes.add(put("/api/leave-requests/" + dualLeaveId + "/approve", null, hrToken).statusCode());
            } catch (Throwable t) {
                dualErrors.add(t);
            } finally {
                dualDone.countDown();
            }
        });
        dualStart.countDown();
        assertTrue(dualDone.await(20, TimeUnit.SECONDS));
        dualExec.shutdown();

        assertTrue(dualErrors.isEmpty(), "Unexpected dual-approval worker error: " + dualErrors);
        assertEquals(List.of(200, 200), dualCodes,
                "Both Manager and HR concurrent HTTP approvals must return 200 OK on PostgreSQL (OSIV + row lock): " + dualCodes);

        LeaveRequest persistedDual = leaveRequestRepository.findById(dualLeaveId).orElseThrow();
        assertEquals(LeaveStatus.APPROVED, persistedDual.getStatus());
        assertEquals("APPROVED", persistedDual.getManagerApprovalStatus());
        assertEquals("APPROVED", persistedDual.getHrApprovalStatus());
        List<LeaveRequestSignoff> signoffs = leaveRequestSignoffRepository.findByLeaveRequestId(dualLeaveId);
        assertEquals(2, signoffs.size(), "Both MANAGER and HR signoffs must be persisted in PostgreSQL");

        LeaveBalance afterDualBal = leaveBalanceRepository
                .findByEmployee(employeeRepository.findById(employeeId).orElseThrow())
                .stream().findFirst().orElseThrow();
        // Balance check helper: query via repository for employee + targetYear
        assertEquals(9, afterDualBal.getAvailable(), "12 - 3 = 9 after single deduction for dual approval");
        assertEquals(3, afterDualBal.getUsed());

        // 2. Concurrent Overlapping Applications over HTTP (6 threads -> 1 created, 5 rejected)
        LocalDate week2Mon = week1Mon.plusWeeks(2);
        int overlapThreads = 6;
        ExecutorService overlapExec = Executors.newFixedThreadPool(overlapThreads);
        CountDownLatch overlapStart = new CountDownLatch(1);
        CountDownLatch overlapDone = new CountDownLatch(overlapThreads);
        AtomicInteger overlapOk = new AtomicInteger();
        AtomicInteger overlapRejected = new AtomicInteger();
        List<Integer> overlapCodes = Collections.synchronizedList(new ArrayList<>());

        for (int i = 0; i < overlapThreads; i++) {
            final int dayShift = i % 2;
            overlapExec.submit(() -> {
                try {
                    overlapStart.await();
                    LeaveRequestDTO dto = new LeaveRequestDTO();
                    dto.setLeaveTypeId(leaveTypeId);
                    dto.setStartDate(week2Mon.plusDays(dayShift));
                    dto.setEndDate(week2Mon.plusDays(dayShift + 2));
                    dto.setReason("Real HTTP overlap race");
                    int code = post("/api/leave-requests", dto, employeeToken).statusCode();
                    overlapCodes.add(code);
                    if (code == 201) overlapOk.incrementAndGet();
                    else if (code == 400 || code == 409) overlapRejected.incrementAndGet();
                } catch (Throwable ignored) {
                } finally {
                    overlapDone.countDown();
                }
            });
        }
        overlapStart.countDown();
        assertTrue(overlapDone.await(20, TimeUnit.SECONDS));
        overlapExec.shutdown();
        assertEquals(1, overlapOk.get(), "Strictly 1 overlapping application succeeds over HTTP: " + overlapCodes);
        assertEquals(overlapThreads - 1, overlapRejected.get(), "All competing overlaps must fail with 400/409: " + overlapCodes);

        // 3. Single-Approver 6-Thread Stampede over HTTP + Cancellation Refund Race
        LeaveRequest pendingForStampede = leaveRequestRepository.findByEmployee(employeeRepository.findById(employeeId).orElseThrow())
                .stream().filter(r -> r.getStatus() == LeaveStatus.PENDING).findFirst().orElseThrow();
        Long stampedeId = pendingForStampede.getId();

        ExecutorService stampedeExec = Executors.newFixedThreadPool(6);
        CountDownLatch stampedeStart = new CountDownLatch(1);
        CountDownLatch stampedeDone = new CountDownLatch(6);
        AtomicInteger stampedeOk = new AtomicInteger();
        AtomicInteger stampedeReject = new AtomicInteger();
        List<Integer> stampedeCodes = Collections.synchronizedList(new ArrayList<>());

        for (int i = 0; i < 6; i++) {
            stampedeExec.submit(() -> {
                try {
                    stampedeStart.await();
                    int code = put("/api/leave-requests/" + stampedeId + "/approve", null, managerToken).statusCode();
                    stampedeCodes.add(code);
                    if (code == 200) stampedeOk.incrementAndGet();
                    else if (code == 400 || code == 409) stampedeReject.incrementAndGet();
                } catch (Throwable ignored) {
                } finally {
                    stampedeDone.countDown();
                }
            });
        }
        stampedeStart.countDown();
        assertTrue(stampedeDone.await(20, TimeUnit.SECONDS));
        stampedeExec.shutdown();
        assertEquals(1, stampedeOk.get(), "Strictly 1 manager approval wins over HTTP: " + stampedeCodes);
        assertEquals(5, stampedeReject.get(), "Duplicate approvals rejected cleanly: " + stampedeCodes);

        // 3-thread cancel race on APPROVED request -> refunded strictly once back to 9
        ExecutorService cancelExec = Executors.newFixedThreadPool(3);
        CountDownLatch cancelStart = new CountDownLatch(1);
        CountDownLatch cancelDone = new CountDownLatch(3);
        AtomicInteger cancelOk = new AtomicInteger();
        AtomicInteger cancelFail = new AtomicInteger();
        for (int i = 0; i < 3; i++) {
            cancelExec.submit(() -> {
                try {
                    cancelStart.await();
                    int code = put("/api/leave-requests/" + stampedeId + "/cancel", null, employeeToken).statusCode();
                    if (code == 200) cancelOk.incrementAndGet();
                    else if (code == 400 || code == 409) cancelFail.incrementAndGet();
                } catch (Throwable ignored) {
                } finally {
                    cancelDone.countDown();
                }
            });
        }
        cancelStart.countDown();
        assertTrue(cancelDone.await(20, TimeUnit.SECONDS));
        cancelExec.shutdown();
        assertEquals(1, cancelOk.get(), "Exactly 1 concurrent HTTP cancel succeeds");
        assertEquals(2, cancelFail.get(), "Remaining 2 cancels rejected");

        LeaveBalance refundedBal = leaveBalanceRepository.findById(afterDualBal.getId()).orElseThrow();
        assertEquals(9, refundedBal.getAvailable(), "Balance refunded cleanly to 9");
        assertEquals(3, refundedBal.getUsed());
        assertEquals(12, refundedBal.getTotal());

        // 4. Real HTTP Idempotency-Key Concurrent Race, Replay & Payload Mismatch
        LocalDate week4Mon = week1Mon.plusWeeks(4);
        String idemKey = "pg-http-idem-" + UUID.randomUUID();
        LeaveRequestDTO idemDto = new LeaveRequestDTO();
        idemDto.setLeaveTypeId(leaveTypeId);
        idemDto.setStartDate(week4Mon);
        idemDto.setEndDate(week4Mon.plusDays(2));
        idemDto.setReason("Real HTTP PostgreSQL idempotency");

        int idemThreads = 5;
        ExecutorService idemExec = Executors.newFixedThreadPool(idemThreads);
        CountDownLatch idemStart = new CountDownLatch(1);
        CountDownLatch idemDone = new CountDownLatch(idemThreads);
        AtomicInteger idemCreated = new AtomicInteger();
        AtomicInteger idemConflict = new AtomicInteger();
        List<Integer> idemCodes = Collections.synchronizedList(new ArrayList<>());

        for (int i = 0; i < idemThreads; i++) {
            idemExec.submit(() -> {
                try {
                    idemStart.await();
                    int code = postWithHeaders("/api/leave-requests", idemDto, employeeToken, "Idempotency-Key", idemKey).statusCode();
                    idemCodes.add(code);
                    if (code == 201) idemCreated.incrementAndGet();
                    else if (code == 409) idemConflict.incrementAndGet();
                } catch (Throwable ignored) {
                } finally {
                    idemDone.countDown();
                }
            });
        }
        idemStart.countDown();
        assertTrue(idemDone.await(20, TimeUnit.SECONDS));
        idemExec.shutdown();
        assertTrue(idemCreated.get() >= 1, "At least 1 concurrent HTTP request created idempotent entry: " + idemCodes);
        assertEquals(idemThreads, idemCreated.get() + idemConflict.get(), "Zero 500s on uk_idempotency_key_user race: " + idemCodes);

        // Replay must return cached 201 + Idempotency-Replayed header
        HttpResponse<String> replayResp = postWithHeaders("/api/leave-requests", idemDto, employeeToken, "Idempotency-Key", idemKey);
        assertEquals(201, replayResp.statusCode());
        assertEquals("true", replayResp.headers().firstValue("Idempotency-Replayed").orElse(null));

        // Payload mismatch must return 409 Conflict
        LeaveRequestDTO mismatchDto = new LeaveRequestDTO();
        mismatchDto.setLeaveTypeId(leaveTypeId);
        mismatchDto.setStartDate(week4Mon);
        mismatchDto.setEndDate(week4Mon.plusDays(4));
        mismatchDto.setReason("Tampered payload");
        HttpResponse<String> mismatchResp = postWithHeaders("/api/leave-requests", mismatchDto, employeeToken, "Idempotency-Key", idemKey);
        assertEquals(409, mismatchResp.statusCode());
    }
}
