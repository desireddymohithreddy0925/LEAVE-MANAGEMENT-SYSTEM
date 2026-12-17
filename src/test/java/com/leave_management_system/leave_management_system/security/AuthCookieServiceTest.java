package com.leave_management_system.leave_management_system.security;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.security.access.AccessDeniedException;
import org.springframework.test.util.ReflectionTestUtils;

import static org.junit.jupiter.api.Assertions.*;

class AuthCookieServiceTest {

    @Test
    @DisplayName("Creates HttpOnly, SameSite=Strict, Path=/api/auth cookie and clears it cleanly")
    void createAndClearCookieAttributes() {
        ClientIpResolver ipResolver = new ClientIpResolver("127.0.0.1,::1");
        AuthCookieService service = new AuthCookieService(ipResolver);
        ReflectionTestUtils.setField(service, "sameSite", "Strict");
        ReflectionTestUtils.setField(service, "secureMode", "auto");
        ReflectionTestUtils.setField(service, "refreshExpirationMs", 604800000L);

        MockHttpServletRequest request = new MockHttpServletRequest("POST", "/api/auth/login");
        request.setRemoteAddr("127.0.0.1");

        String header = service.createRefreshCookieHeader("rt-secret-1", request);
        assertTrue(header.contains("lms_refresh_token=rt-secret-1"));
        assertTrue(header.contains("HttpOnly"));
        assertTrue(header.contains("SameSite=Strict"));
        assertTrue(header.contains("Path=/api/auth"));
        assertTrue(header.contains("Max-Age=604800"));
        assertFalse(header.contains("; Secure"));

        String cleared = service.clearRefreshCookieHeader(request);
        assertTrue(cleared.contains("lms_refresh_token="));
        assertTrue(cleared.contains("Max-Age=0"));
        assertTrue(cleared.contains("HttpOnly"));
    }

    @Test
    @DisplayName("Sets Secure cookie for trusted proxy X-Forwarded-Proto=https and ignores spoofed untrusted peer headers")
    void secureFlagHonorsTrustedProxyOnly() {
        ClientIpResolver ipResolver = new ClientIpResolver("127.0.0.1");
        AuthCookieService service = new AuthCookieService(ipResolver);

        MockHttpServletRequest trustedProxyReq = new MockHttpServletRequest("POST", "/api/auth/login");
        trustedProxyReq.setRemoteAddr("127.0.0.1");
        trustedProxyReq.addHeader("X-Forwarded-Proto", "https");
        assertTrue(service.resolveSecureFlag(trustedProxyReq));
        assertTrue(service.createRefreshCookieHeader("rt-1", trustedProxyReq).contains("; Secure"));

        MockHttpServletRequest spoofedReq = new MockHttpServletRequest("POST", "/api/auth/login");
        spoofedReq.setRemoteAddr("203.0.113.55");
        spoofedReq.addHeader("X-Forwarded-Proto", "https");
        assertFalse(service.resolveSecureFlag(spoofedReq));
    }

    @Test
    @DisplayName("Requires custom CSRF header when authenticating purely with refresh cookie")
    void csrfHeaderRequiredForCookieAuth() {
        AuthCookieService service = new AuthCookieService(null);

        MockHttpServletRequest missingHeaderReq = new MockHttpServletRequest("POST", "/api/auth/refresh");
        assertThrows(AccessDeniedException.class, () -> service.validateCsrfForCookieTransport(missingHeaderReq));

        MockHttpServletRequest validTransportReq = new MockHttpServletRequest("POST", "/api/auth/refresh");
        validTransportReq.addHeader("X-Auth-Transport", "cookie");
        assertDoesNotThrow(() -> service.validateCsrfForCookieTransport(validTransportReq));

        MockHttpServletRequest xhrReq = new MockHttpServletRequest("POST", "/api/auth/logout");
        xhrReq.addHeader("X-Requested-With", "XMLHttpRequest");
        assertDoesNotThrow(() -> service.validateCsrfForCookieTransport(xhrReq));
    }
}
