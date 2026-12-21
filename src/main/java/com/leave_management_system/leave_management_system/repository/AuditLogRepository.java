package com.leave_management_system.leave_management_system.repository;

import com.leave_management_system.leave_management_system.entity.AuditLog;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.JpaSpecificationExecutor;
import org.springframework.stereotype.Repository;

import java.util.List;

@Repository
public interface AuditLogRepository extends JpaRepository<AuditLog, Long>, JpaSpecificationExecutor<AuditLog> {
    @Override
    @EntityGraph(attributePaths = {"user"})
    Page<AuditLog> findAll(Specification<AuditLog> spec, Pageable pageable);

    List<AuditLog> findByAction(String action);
}
