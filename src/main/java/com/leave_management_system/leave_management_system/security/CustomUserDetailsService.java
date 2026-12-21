package com.leave_management_system.leave_management_system.security;

import com.leave_management_system.leave_management_system.entity.User;
import com.leave_management_system.leave_management_system.repository.UserRepository;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.LocalDateTime;
import java.util.ArrayList;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.stream.Collectors;

@Service
public class CustomUserDetailsService implements UserDetailsService {

    private final UserRepository userRepository;

    public CustomUserDetailsService(UserRepository userRepository) {
        this.userRepository = userRepository;
    }

    public record AccountStatus(boolean enabled, boolean accountNonLocked) {}

    public static AccountStatus evaluateAndUpdateLockState(User user, UserRepository userRepository) {
        boolean isEnabled = user.isActive()
                && (user.getEmployee() == null || "ACTIVE".equalsIgnoreCase(user.getEmployee().getStatus()));

        boolean isAccountNonLocked = user.isAccountNonLocked();
        if (!isAccountNonLocked
                && user.getLockExpiresAt() != null
                && LocalDateTime.now().isAfter(user.getLockExpiresAt())) {
            user.setAccountNonLocked(true);
            user.setFailedLoginAttempts(0);
            user.setLockExpiresAt(null);
            if (userRepository != null) {
                userRepository.save(user);
            }
            isAccountNonLocked = true;
        }

        return new AccountStatus(isEnabled, isAccountNonLocked);
    }

    @Override
    @Transactional
    public UserDetails loadUserByUsername(String username) throws UsernameNotFoundException {
        List<Object[]> projectionRows = userRepository.findAuthProjectionByEmail(username);
        if (projectionRows != null && !projectionRows.isEmpty()) {
            Object[] first = projectionRows.get(0);
            String email = (String) first[1];
            String password = (String) first[2];
            boolean active = Boolean.TRUE.equals(first[3]);
            boolean accountNonLocked = Boolean.TRUE.equals(first[4]);
            LocalDateTime lockExpiresAt = (LocalDateTime) first[5];
            String employeeStatus = (String) first[6];

            boolean needsAutoUnlock = !accountNonLocked
                    && lockExpiresAt != null
                    && LocalDateTime.now().isAfter(lockExpiresAt);
            if (!needsAutoUnlock) {
                Set<String> authorityNames = new LinkedHashSet<>();
                for (Object[] row : projectionRows) {
                    if (row[7] != null) {
                        authorityNames.add("ROLE_" + row[7]);
                    }
                    if (row[8] != null) {
                        authorityNames.add((String) row[8]);
                    }
                }
                List<SimpleGrantedAuthority> authorities = authorityNames.stream()
                        .map(SimpleGrantedAuthority::new)
                        .collect(Collectors.toCollection(ArrayList::new));
                boolean isEnabled = active && (employeeStatus == null || "ACTIVE".equalsIgnoreCase(employeeStatus));
                return new org.springframework.security.core.userdetails.User(
                        email,
                        password,
                        isEnabled,
                        true,
                        true,
                        accountNonLocked,
                        authorities
                );
            }
        }

        User user = userRepository.findByEmail(username)
                .orElseThrow(() -> new UsernameNotFoundException("User not found with email: " + username));

        List<SimpleGrantedAuthority> authorities = user.getRoles().stream()
                .map(role -> new SimpleGrantedAuthority("ROLE_" + role.getName()))
                .collect(Collectors.toList());

        user.getRoles().forEach(role -> {
            role.getPermissions().stream()
                .filter(com.leave_management_system.leave_management_system.entity.Permission::isActive)
                .forEach(permission -> {
                    authorities.add(new SimpleGrantedAuthority(permission.getName()));
                });
        });

        AccountStatus status = evaluateAndUpdateLockState(user, userRepository);

        return new org.springframework.security.core.userdetails.User(
                user.getEmail(),
                user.getPassword(),
                status.enabled(),
                true, // accountNonExpired
                true, // credentialsNonExpired
                status.accountNonLocked(),
                authorities
        );
    }
}
