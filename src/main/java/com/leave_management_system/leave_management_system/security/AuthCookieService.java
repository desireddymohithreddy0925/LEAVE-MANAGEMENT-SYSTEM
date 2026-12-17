package com.leave_management_system.leave_management_system.security;

import jakarta.servlet.http.Cookie;
import jakarta.servlet.http.HttpServletRequest;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.ResponseCookie;
import org.springframework.lang.Nullable;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.stereotype.Component;
import org.springframework.util.StringUtils;

@Component
public class AuthCookieService {

    public static final String REFRESH_COOKIE_NAME = "lms_refresh_token";
    public static final String AUTH_TRANSPORT_HEADER = "X-Auth-Transport";
    public static final String COOKIE_TRANSPORT_VALUE = "cookie";
    public static final String COOKIE_PATH = "/api/auth";

    private final ClientIpResolver clientIpResolver;

    @Value("${app.auth.cookie.same-site:Strict}")
    private String sameSite = "Strict";

    @Value("${app.auth.cookie.secure-mode:auto}")
    private String secureMode = "auto";

    @Value("${app.jwt.refreshExpirationMs:604800000}")
    private long refreshExpirationMs = 604800000L;

    @Autowired
    public AuthCookieService(@Nullable ClientIpResolver clientIpResolver) {
        this.clientIpResolver = clientIpResolver;
    }

    public boolean isCookieTransportRequested(HttpServletRequest request) {
        if (request == null) {
            return false;
        }
        String transport = request.getHeader(AUTH_TRANSPORT_HEADER);
        return COOKIE_TRANSPORT_VALUE.equalsIgnoreCase(transport != null ? transport.trim() : null);
    }

    public String extractRefreshTokenCookie(HttpServletRequest request) {
        if (request == null || request.getCookies() == null) {
            return null;
        }
        for (Cookie cookie : request.getCookies()) {
            if (REFRESH_COOKIE_NAME.equals(cookie.getName()) && StringUtils.hasText(cookie.getValue())) {
                return cookie.getValue().trim();
            }
        }
        return null;
    }

    /**
     * Defense-in-depth CSRF check when refresh/logout endpoints authenticate purely via cookies
     * without an explicit JSON refresh token: browsers must present a custom header
     * (cannot be attached by cross-site simple HTML form submissions).
     */
    public void validateCsrfForCookieTransport(HttpServletRequest request) {
        if (request == null) {
            throw new AccessDeniedException("Missing request context for cookie authentication");
        }
        if (isCookieTransportRequested(request)) {
            return;
        }
        String requestedWith = request.getHeader("X-Requested-With");
        if (StringUtils.hasText(requestedWith)) {
            return;
        }
        throw new AccessDeniedException("Missing custom CSRF header (X-Auth-Transport or X-Requested-With) for cookie authentication");
    }

    public String createRefreshCookieHeader(String rawRefreshToken, HttpServletRequest request) {
        long maxAgeSeconds = Math.max(60L, refreshExpirationMs / 1000L);
        return buildCookie(rawRefreshToken, maxAgeSeconds, request);
    }

    public String clearRefreshCookieHeader(HttpServletRequest request) {
        return buildCookie("", 0L, request);
    }

    public boolean resolveSecureFlag(HttpServletRequest request) {
        String mode = secureMode != null ? secureMode.trim().toLowerCase() : "auto";
        if ("always".equals(mode) || "true".equals(mode)) {
            return true;
        }
        if ("never".equals(mode) || "false".equals(mode)) {
            return false;
        }
        if (request == null) {
            return false;
        }
        if (request.isSecure()) {
            return true;
        }
        String forwardedProto = request.getHeader("X-Forwarded-Proto");
        if ("https".equalsIgnoreCase(forwardedProto != null ? forwardedProto.trim() : null)) {
            return clientIpResolver != null && clientIpResolver.isTrustedProxy(request.getRemoteAddr());
        }
        return false;
    }

    private String buildCookie(String value, long maxAgeSeconds, HttpServletRequest request) {
        return ResponseCookie.from(REFRESH_COOKIE_NAME, value != null ? value : "")
                .httpOnly(true)
                .secure(resolveSecureFlag(request))
                .sameSite(StringUtils.hasText(sameSite) ? sameSite.trim() : "Strict")
                .path(COOKIE_PATH)
                .maxAge(maxAgeSeconds)
                .build()
                .toString();
    }
}
