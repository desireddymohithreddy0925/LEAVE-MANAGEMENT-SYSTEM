package com.leave_management_system.leave_management_system.security;

import com.leave_management_system.leave_management_system.LeaveManagementSystemApplication;
import com.leave_management_system.leave_management_system.config.properties.AppProperties;
import jakarta.servlet.FilterChain;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.mock.web.MockFilterChain;
import org.springframework.mock.web.MockHttpServletRequest;
import org.springframework.mock.web.MockHttpServletResponse;

import java.util.List;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Phase 14 Day 8 — Unit and Startup-Validation Tests for Rate Limiting,
 * Log Sanitization, CORS Configuration Normalization, and Production Secret Separation.
 */
class ProductionSecurityAndInfrastructureAuditIntegrationTest {

    private RateLimitingFilter createFilter(int authMax, int apiMax, int windowSeconds, int maxTrackedClients) {
        ClientIpResolver resolver = new ClientIpResolver("127.0.0.1,::1");
        AppProperties props = new AppProperties();
        props.getSecurity().getRateLimit().setEnabled(true);
        props.getSecurity().getRateLimit().setAuthMaxRequests(authMax);
        props.getSecurity().getRateLimit().setApiMaxRequests(apiMax);
        props.getSecurity().getRateLimit().setWindowSeconds(windowSeconds);
        props.getSecurity().getRateLimit().setMaxTrackedClients(maxTrackedClients);
        return new RateLimitingFilter(resolver, props);
    }

    @Test
    @DisplayName("RateLimitingFilter enforces auth bucket limit, returns 429 JSON, Retry-After and X-RateLimit headers")
    void rateLimitingEnforcesAuthLimitAndReturnsHeaders() throws Exception {
        RateLimitingFilter filter = createFilter(2, 10, 60, 100);

        for (int i = 1; i <= 2; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/auth/login");
            req.setRemoteAddr("198.51.100.10");
            MockHttpServletResponse res = new MockHttpServletResponse();
            FilterChain chain = new MockFilterChain();
            filter.doFilter(req, res, chain);
            assertEquals(200, res.getStatus(), "Request " + i + " should pass within limit");
            assertEquals("2", res.getHeader("X-RateLimit-Limit"));
            assertEquals(String.valueOf(2 - i), res.getHeader("X-RateLimit-Remaining"));
        }

        MockHttpServletRequest blockedReq = new MockHttpServletRequest("POST", "/api/auth/login");
        blockedReq.setRemoteAddr("198.51.100.10");
        MockHttpServletResponse blockedRes = new MockHttpServletResponse();
        filter.doFilter(blockedReq, blockedRes, new MockFilterChain());

        assertEquals(429, blockedRes.getStatus());
        assertEquals("2", blockedRes.getHeader("X-RateLimit-Limit"));
        assertEquals("0", blockedRes.getHeader("X-RateLimit-Remaining"));
        assertNotNull(blockedRes.getHeader("Retry-After"));
        String body = blockedRes.getContentAsString();
        assertTrue(body.contains("Too Many Requests"), "Expected JSON error payload, got: " + body);
        assertFalse(body.contains("Exception"), "429 payload must not expose Java class names or stack traces");
    }

    @Test
    @DisplayName("RateLimitingFilter isolates AUTH vs API buckets and exempts actuator health and CORS preflight")
    void rateLimitingIsolatesBucketsAndExemptsHealthAndOptions() throws Exception {
        RateLimitingFilter filter = createFilter(1, 5, 60, 100);

        MockHttpServletRequest auth1 = new MockHttpServletRequest("POST", "/api/auth/login");
        auth1.setRemoteAddr("198.51.100.20");
        MockHttpServletResponse auth1Res = new MockHttpServletResponse();
        filter.doFilter(auth1, auth1Res, new MockFilterChain());
        assertEquals(200, auth1Res.getStatus());

        MockHttpServletRequest auth2 = new MockHttpServletRequest("POST", "/api/auth/login");
        auth2.setRemoteAddr("198.51.100.20");
        MockHttpServletResponse auth2Res = new MockHttpServletResponse();
        filter.doFilter(auth2, auth2Res, new MockFilterChain());
        assertEquals(429, auth2Res.getStatus());

        // Standard API bucket for the same IP must remain unaffected
        MockHttpServletRequest apiReq = new MockHttpServletRequest("GET", "/api/employees/me");
        apiReq.setRemoteAddr("198.51.100.20");
        MockHttpServletResponse apiRes = new MockHttpServletResponse();
        filter.doFilter(apiReq, apiRes, new MockFilterChain());
        assertEquals(200, apiRes.getStatus());

        // Actuator health probe and OPTIONS preflight must never be throttled
        MockHttpServletRequest healthReq = new MockHttpServletRequest("GET", "/actuator/health");
        healthReq.setRemoteAddr("198.51.100.20");
        MockHttpServletResponse healthRes = new MockHttpServletResponse();
        filter.doFilter(healthReq, healthRes, new MockFilterChain());
        assertEquals(200, healthRes.getStatus());
        assertNull(healthRes.getHeader("X-RateLimit-Limit"));

        MockHttpServletRequest optionsReq = new MockHttpServletRequest("OPTIONS", "/api/auth/login");
        optionsReq.setRemoteAddr("198.51.100.20");
        MockHttpServletResponse optionsRes = new MockHttpServletResponse();
        filter.doFilter(optionsReq, optionsRes, new MockFilterChain());
        assertEquals(200, optionsRes.getStatus());
        assertNull(optionsRes.getHeader("X-RateLimit-Limit"));
    }

    @Test
    @DisplayName("RateLimitingFilter prevents X-Forwarded-For spoofing from untrusted peers while isolating trusted-proxy clients")
    void rateLimitingPreventsSpoofingAndIsolatesTrustedProxyClients() throws Exception {
        RateLimitingFilter filter = createFilter(2, 10, 60, 100);

        // Untrusted client cannot evade limit by rotating X-Forwarded-For
        for (int i = 1; i <= 2; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/auth/login");
            req.setRemoteAddr("198.51.100.44");
            req.addHeader("X-Forwarded-For", "10.0.0." + i);
            MockHttpServletResponse res = new MockHttpServletResponse();
            filter.doFilter(req, res, new MockFilterChain());
            assertEquals(200, res.getStatus());
        }
        MockHttpServletRequest spoofAttempt3 = new MockHttpServletRequest("POST", "/api/auth/login");
        spoofAttempt3.setRemoteAddr("198.51.100.44");
        spoofAttempt3.addHeader("X-Forwarded-For", "10.0.0.99");
        MockHttpServletResponse spoofRes3 = new MockHttpServletResponse();
        filter.doFilter(spoofAttempt3, spoofRes3, new MockFilterChain());
        assertEquals(429, spoofRes3.getStatus(), "Spoofed XFF from untrusted remoteAddr must still hit rate limit");

        // Trusted proxy (127.0.0.1) DOES isolate real upstream client IPs cleanly
        for (int i = 1; i <= 2; i++) {
            MockHttpServletRequest reqA = new MockHttpServletRequest("POST", "/api/auth/login");
            reqA.setRemoteAddr("127.0.0.1");
            reqA.addHeader("X-Forwarded-For", "203.0.113.10");
            MockHttpServletResponse resA = new MockHttpServletResponse();
            filter.doFilter(reqA, resA, new MockFilterChain());
            assertEquals(200, resA.getStatus());
        }
        MockHttpServletRequest reqB = new MockHttpServletRequest("POST", "/api/auth/login");
        reqB.setRemoteAddr("127.0.0.1");
        reqB.addHeader("X-Forwarded-For", "203.0.113.11");
        MockHttpServletResponse resB = new MockHttpServletResponse();
        filter.doFilter(reqB, resB, new MockFilterChain());
        assertEquals(200, resB.getStatus(), "Distinct client behind trusted proxy must have its own bucket");
    }

    @Test
    @DisplayName("RateLimitingFilter bounds in-memory client buckets to maxTrackedClients")
    void rateLimitingBoundsTrackedClients() throws Exception {
        RateLimitingFilter filter = createFilter(5, 10, 60, 3);
        for (int i = 1; i <= 6; i++) {
            MockHttpServletRequest req = new MockHttpServletRequest("POST", "/api/auth/login");
            req.setRemoteAddr("203.0.113." + i);
            filter.doFilter(req, new MockHttpServletResponse(), new MockFilterChain());
        }
        assertTrue(filter.getTrackedBucketCount() <= 3,
                "Bucket cache exceeded bounded maxTrackedClients: " + filter.getTrackedBucketCount());
    }

    @Test
    @DisplayName("LogSanitizer strips control characters and redacts Bearer, Basic, JWT, and secret key-value substrings")
    void logSanitizerStripsControlCharsAndRedactsSecrets() {
        String raw = "login fail user\r\nFAKE_LOG_LINE\tBearer abc.def.ghi "
                + "Authorization: Basic dXNlcjpwYXNz "
                + "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiJ0ZXN0In0.signatureVal "
                + "password=MyRawPassword!9 token=uuid-refresh-secret-123 secret=MasterEncKey";
        String sanitized = LogSanitizer.sanitize(raw);

        assertFalse(sanitized.contains("\r"), "CR must be stripped");
        assertFalse(sanitized.contains("\n"), "LF must be stripped");
        assertFalse(sanitized.contains("\t"), "Tab must be stripped");
        assertFalse(sanitized.contains("abc.def.ghi"), "Bearer credential must be redacted");
        assertFalse(sanitized.contains("dXNlcjpwYXNz"), "Basic credential must be redacted");
        assertFalse(sanitized.contains("signatureVal"), "JWT payload/signature must be redacted");
        assertFalse(sanitized.contains("MyRawPassword!9"), "password= value must be redacted");
        assertFalse(sanitized.contains("uuid-refresh-secret-123"), "token= value must be redacted");
        assertFalse(sanitized.contains("MasterEncKey"), "secret= value must be redacted");
    }

    @Test
    @DisplayName("CorsProperties normalizes blank and whitespace entries safely")
    void corsPropertiesNormalizeEntries() {
        AppProperties props = new AppProperties();
        props.getSecurity().getCors().setAllowedOriginPatterns(List.of(" https://app.example.com ", "", "   "));
        List<String> normalized = props.getSecurity().getCors().getNormalizedAllowedOriginPatterns();
        assertEquals(List.of("https://app.example.com"), normalized);
    }

    @Test
    @DisplayName("Production startup validator aborts 'prod' profile boot when JWT_SECRET equals ENCRYPTION_KEY")
    void prodStartupAbortsWhenJwtSecretEqualsEncryptionKey() {
        String sharedSecret = "IdenticalProductionKeyUsedForBothJwtAndAesEncryptionMustBeRejected123!";
        Throwable thrown = assertThrows(Throwable.class, () -> {
            try (ConfigurableApplicationContext ignored = new SpringApplicationBuilder(LeaveManagementSystemApplication.class)
                    .run(
                            "--spring.profiles.active=prod",
                            "--server.port=0",
                            "--spring.main.banner-mode=off",
                            "--spring.datasource.url=jdbc:h2:mem:prod_key_eq_fail;DB_CLOSE_DELAY=0",
                            "--spring.datasource.driver-class-name=org.h2.Driver",
                            "--spring.datasource.username=sa",
                            "--spring.datasource.password=ValidStrongDbPass!2026",
                            "--spring.jpa.database-platform=org.hibernate.dialect.H2Dialect",
                            "--spring.jpa.properties.hibernate.dialect=org.hibernate.dialect.H2Dialect",
                            "--spring.jpa.hibernate.ddl-auto=none",
                            "--spring.liquibase.contexts=test",
                            "--DB_URL=jdbc:h2:mem:prod_key_eq_fail;DB_CLOSE_DELAY=0",
                            "--DB_USERNAME=sa",
                            "--DB_PASSWORD=ValidStrongDbPass!2026",
                            "--JWT_SECRET=" + sharedSecret,
                            "--ENCRYPTION_KEY=" + sharedSecret,
                            "--SECURITY_TRUSTED_PROXIES=127.0.0.1,::1"
                    )) {
                fail("Production profile must refuse startup when JWT_SECRET equals ENCRYPTION_KEY");
            }
        });
        Throwable root = thrown;
        while (root.getCause() != null && root.getCause() != root) {
            root = root.getCause();
        }
        String msg = root.getMessage() == null ? "" : root.getMessage();
        assertTrue(msg.contains("ENCRYPTION_KEY") || msg.contains("JWT_SECRET"),
                "Expected ProductionSecurityValidator key-separation failure, got: " + root);
    }
}
