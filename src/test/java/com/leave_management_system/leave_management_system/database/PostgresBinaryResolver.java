package com.leave_management_system.leave_management_system.database;

import org.springframework.jdbc.core.JdbcTemplate;

import java.nio.file.Path;
import java.util.List;

/**
 * Test-package facade delegating PostgreSQL CLI binary resolution to {@link PostgresCliSupport}.
 */
final class PostgresBinaryResolver {

    private PostgresBinaryResolver() {
    }

    static String resolveBinary(String binaryName, JdbcTemplate jdbcTemplate) {
        return PostgresCliSupport.resolveBinary(binaryName, jdbcTemplate);
    }

    static String resolveBinary(
            String binaryName,
            Integer serverMajor,
            String binDirProperty,
            String binDirEnv,
            String pathEnv,
            List<Path> extraSearchDirs) {
        return PostgresCliSupport.resolveBinary(
                binaryName, serverMajor, binDirProperty, binDirEnv, pathEnv, extraSearchDirs);
    }

    static Integer detectServerMajorVersion(JdbcTemplate jdbcTemplate) {
        return PostgresCliSupport.detectServerMajorVersion(jdbcTemplate);
    }
}
