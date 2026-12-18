package com.leave_management_system.leave_management_system.aspect;

import com.leave_management_system.leave_management_system.service.AuditService;
import org.aspectj.lang.JoinPoint;
import org.aspectj.lang.annotation.AfterReturning;
import org.aspectj.lang.annotation.Aspect;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.stereotype.Component;

import java.lang.reflect.Method;

/**
 * Persists audit entries after the target service method succeeds. Ordered strictly
 * outer to {@code @Transactional} ({@link Ordered#LOWEST_PRECEDENCE}) so commit-time
 * lock or constraint failures roll back before {@code @AfterReturning} fires.
 */
@Aspect
@Component
@Order(Ordered.LOWEST_PRECEDENCE - 1)
public class AuditAspect {

    private static final Logger log = LoggerFactory.getLogger(AuditAspect.class);

    private final AuditService auditService;

    public AuditAspect(AuditService auditService) {
        this.auditService = auditService;
    }

    @AfterReturning(pointcut = "@annotation(auditAction)", returning = "result")
    public void logAuditActivity(JoinPoint joinPoint, AuditAction auditAction, Object result) {
        try {
            Long entityId = null;
            
            // Try to extract ID from the returned DTO if possible
            if (result != null) {
                try {
                    Method getIdMethod = result.getClass().getMethod("getId");
                    Object idValue = getIdMethod.invoke(result);
                    if (idValue instanceof Long) {
                        entityId = (Long) idValue;
                    }
                } catch (Exception e) {
                    // Ignore, maybe no getId method
                }
            }

            // Fallback to arguments if no ID from return
            if (entityId == null && joinPoint.getArgs() != null && joinPoint.getArgs().length > 0) {
                Object arg = joinPoint.getArgs()[0];
                if (arg instanceof Long) {
                    entityId = (Long) arg;
                }
            }

            auditService.logAction(
                auditAction.action(),
                auditAction.entityType(),
                entityId,
                null,
                result
            );
        } catch (Exception e) {
            log.error("Failed to log audit activity for action {}: {}", auditAction.action(), e.getMessage(), e);
        }
    }
}
