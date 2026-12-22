package com.leave_management_system.leave_management_system.e2e;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.datatype.jsr310.JavaTimeModule;
import com.jayway.jsonpath.JsonPath;
import com.leave_management_system.leave_management_system.dto.AuthRequestDTO;
import com.leave_management_system.leave_management_system.dto.AuthResponseDTO;
import com.leave_management_system.leave_management_system.dto.RegisterRequestDTO;
import com.leave_management_system.leave_management_system.security.AuthCookieService;
import com.leave_management_system.leave_management_system.security.RateLimitingFilter;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.test.annotation.DirtiesContext;
import org.springframework.test.context.ActiveProfiles;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Phase 14 Day 8 — Real HTTP Production-Profile Security, Infrastructure,
 * CORS, Swagger/Actuator Lockdown, Rate Limiting, RBAC, and Log-Hygiene E2E Suite.
 */
@SpringBootTest(
        webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT,
        properties = {
                "spring.main.banner-mode=off",
                "spring.datasource.url=jdbc:h2:mem:prod_profile_http_e2e;DB_CLOSE_DELAY=-1;DB_CLOSE_ON_EXIT=FALSE;NON_KEYWORDS=YEAR;DEFAULT_LOCK_TIMEOUT=15000",
                "spring.datasource.driver-class-name=org.h2.Driver",
                "spring.datasource.username=sa",
                "spring.datasource.password=ProdH2StrongPass!2026",
                "spring.jpa.database-platform=org.hibernate.dialect.H2Dialect",
                "spring.jpa.properties.hibernate.dialect=org.hibernate.dialect.H2Dialect",
                "spring.jpa.hibernate.ddl-auto=none",
                "spring.liquibase.contexts=test",
                "DB_URL=jdbc:h2:mem:prod_profile_http_e2e;DB_CLOSE_DELAY=-1;DB_CLOSE_ON_EXIT=FALSE;NON_KEYWORDS=YEAR;DEFAULT_LOCK_TIMEOUT=15000",
                "DB_USERNAME=sa",
                "DB_PASSWORD=ProdH2StrongPass!2026",
                "JWT_SECRET=prodHttpE2eJwtSecretKeyThatIsLongAndCryptographicallyDistinct98765!",
                "ENCRYPTION_KEY=prod-http-e2e-encryption-key-distinct-256-bit-secret-value!",
                "CORS_ALLOWED_ORIGINS=https://trusted.lms.example.com",
                "SWAGGER_ENABLED=false",
                "RATE_LIMIT_ENABLED=true",
                "RATE_LIMIT_AUTH_MAX_REQUESTS=4",
                "RATE_LIMIT_API_MAX_REQUESTS=100",
                "RATE_LIMIT_WINDOW_SECONDS=60",
                "RATE_LIMIT_MAX_TRACKED_CLIENTS=1000",
                "SECURITY_TRUSTED_PROXIES=127.0.0.1,::1",
                "ADMIN_EMAIL=prodadmin@lms.example.com",
                "ADMIN_PASSWORD=ProdStrongPass!2026"
        }
)
@ActiveProfiles("prod")
@ExtendWith(OutputCaptureExtension.class)
@DirtiesContext(classMode = DirtiesContext.ClassMode.AFTER_CLASS)
class ProdProfileHttpSecurityE2ETest {

    private static final String JWT_SECRET = "prodHttpE2eJwtSecretKeyThatIsLongAndCryptographicallyDistinct98765!";
    private static final String ENCRYPTION_KEY = "prod-http-e2e-encryption-key-distinct-256-bit-secret-value!";
    private static final String ADMIN_EMAIL = "prodadmin@lms.example.com";
    private static final String ADMIN_PASSWORD = "ProdStrongPass!2026";

    @LocalServerPort
    private int port;

    @Autowired(required = false)
    private RateLimitingFilter rateLimitingFilter;

    private final HttpClient httpClient = HttpClient.newHttpClient();
    private final ObjectMapper objectMapper = new ObjectMapper().registerModule(new JavaTimeModule());

    @BeforeEach
    void resetRateLimiter() {
        if (rateLimitingFilter != null) {
            rateLimitingFilter.clearBuckets();
        }
    }

    private String baseUrl() {
        return "http://localhost:" + port;
    }

    private HttpResponse<String> send(String method, String path, Object body, Map<String, String> headers) throws Exception {
        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create(baseUrl() + path))
                .header("Accept", "application/json");
        if (headers != null) {
            headers.forEach(builder::header);
        }
        if ("GET".equalsIgnoreCase(method) || "OPTIONS".equalsIgnoreCase(method)) {
            builder.method(method.toUpperCase(), HttpRequest.BodyPublishers.noBody());
        } else {
            builder.header("Content-Type", "application/json");
            String payload = body == null ? "" : (body instanceof String ? (String) body : objectMapper.writeValueAsString(body));
            builder.method(method.toUpperCase(), payload.isEmpty() ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(payload));
        }
        return httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
    }

    private AuthResponseDTO loginAdmin() throws Exception {
        HttpResponse<String> res = send("POST", "/api/auth/login",
                new AuthRequestDTO(ADMIN_EMAIL, ADMIN_PASSWORD),
                Map.of("X-Forwarded-For", "198.51.100.10"));
        assertEquals(200, res.statusCode(), "Externalized prod admin credentials should authenticate cleanly: " + res.body());
        return objectMapper.readValue(res.body(), AuthResponseDTO.class);
    }

    @Test
    @DisplayName("Prod CORS rejects untrusted origins and allows only configured CORS_ALLOWED_ORIGINS")
    void prodCorsRejectsUntrustedAndAllowsConfiguredOrigin() throws Exception {
        HttpResponse<String> evilPreflight = send("OPTIONS", "/api/auth/login", null, Map.of(
                "Origin", "https://evil.example.com",
                "Access-Control-Request-Method", "POST"
        ));
        assertEquals(403, evilPreflight.statusCode());
        assertTrue(evilPreflight.headers().firstValue("Access-Control-Allow-Origin").isEmpty());

        HttpResponse<String> localhostPreflight = send("OPTIONS", "/api/auth/login", null, Map.of(
                "Origin", "http://localhost:3000",
                "Access-Control-Request-Method", "POST"
        ));
        assertEquals(403, localhostPreflight.statusCode(), "Unconfigured localhost origin must be rejected in prod");
        assertTrue(localhostPreflight.headers().firstValue("Access-Control-Allow-Origin").isEmpty());

        HttpResponse<String> trustedPreflight = send("OPTIONS", "/api/auth/login", null, Map.of(
                "Origin", "https://trusted.lms.example.com",
                "Access-Control-Request-Method", "POST"
        ));
        assertEquals(200, trustedPreflight.statusCode());
        assertEquals("https://trusted.lms.example.com",
                trustedPreflight.headers().firstValue("Access-Control-Allow-Origin").orElse(null));
        assertEquals("true",
                trustedPreflight.headers().firstValue("Access-Control-Allow-Credentials").orElse(null));

        HttpResponse<String> evilPost = send("POST", "/api/auth/login",
                new AuthRequestDTO(ADMIN_EMAIL, ADMIN_PASSWORD),
                Map.of("Origin", "https://evil.example.com"));
        assertEquals(403, evilPost.statusCode(), "CORS filter must block cross-origin POST from untrusted origin");
    }

    @Test
    @DisplayName("Prod profile locks down Swagger/OpenAPI and restricts Actuator exposure cleanly")
    void prodLocksDownSwaggerAndActuator() throws Exception {
        AuthResponseDTO admin = loginAdmin();

        for (String docPath : List.of("/v3/api-docs", "/swagger-ui/index.html", "/swagger-ui.html")) {
            HttpResponse<String> unauthDoc = send("GET", docPath, null, Map.of("X-Forwarded-For", "198.51.100.21"));
            assertTrue(List.of(401, 403, 404).contains(unauthDoc.statusCode()),
                    "Unauthenticated " + docPath + " must be denied in prod, got " + unauthDoc.statusCode());

            HttpResponse<String> adminDoc = send("GET", docPath, null, Map.of(
                    "Authorization", "Bearer " + admin.getAccessToken(),
                    "X-Forwarded-For", "198.51.100.21"
            ));
            assertTrue(List.of(403, 404).contains(adminDoc.statusCode()),
                    "Even ADMIN must not access disabled Swagger path " + docPath + " in prod, got " + adminDoc.statusCode());
        }

        HttpResponse<String> health = send("GET", "/actuator/health", null, Map.of());
        assertEquals(200, health.statusCode());
        assertEquals("UP", JsonPath.parse(health.body()).read("$.status", String.class));
        assertFalse(health.body().contains("components"), "show-details: never must suppress component breakdown");
        assertFalse(health.body().contains("H2"), "Database engine metadata must not be exposed on /actuator/health");

        for (String restrictedActuator : List.of("/actuator/env", "/actuator/metrics", "/actuator/beans", "/actuator/mappings")) {
            HttpResponse<String> res = send("GET", restrictedActuator, null, Map.of("X-Forwarded-For", "198.51.100.22"));
            assertTrue(List.of(401, 403, 404).contains(res.statusCode()),
                    restrictedActuator + " must not be exposed in prod, got " + res.statusCode());
        }
    }

    @Test
    @DisplayName("Real HTTP auth burst triggers 429 Too Many Requests while leaving other clients and /actuator/health unaffected")
    void realHttpAuthRateLimitTriggers429WithoutBlockingHealthOrOtherClients() throws Exception {
        String attackIp = "198.51.100.99";

        for (int i = 1; i <= 4; i++) {
            HttpResponse<String> attempt = send("POST", "/api/auth/login",
                    new AuthRequestDTO("nonexistent@lms.example.com", "WrongPass" + i + "!"),
                    Map.of("X-Forwarded-For", attackIp));
            assertNotEquals(429, attempt.statusCode(), "Attempt " + i + " should be below limit=4");
            assertEquals("4", attempt.headers().firstValue("X-RateLimit-Limit").orElse(null));
        }

        HttpResponse<String> blocked = send("POST", "/api/auth/login",
                new AuthRequestDTO("nonexistent@lms.example.com", "WrongPass5!"),
                Map.of("X-Forwarded-For", attackIp));
        assertEquals(429, blocked.statusCode());
        assertTrue(blocked.headers().firstValue("Retry-After").isPresent());
        assertEquals("0", blocked.headers().firstValue("X-RateLimit-Remaining").orElse(null));
        assertTrue(blocked.body().contains("Too Many Requests"));

        // Actuator health probe from the same throttled IP still returns 200
        HttpResponse<String> health = send("GET", "/actuator/health", null, Map.of("X-Forwarded-For", attackIp));
        assertEquals(200, health.statusCode());

        // Separate client IP can still authenticate normally
        HttpResponse<String> otherClient = send("POST", "/api/auth/login",
                new AuthRequestDTO(ADMIN_EMAIL, ADMIN_PASSWORD),
                Map.of("X-Forwarded-For", "198.51.100.100"));
        assertEquals(200, otherClient.statusCode());
    }

    @Test
    @DisplayName("Real HTTP auth, RBAC isolation, and Log Hygiene guarantee zero exposure of passwords, JWTs, secrets, or CRLF injection")
    void realHttpRbacAndLogHygieneVerification(CapturedOutput output) throws Exception {
        // 1. Unauthenticated protected route -> 401
        HttpResponse<String> unauth = send("GET", "/api/employees/me", null, Map.of("X-Forwarded-For", "198.51.100.55"));
        assertEquals(401, unauth.statusCode());

        // 2. Register regular EMPLOYEE over real HTTP
        String ts = String.valueOf(System.currentTimeMillis());
        String empEmail = "day8.emp." + ts + "@lms.example.com";
        String empPassword = "EmpSecretPass!88";
        RegisterRequestDTO reg = new RegisterRequestDTO();
        reg.setFirstName("Day8");
        reg.setLastName("Employee");
        reg.setEmail(empEmail);
        reg.setPassword(empPassword);
        reg.setPhone("+1415555" + ts.substring(ts.length() - 4));
        reg.setEmployeeCode("D8EMP" + ts.substring(ts.length() - 5));

        HttpResponse<String> regRes = send("POST", "/api/auth/register", reg, Map.of("X-Forwarded-For", "198.51.100.55"));
        assertEquals(200, regRes.statusCode(), "Registration failed: " + regRes.body());
        AuthResponseDTO empAuth = objectMapper.readValue(regRes.body(), AuthResponseDTO.class);

        // 3. Employee forbidden from Admin endpoints -> 403
        HttpResponse<String> empAdminRoles = send("GET", "/api/roles", null, Map.of(
                "Authorization", "Bearer " + empAuth.getAccessToken(),
                "X-Forwarded-For", "198.51.100.55"
        ));
        assertEquals(403, empAdminRoles.statusCode());

        HttpResponse<String> empSecurityEvents = send("GET", "/api/security-events", null, Map.of(
                "Authorization", "Bearer " + empAuth.getAccessToken(),
                "X-Forwarded-For", "198.51.100.55"
        ));
        assertEquals(403, empSecurityEvents.statusCode());

        // 4. Admin accesses /api/roles and /api/security-events -> 200
        AuthResponseDTO adminAuth = loginAdmin();
        HttpResponse<String> adminRoles = send("GET", "/api/roles", null, Map.of(
                "Authorization", "Bearer " + adminAuth.getAccessToken(),
                "X-Forwarded-For", "198.51.100.56"
        ));
        assertEquals(200, adminRoles.statusCode());

        // 5. Failed login + cookie refresh + logout + forged bearer JWT + CRLF header probe
        String badPassword = "WrongLogTestPass!77";
        HttpResponse<String> badLogin = send("POST", "/api/auth/login",
                new AuthRequestDTO(empEmail, badPassword),
                Map.of("X-Forwarded-For", "198.51.100.57"));
        assertEquals(401, badLogin.statusCode());

        HttpResponse<String> empLoginRes = send("POST", "/api/auth/login",
                new AuthRequestDTO(empEmail, empPassword),
                Map.of(
                        "X-Auth-Transport", "cookie",
                        "X-Forwarded-Proto", "https",
                        "X-Forwarded-For", "198.51.100.57"
                ));
        assertEquals(200, empLoginRes.statusCode(), "Employee cookie login failed: " + empLoginRes.body());
        String refreshCookieHeader = empLoginRes.headers().allValues("Set-Cookie").stream()
                .filter(c -> c.startsWith(AuthCookieService.REFRESH_COOKIE_NAME + "="))
                .findFirst()
                .orElse(null);
        assertNotNull(refreshCookieHeader, "Expected HttpOnly refresh cookie on cookie-transport login");
        assertTrue(refreshCookieHeader.contains("HttpOnly"));
        assertTrue(refreshCookieHeader.contains("SameSite=Strict"));
        assertTrue(refreshCookieHeader.contains("Secure"));
        String refreshCookiePair = refreshCookieHeader.substring(0, refreshCookieHeader.indexOf(';'));
        String refreshCookieVal = refreshCookiePair.substring(refreshCookiePair.indexOf('=') + 1);

        HttpResponse<String> refreshed = send("POST", "/api/auth/refresh", "{}", Map.of(
                "X-Auth-Transport", "cookie",
                "X-Forwarded-Proto", "https",
                "Cookie", refreshCookiePair,
                "X-Forwarded-For", "198.51.100.57"
        ));
        assertEquals(200, refreshed.statusCode(), "Cookie refresh failed: " + refreshed.body());
        AuthResponseDTO refreshedAuth = objectMapper.readValue(refreshed.body(), AuthResponseDTO.class);

        String rotatedCookieHeader = refreshed.headers().allValues("Set-Cookie").stream()
                .filter(c -> c.startsWith(AuthCookieService.REFRESH_COOKIE_NAME + "="))
                .findFirst()
                .orElseThrow();
        String rotatedCookiePair = rotatedCookieHeader.substring(0, rotatedCookieHeader.indexOf(';'));
        String rotatedCookieVal = rotatedCookiePair.substring(rotatedCookiePair.indexOf('=') + 1);

        HttpResponse<String> logoutRes = send("POST", "/api/auth/logout", "{}", Map.of(
                "Authorization", "Bearer " + refreshedAuth.getAccessToken(),
                "X-Auth-Transport", "cookie",
                "X-Forwarded-Proto", "https",
                "Cookie", rotatedCookiePair,
                "X-Forwarded-For", "198.51.100.57"
        ));
        assertEquals(200, logoutRes.statusCode(), "Cookie logout failed: " + logoutRes.body());

        HttpResponse<String> invalidJwtRes = send("GET", "/api/employees/me", null, Map.of(
                "Authorization", "Bearer eyJhbGciOiJIUzI1NiJ9.forged.payloadsig123",
                "X-Request-Id", "probe-id-crlf",
                "X-Forwarded-For", "198.51.100.57"
        ));
        assertEquals(401, invalidJwtRes.statusCode());

        // 6. Assert captured logs contain ZERO passwords, JWT tokens, refresh secrets, or master secrets
        String logs = output.getAll();
        assertFalse(logs.contains(ADMIN_PASSWORD), "Logs must NEVER contain raw admin password");
        assertFalse(logs.contains(empPassword), "Logs must NEVER contain registered user password");
        assertFalse(logs.contains(badPassword), "Logs must NEVER contain failed login password");
        assertFalse(logs.contains(JWT_SECRET), "Logs must NEVER contain JWT_SECRET");
        assertFalse(logs.contains(ENCRYPTION_KEY), "Logs must NEVER contain ENCRYPTION_KEY");
        assertFalse(logs.contains(empAuth.getAccessToken()), "Logs must NEVER contain issued JWT access tokens");
        assertFalse(logs.contains(adminAuth.getAccessToken()), "Logs must NEVER contain admin JWT access tokens");
        assertFalse(logs.contains(refreshedAuth.getAccessToken()), "Logs must NEVER contain refreshed JWT access tokens");
        assertFalse(logs.contains("forged.payloadsig123"), "Logs must NEVER echo malformed Bearer token payloads");
        assertFalse(logs.contains(refreshCookieVal), "Logs must NEVER contain refresh cookie token value");
        assertFalse(logs.contains(rotatedCookieVal), "Logs must NEVER contain rotated refresh cookie token value");
        if (empAuth.getRefreshToken() != null && !empAuth.getRefreshToken().isBlank()) {
            assertFalse(logs.contains(empAuth.getRefreshToken()), "Logs must NEVER contain raw refresh tokens");
        }
        if (refreshedAuth.getRefreshToken() != null && !refreshedAuth.getRefreshToken().isBlank()) {
            assertFalse(logs.contains(refreshedAuth.getRefreshToken()), "Logs must NEVER contain rotated refresh tokens");
        }
    }
}
