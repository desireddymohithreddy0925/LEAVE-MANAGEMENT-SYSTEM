package com.leave_management_system.leave_management_system.repository;

import com.leave_management_system.leave_management_system.entity.User;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository
public interface UserRepository extends JpaRepository<User, Long>, JpaSpecificationExecutor<User> {
    Optional<User> findByEmail(String email);
    boolean existsByEmail(String email);

    @Query("SELECT u.id FROM User u WHERE u.email = :email")
    Optional<Long> findIdByEmail(@Param("email") String email);

    @Query("SELECT u.id, u.email, u.password, u.active, u.accountNonLocked, u.lockExpiresAt, e.status, r.name, p.name " +
           "FROM User u " +
           "LEFT JOIN u.employee e " +
           "LEFT JOIN u.roles r " +
           "LEFT JOIN r.permissions p ON p.active = true " +
           "WHERE u.email = :email")
    List<Object[]> findAuthProjectionByEmail(@Param("email") String email);
}
