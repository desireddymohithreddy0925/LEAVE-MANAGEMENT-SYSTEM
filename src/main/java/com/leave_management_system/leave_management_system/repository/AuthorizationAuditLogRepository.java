package com.leave_management_system.leave_management_system.repository;

import com.leave_management_system.leave_management_system.entity.AuthorizationAuditLog;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

@Repository
public interface AuthorizationAuditLogRepository extends JpaRepository<AuthorizationAuditLog, Long>, JpaSpecificationExecutor<AuthorizationAuditLog> {

    @Override
    @EntityGraph(attributePaths = {"user"})
    Page<AuthorizationAuditLog> findAll(Specification<AuthorizationAuditLog> spec, Pageable pageable);

    @EntityGraph(attributePaths = {"user"})
    Page<AuthorizationAuditLog> findByUserIdOrderByTimestampDesc(Long userId, Pageable pageable);

    @EntityGraph(attributePaths = {"user"})
    Page<AuthorizationAuditLog> findByEmailOrderByTimestampDesc(String email, Pageable pageable);

    long countByDecision(String decision);

    long countByEmailAndDecision(String email, String decision);
}
