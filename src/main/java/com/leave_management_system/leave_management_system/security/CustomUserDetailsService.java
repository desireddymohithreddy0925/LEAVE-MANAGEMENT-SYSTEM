package com.leave_management_system.leave_management_system.security;

import com.leave_management_system.leave_management_system.entity.User;
import com.leave_management_system.leave_management_system.repository.UserRepository;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Service;

import java.util.List;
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
                && java.time.LocalDateTime.now().isAfter(user.getLockExpiresAt())) {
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
    public UserDetails loadUserByUsername(String username) throws UsernameNotFoundException {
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
