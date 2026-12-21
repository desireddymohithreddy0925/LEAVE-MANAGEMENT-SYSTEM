package com.leave_management_system.leave_management_system.repository;

import com.leave_management_system.leave_management_system.entity.Employee;
import jakarta.persistence.LockModeType;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.EntityGraph;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.util.List;
import java.util.Optional;

@Repository

public interface EmployeeRepository extends JpaRepository<Employee, Long> {

    @Lock(LockModeType.PESSIMISTIC_WRITE)
    @Query("SELECT e FROM Employee e WHERE e.id = :id")
    Optional<Employee> findByIdWithPessimisticLock(@Param("id") Long id);

    @Override
    @EntityGraph(attributePaths = {"user", "department", "department.manager", "manager"})
    Page<Employee> findAll(Pageable pageable);

    @EntityGraph(attributePaths = {"user", "department", "department.manager", "manager"})
    Optional<Employee> findByUserEmail(String email);

    @Query("SELECT e.id FROM Employee e WHERE e.user.email = :email")
    Optional<Long> findIdByUserEmail(@Param("email") String email);

    boolean existsByUserEmail(String email);

    @EntityGraph(attributePaths = {"user", "department", "department.manager", "manager"})
    @Query("SELECT e FROM Employee e WHERE LOWER(e.firstName) LIKE LOWER(CONCAT('%', :keyword, '%')) OR LOWER(e.lastName) LIKE LOWER(CONCAT('%', :keyword, '%')) OR LOWER(e.user.email) LIKE LOWER(CONCAT('%', :keyword, '%'))")
    Page<Employee> searchByKeyword(@Param("keyword") String keyword, Pageable pageable);

    @EntityGraph(attributePaths = {"user", "department", "department.manager", "manager"})
    List<Employee> findByDepartmentId(Long departmentId);

    boolean existsByDepartmentId(Long departmentId);

    @EntityGraph(attributePaths = {"user", "department", "department.manager", "manager"})
    List<Employee> findByManagerId(Long managerId);

    List<Employee> findByDepartmentIdAndManagerIsNull(Long departmentId);

    @EntityGraph(attributePaths = {"user", "department", "department.manager", "manager"})
    @Query("SELECT e FROM Employee e WHERE (e.manager.id = :managerId OR e.department.manager.id = :managerId) AND e.id != :managerId")
    List<Employee> findTeamByManagerId(@Param("managerId") Long managerId);
}