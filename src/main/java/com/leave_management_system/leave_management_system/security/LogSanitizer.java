package com.leave_management_system.leave_management_system.security;

import java.util.regex.Pattern;

/**
 * Sanitizes strings before writing to application logs.
 * Prevents CRLF log-forging injection and masks accidental bearer/JWT/secret substrings.
 */
public final class LogSanitizer {

    private static final Pattern BEARER_PATTERN = Pattern.compile("(?i)(bearer\\s+)[A-Za-z0-9\\-_.~+/]+=*");
    private static final Pattern BASIC_PATTERN = Pattern.compile("(?i)(basic\\s+)[A-Za-z0-9+/]+=*");
    private static final Pattern COMPACT_JWT_PATTERN = Pattern.compile("\\beyJ[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]{8,}\\.[A-Za-z0-9_-]+");
    private static final Pattern SENSITIVE_PARAM_PATTERN = Pattern.compile(
            "(?i)(password|currentPassword|newPassword|refreshToken|accessToken|jwt|token|secret|encryptionKey|clientSecret)\\s*[=:]\\s*[^\\s,;}\"']+"
    );

    private LogSanitizer() {
    }

    public static String sanitize(String input) {
        if (input == null) {
            return "";
        }
        String clean = input.replace('\r', '_').replace('\n', '_').replace('\t', '_');
        clean = BEARER_PATTERN.matcher(clean).replaceAll("$1[REDACTED]");
        clean = BASIC_PATTERN.matcher(clean).replaceAll("$1[REDACTED]");
        clean = COMPACT_JWT_PATTERN.matcher(clean).replaceAll("[REDACTED_JWT]");
        clean = SENSITIVE_PARAM_PATTERN.matcher(clean).replaceAll("$1=[REDACTED]");
        return clean;
    }
}
