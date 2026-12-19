package com.leave_management_system.leave_management_system.database;

import org.springframework.jdbc.core.JdbcTemplate;

import javax.sql.DataSource;
import java.io.File;
import java.net.URI;
import java.nio.file.Files;
import java.nio.file.Path;
import java.sql.Connection;
import java.util.ArrayList;
import java.util.List;

/**
 * Resolves PostgreSQL CLI binaries ({@code pg_dump}, {@code psql}, {@code pg_restore}, {@code initdb}, {@code pg_ctl})
 * matching the connected server major version and extracts CLI connection parameters from PostgreSQL JDBC URLs.
 */
public final class PostgresCliSupport {

    public record PostgresConnectionInfo(String host, int port, String databaseName, String username) {
    }

    private PostgresCliSupport() {
    }

    public static String resolveBinary(String binaryName, JdbcTemplate jdbcTemplate) {
        Integer serverMajor = detectServerMajorVersion(jdbcTemplate);
        return resolveBinary(binaryName, serverMajor);
    }

    public static String resolveBinary(String binaryName, DataSource dataSource) {
        Integer serverMajor = detectServerMajorVersion(dataSource);
        return resolveBinary(binaryName, serverMajor);
    }

    public static String resolveBinary(String binaryName, Integer serverMajor) {
        return resolveBinary(
                binaryName,
                serverMajor,
                System.getProperty("pg.bin.dir"),
                System.getenv("PG_BIN_DIR"),
                System.getenv("PATH"),
                List.of()
        );
    }

    public static String resolveBinary(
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
        candidates.add(Path.of("/opt/homebrew/opt/postgresql@16/bin", binaryName));
        candidates.add(Path.of("/opt/homebrew/opt/postgresql@15/bin", binaryName));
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

    public static Integer detectServerMajorVersion(JdbcTemplate jdbcTemplate) {
        return jdbcTemplate == null ? null : detectServerMajorVersion(jdbcTemplate.getDataSource());
    }

    public static Integer detectServerMajorVersion(DataSource dataSource) {
        if (dataSource == null) {
            return null;
        }
        try (Connection conn = dataSource.getConnection()) {
            int major = conn.getMetaData().getDatabaseMajorVersion();
            return major > 0 ? major : null;
        } catch (Exception ignored) {
            return null;
        }
    }

    public static PostgresConnectionInfo parseJdbcUrl(String jdbcUrl, String fallbackUser) {
        if (jdbcUrl == null || !jdbcUrl.startsWith("jdbc:postgresql://")) {
            throw new IllegalArgumentException("Expected a jdbc:postgresql:// URL for native PostgreSQL backup/restore");
        }
        String withoutJdbcPrefix = jdbcUrl.substring("jdbc:".length());
        URI uri = URI.create(withoutJdbcPrefix);
        String host = (uri.getHost() != null && !uri.getHost().isBlank()) ? uri.getHost() : "localhost";
        int port = uri.getPort() > 0 ? uri.getPort() : 5432;
        String rawPath = uri.getPath();
        String dbName = (rawPath != null && rawPath.startsWith("/")) ? rawPath.substring(1) : rawPath;
        if (dbName == null || dbName.isBlank()) {
            throw new IllegalArgumentException("Database name could not be determined from JDBC URL: " + jdbcUrl);
        }
        String effectiveUser = (fallbackUser != null && !fallbackUser.isBlank()) ? fallbackUser : "postgres";
        return new PostgresConnectionInfo(host, port, dbName, effectiveUser);
    }
}
