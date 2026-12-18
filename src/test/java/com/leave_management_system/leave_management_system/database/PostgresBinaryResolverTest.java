package com.leave_management_system.leave_management_system.database;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;
import org.springframework.jdbc.core.JdbcTemplate;

import javax.sql.DataSource;
import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.sql.DatabaseMetaData;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.when;

/**
 * Unit tests for {@link PostgresBinaryResolver} verifying server-version matching and explicit bin dir precedence.
 */
class PostgresBinaryResolverTest {

    @Test
    void resolveBinary_prefersExplicitPropertyOverEnvAndPath(@TempDir Path tempDir) throws Exception {
        Path propDir = tempDir.resolve("prop-bin");
        Path envDir = tempDir.resolve("env-bin");
        Path pathDir = tempDir.resolve("path-bin");
        Files.createDirectories(propDir);
        Files.createDirectories(envDir);
        Files.createDirectories(pathDir);

        Path propDump = createExecutable(propDir, "pg_dump");
        createExecutable(envDir, "pg_dump");
        createExecutable(pathDir, "pg_dump");

        String resolved = PostgresBinaryResolver.resolveBinary(
                "pg_dump",
                15,
                propDir.toString(),
                envDir.toString(),
                pathDir.toString(),
                List.of()
        );

        assertEquals(propDump.toAbsolutePath().toString(), resolved);
    }

    @Test
    void resolveBinary_prefersEnvVarOverPathAndGenericFallbacks(@TempDir Path tempDir) throws Exception {
        Path envDir = tempDir.resolve("pg15-bin");
        Path pathDir = tempDir.resolve("pg17-path");
        Files.createDirectories(envDir);
        Files.createDirectories(pathDir);

        Path envDump = createExecutable(envDir, "pg_dump");
        createExecutable(pathDir, "pg_dump");

        String resolved = PostgresBinaryResolver.resolveBinary(
                "pg_dump",
                15,
                null,
                envDir.toString(),
                pathDir + File.pathSeparator + "/usr/bin",
                List.of()
        );

        assertEquals(envDump.toAbsolutePath().toString(), resolved);
    }

    @Test
    void resolveBinary_prefersServerMatchedSearchDirBeforePath(@TempDir Path tempDir) throws Exception {
        Path versionedDir = tempDir.resolve("server-matched-15");
        Path pathDir = tempDir.resolve("path-17");
        Files.createDirectories(versionedDir);
        Files.createDirectories(pathDir);

        Path matchedPsql = createExecutable(versionedDir, "psql");
        createExecutable(pathDir, "psql");

        String resolved = PostgresBinaryResolver.resolveBinary(
                "psql",
                15,
                null,
                null,
                pathDir.toString(),
                List.of(versionedDir)
        );

        assertEquals(matchedPsql.toAbsolutePath().toString(), resolved);
    }

    @Test
    void detectServerMajorVersion_extractsDatabaseMajorVersionFromMetadata() throws Exception {
        DataSource dataSource = mock(DataSource.class);
        Connection connection = mock(Connection.class);
        DatabaseMetaData metaData = mock(DatabaseMetaData.class);
        when(dataSource.getConnection()).thenReturn(connection);
        when(connection.getMetaData()).thenReturn(metaData);
        when(metaData.getDatabaseMajorVersion()).thenReturn(15);

        JdbcTemplate jdbcTemplate = new JdbcTemplate(dataSource);
        assertEquals(15, PostgresBinaryResolver.detectServerMajorVersion(jdbcTemplate));
        assertNull(PostgresBinaryResolver.detectServerMajorVersion(null));
    }

    private Path createExecutable(Path dir, String name) throws Exception {
        Path file = dir.resolve(name);
        Files.writeString(file, "#!/bin/sh\nexit 0\n");
        file.toFile().setExecutable(true);
        return file;
    }
}
