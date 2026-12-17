package com.leave_management_system.leave_management_system.e2e;

import com.jayway.jsonpath.JsonPath;
import com.leave_management_system.leave_management_system.dto.AuthRequestDTO;
import com.leave_management_system.leave_management_system.dto.AuthResponseDTO;
import com.leave_management_system.leave_management_system.dto.TokenRefreshRequestDTO;
import com.leave_management_system.leave_management_system.entity.Permission;
import com.leave_management_system.leave_management_system.entity.RefreshToken;
import com.leave_management_system.leave_management_system.entity.Role;
import com.leave_management_system.leave_management_system.entity.User;
import com.leave_management_system.leave_management_system.repository.RefreshTokenRepository;
import com.leave_management_system.leave_management_system.security.AuthCookieService;
import com.leave_management_system.leave_management_system.service.RefreshTokenService;
import io.jsonwebtoken.Jwts;
import io.jsonwebtoken.SignatureAlgorithm;
import io.jsonwebtoken.io.Decoders;
import io.jsonwebtoken.security.Keys;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;

import java.net.URI;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.security.Key;
import java.time.LocalDateTime;
import java.util.*;
import java.util.concurrent.*;

import static org.junit.jupiter.api.Assertions.*;

/**
 * Phase 14 Day 3 — Real HTTP Authentication, Concurrent Refresh Race, Session Revocation,
 * Account Lock/Deactivation, and HttpOnly/SameSite/Secure Cookie Contract E2E Suite.
 */
public class AuthSecurityCookieAndConcurrencyE2ETest extends BaseE2ETest {

    @Autowired
    private RefreshTokenService refreshTokenService;

    @Autowired
    private RefreshTokenRepository refreshTokenRepository;

    @Value("${app.jwt.secret:testOnlySecretKeyForUnitAndIntegrationTestsThatIsAtLeast32BytesLong!}")
    private String jwtSecret;

    @BeforeEach
    void setupSecurityAdminPermissions() {
        Permission lockManage = getOrCreatePermission("USER_LOCK_MANAGE", "Lock and unlock user accounts");
        Permission empUpdate = getOrCreatePermission("EMPLOYEE_UPDATE", "Update employees");
        Role adminRole = roleRepository.findByName("ADMIN").orElseGet(() -> roleRepository.save(new Role("ADMIN")));
        adminRole.getPermissions().addAll(Set.of(lockManage, empUpdate));
        roleRepository.save(adminRole);
    }

    private HttpResponse<String> sendCustom(String method, String path, Object body, Map<String, String> headers) throws Exception {
        HttpRequest.Builder builder = HttpRequest.newBuilder()
                .uri(URI.create(getBaseUrl() + path))
                .header("Accept", "application/json");
        if (headers != null) {
            headers.forEach(builder::header);
        }
        if ("GET".equalsIgnoreCase(method)) {
            builder.GET();
        } else {
            builder.header("Content-Type", "application/json");
            String payload = body == null ? "" : (body instanceof String ? (String) body : objectMapper.writeValueAsString(body));
            builder.method(method.toUpperCase(), payload.isEmpty() ? HttpRequest.BodyPublishers.noBody() : HttpRequest.BodyPublishers.ofString(payload));
        }
        HttpResponse<String> response = httpClient.send(builder.build(), HttpResponse.BodyHandlers.ofString());
        assertRealHttpExchangeEvidence(response);
        return response;
    }

    private String extractRefreshCookieHeader(HttpResponse<?> response) {
        return response.headers().allValues("Set-Cookie").stream()
                .filter(c -> c.startsWith(AuthCookieService.REFRESH_COOKIE_NAME + "="))
                .findFirst()
                .orElse(null);
    }

    private String extractCookieValue(String setCookieHeader) {
        assertNotNull(setCookieHeader, "Expected Set-Cookie header for lms_refresh_token");
        int start = setCookieHeader.indexOf('=') + 1;
        int end = setCookieHeader.indexOf(';');
        return end > start ? setCookieHeader.substring(start, end) : setCookieHeader.substring(start);
    }

    private String createExpiredJwtForUser(String email) {
        byte[] keyBytes;
        try {
            keyBytes = Decoders.BASE64.decode(jwtSecret);
        } catch (Exception e) {
            keyBytes = jwtSecret.getBytes(StandardCharsets.UTF_8);
        }
        Key key = Keys.hmacShaKeyFor(keyBytes);
        return Jwts.builder()
                .setSubject(email)
                .setIssuedAt(new Date(System.currentTimeMillis() - 180_000))
                .setExpiration(new Date(System.currentTimeMillis() - 60_000))
                .signWith(key, SignatureAlgorithm.HS256)
                .compact();
    }

    @Test
    void concurrentRefreshRequestsAllowExactlyOneSuccessAndRejectReplaysOverRealHttp() throws Exception {
        String email = "concurrent.rtr." + System.nanoTime() + "@test.com";
        AuthResponseDTO auth = registerUserOverHttp(email, "StrongPass123!", "Concur", "User");
        String singleUseRefreshToken = auth.getRefreshToken();

        int parallelCount = 5;
        ExecutorService pool = Executors.newFixedThreadPool(parallelCount);
        CountDownLatch readyLatch = new CountDownLatch(parallelCount);
        CountDownLatch fireLatch = new CountDownLatch(1);
        List<Future<Integer>> futures = new ArrayList<>();

        for (int i = 0; i < parallelCount; i++) {
            futures.add(pool.submit(() -> {
                TokenRefreshRequestDTO dto = new TokenRefreshRequestDTO();
                dto.setRefreshToken(singleUseRefreshToken);
                readyLatch.countDown();
                fireLatch.await(5, TimeUnit.SECONDS);
                return post("/api/auth/refresh", dto, null).statusCode();
            }));
        }

        assertTrue(readyLatch.await(5, TimeUnit.SECONDS));
        fireLatch.countDown();

        List<Integer> statuses = new ArrayList<>();
        for (Future<Integer> future : futures) {
            statuses.add(future.get(15, TimeUnit.SECONDS));
        }
        pool.shutdownNow();

        long okCount = statuses.stream().filter(s -> s == 200).count();
        long unauthCount = statuses.stream().filter(s -> s == 401).count();
        assertEquals(1L, okCount, "Exactly 1 concurrent refresh call must succeed; statuses=" + statuses);
        assertEquals(parallelCount - 1L, unauthCount, "Remaining concurrent refresh calls must return 401 (never 500 or 200); statuses=" + statuses);
    }

    @Test
    void cookieTransportLifecycleValidatesHttpOnlySameSiteSecureCsrfRotationAndLogoutCleanup() throws Exception {
        String email = "cookie.e2e." + System.nanoTime() + "@test.com";
        String password = "CookiePass123!";
        registerUserOverHttp(email, password, "Cookie", "User");

        // 1. Login requesting cookie transport with trusted X-Forwarded-Proto=https
        AuthRequestDTO loginDto = new AuthRequestDTO(email, password);
        HttpResponse<String> loginRes = sendCustom("POST", "/api/auth/login", loginDto, Map.of(
                "X-Auth-Transport", "cookie",
                "X-Forwarded-Proto", "https"
        ));
        assertEquals(200, loginRes.statusCode());

        // JSON response must omit refreshToken when HttpOnly cookie transport is used
        String jsonAccess = JsonPath.parse(loginRes.body()).read("$.accessToken", String.class);
        Object jsonRefresh = JsonPath.parse(loginRes.body()).read("$.refreshToken");
        assertNotNull(jsonAccess);
        assertNull(jsonRefresh, "refreshToken must be null in JSON body under cookie transport");

        String loginSetCookie = extractRefreshCookieHeader(loginRes);
        assertNotNull(loginSetCookie);
        assertTrue(loginSetCookie.contains("HttpOnly"), "Cookie must enforce HttpOnly: " + loginSetCookie);
        assertTrue(loginSetCookie.contains("SameSite=Strict"), "Cookie must enforce SameSite=Strict: " + loginSetCookie);
        assertTrue(loginSetCookie.contains("Path=/api/auth"), "Cookie path must scope to /api/auth: " + loginSetCookie);
        assertTrue(loginSetCookie.contains("Secure"), "Trusted X-Forwarded-Proto=https must set Secure: " + loginSetCookie);
        String cookieTokenV1 = extractCookieValue(loginSetCookie);
        assertTrue(refreshTokenService.findByToken(cookieTokenV1).isPresent());

        // 2. Cookie-only refresh WITHOUT CSRF custom header must be rejected (403 Forbidden)
        HttpResponse<String> csrfBlockedRes = sendCustom("POST", "/api/auth/refresh", "{}", Map.of(
                "Cookie", AuthCookieService.REFRESH_COOKIE_NAME + "=" + cookieTokenV1
        ));
        assertEquals(403, csrfBlockedRes.statusCode());

        // 3. Valid cookie refresh rotates Set-Cookie & omits refreshToken from JSON
        HttpResponse<String> refreshRes = sendCustom("POST", "/api/auth/refresh", "{}", Map.of(
                "X-Auth-Transport", "cookie",
                "Cookie", AuthCookieService.REFRESH_COOKIE_NAME + "=" + cookieTokenV1
        ));
        assertEquals(200, refreshRes.statusCode());
        assertNull(JsonPath.parse(refreshRes.body()).read("$.refreshToken"));
        String rotatedSetCookie = extractRefreshCookieHeader(refreshRes);
        String cookieTokenV2 = extractCookieValue(rotatedSetCookie);
        assertNotEquals(cookieTokenV1, cookieTokenV2);

        // 4. Replaying V1 cookie must fail 401 and emit Max-Age=0 clearing cookie
        HttpResponse<String> replayRes = sendCustom("POST", "/api/auth/refresh", "{}", Map.of(
                "X-Auth-Transport", "cookie",
                "Cookie", AuthCookieService.REFRESH_COOKIE_NAME + "=" + cookieTokenV1
        ));
        assertEquals(401, replayRes.statusCode());
        String replayClearCookie = extractRefreshCookieHeader(replayRes);
        assertNotNull(replayClearCookie);
        assertTrue(replayClearCookie.contains("Max-Age=0"));

        // 5. Logout with EXPIRED JWT access token still revokes DB token & clears cookie (Max-Age=0)
        String expiredAccessJwt = createExpiredJwtForUser(email);
        HttpResponse<String> logoutRes = sendCustom("POST", "/api/auth/logout", "{}", Map.of(
                "Authorization", "Bearer " + expiredAccessJwt,
                "X-Auth-Transport", "cookie",
                "Cookie", AuthCookieService.REFRESH_COOKIE_NAME + "=" + cookieTokenV2
        ));
        assertEquals(200, logoutRes.statusCode());
        String logoutClearCookie = extractRefreshCookieHeader(logoutRes);
        assertNotNull(logoutClearCookie);
        assertTrue(logoutClearCookie.contains("Max-Age=0"));
        assertTrue(refreshTokenService.findByToken(cookieTokenV2).isEmpty());

        // 6. Refreshing with V2 after logout fails 401
        HttpResponse<String> postLogoutRefresh = sendCustom("POST", "/api/auth/refresh", "{}", Map.of(
                "X-Auth-Transport", "cookie",
                "Cookie", AuthCookieService.REFRESH_COOKIE_NAME + "=" + cookieTokenV2
        ));
        assertEquals(401, postLogoutRefresh.statusCode());
    }

    @Test
    void lockDeactivationAndBruteForceLockoutRevokeAccessAndRefreshTokensImmediatelyOverHttp() throws Exception {
        long ts = System.nanoTime();
        String adminEmail = "sec.admin." + ts + "@test.com";
        registerUserOverHttp(adminEmail, "AdminPass123!", "Sec", "Admin");
        elevateUserRole(adminEmail, "ADMIN");
        String adminToken = loginUserOverHttp(adminEmail, "AdminPass123!").getAccessToken();

        // Scenario A: Manual admin lock immediately blocks JWT AND revokes refresh tokens
        String lockTargetEmail = "lock.target." + ts + "@test.com";
        AuthResponseDTO lockAuth = registerUserOverHttp(lockTargetEmail, "Pass123!", "Lock", "Victim");
        User lockUser = userRepository.findByEmail(lockTargetEmail).orElseThrow();

        HttpResponse<String> lockResp = put("/api/users/" + lockUser.getId() + "/lock", null, adminToken);
        assertEquals(200, lockResp.statusCode());

        assertEquals(401, get("/api/employees/me", lockAuth.getAccessToken()).statusCode(),
                "Locked user's existing access JWT must be rejected immediately");

        TokenRefreshRequestDTO lockRefreshDto = new TokenRefreshRequestDTO();
        lockRefreshDto.setRefreshToken(lockAuth.getRefreshToken());
        assertEquals(401, post("/api/auth/refresh", lockRefreshDto, null).statusCode(),
                "Locked user's existing refresh token must be purged and rejected");
        assertTrue(refreshTokenService.findByToken(lockAuth.getRefreshToken()).isEmpty());

        // Scenario B: Employee deactivation revokes active access JWT and refresh tokens
        String inactiveEmail = "inactive.target." + ts + "@test.com";
        AuthResponseDTO inactiveAuth = registerUserOverHttp(inactiveEmail, "Pass123!", "Inactive", "Victim");
        var inactiveEmp = employeeRepository.findByUserEmail(inactiveEmail).orElseThrow();

        HttpResponse<String> deactResp = patch("/api/employees/" + inactiveEmp.getId() + "/status?status=INACTIVE", null, adminToken);
        assertEquals(200, deactResp.statusCode());

        assertEquals(401, get("/api/employees/me", inactiveAuth.getAccessToken()).statusCode());
        TokenRefreshRequestDTO inactiveRefreshDto = new TokenRefreshRequestDTO();
        inactiveRefreshDto.setRefreshToken(inactiveAuth.getRefreshToken());
        assertEquals(401, post("/api/auth/refresh", inactiveRefreshDto, null).statusCode());

        // Scenario C: Expired refresh token in DB is rejected cleanly and cleaned up
        String expiredRtEmail = "expired.rt." + ts + "@test.com";
        AuthResponseDTO expiredAuth = registerUserOverHttp(expiredRtEmail, "Pass123!", "Exp", "Token");
        RefreshToken rt = refreshTokenService.findByToken(expiredAuth.getRefreshToken()).orElseThrow();
        rt.setExpiresAt(LocalDateTime.now().minusMinutes(5));
        refreshTokenRepository.save(rt);

        TokenRefreshRequestDTO expiredDto = new TokenRefreshRequestDTO();
        expiredDto.setRefreshToken(expiredAuth.getRefreshToken());
        assertEquals(401, post("/api/auth/refresh", expiredDto, null).statusCode());
        assertTrue(refreshTokenService.findByToken(expiredAuth.getRefreshToken()).isEmpty(),
                "Expired refresh token row must be deleted even on 401 response");

        // Scenario D: Brute-force 5x failed login lockout revokes pre-existing active refresh tokens
        String bruteEmail = "bruteforce.revoke." + ts + "@test.com";
        AuthResponseDTO preLockAuth = registerUserOverHttp(bruteEmail, "RightPass123!", "Brute", "Victim");
        AuthRequestDTO badReq = new AuthRequestDTO(bruteEmail, "WrongPassword!999");
        for (int i = 0; i < 5; i++) {
            int status = post("/api/auth/login", badReq, null).statusCode();
            assertTrue(status == 401 || status == 423);
        }

        assertEquals(401, get("/api/employees/me", preLockAuth.getAccessToken()).statusCode(),
                "Brute-force locked user's existing JWT must be rejected immediately");
        TokenRefreshRequestDTO bruteRefreshDto = new TokenRefreshRequestDTO();
        bruteRefreshDto.setRefreshToken(preLockAuth.getRefreshToken());
        assertEquals(401, post("/api/auth/refresh", bruteRefreshDto, null).statusCode(),
                "Brute-force lockout must purge pre-existing refresh tokens");
        assertTrue(refreshTokenService.findByToken(preLockAuth.getRefreshToken()).isEmpty());
    }
}
