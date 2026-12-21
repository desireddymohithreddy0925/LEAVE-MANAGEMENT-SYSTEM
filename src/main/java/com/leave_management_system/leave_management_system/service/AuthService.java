package com.leave_management_system.leave_management_system.service;

import com.leave_management_system.leave_management_system.dto.*;
import com.leave_management_system.leave_management_system.entity.Employee;
import com.leave_management_system.leave_management_system.entity.RefreshToken;
import com.leave_management_system.leave_management_system.entity.Role;
import com.leave_management_system.leave_management_system.entity.User;
import com.leave_management_system.leave_management_system.exception.DuplicateResourceException;
import com.leave_management_system.leave_management_system.exception.ResourceNotFoundException;
import com.leave_management_system.leave_management_system.repository.EmployeeRepository;
import com.leave_management_system.leave_management_system.repository.RoleRepository;
import com.leave_management_system.leave_management_system.repository.UserRepository;
import com.leave_management_system.leave_management_system.security.CustomUserDetailsService;
import com.leave_management_system.leave_management_system.security.JwtUtils;
import com.leave_management_system.leave_management_system.security.SecurityEventType;
import com.leave_management_system.leave_management_system.exception.TokenRefreshException;
import org.springframework.security.authentication.AuthenticationManager;
import org.springframework.security.authentication.UsernamePasswordAuthenticationToken;
import org.springframework.security.core.Authentication;
import org.springframework.security.core.context.SecurityContextHolder;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.util.Optional;
import java.util.UUID;

@Service
public class AuthService {

    private final AuthenticationManager authenticationManager;
    private final JwtUtils jwtUtils;
    private final RefreshTokenService refreshTokenService;
    private final UserRepository userRepository;
    private final EmployeeRepository employeeRepository;
    private final RoleRepository roleRepository;
    private final PasswordEncoder passwordEncoder;
    private final com.leave_management_system.leave_management_system.service.AuditService auditService;

    public AuthService(AuthenticationManager authenticationManager, JwtUtils jwtUtils,
                       RefreshTokenService refreshTokenService, UserRepository userRepository,
                       EmployeeRepository employeeRepository, RoleRepository roleRepository,
                       PasswordEncoder passwordEncoder, com.leave_management_system.leave_management_system.service.AuditService auditService) {
        this.authenticationManager = authenticationManager;
        this.jwtUtils = jwtUtils;
        this.refreshTokenService = refreshTokenService;
        this.userRepository = userRepository;
        this.employeeRepository = employeeRepository;
        this.roleRepository = roleRepository;
        this.passwordEncoder = passwordEncoder;
        this.auditService = auditService;
    }

    public AuthResponseDTO login(AuthRequestDTO loginRequest) {
        Authentication authentication = authenticationManager.authenticate(
                new UsernamePasswordAuthenticationToken(loginRequest.getEmail(), loginRequest.getPassword()));

        SecurityContextHolder.getContext().setAuthentication(authentication);
        String jwt = jwtUtils.generateJwtToken(authentication);
        
        User user = userRepository.findByEmail(loginRequest.getEmail()).orElseThrow();
        String rawRefreshToken = UUID.randomUUID().toString();
        refreshTokenService.createRefreshToken(user.getId(), rawRefreshToken);

        return new AuthResponseDTO(jwt, rawRefreshToken, UserResponseDTO.fromEntity(user));
    }

    @Transactional
    public AuthResponseDTO register(RegisterRequestDTO registerRequest) {
        if (userRepository.existsByEmail(registerRequest.getEmail())) {
            throw new DuplicateResourceException("Email already exists");
        }

        User user = new User();
        user.setEmail(registerRequest.getEmail());
        user.setPassword(passwordEncoder.encode(registerRequest.getPassword()));
        user.setActive(true);

        Role userRole = roleRepository.findByName("EMPLOYEE")
                .orElseGet(() -> roleRepository.save(new Role("EMPLOYEE")));
        user.getRoles().add(userRole);
        user = userRepository.save(user);

        Employee employee = new Employee();
        employee.setFirstName(registerRequest.getFirstName());
        employee.setLastName(registerRequest.getLastName());
        employee.setPhone(registerRequest.getPhone());
        employee.setEmployeeCode(registerRequest.getEmployeeCode());
        employee.setStatus("ACTIVE");
        employee.setUser(user);
        employeeRepository.save(employee);

        // Auto login after register
        Authentication authentication = authenticationManager.authenticate(
                new UsernamePasswordAuthenticationToken(registerRequest.getEmail(), registerRequest.getPassword()));
        SecurityContextHolder.getContext().setAuthentication(authentication);
        
        String jwt = jwtUtils.generateJwtToken(authentication);
        String rawRefreshToken = UUID.randomUUID().toString();
        refreshTokenService.createRefreshToken(user.getId(), rawRefreshToken);

        auditService.logAction("EMPLOYEE_CREATED", "Employee", employee.getId(), null, "Registered through API");

        return new AuthResponseDTO(jwt, rawRefreshToken, UserResponseDTO.fromEntity(user));
    }

    @Transactional(noRollbackFor = TokenRefreshException.class)
    public AuthResponseDTO refreshToken(TokenRefreshRequestDTO request) {
        String requestRefreshToken = request.getRefreshToken();

        RefreshToken refreshToken = refreshTokenService.findByToken(requestRefreshToken)
                .orElseThrow(() -> new TokenRefreshException("Refresh token is not in database!"));

        User user = refreshToken.getUser();
        CustomUserDetailsService.AccountStatus status =
                CustomUserDetailsService.evaluateAndUpdateLockState(user, userRepository);

        if (!status.enabled()) {
            refreshTokenService.deleteByUserId(user.getId());
            auditService.logSecurityEvent(SecurityEventType.INACTIVE_USER_TOKEN, null, user.getEmail(),
                    "Refresh rejected for inactive user account");
            throw new TokenRefreshException("User account is inactive or disabled");
        }

        if (!status.accountNonLocked()) {
            refreshTokenService.deleteByUserId(user.getId());
            auditService.logSecurityEvent(SecurityEventType.ACCOUNT_LOCKED, null, user.getEmail(),
                    "Refresh rejected for locked user account");
            throw new TokenRefreshException("User account is locked");
        }

        refreshTokenService.consumeToken(refreshToken);

        String token = jwtUtils.generateTokenFromUsername(user.getEmail());
        String newRawRefreshToken = UUID.randomUUID().toString();
        refreshTokenService.createRefreshToken(user.getId(), newRawRefreshToken);

        auditService.logSecurityEvent(SecurityEventType.TOKEN_REFRESHED, null, user.getEmail(), "Token refreshed successfully");

        return new AuthResponseDTO(token, newRawRefreshToken, UserResponseDTO.fromEntity(user));
    }

    @Transactional
    public void logout(String refreshToken) {
        String tokenOwnerEmail = refreshTokenService.findByToken(refreshToken)
                .map(RefreshToken::getUser)
                .map(User::getEmail)
                .orElse(null);
        refreshTokenService.deleteByToken(refreshToken);
        auditService.logSecurityEvent(SecurityEventType.USER_LOGOUT, null, tokenOwnerEmail, "User logged out");
    }

    @PreAuthorize("isAuthenticated()")
    @Transactional
    public void changePassword(String email, PasswordChangeRequestDTO request) {
        User user = userRepository.findByEmail(email)
                .orElseThrow(() -> new ResourceNotFoundException("User not found with email: " + email));

        if (!passwordEncoder.matches(request.getCurrentPassword(), user.getPassword())) {
            throw new IllegalArgumentException("Current password is incorrect");
        }

        if (passwordEncoder.matches(request.getNewPassword(), user.getPassword())) {
            throw new IllegalArgumentException("New password cannot be the same as current password");
        }

        user.setPassword(passwordEncoder.encode(request.getNewPassword()));
        userRepository.save(user);

        // Revoke all existing refresh tokens for the user upon password change
        refreshTokenService.deleteByUserId(user.getId());

        auditService.logAction("PASSWORD_CHANGED", "User", user.getId(), null, "Password changed successfully");
        auditService.logSecurityEvent(SecurityEventType.PASSWORD_CHANGED, null, email, "Password changed successfully");
    }
}
