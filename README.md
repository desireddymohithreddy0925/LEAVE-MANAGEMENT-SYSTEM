# Leave Management System

[![CI/CD Pipeline](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/workflows/ci.yml/badge.svg)](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/workflows/ci.yml)

This is a complete, enterprise-ready Leave Management System backend built with Java and Spring Boot. It handles core employee logic, leave requests, leave balances, and department structures while explicitly enforcing business rules (overlap detection, weekend exclusion, and balance integrity).

## Tech Stack
- **Java 21+** *(verified on Temurin 21 in CI/Docker and JDK 25 locally)*
- **Spring Boot 4.1.4** (Web, Data JPA, Validation, Actuator, Spring Security)
- **PostgreSQL 15 / 17** & **Liquibase** (Database Migrations)
- **React 18 + TypeScript + MUI v5** (Vite + unprivileged Nginx reverse proxy)
- **Docker & Docker Compose**, **Maven**, **Springdoc OpenAPI** *(disabled in `prod`/`staging`)*

## Environment Profiles & Deployment Configuration

The application uses Spring Boot profiles to separate development, staging, and production environments, enforcing zero-trust security checks in production.

| Profile | Target Environment | Configuration File | Example Env File | Description |
| :--- | :--- | :--- | :--- | :--- |
| **`dev`** | Local Workstations | [`application-dev.yml`](file:///Users/desireddymohithreddy/Library/Mobile%20Documents/com~apple~CloudDocs/Leave%20Management%20System/leave-management-system/src/main/resources/application-dev.yml) | [`.env.dev.example`](file:///Users/desireddymohithreddy/Library/Mobile%20Documents/com~apple~CloudDocs/Leave%20Management%20System/leave-management-system/.env.dev.example) | Permissive defaults for rapid local development. Detailed errors and debug logging enabled. |
| **`staging`** | Pre-production & QA | [`application-staging.yml`](file:///Users/desireddymohithreddy/Library/Mobile%20Documents/com~apple~CloudDocs/Leave%20Management%20System/leave-management-system/src/main/resources/application-staging.yml) | [`.env.staging.example`](file:///Users/desireddymohithreddy/Library/Mobile%20Documents/com~apple~CloudDocs/Leave%20Management%20System/leave-management-system/.env.staging.example) | Mirrors production settings for pre-release validation and automated load/Newman testing. |
| **`prod`** | Production Deployment | [`application-prod.yml`](file:///Users/desireddymohithreddy/Library/Mobile%20Documents/com~apple~CloudDocs/Leave%20Management%20System/leave-management-system/src/main/resources/application-prod.yml) | [`.env.prod.example`](file:///Users/desireddymohithreddy/Library/Mobile%20Documents/com~apple~CloudDocs/Leave%20Management%20System/leave-management-system/.env.prod.example) | Zero-trust enforcement. Requires strong 256-bit secrets, hardened connection pools, sanitized Actuator health metrics, and non-root runtime. |

---

### 1. Development Profile (`dev`)

#### Running Locally with Maven
1. Copy the development environment variables:
   ```bash
   cp .env.dev.example .env
   ```
2. Start the local database (if using external PostgreSQL) or let the embedded runner start:
   ```bash
   ./mvnw spring-boot:run -Dspring-boot.run.profiles=dev
   ```

#### Running with Docker Compose (Development)
```bash
docker compose up --build -d
```
The application will start on `http://localhost:8080`.

---

### 2. Staging Profile (`staging`)

The staging profile mirrors production architecture while allowing authorized diagnostic inspection.

1. **Create Staging Environment Configuration**:
   ```bash
   cp .env.staging.example .env.staging
   ```
2. **Populate Secrets**:
   Provide staging database credentials and generate test cryptographic keys:
   ```bash
   # Generate 256-bit secret for JWT
   openssl rand -base64 32
   # Generate 256-bit secret for AES-256 data encryption
   openssl rand -base64 32
   ```
3. **Launch Staging Stack**:
   ```bash
   docker compose --env-file .env.staging up --build -d
   ```

---

### 3. Production Profile (`prod`)

> [!IMPORTANT]
> The production profile implements strict **Zero-Trust Fail-Fast Validation** via [`ProductionSecurityValidator`](file:///Users/desireddymohithreddy/Library/Mobile%20Documents/com~apple~CloudDocs/Leave%20Management%20System/leave-management-system/src/main/java/com/leave_management_system/leave_management_system/config/ProductionSecurityValidator.java). Application startup will **immediately abort** if:
> - `DB_PASSWORD` is missing, blank, or set to insecure defaults (`postgres`, `admin`, `password`, `root`, `123456`, `secret`, or `REPLACE_WITH_*`).
> - `JWT_SECRET` is missing, placeholder (`REPLACE_WITH_*`), default, or provides fewer than 256 bits (32 bytes).
> - `ENCRYPTION_KEY` is missing, placeholder (`REPLACE_WITH_*`), default, or provides fewer than 256 bits (32 bytes).
> - `SECURITY_TRUSTED_PROXIES` contains malformed IP addresses or invalid CIDR masks.
> - PostgreSQL database port 5432 is not exposed publicly on host network interfaces.

#### Production Deployment Steps:

1. **Copy the Production Example Template**:
   ```bash
   cp .env.prod.example .env.prod
   chmod 600 .env.prod
   ```

2. **Generate Cryptographically Secure 256-bit Secrets**:
   Generate distinct, cryptographically strong random secrets for JWT signing and AES-256 sensitive data encryption:
   ```bash
   # Generate JWT Secret (HS256)
   openssl rand -base64 32

   # Generate Master Encryption Key (AES-256-GCM)
   openssl rand -base64 32
   ```

3. **Populate `.env.prod`**:
   Edit `.env.prod` and configure:
   ```dotenv
   SPRING_PROFILES_ACTIVE=prod
   DB_PASSWORD=<Your-Generated-Strong-Postgres-Password>
   JWT_SECRET=<Output-From-OpenSSL-For-JWT>
   ENCRYPTION_KEY=<Output-From-OpenSSL-For-Encryption>
   SECURITY_TRUSTED_PROXIES=10.0.0.0/8,172.16.0.0/12,192.168.0.0/16
   ```

4. **Launch Hardened Production Container Stack**:
   ```bash
   docker compose --env-file .env.prod up --build -d
   ```

5. **Verify Production Health & Non-Root Execution**:
   ```bash
   # Check service readiness
   curl -s -o /dev/null -w "%{http_code}\n" http://localhost:8080/actuator/health
   # 200

   # Verify sanitized public health response (details hidden)
   curl -s http://localhost:8080/actuator/health
   # {"status":"UP"}

   # Verify container runtime user is non-root (UID 10001)
   docker compose exec app id
   # uid=10001(appuser) gid=10001(appgroup) groups=10001(appgroup)
   ```

---

## Setup & Run Instructions

### 1. Docker Compose Setup (Recommended)
You can run the entire production-ready stack (PostgreSQL + Spring Boot Application) using Docker Compose:

1. **(Optional) Configure Environment**:
   ```bash
   cp .env.example .env
   ```
2. **Start Services**:
   ```bash
   docker compose up --build -d
   ```
   This builds the hardened multi-stage image, spins up PostgreSQL with a persistent volume and health check, applies all Liquibase schema changes automatically, and runs the application under non-root privileges on `http://localhost:8080`.

3. **Check Container Status & Logs**:
   ```bash
   docker compose ps
   docker compose logs -f app
   ```

4. **Stop Services**:
   ```bash
   docker compose down        # Stops containers, preserves database volume
   docker compose down -v     # Stops containers and removes database volume (clean reset)
   ```

### 2. Local Database Setup (Development)
If you prefer running locally, start a local PostgreSQL container on port `5432` with the database `leave_management_db`.
Configure your environment variables (`DB_USERNAME`, `DB_PASSWORD`) or edit `src/main/resources/application-dev.yml`.

### 3. Build & Test
Run the complete backend automated test suite (`1,275` discovered tests — `1,274` executed locally/CI + `1` `DockerDeploymentHttpLoadStressTest` auto-skipped when no Docker container serves `:8080`, plus `63` separate PostgreSQL integration tests across `8` `@Tag("postgres")` classes) and the synchronized frontend test/build suite (`9` Vitest files / `77` tests + `6` Playwright Chromium E2E specs; latest green CI verification in Run [`51371835336`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/51371835336)):
```bash
# Execute standard full regression test suite (1,275 discovered; 1 skipped without live Docker on :8080)
./mvnw clean test

# Execute separate PostgreSQL live engine & disaster recovery integration tests (63 tests)
./mvnw test -B -Dgroups=postgres -DexcludedGroups=

# Execute frontend TypeScript check, Vitest suite (77/77), and production secret scan
npm --prefix frontend run typecheck && npm --prefix frontend run e2e:typecheck && npm --prefix frontend test && VITE_API_BASE_URL=/ npm --prefix frontend run build && EXPECT_SAME_ORIGIN_API=true npm --prefix frontend run verify:build

# Execute full-stack Playwright Chromium E2E + Axe accessibility checks against production dist/ (6 specs)
npm --prefix frontend run test:e2e
```

### 4. Run Application
Start the Spring Boot server in dev mode:
```bash
./mvnw spring-boot:run -Dspring-boot.run.profiles=dev
```
The application will run on `http://localhost:8080`. Liquibase will automatically create all tables and schema constraints on startup.

## API Documentation & Testing

### Swagger UI
Once the application is running, navigate to:
**[http://localhost:8080/swagger-ui.html](http://localhost:8080/swagger-ui.html)** to view the interactive API documentation and test endpoints directly from the browser.

### Postman Collection & Automated Newman Validation

A production-grade, 56-request Postman test suite with 102+ automated test assertions (`pm.test`) is included in:
- Collection: [`postman/Leave_Management_System.postman_collection.json`](file:///Users/desireddymohithreddy/Library/Mobile%20Documents/com~apple~CloudDocs/Leave%20Management%20System/leave-management-system/postman/Leave_Management_System.postman_collection.json) (and synced to root [`postman_collection.json`](file:///Users/desireddymohithreddy/Library/Mobile%20Documents/com~apple~CloudDocs/Leave%20Management%20System/leave-management-system/postman_collection.json))
- Environment: [`postman/Leave_Management_System.postman_environment.json`](file:///Users/desireddymohithreddy/Library/Mobile%20Documents/com~apple~CloudDocs/Leave%20Management%20System/leave-management-system/postman/Leave_Management_System.postman_environment.json))

#### Automated Execution via Newman CLI
You can execute the entire test suite against an embedded application instance with a single command:
```bash
./run-postman-tests.sh
```
This script will:
1. Detect if the service is running, or start it automatically in the background on an isolated port.
2. Wait for `/actuator/health` to confirm the application is ready.
3. Execute Newman against all test folders and validate status codes, payload schemas, header invariants, and dynamic variable propagation.
4. Export JSON & CLI test execution reports to `target/newman-reports/`.

#### Importing into Postman Desktop
1. Open Postman.
2. Click **Import** in the top left.
3. Select `postman/Leave_Management_System.postman_collection.json` and `postman/Leave_Management_System.postman_environment.json`.
4. Select the environment **Leave Management System - Local Environment**.
5. Click **Run Collection** to execute all 56 requests sequentially.

## Security Design (Production-Ready Platform)

The platform enforces robust, server-side security using **Spring Security** and **JWT (JSON Web Tokens)** to ensure a production-ready environment.

### Authorization Flow

**Authentication** ➔ **User** ➔ **Roles** ➔ **Permissions** ➔ **Business/Data Scope** ➔ **Authorization Decision**

- **Role**: A grouping of permissions (e.g., `ADMIN`, `HR`, `MANAGER`, `EMPLOYEE`).
- **Permission**: A specific action the user is allowed to do (e.g., `LEAVE_APPROVE`, `EMPLOYEE_VIEW`).
- **Scope**: The specific data the user is allowed to operate on (e.g., A manager can only approve leave for *their own* team members).

A user is only granted access if they possess the required **Permission** AND satisfy the **Business/Data Scope** requirements.

### Key Security Features
- **Stateless Authentication & Token Lifecycle:** JWT access tokens alongside rotating refresh tokens. Dedicated endpoints for Register, Login, Refresh, Logout, and Password Change. Passwords are salted and hashed using BCrypt. Access token TTL is strictly limited to 15 minutes (`app.jwt.expirationMs=900000`).
- **Immediate Refresh Token Revocation:** Upon changing account passwords (`/api/employees/me/password` or `/api/auth/change-password`), all active refresh tokens for the user are immediately revoked in the database (`refreshTokenService.deleteByUserId`), preventing session extension.
- **Inactive Account Protection:** `JwtAuthenticationFilter` validates `userDetails.isEnabled()` on every authenticated request. Inactive accounts are immediately rejected with `401 Unauthorized` even if presenting a previously issued, unexpired access JWT.
- **Dynamic Database-Driven Permissions:** Fine-grained permissions evaluated dynamically at request time (`@PreAuthorize("hasAuthority('...')")`). Permissions can be dynamically activated/deactivated or assigned/removed with instant effect on HTTP requests.
- **Separation of Approval & Rejection:** Discrete `LEAVE_APPROVE` and `LEAVE_REJECT` permissions allow fine-grained administrative role scoping.
- **Self-Service Profile Security:** Dedicated `/api/employees/me` endpoints allow authenticated employees to view and update only allowed profile fields (`firstName`, `lastName`, `phone`). Administrative attributes (`role`, `salary`, `status`, `department`, `manager`) require `EMPLOYEE_UPDATE` permission and reject employee self-modification attempts with `403 Forbidden`.
- **Identity & Scope Enforcement:** Dynamic security service enforces data-level scoping (managers can only access their direct and indirect reporting tree). Cross-manager and cross-employee tampering attempts return `403 Forbidden`.
- **Security Audit Logging:** Comprehensive tracking of security events (`LOGIN_SUCCESS`, `LOGIN_FAILED`, `LOGOUT`, `PASSWORD_CHANGED`, `INACTIVE_USER_TOKEN`, `EXPIRED_TOKEN`, `INVALID_TOKEN`) and entity auditing (`audit_logs`) via Spring Application Events.
- **Cryptographic PII Protection & Transparent Key Rotation:** Sensitive fields (tax IDs, employee PII, medical justification) are encrypted using AES-256-GCM authenticated encryption (AEAD). The decryption engine provides multi-version backward compatibility, transparent fallback key ring (`app.security.encryption.previous-keys`), and zero-downtime ciphertext re-encryption migration (`CryptoService.rotateCiphertext`).
- **Idempotency Protection & Distributed Conflict Resolution:** Distributed `IdempotencyService` enforces unique HTTP `Idempotency-Key` headers on mutating requests (`POST`, `PUT`, `DELETE`), serializing concurrent replays with short-circuit cached responses and returning `409 Conflict` during in-flight operations.
- **Trusted Proxy CIDR Resolution & Anti-Spoofing:** `ClientIpResolver` inspects proxy chains right-to-left against configurable CIDR subnets (`SECURITY_TRUSTED_PROXIES`), discarding spoofed headers from direct untrusted clients and hardening rate-limiting / brute-force lockout mechanisms.
- **5-Pillar Rollback Safety Gate & Disaster Recovery:** Pre-switch staging database validation guarantees schema completeness, Liquibase migration parity, foreign key relational integrity, AEAD ciphertext decryptability, and zero-loss cutover.

## Features Implemented
- **Organization & Team Hierarchy:** Multi-level team tree traversal (`GET /api/managers/{id}/team-hierarchy`, `GET /api/employees/{id}/hierarchy`) with cycle protection during subordinate counting and hierarchy construction.
- **Department Hierarchy:** Complete department structure with manager mapping, member lists, and team subtrees (`GET /api/departments/{id}/hierarchy`, `GET /api/departments/hierarchy`).
- **Leave Requests & Balances:** Automated balance deduction and restoration with optimistic locking (`@Version`) preventing race conditions during concurrent approvals.
- **Leave Balances Management & Self-Service:** Complete balances CRUD and self-service retrieval (`GET /api/leave-balances/me`), yearly filtering (`?year=YYYY`), default balance initialization for all active leave types (`POST /api/leave-balances/employee/{employeeId}/initialize`), active leave type enforcement on creation, deletion protection preventing balance removal when pending or approved requests exist (`400 Bad Request`), balance consistency on creation (`total == used + available`), update validation ensuring `used + available <= total`, and synchronized `used`/`available` balance updates during approval and cancellation with optimistic concurrency (`@Version`, `OPTIMISTIC_FORCE_INCREMENT`).
- **State Machine Transitions:** Strict lifecycle transitions (`PENDING` -> `APPROVED` / `REJECTED` / `CANCELLED`) with rejection reason requirements.
- **Intelligent Date Calculations:** Automatically excludes weekends when calculating requested leave duration.
- **Leave Types Management & Protection:** Complete lifecycle management (`POST`, `GET`, `PUT`, `DELETE`, `activate`, `deactivate`) with active-status filtering (`GET /api/leave-types?active=true`), foreign key deletion protection preventing removal of leave types in active use by balances or requests (`400 Bad Request`), and strict RBAC enforcement (`LEAVE_TYPE_MANAGE`).
- **Centralized Exception Handling:** Standardized `ErrorResponseDTO` structure delivering appropriate HTTP 400, 401, 403, 404, and 409 responses.
## ER Diagrams

```text
                            ┌──────────────┐
                            │    ROLES     │
                            │──────────────│
                            │ PK id        │
                            │ name         │
                            └──────┬───────┘
                                   │
                                   │
                            ┌──────▼───────┐
                            │  USER_ROLES  │
                            │──────────────│
                            │ PK user_id   │
                            │ PK role_id   │
                            └──────┬───────┘
                                   │
                                   │
┌────────────────┐          ┌─────▼──────┐
│ REFRESH_TOKENS │          │   USERS    │
│────────────────│          │────────────│
│ PK id          │◄─────────│ PK id      │
│ user_id FK     │          │ email      │
│ token_hash     │          │ password   │
│ expires_at     │          │ active     │
│ revoked        │          └─────┬──────┘
└────────────────┘                │
                                  │ 1:1
                                  ▼
                         ┌─────────────────┐
                         │    EMPLOYEES    │
                         │─────────────────│
                         │ PK id           │
                         │ user_id FK      │
                         │ employee_code   │
                         │ department_id FK│
                         │ manager_id FK   │◄─────┐
                         │ status          │      │
                         │ salary          │      │
                         └───────┬─────────┘      │
                                 │                │
                    ┌────────────┼──────────┐     │
                    │            │          │     │
                    ▼            ▼          ▼     │
             ┌────────────┐ ┌──────────┐ ┌──────────────┐
             │DEPARTMENTS │ │  LEAVE   │ │    LEAVE     │
             │            │ │ BALANCES │ │   REQUESTS   │
             │ PK id      │ │          │ │              │
             │ name       │ │ PK id    │ │ PK id        │
             │ manager FK │ │ emp FK   │ │ emp FK       │
             │ active     │ │ type FK  │ │ type FK      │
             └────────────┘ │ year     │ │ start_date   │
                            │ total    │ │ end_date     │
                            │ used     │ │ working_days │
                            │ available│ │ status       │
                            └────┬─────┘ │ reason       │
                                 │       └──────┬───────┘
                                 │              │
                                 └──────┬───────┘
                                        ▼
                                ┌──────────────┐
                                │ LEAVE_TYPES  │
                                │──────────────│
                                │ PK id        │
                                │ name         │
                                │ default_days │
                                │ active       │
                                └──────────────┘


                         ┌────────────────┐
                         │   AUDIT_LOGS   │
                         │────────────────│
                         │ PK id          │
                         │ user_id FK     │
                         │ action         │
                         │ entity_type    │
                         │ entity_id      │
                         │ old_value      │
                         │ new_value      │
                         │ ip_address     │
                         │ timestamp      │
                         └────────────────┘
```

## API Endpoints

### 1. Authentication & Security (`/api/auth`)
- `POST /register` - Register a new employee user account
- `POST /login` - Authenticate credentials and receive access + refresh JWT
- `POST /refresh` - Rotate and issue new access & refresh tokens
- `POST /logout` - Revoke refresh token and invalidate active session
- `POST /change-password` - Change account password, immediately revoking all refresh tokens

### 2. Employees & Profiles (`/api/employees`)
- `GET /` - Search and page employees (`EMPLOYEE_VIEW`)
- `GET /{id}` - Get employee details by ID
- `POST /` - Add a new employee
- `PUT /{id}` - Update full employee record (Administrative, requires `EMPLOYEE_UPDATE`)
- `DELETE /{id}` - Delete employee record
- `PATCH /{id}/status` - Update employee status (`ACTIVE` / `INACTIVE`)
- `PATCH /{id}/manager` - Assign reporting manager (with circular reference detection)
- `PATCH /{id}/role` - Assign role to employee
- `PUT /{id}/department` - Transfer employee to a department
- `GET /employees/department/{id}` removed; use `GET /api/departments/{id}/employees` (Departments controller below)
- `GET /me` - Retrieve authenticated user's profile
- `PUT /me/profile` - Update authenticated user's permitted fields (`firstName`, `lastName`, `phone`)
- `PUT /{id}/profile` - Self-service profile update by ID (only allowed for self)
- `PUT /me/password` - Update authenticated user's password (canonical endpoint; `POST /me/change-password` also active)
- `GET /me/hierarchy` - Retrieve current employee's upward reporting chain and direct reports
- `GET /{id}/hierarchy` - Retrieve employee hierarchy (requires self, manager-of, or admin scope)

### 3. Managers & Teams (`/api/managers`)
- `GET /me/team` - Retrieve authenticated manager's direct team members
- `GET /{id}/team` - Retrieve team members of manager ID (strictly isolated across managers)
- `GET /me/team-hierarchy` - Retrieve authenticated manager's complete team tree with cycle protection
- `GET /{id}/team-hierarchy` - Retrieve team tree for manager ID (manager-isolated, requires authorization)
- `GET /me/leave-requests` - Retrieve paginated leave requests scoped to authenticated manager's team

### 4. Departments (`/api/departments`)
- `GET /` - Get all departments
- `GET /{id}` - Get department by ID
- `GET /{id}/employees` - Get all employees in a department
- `POST /` - Add a new department
- `PUT /{id}` - Update department details
- `PATCH /{id}/manager` - Assign department manager
- `DELETE /{id}` - Delete a department
- `GET /{id}/hierarchy` - Get department hierarchy with manager, employees, and team tree (`DEPARTMENT_VIEW`)
- `GET /hierarchy` - Get hierarchy trees for all departments (`DEPARTMENT_VIEW`)

### 5. Roles & Dynamic Permissions (`/api/roles`, `/api/permissions`)
- `GET /api/roles` - Get all system roles
- `GET /api/roles/{id}/permissions` - Get all permissions assigned to a role
- `PUT /api/roles/{id}/permissions` - Replace role permissions (transactional validation against invalid IDs)
- `POST /api/roles/{id}/permissions/{permissionId}` - Add a permission to a role
- `DELETE /api/roles/{id}/permissions/{permissionId}` - Remove a permission from a role
- `GET /api/permissions` - Get all system permissions
- `PATCH /api/permissions/{id}/status` - Activate/deactivate dynamic permission status

### 6. Leave Types (`/api/leave-types`)
- `GET /` - Get all active/available leave types
- `GET /{id}` - Get leave type by ID
- `POST /` - Create a new leave type
- `PUT /{id}` - Update a leave type
- `PATCH /{id}/status` - Activate or deactivate a leave type
- `DELETE /{id}` - Delete a leave type

### 7. Leave Balances (`/api/leave-balances`)
- `GET /me` - Retrieve authenticated employee's balances (`?year=YYYY`)
- `GET /employee/{employeeId}` - Get leave balances for a specific employee
- `POST /` - Manually create a leave balance entry
- `PUT /{id}` - Adjust leave balance totals
- `DELETE /{id}` - Delete unused leave balance record
- `POST /employee/{employeeId}/initialize` - Initialize annual leave quotas (`?year=YYYY`) for an employee

### 8. Leave Requests (`/api/leave-requests`)
- `GET /me` - Get paginated leave requests submitted by the authenticated employee
- `GET /check-overlap` - Pre-check overlap conflicts (`?startDate=...&endDate=...`)
- `GET /{id}` - Get leave request by ID (enforces self / manager-of data scope)
- `GET /{id}/signoffs` - Retrieve dual-approval audit sign-offs for leave request ID
- `GET /employee/{employeeId}` - Get leave requests for employee (scoped to employee or their manager)
- `GET /status/{status}` - Filter organization leave requests by status (`LEAVE_VIEW_ALL`)
- `GET /` - List all leave requests (requires `LEAVE_VIEW_ALL`)
- `POST` `/` - Submit a new leave request (validates balance, overlap, weekends, optional `requiresDualApproval`, `Idempotency-Key`)
- `PUT /{id}/approve` - Approve a leave request (single-stage or dual-approval Stage 1/2)
- `PUT /{id}/reject` - Reject a leave request with mandatory reason (`LEAVE_REJECT`)
- `PUT /{id}/cancel` - Cancel a leave request (restoring leave balance quota if approved)

---

## CI/CD Pipeline (GitHub Actions)

The repository features a full-stack **7-job** automated CI/CD pipeline ([`.github/workflows/ci.yml`](.github/workflows/ci.yml)) including `build-and-test`, `postgres-integration-tests` (`63/63`), `frontend-tests` (`tsc --noEmit`, `e2e:typecheck`, `77/77` Vitest, `vite build`, `verify:build`), `postman-api-tests` (`56` requests / `102` assertions), `docker-build-and-security` (backend + unprivileged Nginx frontend images with Trivy audit), `docker-compose-e2e` (live Postgres + Spring Boot + Nginx SPA/API proxy + `6/6` Playwright Chromium E2E), and `publish-image` on pushes to `main` (latest `7/7` green Run [`51371835336`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/51371835336)). See [`PHASE_14_FINAL_RELEASE_CERTIFICATION_REPORT.md`](PHASE_14_FINAL_RELEASE_CERTIFICATION_REPORT.md), [`frontend/DEPLOYMENT_CICD_GUIDE.md`](frontend/DEPLOYMENT_CICD_GUIDE.md), and [`ARCHITECTURE_AND_API_DOCUMENTATION.md`](ARCHITECTURE_AND_API_DOCUMENTATION.md).

```
┌───────────────────────────────────────────────────────────────────────────────────┐
│                         GitHub Actions CI/CD Pipeline                             │
└─────────────────────────┬──────────────────────────────┬──────────────────────────┘
                          │                              │
                          ▼                              ▼
        ┌──────────────────────────────────┐   ┌──────────────────────────────────┐
        │ 1. Backend Build & Regression    │   │ 2. Frontend Typecheck, Vitest,   │
        │    Maven Compile & Tests (PG 15) │   │    Vite Build & Secret Scan      │
        │    Surefire Test Reports         │   │    frontend-dist Artifact        │
        └─────────────────┬────────────────┘   └─────────────────┬────────────────┘
                          │                                      │
          ┌───────────────┴───────────────┐                      │
          ▼                               ▼                      │
┌──────────────────────────┐   ┌──────────────────────────┐      │
│ 3. Postman API Contract  │   │ 4. Docker Security Audit │      │
│    Newman Suite          │   │    Backend + Nginx FE    │      │
│    102+ Assertions       │   │    Non-Root + Trivy Scan │      │
└─────────┬────────────────┘   └──────────┬───────────────┘      │
          │                               │                      │
          │                               ▼                      │
          │                    ┌──────────────────────────┐      │
          │                    │ 5. Docker Compose E2E    │      │
          │                    │    Postgres + App +      │      │
          │                    │    Nginx SPA/API Proxy   │      │
          │                    └──────────┬───────────────┘      │
          │                               │                      │
          └───────────────────────┬───────┴──────────────────────┘
                                  │ (push to main / master)
                                  ▼
                 ┌──────────────────────────────────┐
                 │ 6. Publish Backend Image to GHCR │
                 │    ghcr.io/repository:latest     │
                 │    ghcr.io/repository:<sha>      │
                 └──────────────────────────────────┘
```

### Automated Stages:
1. **Build & Automated Tests (`build-and-test`)**: Compiles Java 21 backend, runs JUnit unit & integration tests against PostgreSQL 15, and archives Surefire reports.
2. **Frontend CI Validation (`frontend-tests`)**: Runs TypeScript compilation check (`tsc --noEmit` & `npm run e2e:typecheck`), Vitest + React Testing Library (`npm test`), same-origin Vite production build (`VITE_API_BASE_URL=/ npm run build`), bundle secret/origin leak verification (`verify:build`), and archives `frontend-dist`.
3. **Postman API Contract Testing (`postman-api-tests`)**: Executes Newman contract verification against the live Spring Boot service.
4. **Docker Build & Security Audit (`docker-build-and-security`)**: Builds both backend and non-root Nginx frontend images, checks runtime non-root execution, and runs Trivy CVE scans.
5. **Docker Compose E2E Deployment Validation (`docker-compose-e2e`)**: Starts `db` + `app` + `frontend`, executes [`validate-docker-deployment.sh`](validate-docker-deployment.sh), validates live SPA fallback & `/api/*` proxy connectivity through Nginx (`http://localhost:3000`), and runs the Playwright Chromium E2E + WCAG accessibility suite against the containerized stack.
6. **Publish to GitHub Container Registry (`publish-image`)**: Publishes backend container images to GHCR on `main` / `master` pushes after backend, Newman, Compose E2E, and frontend jobs all pass.
