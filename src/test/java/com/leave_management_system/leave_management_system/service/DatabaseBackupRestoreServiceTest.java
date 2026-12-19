package com.leave_management_system.leave_management_system.service;

import com.leave_management_system.leave_management_system.database.PostgresCliSupport;
import com.leave_management_system.leave_management_system.dto.DatabaseBackupResponseDTO;
import com.leave_management_system.leave_management_system.dto.DatabaseBackupValidationDTO;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.jdbc.core.JdbcTemplate;

import javax.sql.DataSource;
import java.io.File;
import java.io.FileWriter;
import java.io.IOException;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.sql.SQLException;

import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

@ExtendWith(MockitoExtension.class)
@DisplayName("DatabaseBackupRestoreService Unit Tests")
class DatabaseBackupRestoreServiceTest {

    @Mock
    private JdbcTemplate jdbcTemplate;

    @Mock
    private DataSource dataSource;

    @Mock
    private AuditService auditService;

    @Mock
    private Connection connection;

    @Mock
    private DatabaseMetaData metaData;

    @TempDir
    Path tempDir;

    private DatabaseBackupRestoreService backupService;

    @BeforeEach
    void setUp() {
        backupService = new DatabaseBackupRestoreService(
                jdbcTemplate, dataSource, auditService, tempDir.toString());
    }

    @Test
    @DisplayName("validateBackupFile rejects path traversal attempts")
    void validateBackupFile_RejectsPathTraversal() {
        assertThrows(IllegalArgumentException.class, () ->
                backupService.validateBackupFile("../etc/passwd"));
        assertThrows(IllegalArgumentException.class, () ->
                backupService.validateBackupFile("sub/file.sql"));
        assertThrows(IllegalArgumentException.class, () ->
                backupService.validateBackupFile(""));
    }

    @Test
    @DisplayName("validateBackupFile returns invalid when file does not exist")
    void validateBackupFile_NonExistentFile() {
        DatabaseBackupValidationDTO result = backupService.validateBackupFile("non_existent.sql");
        assertNotNull(result);
        assertFalse(result.isValid());
        assertTrue(result.getMessage().contains("File not found") || result.getValidationErrors().size() > 0);
    }

    @Test
    @DisplayName("validateBackupFile validates genuine SQL backup file")
    void validateBackupFile_GenuineSqlFile() throws IOException {
        File sqlFile = tempDir.resolve("backup_test.sql").toFile();
        try (FileWriter writer = new FileWriter(sqlFile)) {
            writer.write("-- Database Backup Script\n");
            writer.write("CREATE TABLE TEST (ID INT);\n");
            writer.write("INSERT INTO TEST VALUES (1);\n");
        }

        DatabaseBackupValidationDTO result = backupService.validateBackupFile("backup_test.sql");
        assertNotNull(result);
        assertTrue(result.isValid());
        assertEquals(sqlFile.length(), result.getFileSizeBytes());
        assertNotNull(result.getSha256Checksum());
        assertEquals(64, result.getSha256Checksum().length());
    }

    @Test
    @DisplayName("restoreBackup throws SecurityException on SHA-256 checksum mismatch")
    void restoreBackup_ThrowsSecurityExceptionOnChecksumMismatch() throws IOException {
        File sqlFile = tempDir.resolve("tampered.sql").toFile();
        try (FileWriter writer = new FileWriter(sqlFile)) {
            writer.write("CREATE TABLE TAMPERED (ID INT);\n");
        }

        String wrongChecksum = "0000000000000000000000000000000000000000000000000000000000000000";

        SecurityException ex = assertThrows(SecurityException.class, () ->
                backupService.restoreBackup("tampered.sql", wrongChecksum));

        assertTrue(ex.getMessage().contains("Checksum mismatch") || ex.getMessage().contains("tampering"));
        verify(auditService, times(1)).logSecurityEvent(eq("DATABASE_RESTORE_INTEGRITY_FAILED"), any(), any(), any());
    }

    @Test
    @DisplayName("restoreBackup rejects path traversal attempt")
    void restoreBackup_RejectsPathTraversal() {
        assertThrows(IllegalArgumentException.class, () ->
                backupService.restoreBackup("../../secret.sql", null));
    }

    @Test
    @DisplayName("PostgreSQL branch uses native pg_dump/psql flow instead of H2 SCRIPT/RUNSCRIPT SQL")
    void postgresBranch_DoesNotExecuteH2SqlCommands() throws Exception {
        when(dataSource.getConnection()).thenReturn(connection);
        when(connection.getMetaData()).thenReturn(metaData);
        when(metaData.getDatabaseProductName()).thenReturn("PostgreSQL");
        when(metaData.getURL()).thenReturn("jdbc:postgresql://db-host:5433/lms_prod?sslmode=require");
        when(metaData.getUserName()).thenReturn("lms_user");

        String originalBinProp = System.getProperty("pg.bin.dir");
        try {
            // Point pg.bin.dir to an empty temp dir with missing executables or non-executable stub
            Path fakeBin = tempDir.resolve("fake-pg-bin");
            java.nio.file.Files.createDirectories(fakeBin);
            Path fakePgDump = fakeBin.resolve("pg_dump");
            java.nio.file.Files.writeString(fakePgDump, "#!/bin/sh\necho 'mock pg_dump failure' >&2\nexit 2\n");
            fakePgDump.toFile().setExecutable(true);
            System.setProperty("pg.bin.dir", fakeBin.toString());

            RuntimeException ex = assertThrows(RuntimeException.class, () ->
                    backupService.createBackup("pg_native_check"));
            assertTrue(ex.getMessage().contains("exited with code 2"),
                    "Expected native pg_dump failure instead of H2 SCRIPT execution: " + ex.getMessage());
            verify(jdbcTemplate, never()).execute(anyString());
        } finally {
            if (originalBinProp == null) {
                System.clearProperty("pg.bin.dir");
            } else {
                System.setProperty("pg.bin.dir", originalBinProp);
            }
        }
    }

    @Test
    @DisplayName("PostgreSQL native pg_dump stub succeeds and records DATABASE_BACKUP_CREATED audit")
    void postgresBranch_CreateBackup_SucceedsAndWritesAuditWhenPgDumpSucceeds() throws Exception {
        when(dataSource.getConnection()).thenReturn(connection);
        when(connection.getMetaData()).thenReturn(metaData);
        when(metaData.getDatabaseProductName()).thenReturn("PostgreSQL");
        when(metaData.getURL()).thenReturn("jdbc:postgresql://localhost:5432/leave_management_test_pg");
        when(metaData.getUserName()).thenReturn("postgres");

        String originalBinProp = System.getProperty("pg.bin.dir");
        try {
            Path stubBin = tempDir.resolve("stub-pg-bin");
            java.nio.file.Files.createDirectories(stubBin);
            Path stubPgDump = stubBin.resolve("pg_dump");
            java.nio.file.Files.writeString(stubPgDump,
                    "#!/bin/sh\n" +
                    "for arg in \"$@\"; do\n" +
                    "  case \"$arg\" in --file=*) out=\"${arg#--file=}\"; echo '-- PostgreSQL dump' > \"$out\"; echo 'SET statement_timeout = 0;' >> \"$out\";; esac\n" +
                    "done\n" +
                    "exit 0\n");
            stubPgDump.toFile().setExecutable(true);
            System.setProperty("pg.bin.dir", stubBin.toString());

            DatabaseBackupResponseDTO dto = backupService.createBackup("pg_native_ok");
            assertEquals("SUCCESS", dto.getStatus());
            assertEquals("PostgreSQL", dto.getDatabaseProductName());
            assertEquals(64, dto.getSha256Checksum().length());
            verify(jdbcTemplate, never()).execute(anyString());
            verify(auditService).logAction(eq("DATABASE_BACKUP_CREATED"), eq("DATABASE"), isNull(), isNull(), contains("pg_native_ok"));
        } finally {
            if (originalBinProp == null) {
                System.clearProperty("pg.bin.dir");
            } else {
                System.setProperty("pg.bin.dir", originalBinProp);
            }
        }
    }

    @Test
    @DisplayName("PostgresCliSupport parses PostgreSQL JDBC URLs safely with default and explicit ports")
    void parseJdbcUrl_ParsesHostPortDatabaseAndUser() {
        PostgresCliSupport.PostgresConnectionInfo infoDefault =
                PostgresCliSupport.parseJdbcUrl("jdbc:postgresql://pg-primary/leave_management_db?sslmode=verify-full", "appuser");
        assertEquals("pg-primary", infoDefault.host());
        assertEquals(5432, infoDefault.port());
        assertEquals("leave_management_db", infoDefault.databaseName());
        assertEquals("appuser", infoDefault.username());

        PostgresCliSupport.PostgresConnectionInfo infoCustom =
                PostgresCliSupport.parseJdbcUrl("jdbc:postgresql://127.0.0.1:55432/clean_db", "");
        assertEquals("127.0.0.1", infoCustom.host());
        assertEquals(55432, infoCustom.port());
        assertEquals("clean_db", infoCustom.databaseName());
        assertEquals("postgres", infoCustom.username());
    }
}

