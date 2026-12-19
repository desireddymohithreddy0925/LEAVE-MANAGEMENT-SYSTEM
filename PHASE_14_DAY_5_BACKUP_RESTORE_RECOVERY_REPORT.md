# Phase 14 — Day 5: Backup, Restore & Recovery Validation Report

**Date:** 2026-12-19  
**Scope:** Phase 14 Day 5 (Live `pg_dump`, restoration into a separate clean PostgreSQL server instance, verification of relationships, constraints, Liquibase state & AES-256-GCM encrypted records, rollback/recovery procedures, and published evidence)  
**Primary PostgreSQL Engine Validated Locally:** PostgreSQL `17.11` (`localhost:5432`, database `leave_management_test_pg`)  
**Separate Clean Instance Validated Locally:** Isolated PostgreSQL `17.11` server cluster initialized via `initdb` & `pg_ctl` on ephemeral ports (`127.0.0.1:55432` CLI / `127.0.0.1:<ephemeralPort>` automated E2E)  
**Latest Remote CI Verification (Baseline Prior to Uncommitted Day 5 Additions):** GitHub Actions Run [`50338994497`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/50338994497) (`41388a8`) — **7 / 7 jobs passed** (`PostgreSQL Integration & Migration Tests` green)  
**Git Status:** Uncommitted (`do not commit` honored)

---

## 1. Executive Summary

| Day 5 Objective | Status | Measured Evidence |
|---|---|---|
| **Actual PostgreSQL `pg_dump`** | **Verified (Plain SQL + Custom `-Fc`)** | Plain SQL `pg_dump` (`68,453` bytes, `1,829` lines, SHA-256 `9eea2e9d54b9da07b0231193c1699a880ff90f897019cb7a28fe43b2fb69e224`) & compressed `-Fc` `pg_dump` (`63K`, SHA-256 `c83613aa94abe8b955894d94e625105fbde17449b65321175ef7c751f99443b8`), plus production `DatabaseBackupRestoreService.createBackup(...)` (`61,221` bytes, SHA-256 `d4057a17f8a859ca224429d44d3cea7c47ad3417bbced1ee8a6750de36125654`). |
| **Restore Into Separate Clean Instance** | **Verified (`initdb` + `pg_ctl`)** | Brand-new PostgreSQL `17.11` cluster initialized cleanly (`0` user DBs, `0` tables in target DB) restored plain SQL via `psql -v ON_ERROR_STOP=1` (`1s`) and custom dump via `pg_restore --exit-on-error`. |
| **Relationships, Constraints, Liquibase & Crypto** | **100% Parity Verified** | Verified `20` tables, `19` PKs, `25` FKs, `9` UNIQUE constraints, live `23505`/`23503` constraint rejections, 3-tier `Director -> Manager -> Engineer` JOINs, `29` `databasechangelog` rows (`0` unrun changesets, `locked = false`), Hibernate `hbm2ddl.auto=validate`, AES-256-GCM decryption across `employees.phone` & `audit_logs`, and AEAD tamper rejection. |
| **Rollback & Recovery Procedures** | **Tested & Hardened** | Validated [`validate-rollback-recovery.sh`](validate-rollback-recovery.sh) against separate instance `127.0.0.1:55432` (`5/5` pillars passed -> `APPROVED FOR APPLICATION CUTOVER`), stuck `DATABASECHANGELOGLOCK` blocking (`LockException`) + SQL recovery runbook unlock, SHA-256 tamper rejection, corrupted staging abort, and live HikariCP cutover writes. |
| **Production Hardening Defect Fixed** | **Resolved & Regressed** | Fixed [`DatabaseBackupRestoreService.java`](src/main/java/com/leave_management_system/leave_management_system/service/DatabaseBackupRestoreService.java) executing H2-only `SCRIPT DROP TO` / `RUNSCRIPT FROM` SQL on PostgreSQL by routing PostgreSQL targets to native `pg_dump` / `psql` via [`PostgresCliSupport.java`](src/main/java/com/leave_management_system/leave_management_system/database/PostgresCliSupport.java). |
| **Full Post-Edit Test Suites** | **62 / 62 PG + 1,259 / 1,260 H2** | `@Tag("postgres")`: **62/62 passed** (`0` failures, `0` skipped, `01:01 min`); Non-socket H2: **1,245 run (`1,244` passed, `1` skipped `DockerDeploymentHttpLoadStressTest`)**; Real-HTTP H2 E2E: **15/15 passed**. |

---

## 2. Production Database Hardening Fix (`DatabaseBackupRestoreService`)

Audit of existing Day 5 infrastructure uncovered a critical production bug in [`DatabaseBackupRestoreService.java`](src/main/java/com/leave_management_system/leave_management_system/service/DatabaseBackupRestoreService.java):

- **Defect:** Both `createBackup(...)` and `restoreBackup(...)` had identical `if (H2) ... else ...` branches emitting H2-only SQL (`SCRIPT DROP TO '...'` and `RUNSCRIPT FROM '...'`), which would immediately fail with a syntax error when invoked on PostgreSQL.
- **Root Fix Applied:**
  1. Extracted [`PostgresCliSupport.java`](src/main/java/com/leave_management_system/leave_management_system/database/PostgresCliSupport.java) in `src/main` (reused by both production code and test [`PostgresBinaryResolver.java`](src/test/java/com/leave_management_system/leave_management_system/database/PostgresBinaryResolver.java)) to resolve server-major-matched binaries (`PG_BIN_DIR` / `pg.bin.dir` -> `/usr/lib/postgresql/<major>/bin` / `/opt/homebrew/opt/postgresql@<major>/bin` -> `PATH`) and safely parse `jdbc:postgresql://host[:port]/database` connection metadata.
  2. Updated `createBackup(...)` in [`DatabaseBackupRestoreService.java`](src/main/java/com/leave_management_system/leave_management_system/service/DatabaseBackupRestoreService.java) to execute native `pg_dump --clean --if-exists --format=plain --no-owner --no-privileges --file=...` on PostgreSQL, passing `PGPASSWORD` exclusively via process environment variables (never CLI args or logs) and deleting partial output on failure.
  3. Updated `restoreBackup(...)` to preserve strict SHA-256 tamper verification (`SecurityException` + `DATABASE_RESTORE_INTEGRITY_FAILED` security event on mismatch) before executing `psql -v ON_ERROR_STOP=1 -f ...` on PostgreSQL targets, and expanded `validateBackupFile(...)` SQL header inspection to 200 lines including `SELECT`.
  4. Updated [`DatabaseBackupRestoreServiceTest.java`](src/test/java/com/leave_management_system/leave_management_system/service/DatabaseBackupRestoreServiceTest.java) (`8/8` passing) with unit tests covering PostgreSQL dispatch without H2 SQL fallback, JDBC URL parsing, and native `pg_dump` process error propagation.

---

## 3. Live CLI `pg_dump` & Separate Clean PostgreSQL Instance Evidence

### 3.1 Real CLI Backup & Separate Instance Provisioning (`127.0.0.1:55432`)
Executed live against primary `localhost:5432/leave_management_test_pg` and restored into an isolated temporary `postgresql@17` cluster initialized with `initdb --auth=scram-sha-256 --encoding=UTF8 --locale=C`:

- **Plain SQL dump (`pg_dump --clean --if-exists --format=plain --no-owner --no-privileges`):**
  - Size: **`68,453` bytes (`1,829` lines)**
  - SHA-256: `9eea2e9d54b9da07b0231193c1699a880ff90f897019cb7a28fe43b2fb69e224`
- **Compressed custom dump (`pg_dump --format=custom --no-owner --no-privileges`):**
  - Size: **`63K`**
  - SHA-256: `c83613aa94abe8b955894d94e625105fbde17449b65321175ef7c751f99443b8`
- **Clean Separate Instance Verification SQL (`127.0.0.1:55432/lms_clean_cli_restore`):**
  ```text
  tables=20
  pk=19,fk=25,uk=9,chk=0
  changelog=29,locked=false
  enc_phones=9,enc_audits=3
  ```

### 3.2 Hardened `validate-rollback-recovery.sh` Execution Output (`127.0.0.1:55432`)
[`validate-rollback-recovery.sh`](validate-rollback-recovery.sh) was hardened to honor `PG_BIN_DIR` / `PATH` / server-matched `psql` paths cleanly and verify both foreign keys and unique constraints in Pillar 3:

```text
Pre-deployment snapshot: target/backups/day5_cli_dump.sql (68453 bytes, 1829 lines)
Using psql binary: /opt/homebrew/opt/postgresql@17/bin/psql (psql (PostgreSQL) 17.11 (Homebrew))
[STEP 1] Provisioning isolated staging database: lms_cli_rollback_staging...
  ✓ Staging database created and verified empty (0 tables).
[STEP 2] Restoring snapshot into staging database...
  ✓ Restoration completed in 1s.
[STEP 3] Executing 5-Pillar Pre-Switch Safety Gate on lms_cli_rollback_staging...
  [Pillar 1: Schema] Table count: 20
  ✓ Pillar 1: Schema Completeness PASSED (20 tables present).
  [Pillar 2: Liquibase] Changesets: 29, Active Lock: f
  ✓ Pillar 2: Liquibase State PASSED (29 changesets, lock released).
  [Pillar 3: Constraints] Active FKs: 25, Unique Constraints: 9
  ✓ Pillar 3: Referential Integrity PASSED (25 active FKs, 9 unique constraints).
  [Pillar 4: Encryption] Encrypted phone records: 9
  ✓ Pillar 4: Encrypted PII Integrity PASSED (AES-256-GCM ciphertexts intact).
  [Pillar 5: Smoke Query] Valid employee-department relationships: 9
  ✓ Pillar 5: Smoke Queries PASSED.
Safety Gate Status: APPROVED FOR APPLICATION CUTOVER
```

*(Temporary `/tmp/lms_day5_cli_*`, `/tmp/lmssock_*`, and `day5_cli_dump.*` files were cleaned up cleanly after evidence capture.)*

---

## 4. Automated Verification Suites (Post-Final-Edit Results)

### 4.1 All `@Tag("postgres")` Integration Suites (`62 / 62` Passing)
Command: `JAVA_HOME=/Library/Java/JavaVirtualMachines/jdk-25.jdk/Contents/Home ./mvnw -o -B test -Dgroups=postgres -DexcludedGroups=`

| Test Suite | Tests Run | Failures | Errors | Skipped | Elapsed | Verified Scope |
|---|---:|---:|---:|---:|---:|---|
| [`PostgresBackupRestoreIntegrationTest`](src/test/java/com/leave_management_system/leave_management_system/database/PostgresBackupRestoreIntegrationTest.java) | 1 | 0 | 0 | 0 | 34.97 s | Native `pg_dump` -> clean PostgreSQL DB restore, hierarchy, FK constraints, Liquibase (`29`), AES-256-GCM decryption & AEAD tamper rejection |
| [`DateAndConcurrencyPostgresRegressionIntegrationTest`](src/test/java/com/leave_management_system/leave_management_system/database/DateAndConcurrencyPostgresRegressionIntegrationTest.java) | 20 | 0 | 0 | 0 | 7.119 s | Date/boundary calculations & PostgreSQL concurrency regressions |
| [`PostgresSeparateInstanceBackupRecoveryE2ETest`](src/test/java/com/leave_management_system/leave_management_system/database/PostgresSeparateInstanceBackupRecoveryE2ETest.java) | 1 | 0 | 0 | 0 | 3.248 s | **New Day 5 suite:** Production `DatabaseBackupRestoreService` PostgreSQL dump/validate/restore + compressed `-Fc` restore into separate `initdb`/`pg_ctl` instance, live `23505`/`23503` constraint probes, Hibernate `validate`, `CryptoService` AEAD parity, stuck `DATABASECHANGELOGLOCK` blocking (`LockException`) + SQL unlock recovery, negative corruption check & live cutover `HikariDataSource` writes |
| [`PostgresRollbackRecoveryValidationIntegrationTest`](src/test/java/com/leave_management_system/leave_management_system/database/PostgresRollbackRecoveryValidationIntegrationTest.java) | 1 | 0 | 0 | 0 | 0.692 s | Simulated deployment failure, 5-pillar safety gate, `RollbackValidationException` abort on dropped table & cutover writes |
| [`PostgresCleanAndExistingMigrationAndHttpConcurrencyE2ETest`](src/test/java/com/leave_management_system/leave_management_system/database/PostgresCleanAndExistingMigrationAndHttpConcurrencyE2ETest.java) | 4 | 0 | 0 | 0 | 2.840 s | Clean & legacy `BIT(1)` upgrades, SHA-256 changelog immutability & live HTTP concurrency |
| [`IdempotencyPostgresIntegrationTest`](src/test/java/com/leave_management_system/leave_management_system/controller/IdempotencyPostgresIntegrationTest.java) | 22 | 0 | 0 | 0 | 6.399 s | PostgreSQL `Idempotency-Key` race handling, replay & conflict semantics |
| [`RaceConditionPostgresIntegrationTest`](src/test/java/com/leave_management_system/leave_management_system/controller/RaceConditionPostgresIntegrationTest.java) | 13 | 0 | 0 | 0 | 5.223 s | Concurrent approval storms, dual signoff, approve-vs-cancel/reject races & balance invariants |
| **Total (`@Tag("postgres")`)** | **62** | **0** | **0** | **0** | **01:01 min** | **All PostgreSQL suites green** |

### 4.2 Default H2 Backend Regression Suites (`1,259` Passed, `1` Skipped)
1. **Non-Socket H2 Suite** (`SPRING_PROFILES_ACTIVE=test ./mvnw -o -B test -Dtest='!*E2ETest,!RealHttpE2EReliabilityTest'`):
   - **Tests run: 1,245, Failures: 0, Errors: 0, Skipped: 1** (`07:34 min`), including `DatabaseBackupRestoreServiceTest` (`8/8`), `PostgresBinaryResolverTest` (`4/4`), `DatabaseBackupRestoreIntegrationTest`, and `DatabaseRollbackRecoveryValidationTest`.
   - Single skipped class: `Docker Deployment Real HTTP Load Stress Test` (`DockerDeploymentHttpLoadStressTest`), expected locally while Docker Desktop is stopped (`DOCKER_DOWN`).
2. **Real-HTTP H2 E2E Suite** (`SPRING_PROFILES_ACTIVE=test ./mvnw -o -B test -Dtest="*E2ETest,RealHttpE2EReliabilityTest"`):
   - **Tests run: 15, Failures: 0, Errors: 0, Skipped: 0** (`44.431 s`).

### 4.3 CI Readiness & Historical Liquibase Immutability
- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) (`postgres-integration-tests`): updated tool setup to install `postgresql-client-15` + `postgresql-15` (`create_main_cluster = false` so no conflicting cluster starts) matching `postgres:15-alpine`, enabling `initdb`/`pg_ctl` for `PostgresSeparateInstanceBackupRecoveryE2ETest` in CI; `yaml.safe_load` confirmed valid. *(Remote CI execution of the new Day 5 test awaits next commit/push; baseline Day 4 Run [`50338994497`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/50338994497) passed all 7/7 jobs.)*
- `git diff --name-only src/main/resources/db/changelog` returned **empty output** (`0` historical Liquibase files modified).

---

## 5. Modified / Added Files (Uncommitted — `do not commit`)

- [`.github/workflows/ci.yml`](.github/workflows/ci.yml) — Provision PostgreSQL 15 server + client binaries (`initdb`, `pg_ctl`, `pg_dump`, `psql`) cleanly for separate-instance CI testing.
- [`src/main/java/com/leave_management_system/leave_management_system/database/PostgresCliSupport.java`](src/main/java/com/leave_management_system/leave_management_system/database/PostgresCliSupport.java) — Shared PostgreSQL binary resolver and JDBC URL parser.
- [`src/main/java/com/leave_management_system/leave_management_system/service/DatabaseBackupRestoreService.java`](src/main/java/com/leave_management_system/leave_management_system/service/DatabaseBackupRestoreService.java) — Fixed PostgreSQL native `pg_dump`/`psql` backup and restore execution with SHA-256 tamper protection.
- [`validate-rollback-recovery.sh`](validate-rollback-recovery.sh) — Improved `PG_BIN_DIR` / `PATH` / server-matched `psql` resolution and Pillar 3 unique-constraint validation.
- [`src/test/java/com/leave_management_system/leave_management_system/database/PostgresBinaryResolver.java`](src/test/java/com/leave_management_system/leave_management_system/database/PostgresBinaryResolver.java) — Delegates cleanly to `PostgresCliSupport`.
- [`src/test/java/com/leave_management_system/leave_management_system/database/PostgresSeparateInstanceBackupRecoveryE2ETest.java`](src/test/java/com/leave_management_system/leave_management_system/database/PostgresSeparateInstanceBackupRecoveryE2ETest.java) — End-to-end Day 5 separate clean PostgreSQL instance (`initdb` + `pg_ctl`) backup, restore, constraint/Liquibase/Hibernate/crypto verification, lock recovery, and cutover suite.
- [`src/test/java/com/leave_management_system/leave_management_system/service/DatabaseBackupRestoreServiceTest.java`](src/test/java/com/leave_management_system/leave_management_system/service/DatabaseBackupRestoreServiceTest.java) — Unit tests for native PostgreSQL backup branch & JDBC URL parsing.
- [`KNOWN_ISSUES_AND_RISK_REGISTER.md`](KNOWN_ISSUES_AND_RISK_REGISTER.md) — Updated `KI-004` and `KI-008` with Day 5 verification evidence.
- [`PHASE_14_DAY_5_BACKUP_RESTORE_RECOVERY_REPORT.md`](PHASE_14_DAY_5_BACKUP_RESTORE_RECOVERY_REPORT.md) — This Day 5 evidence report.
- `src/main/resources/db/changelog/**` — **Untouched (`0` modifications).**
