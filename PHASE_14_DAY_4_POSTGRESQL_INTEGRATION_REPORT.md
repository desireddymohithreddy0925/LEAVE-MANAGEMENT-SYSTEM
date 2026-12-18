# Phase 14 — Day 4: PostgreSQL Integration Testing & Database Hardening Report

**Date:** 2026-12-18  
**Scope:** Phase 14 Day 4 (PostgreSQL CI job, all `@Tag("postgres")` integration suites, clean vs existing Liquibase migrations, row/optimistic locking, concurrent leave approvals, idempotency, and historical changelog immutability)  
**Database Engine Validated Locally:** PostgreSQL `17.11` (Homebrew `postgresql@17` on `localhost:5432`, database `leave_management_test_pg`)  
**CI Target Engine Configured:** `postgres:15-alpine` in GitHub Actions (`.github/workflows/ci.yml`)  
**Git Status:** Uncommitted (`do not commit` honored)

---

## 1. Executive Summary

| Validation Area | Outcome | Evidence & Measured Metrics |
|---|---|---|
| **Dedicated PostgreSQL CI Job** | Configured & YAML-Validated | Added `postgres-integration-tests` (`PostgreSQL Integration & Migration Tests`) to [`.github/workflows/ci.yml`](.github/workflows/ci.yml); removed unused `postgres` service from H2 `build-and-test`; gated `publish-image` on `postgres-integration-tests`; `yaml.safe_load` valid (remote Actions execution runs on next push). |
| **`@Tag("postgres")` Integration Suites** | **61 / 61 Passed** | `./mvnw -o -B test -Dgroups=postgres -DexcludedGroups=` against live PostgreSQL `17.11` after final code edit: **61 run, 0 failures, 0 errors, 0 skipped** (`04:59 min`). |
| **Clean & Existing Database Migrations** | **4 / 4 Passed** | [`PostgresCleanAndExistingMigrationAndHttpConcurrencyE2ETest`](src/test/java/com/leave_management_system/leave_management_system/database/PostgresCleanAndExistingMigrationAndHttpConcurrencyE2ETest.java) verified empty clean DB (`29` PG changesets executed, `1` H2 changeset filtered, idempotent replay `0` changes, Hibernate `ddl-auto=validate`) and existing legacy `BIT(1)` schema upgrade (`022` -> `023..026` preserving row values + Hibernate `validate`). |
| **Locking, Concurrent Approvals & Idempotency** | **Hardened & Verified** | Fixed OSIV L1 cache shadowing under service `@PreAuthorize`, ordered `AuditAspect` outside `@Transactional`, and aligned cancel balance pessimistic lock order (`LeaveRequest` -> `Employee` -> `LeaveBalance`). Live Tomcat + PostgreSQL `17.11` concurrent dual approval (`[200, 200]`), overlap race (`1` `201` / `5` rejected), approve stampede (`1` `200` / `5` rejected), cancel race (`1` `200` / `2` rejected), and idempotency replay/mismatch all passed. |
| **Historical Liquibase Immutability** | Verified Immutable | `git diff --name-only src/main/resources/db/changelog` returned **0 modified files**; SHA-256 digests of all `24` changelog YAML files (`db.changelog-master.yaml` + `004`–`026`) verified intact and `liquibaseMigrationAuditService.auditMigrationStatus()` reported `HEALTHY` with `0` checksum drift. |
| **Full H2 Backend Regression Suite** | **1,252 Passed, 1 Skipped** | Post-edit verification across non-PostgreSQL H2 suites: `1,238` run (`0` failures, `0` errors, `1` skipped `DockerDeploymentHttpLoadStressTest` because Docker daemon is stopped) + `15` real-HTTP H2 E2E tests (`15/15` passed, `0` failures, `0` errors). |

---

## 2. Dedicated PostgreSQL CI Job Configuration

In [`pom.xml`](pom.xml), `maven-surefire-plugin` configures `<excludedGroups>postgres</excludedGroups>` by default so standard `./mvnw test` runs only against H2 (`SPRING_PROFILES_ACTIVE=test`). Previously, `.github/workflows/ci.yml` provisioned a `postgres:15-alpine` service inside `build-and-test` without overriding `excludedGroups`, leaving the PostgreSQL container unused while none of the `@Tag("postgres")` suites ran in CI.

Changes applied to [`.github/workflows/ci.yml`](.github/workflows/ci.yml):
1. Removed the unused `services.postgres` block from `build-and-test` (`Build & Automated Tests`).
2. Added a dedicated `postgres-integration-tests` job (`PostgreSQL Integration & Migration Tests`) with:
   - Service container `postgres:15-alpine` (`POSTGRES_DB=leave_management_test_pg`, `POSTGRES_USER=postgres`, `POSTGRES_PASSWORD=secret`, port `5432:5432`).
   - Host runner Postgres cleanup + `postgresql-client` readiness check (`pg_isready -h localhost -p 5432 -U postgres`).
   - Explicit Maven execution enabling the `postgres` group and clearing the default exclusion:  
     `./mvnw test -B -Dgroups=postgres -DexcludedGroups=`
   - Surefire test artifact upload (`postgres-surefire-reports`).
3. Added `postgres-integration-tests` to `publish-image.needs` alongside `docker-compose-e2e`, `postman-api-tests`, and `frontend-tests` so image publishing is blocked if any PostgreSQL suite fails.
4. Validated YAML syntax locally (`python3 -c 'import yaml; yaml.safe_load(open(".github/workflows/ci.yml"))'` -> `ci.yml YAML syntax valid`).

> [!NOTE]
> Local validation verified `.github/workflows/ci.yml` structure and ran the exact CI command against live PostgreSQL `17.11`. Because this task kept all work uncommitted (`do not commit`), GitHub Actions will execute `postgres-integration-tests` against `postgres:15-alpine` remotely once committed and pushed.

---

## 3. PostgreSQL Integration Suite Execution Evidence

Executed after the final production code and test edits (`JAVA_HOME=/Library/Java/JavaVirtualMachines/jdk-25.jdk/Contents/Home ./mvnw -o -B test -Dgroups=postgres -DexcludedGroups=`):

| Test Suite | Tests Run | Failures | Errors | Skipped | Elapsed Time | Primary Coverage |
|---|---:|---:|---:|---:|---:|---|
| [`PostgresBackupRestoreIntegrationTest`](src/test/java/com/leave_management_system/leave_management_system/database/PostgresBackupRestoreIntegrationTest.java) | 1 | 0 | 0 | 0 | 49.10 s | Live `pg_dump` backup & clean-DB restore against PostgreSQL |
| [`DateAndConcurrencyPostgresRegressionIntegrationTest`](src/test/java/com/leave_management_system/leave_management_system/database/DateAndConcurrencyPostgresRegressionIntegrationTest.java) | 20 | 0 | 0 | 0 | 22.49 s | Date/boundary math, year rollover, overlap & concurrency regressions on PG |
| [`PostgresRollbackRecoveryValidationIntegrationTest`](src/test/java/com/leave_management_system/leave_management_system/database/PostgresRollbackRecoveryValidationIntegrationTest.java) | 1 | 0 | 0 | 0 | 174.6 s | Pre-switch staging validation, Liquibase lock abort & PG rollback recovery |
| [`PostgresCleanAndExistingMigrationAndHttpConcurrencyE2ETest`](src/test/java/com/leave_management_system/leave_management_system/database/PostgresCleanAndExistingMigrationAndHttpConcurrencyE2ETest.java) | 4 | 0 | 0 | 0 | 12.35 s | Clean DB + legacy `BIT(1)` upgrade + Hibernate `validate`, SHA-256 immutability & live Tomcat/PG HTTP races |
| [`IdempotencyPostgresIntegrationTest`](src/test/java/com/leave_management_system/leave_management_system/controller/IdempotencyPostgresIntegrationTest.java) | 22 | 0 | 0 | 0 | 19.20 s | `Idempotency-Key` insert race (`uk_idempotency_key_user`), replay, conflict & expiry on PG |
| [`RaceConditionPostgresIntegrationTest`](src/test/java/com/leave_management_system/leave_management_system/controller/RaceConditionPostgresIntegrationTest.java) | 13 | 0 | 0 | 0 | 16.64 s | Simultaneous approve storms, approve-vs-reject/cancel races, write-skew isolation & dual signoff |
| **Total (`@Tag("postgres")`)** | **61** | **0** | **0** | **0** | **04:59 min** | **All PostgreSQL suites green** |

---

## 4. Clean vs. Existing Liquibase Migrations & Immutability

### 4.1 Clean Database Migration (`cleanDatabaseMigration_runsAllChangesetsAndPassesHibernateValidate`)
- Created a fresh PostgreSQL schema database (`lms_mig_clean_*`), asserted `0` pre-existing user tables, and ran `Liquibase.update(...)` from empty state.
- **29 PostgreSQL-applicable changesets** executed (`0` H2 changesets executed; `026-convert-bit-columns-to-boolean-h2` filtered cleanly by `dbms` condition), `0` null MD5SUMs, lock released, and boolean columns (`leave_types.active`, `users.active`, `refresh_tokens.revoked`) verified as native PostgreSQL `boolean`.
- Re-running Liquibase update confirmed idempotent replay with `0` changes applied.
- Booted Hibernate `EntityManagerFactory` with `hibernate.hbm2ddl.auto=validate` against the migrated database — schema validation passed with zero dialect or column mismatches.

### 4.2 Existing Legacy `BIT(1)` Database Upgrade (`existingDatabaseMigration_upgradesLegacyBitSchemaAndPreservesRowsAndReplaysIdempotently`)
- Created a fresh PostgreSQL database (`lms_mig_existing_*`), executed historical changesets through `022-add-user-account-locking`, altered `leave_types.active`, `users.active`, and `refresh_tokens.revoked` to legacy PostgreSQL `BIT(1)` columns (`B'1'` / `B'0'`), and seeded active/inactive rows.
- Applied forward migrations `023` through `026` (all `3` PostgreSQL `026` `BIT(1)` -> `boolean` conversion changesets executed cleanly).
- Confirmed all pre-existing row values remained intact as native `boolean` (`true` / `false`), idempotent replay applied `0` changes, and Hibernate `hbm2ddl.auto=validate` passed.

### 4.3 Historical Changelog Immutability
- Command `git diff --name-only src/main/resources/db/changelog` produced **empty output** (`0` changes under `src/main/resources/db/changelog/`).
- Automated test `historicalLiquibaseChangesets_remainImmutable_checksumAndShaVerified` asserted exact SHA-256 digests across all `24` changelog YAML files (`db.changelog-master.yaml` + `004` through `026`) and invoked `liquibaseMigrationAuditService.auditMigrationStatus()`, confirming `HEALTHY` status, `0` checksum drift, unlocked changelog state, and `29` executed changeset records.

---

## 5. Production Concurrency, Locking & Audit Defects Discovered & Fixed

Live PostgreSQL testing surfaced real concurrency hazards that were hidden in single-threaded or H2 runs:

1. **Service-Layer `@PreAuthorize` Re-Populating Stale OSIV L1 Entities Before `@Transactional` (`SELECT ... FOR UPDATE` Shadowing):**
   - **Finding:** With `spring.jpa.open-in-view=true`, even after [`LeaveRequestController`](src/main/java/com/leave_management_system/leave_management_system/controller/LeaveRequestController.java) cleared the OSIV persistence context before calling [`LeaveRequestService`](src/main/java/com/leave_management_system/leave_management_system/service/LeaveRequestService.java), `@PreAuthorize` annotations on [`LeaveRequestService`](src/main/java/com/leave_management_system/leave_management_system/service/LeaveRequestService.java) itself executed *prior* to `@Transactional`, reloading `LeaveRequest`/`Employee` into the OSIV `EntityManager` L1 cache immediately before `findByIdWithPessimisticLock` ran. Under PostgreSQL concurrency, Hibernate's L1 cache kept stale pre-lock `status`/`version` fields, causing `ObjectOptimisticLockingFailureException` or stale state transitions.
   - **Fix:** Added `clearStalePersistenceContextIfClean()` in [`LeaveRequestService`](src/main/java/com/leave_management_system/leave_management_system/service/LeaveRequestService.java) (clearing `EntityManager` only when `!entityManager.unwrap(org.hibernate.Session.class).isDirty()`) at the top of `findEmployeeWithLock(Long id)` and `findLeaveRequestWithLock(Long id)` right before `FOR UPDATE`, alongside `clearStalePersistenceContext()` + `executeWithLockRetry(...)` in [`LeaveRequestController`](src/main/java/com/leave_management_system/leave_management_system/controller/LeaveRequestController.java) for `createLeaveRequest`, `approveLeaveRequest`, `rejectLeaveRequest`, and `cancelLeaveRequest`.

2. **Audit Log Written Before `@Transactional` Commit (`AuditAspect` vs `@Transactional` AOP Ordering):**
   - **Finding:** Running the full `RaceConditionPostgresIntegrationTest` suite exposed a second `"LEAVE_CANCELLED"` row during `approveAndCancelRace_exactlyOneWins_noBalanceCorruption`. Because [`AuditAspect`](src/main/java/com/leave_management_system/leave_management_system/aspect/AuditAspect.java) shared `Ordered.LOWEST_PRECEDENCE` with `@Transactional` and ran *inside* `TransactionInterceptor`, `AuditService.logAction` (`Propagation.REQUIRES_NEW`) committed an audit record before Hibernate flushed `update leave_requests ... where id=? and version=?`; when commit threw a lock failure and retried, two audit rows existed (`1` orphaned from the rolled-back attempt + `1` from the retry).
   - **Fix:** Added `@Order(Ordered.LOWEST_PRECEDENCE - 1)` to [`AuditAspect`](src/main/java/com/leave_management_system/leave_management_system/aspect/AuditAspect.java) so `@AfterReturning` executes strictly **after** the enclosing `@Transactional` commit succeeds cleanly (verified via SQL order checks, [`AuditAspectTest`](src/test/java/com/leave_management_system/leave_management_system/aspect/AuditAspectTest.java) `4/4`, [`AuditLogControllerIntegrationTest`](src/test/java/com/leave_management_system/leave_management_system/controller/AuditLogControllerIntegrationTest.java) `15/15`, and [`RaceConditionPostgresIntegrationTest`](src/test/java/com/leave_management_system/leave_management_system/controller/RaceConditionPostgresIntegrationTest.java) `13/13`).

3. **Balance Refund Lock Ordering in `cancelLeaveRequest`:**
   - **Fix:** In [`LeaveRequestService.cancelLeaveRequest`](src/main/java/com/leave_management_system/leave_management_system/service/LeaveRequestService.java#L556-L558), added `employeeRepository.findByIdWithPessimisticLock(...)` before acquiring the `LeaveBalance` pessimistic lock when cancelling an `APPROVED` request, matching the canonical `LeaveRequest -> Employee -> LeaveBalance` lock order used in `finalizeFullApproval`.

4. **Test-Suite Date/Serialization Hygiene in Existing Regression Tests:**
   - [`DateAndConcurrencyRegressionIntegrationTest`](src/test/java/com/leave_management_system/leave_management_system/database/DateAndConcurrencyRegressionIntegrationTest.java): shifted `testConcurrentApprovalAndCancellation` dates to July of `targetYear` to avoid overlapping June fixtures left across same-method sequences under PG.
   - [`RaceConditionIntegrationTest`](src/test/java/com/leave_management_system/leave_management_system/controller/RaceConditionIntegrationTest.java#L457-L463): aligned `approveAndCancelRace` and `mixedActors` assertions so that when `CANCELLED` is the final state on an `APPROVED`-then-`CANCELLED` serialized schedule (`[APPROVE_WIN, CANCEL_WIN]`, `ok == 2`), full balance restoration (`available == initAvail`, `used == 0`) and single `LEAVE_CANCELLED` audit log invariants are enforced cleanly.

---

## 6. Post-Edit H2 Default Regression Verification

All non-PostgreSQL backend tests were also re-run cleanly after the final code edit:

1. **Non-Socket H2 Suite** (`SPRING_PROFILES_ACTIVE=test ./mvnw -o -B test -Dtest='!*E2ETest,!RealHttpE2EReliabilityTest'`):
   - **Tests run: 1,238, Failures: 0, Errors: 0, Skipped: 1** (`05:26 min`)
   - Single skipped test: `Docker Deployment Real HTTP Load Stress Test` (`DockerDeploymentHttpLoadStressTest`), expected locally while Docker Desktop is not running.
2. **Real-HTTP H2 E2E Suite** (`SPRING_PROFILES_ACTIVE=test ./mvnw -o -B test -Dtest="*E2ETest,RealHttpE2EReliabilityTest"`):
   - **Tests run: 15, Failures: 0, Errors: 0, Skipped: 0** (`44.479 s`)
   - Breakdown: `DualApprovalWorkflowE2ETest` (`2/2`), `AuthSecurityCookieAndConcurrencyE2ETest` (`3/3`), `LeaveLifecycleE2ETest` (`2/2`), `AuthenticationAndLockoutE2ETest` (`2/2`), `IdempotencyAndConcurrencyE2ETest` (`3/3`), and `RealHttpE2EReliabilityTest` (`3/3`).
3. **Combined Post-Edit H2 Total:** **`1,252` executed & passed + `1` skipped (`0` failures, `0` errors)** across `1,253` tests, alongside **`61/61` `@Tag("postgres")`** tests passing on live PostgreSQL `17.11`.

> [!NOTE]
> Per `KI-003`, during an intermediate `clean` run on the iCloud Drive workspace folder, macOS iCloud sync materialized duplicate `* 3.class` files in `target/test-classes/`; clearing duplicate `target/` artifacts resolved the local filesystem issue cleanly and had zero effect on source files.

---

## 7. Modified / Added Files (Uncommitted — `do not commit`)

- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) — Dedicated `postgres-integration-tests` job + `publish-image` gate; removed unused `postgres` service from H2 `build-and-test`.
- [`src/main/java/com/leave_management_system/leave_management_system/service/LeaveRequestService.java`](src/main/java/com/leave_management_system/leave_management_system/service/LeaveRequestService.java) — Added `clearStalePersistenceContextIfClean()` before `FOR UPDATE` locks and aligned `cancelLeaveRequest` employee pessimistic lock order.
- [`src/main/java/com/leave_management_system/leave_management_system/controller/LeaveRequestController.java`](src/main/java/com/leave_management_system/leave_management_system/controller/LeaveRequestController.java) — Added `clearStalePersistenceContext()` and `executeWithLockRetry(...)` across mutation endpoints.
- [`src/main/java/com/leave_management_system/leave_management_system/aspect/AuditAspect.java`](src/main/java/com/leave_management_system/leave_management_system/aspect/AuditAspect.java) — Ordered `@Order(Ordered.LOWEST_PRECEDENCE - 1)` outside `@Transactional`.
- [`src/test/java/com/leave_management_system/leave_management_system/database/PostgresCleanAndExistingMigrationAndHttpConcurrencyE2ETest.java`](src/test/java/com/leave_management_system/leave_management_system/database/PostgresCleanAndExistingMigrationAndHttpConcurrencyE2ETest.java) — New PG migration, immutability, Hibernate `validate`, and live HTTP concurrency/idempotency suite.
- [`src/test/java/com/leave_management_system/leave_management_system/database/DateAndConcurrencyRegressionIntegrationTest.java`](src/test/java/com/leave_management_system/leave_management_system/database/DateAndConcurrencyRegressionIntegrationTest.java) — Disjoint July date window for concurrent approval/cancellation regression.
- [`src/test/java/com/leave_management_system/leave_management_system/controller/RaceConditionIntegrationTest.java`](src/test/java/com/leave_management_system/leave_management_system/controller/RaceConditionIntegrationTest.java) — Serialized `[APPROVE_WIN, CANCEL_WIN]` invariant assertion in `approveAndCancelRace` and `mixedActors`.
- [`src/test/java/com/leave_management_system/leave_management_system/controller/LeaveRequestControllerTest.java`](src/test/java/com/leave_management_system/leave_management_system/controller/LeaveRequestControllerTest.java) — Lock-retry unit tests.
- [`src/test/java/com/leave_management_system/leave_management_system/aspect/AuditAspectTest.java`](src/test/java/com/leave_management_system/leave_management_system/aspect/AuditAspectTest.java) — Verified explicit `@Order` outer to `@Transactional`.
- [`KNOWN_ISSUES_AND_RISK_REGISTER.md`](KNOWN_ISSUES_AND_RISK_REGISTER.md) — Updated `KI-008` with dedicated CI job and live PostgreSQL `61/61` evidence.
- [`PHASE_14_DAY_4_POSTGRESQL_INTEGRATION_REPORT.md`](PHASE_14_DAY_4_POSTGRESQL_INTEGRATION_REPORT.md) — This Day 4 validation report.
- `src/main/resources/db/changelog/**` — **Untouched (0 modifications).**
