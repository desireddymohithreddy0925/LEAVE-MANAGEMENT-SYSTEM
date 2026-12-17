package com.leave_management_system.leave_management_system.controller;

import com.leave_management_system.leave_management_system.dto.AuthRequestDTO;
import com.leave_management_system.leave_management_system.dto.AuthResponseDTO;
import com.leave_management_system.leave_management_system.dto.RegisterRequestDTO;
import com.leave_management_system.leave_management_system.dto.PasswordChangeRequestDTO;
import com.leave_management_system.leave_management_system.dto.TokenRefreshRequestDTO;
import com.leave_management_system.leave_management_system.dto.LoginHistoryResponseDTO;
import com.leave_management_system.leave_management_system.exception.TokenRefreshException;
import com.leave_management_system.leave_management_system.security.AuthCookieService;
import com.leave_management_system.leave_management_system.service.AuthService;
import com.leave_management_system.leave_management_system.service.LoginTrackingService;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.annotation.Lazy;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.data.web.PageableDefault;
import org.springframework.http.HttpHeaders;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.Authentication;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.tags.Tag;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import jakarta.validation.Valid;
import org.springframework.http.ResponseEntity;
import org.springframework.util.StringUtils;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/auth")
@Tag(name = "Authentication API", description = "Endpoints for user authentication and registration")
@org.springframework.validation.annotation.Validated
public class AuthController {

    private final AuthService authService;
    private final LoginTrackingService loginTrackingService;

    @Autowired(required = false)
    private AuthCookieService authCookieService;

    public AuthController(AuthService authService, @Lazy LoginTrackingService loginTrackingService) {
        this.authService = authService;
        this.loginTrackingService = loginTrackingService;
    }

    private AuthCookieService cookieService() {
        return authCookieService != null ? authCookieService : new AuthCookieService(null);
    }

    private ResponseEntity<AuthResponseDTO> buildAuthResponse(
            AuthResponseDTO authResponse,
            HttpServletRequest httpRequest,
            boolean forceCookieResponse) {
        AuthCookieService cookies = cookieService();
        if (forceCookieResponse || cookies.isCookieTransportRequested(httpRequest)) {
            String rawRefreshToken = authResponse.getRefreshToken();
            authResponse.setRefreshToken(null);
            return ResponseEntity.ok()
                    .header(HttpHeaders.SET_COOKIE, cookies.createRefreshCookieHeader(rawRefreshToken, httpRequest))
                    .body(authResponse);
        }
        return ResponseEntity.ok(authResponse);
    }

    @PostMapping("/login")
    @Operation(summary = "Authenticate user", description = "Logs in a user and returns a JWT (plus HttpOnly refresh cookie when X-Auth-Transport: cookie)")
    public ResponseEntity<AuthResponseDTO> authenticateUser(
            @Valid @RequestBody AuthRequestDTO loginRequest,
            HttpServletRequest httpRequest) {
        AuthResponseDTO authResponse = authService.login(loginRequest);
        return buildAuthResponse(authResponse, httpRequest, false);
    }

    @PostMapping("/register")
    @Operation(summary = "Register new user", description = "Registers a new employee and returns a JWT (plus HttpOnly refresh cookie when X-Auth-Transport: cookie)")
    public ResponseEntity<AuthResponseDTO> registerUser(
            @Valid @RequestBody RegisterRequestDTO registerRequest,
            HttpServletRequest httpRequest) {
        AuthResponseDTO authResponse = authService.register(registerRequest);
        return buildAuthResponse(authResponse, httpRequest, false);
    }

    @PostMapping("/refresh")
    @Operation(summary = "Refresh JWT token", description = "Gets a new JWT using a valid refresh token (JSON body or HttpOnly cookie)")
    public ResponseEntity<AuthResponseDTO> refreshToken(
            @RequestBody(required = false) TokenRefreshRequestDTO request,
            HttpServletRequest httpRequest,
            HttpServletResponse httpResponse) {
        AuthCookieService cookies = cookieService();
        String bodyToken = (request != null && StringUtils.hasText(request.getRefreshToken()))
                ? request.getRefreshToken().trim()
                : null;
        String cookieToken = cookies.extractRefreshTokenCookie(httpRequest);
        boolean usedCookie = false;

        String resolvedToken = bodyToken;
        if (resolvedToken == null && StringUtils.hasText(cookieToken)) {
            cookies.validateCsrfForCookieTransport(httpRequest);
            resolvedToken = cookieToken;
            usedCookie = true;
        }

        if (!StringUtils.hasText(resolvedToken)) {
            throw new IllegalArgumentException("Refresh token is required");
        }

        TokenRefreshRequestDTO resolvedRequest = new TokenRefreshRequestDTO();
        resolvedRequest.setRefreshToken(resolvedToken);

        try {
            AuthResponseDTO refreshed = authService.refreshToken(resolvedRequest);
            return buildAuthResponse(refreshed, httpRequest, usedCookie);
        } catch (TokenRefreshException ex) {
            if (usedCookie || cookies.isCookieTransportRequested(httpRequest)) {
                httpResponse.addHeader(HttpHeaders.SET_COOKIE, cookies.clearRefreshCookieHeader(httpRequest));
            }
            throw ex;
        }
    }

    @PostMapping("/logout")
    @Operation(summary = "Logout user", description = "Logs out a user by invalidating their refresh token and clearing any HttpOnly refresh cookie.")
    public ResponseEntity<String> logoutUser(
            @RequestBody(required = false) TokenRefreshRequestDTO request,
            HttpServletRequest httpRequest) {
        AuthCookieService cookies = cookieService();
        String bodyToken = (request != null && StringUtils.hasText(request.getRefreshToken()))
                ? request.getRefreshToken().trim()
                : null;
        String cookieToken = cookies.extractRefreshTokenCookie(httpRequest);
        boolean cookieRequested = cookies.isCookieTransportRequested(httpRequest);
        boolean usedCookie = false;

        String resolvedToken = bodyToken;
        if (resolvedToken == null && StringUtils.hasText(cookieToken)) {
            cookies.validateCsrfForCookieTransport(httpRequest);
            resolvedToken = cookieToken;
            usedCookie = true;
        }

        if (!StringUtils.hasText(resolvedToken)) {
            if (cookieRequested) {
                return ResponseEntity.ok()
                        .header(HttpHeaders.SET_COOKIE, cookies.clearRefreshCookieHeader(httpRequest))
                        .body("User logged out successfully");
            }
            throw new IllegalArgumentException("Refresh token is required");
        }

        authService.logout(resolvedToken);
        if (usedCookie || cookieRequested || StringUtils.hasText(cookieToken)) {
            return ResponseEntity.ok()
                    .header(HttpHeaders.SET_COOKIE, cookies.clearRefreshCookieHeader(httpRequest))
                    .body("User logged out successfully");
        }
        return ResponseEntity.ok("User logged out successfully");
    }

    @PreAuthorize("isAuthenticated()")
    @PostMapping("/change-password")
    @Operation(summary = "Change password", description = "Allows an authenticated user to change their password")
    public ResponseEntity<String> changePassword(
            Authentication authentication,
            @Valid @RequestBody PasswordChangeRequestDTO request) {
        authService.changePassword(authentication.getName(), request);
        return ResponseEntity.ok("Password changed successfully");
    }

    @PreAuthorize("isAuthenticated()")
    @GetMapping("/login-history")
    @Operation(summary = "Get my login history", description = "Retrieve paginated login attempts for the currently authenticated user")
    public ResponseEntity<Page<LoginHistoryResponseDTO>> getMyLoginHistory(
            @PageableDefault(size = 20, sort = "loginTime", direction = Sort.Direction.DESC) Pageable pageable) {
        return ResponseEntity.ok(loginTrackingService.getLoginHistoryForCurrentUser(pageable));
    }
}
