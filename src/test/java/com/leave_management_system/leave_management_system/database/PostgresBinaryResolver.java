package com.leave_management_system.leave_management_system.database;

import org.springframework.jdbc.core.JdbcTemplate;

import javax.sql.DataSource;
import java.io.File;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.util.ArrayList;
import java.util.List;

/**
 * Resolves PostgreSQL CLI binaries ({@code pg_dump}, {@code psql}) matching the connected
 * server major version so cross-version dumps (e.g., PG 17 client against PG 15 server) do not fail restore.
 */
final class PostgresBinaryResolver {

    private PostgresBinaryResolver() {
    }

    static String resolveBinary(String binaryName, JdbcTemplate jdbcTemplate) {
        Integer serverMajor = detectServerMajorVersion(jdbcTemplate);
        return resolveBinary(
                binaryName,
                serverMajor,
                System.getProperty("pg.bin.dir"),
                System.getenv("PG_BIN_DIR"),
                System.getenv("PATH"),
                List.of()
        );
    }

    static String resolveBinary(
            String binaryName,
            Integer serverMajor,
            String binDirProperty,
            String binDirEnv,
            String pathEnv,
            List<Path> extraSearchDirs) {
        List<Path> candidates = new ArrayList<>();

        addCandidate(candidates, binDirProperty, binaryName);
        addCandidate(candidates, binDirEnv, binaryName);
        if (serverMajor != null && serverMajor > 0) {
            for (Path dir : extraSearchDirs) {
                if (dir != null) {
                    candidates.add(dir.resolve(binaryName));
                }
            }
            candidates.add(Path.of("/usr/lib/postgresql", String.valueOf(serverMajor), "bin", binaryName));
            candidates.add(Path.of("/opt/homebrew/opt", "postgresql@" + serverMajor, "bin", binaryName));
            candidates.add(Path.of("/usr/local/opt", "postgresql@" + serverMajor, "bin", binaryName));
        } else {
            for (Path dir : extraSearchDirs) {
                if (dir != null) {
                    candidates.add(dir.resolve(binaryName));
                }
            }
        }
        if (pathEnv != null && !pathEnv.isBlank()) {
            for (String entry : pathEnv.split(File.pathSeparator)) {
                if (!entry.isBlank()) {
                    candidates.add(Path.of(entry.trim(), binaryName));
                }
            }
        }
        candidates.add(Path.of("/opt/homebrew/opt/postgresql@17/bin", binaryName));
        candidates.add(Path.of("/opt/homebrew/bin", binaryName));
        candidates.add(Path.of("/usr/local/bin", binaryName));
        candidates.add(Path.of("/usr/bin", binaryName));

        for (Path candidate : candidates) {
            if (Files.isRegularFile(candidate) && Files.isExecutable(candidate)) {
                return candidate.toAbsolutePath().toString();
            }
        }
        return binaryName;
    }

    private static void addCandidate(List<Path> candidates, String dir, String binaryName) {
        if (dir != null && !dir.isBlank()) {
            candidates.add(Path.of(dir.trim(), binaryName));
        }
    }

    static Integer detectServerMajorVersion(JdbcTemplate jdbcTemplate) {
        if (jdbcTemplate == null) {
            return null;
        }
        DataSource dataSource = jdbcTemplate.getDataSource();
        if (dataSource == null) {
            return null;
        }
        try (Connection conn = dataSource.getConnection()) {
            return conn.getMetaData().getDatabaseMajorVersion();
        } catch (Exception ignored) {
            return null;
        }
    }
}
