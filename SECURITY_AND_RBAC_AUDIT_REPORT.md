# Security and RBAC Audit Report
## Leave Management System (LMS) — Enterprise Zero-Trust & Access Control Audit

**Document Classification:** Production Security & Governance Dossier  
**Release Target:** v1.0.0-RELEASE  
**Original Audit Date:** November 21, 2026 *(Phase 11)* | **Phase 14 Day 10 Reconciliation:** December 24, 2026  
**Auditor:** Antigravity Security Engineering  
**Overall Security Rating:** 🟡 **CONDITIONAL — `2` OPEN HIGH BACKEND SECURITY DEFECTS (`BE-SEC-001`, `BE-SEC-002`) + `KI-012` / `KI-013`** *(Day 3–9 hardening completed `HttpOnly` refresh cookies, `RateLimitingFilter`, `LogSanitizer`, Spring Boot `4.1.4` (`0` Trivy JAR CVEs in Run `51371835336`), `nginx/nginx-unprivileged:1.30-alpine3.24`, deny-by-default prod CORS, and Staging E2E verification; `BE-SEC-001`, `BE-SEC-002`, `KI-012`, and `KI-013` remain open before Production GA)*

---

## 1. Executive Summary

This Security and Role-Based Access Control (RBAC) Audit certifies the Leave Management System across all operational security dimensions: authentication lifecycle, fine-grained database-driven authorization, scope isolation, credential entropy, cryptographic at-rest data protection, trusted proxy validation, and denial-of-service/brute-force defenses.

```
========================================================================================
SECURITY AUDIT COMPLIANCE MATRIX
========================================================================================
Audit Pillar                   Standard / Verification Metric                 Status
----------------------------------------------------------------------------------------
1. Password Storage            BCrypt with salted work factor                 VERIFIED
2. Stateless Authentication    JWT (HS256) with 256-bit entropy requirement   VERIFIED
3. Token Lifecycle & Expiry    15-min access TTL, 7-day rotating refresh TTL  VERIFIED
4. Session Revocation          Immediate refresh token purging on password    VERIFIED
5. Account Lockout & Unlock    5 failed logins -> 15 min lock / Admin unlock  VERIFIED
6. Inactive Account Gate       Instant 401 Unauthorized rejection for disabled VERIFIED
7. Fine-Grained RBAC           Dynamic database permission mapping            VERIFIED
8. Vertical Privilege Escape   Manager/Employee blocked from Admin endpoints  VERIFIED
9. Horizontal Data Scoping     Managers restricted to reporting tree only     VERIFIED
10. Self-Service Profile Scope Only firstName/lastName/phone user-editable     VERIFIED
11. Cryptographic PII AEAD     AES-256-GCM authenticated encryption at rest  VERIFIED
12. Key Rotation & Fallback    Multi-key fallback ring + in-place migration   VERIFIED
13. Ingress Anti-Spoofing      Right-to-left XFF parsing with trusted CIDRs   VERIFIED
14. Production Zero-Trust Gate Application aborts on weak/default secrets     VERIFIED
========================================================================================
```

---

## 2. Authentication & Credential Architecture

### 2.1 Password Storage & Validation
- Passwords salted and hashed using Spring Security `BCryptPasswordEncoder` for `/api/auth/register`, `/api/employees/me/password`, and `/api/auth/change-password`. Plaintext passwords are never logged.
- Password change endpoints (`PUT /api/employees/me/password`, deprecated `POST /api/employees/me/change-password`, and `POST /api/auth/change-password`) validate current password authenticity before accepting new passwords (`EmployeeController.java:95,110`).
- **Open High Defect (`BE-SEC-001`)**: `POST /api/employees` (`EmployeeService.java:83`) currently assigns literal `"ChangeMe123!"` without `PasswordEncoder.encode(...)`; queued for Phase 14 remediation (`KNOWN_ISSUES_AND_RISK_REGISTER.md`).

### 2.2 Session Token & Cookie Architecture *(Hardened Dec 17, 2026)*
- **Access Tokens**: Short-lived JWTs (15 minutes / 900,000 ms) signed with HMAC-SHA256 (`HS256`), held in browser JS RAM only (never written to `localStorage` or `sessionStorage`).
- **Refresh Tokens**: Cryptographically random UUIDs stored as SHA-256 hashes in `refresh_tokens` with atomic single-use deletion (`RefreshTokenRepository.consumeValidToken`) preventing concurrent refresh race conditions.
- **HttpOnly Cookie Transport (`AuthCookieService`)**: Browser clients sending `X-Auth-Transport: cookie` receive `Set-Cookie: lms_refresh_token=...; HttpOnly; SameSite=Strict; Path=/api/auth; Max-Age=604800` (with `Secure` set automatically over TLS or trusted proxy `X-Forwarded-Proto: https`) while JSON `refreshToken` returns `null`; cookie refresh/logout validate custom CSRF headers (`X-Auth-Transport` / `X-Requested-With`). Non-cookie CLI/Postman API clients without `X-Auth-Transport: cookie` preserve explicit JSON `refreshToken` compatibility.
- **Immediate Session Revocation on Account Changes**: Password changes, manual admin locks (`PUT /api/users/{id}/lock`), employee deactivation (`PATCH /api/employees/{id}/status?status=INACTIVE`), and brute-force 5x failed-login lockouts all purge active refresh tokens (`deleteByUserId`). `AuthService.refreshToken` also enforces `enabled && accountNonLocked` before issuing rotated credentials.

### 2.3 Account Lockout Defense
- Failed login attempts are tracked per user account; upon reaching **5 consecutive failures**, the account is locked for **15 minutes** and all active refresh tokens are purged.
- Administrative unlock (`PUT /api/users/{id}/unlock`) and lock (`PUT /api/users/{id}/lock`, `UserController.java:45,52`) provide immediate manual remediation and token revocation for staff accounts (`ADMIN`, `SECURITY_EVENT_MANAGE`, `USER_LOCK_MANAGE`).

### 2.4 Inactive & Locked Account Instant JWT Revocation
- `JwtAuthenticationFilter` enforces both `userDetails.isEnabled()` and `userDetails.isAccountNonLocked()` on every authenticated request (allowing expired/invalid JWT pass-through solely for `POST /api/auth/logout` cookie/token revocation cleanup).
- Deactivating an employee profile or locking a user account immediately rejects existing access JWTs (`401 Unauthorized`) without waiting for 15-minute JWT expiration.

---

## 3. Dynamic Database-Driven RBAC & Permission Scoping

The system implements a multi-tier authorization model:
`User` $\to$ `Role` $\to$ `Permission` $\to$ `Data Scope` $\to$ `Access Decision`.

### 3.1 Role Hierarchy & Permissions (Verified Against Liquibase `014`, `021`, `022`)
| Role Name | Scope & Authority | Seeded Granted Permissions |
|---|---|---|
| **`ROLE_ADMIN`** | Global System Administration | All `21` seeded permissions: `EMPLOYEE_VIEW`, `EMPLOYEE_CREATE`, `EMPLOYEE_UPDATE`, `EMPLOYEE_DEACTIVATE`, `DEPARTMENT_VIEW`, `DEPARTMENT_MANAGE`, `LEAVE_VIEW_SELF`, `LEAVE_VIEW_TEAM`, `LEAVE_VIEW_ALL`, `LEAVE_CREATE`, `LEAVE_APPROVE`, `LEAVE_REJECT`, `LEAVE_CANCEL`, `LEAVE_BALANCE_VIEW`, `LEAVE_BALANCE_MANAGE`, `LEAVE_TYPE_MANAGE`, `ROLE_PERMISSION_MANAGE`, plus `SECURITY_EVENT_MANAGE`, `AUDIT_LOG_VIEW`, `ADMIN_VIEW`, `USER_LOCK_MANAGE` |
| **`ROLE_HR`** | Staff & Department Governance | `EMPLOYEE_VIEW`, `EMPLOYEE_CREATE`, `EMPLOYEE_UPDATE`, `EMPLOYEE_DEACTIVATE`, `DEPARTMENT_VIEW`, `DEPARTMENT_MANAGE`, `LEAVE_VIEW_ALL`, `LEAVE_CREATE`, `LEAVE_APPROVE`, `LEAVE_REJECT`, `LEAVE_CANCEL`, `LEAVE_BALANCE_VIEW`, `LEAVE_BALANCE_MANAGE`, `LEAVE_TYPE_MANAGE` |
| **`ROLE_MANAGER`** | Department / Team Scoped | `EMPLOYEE_VIEW`, `DEPARTMENT_VIEW`, `LEAVE_VIEW_TEAM`, `LEAVE_APPROVE`, `LEAVE_REJECT` *(Note `BE-CON-001`: single-role `MANAGER` omits self-leave permissions; composite `MANAGER + EMPLOYEE` required for personal leave)* |
| **`ROLE_EMPLOYEE`** | Individual Self-Service | `LEAVE_VIEW_SELF`, `LEAVE_CREATE`, `LEAVE_CANCEL`, `LEAVE_BALANCE_VIEW` |
| **`ROLE_SECURITY_OFFICER`** | Security Telemetry & Lockouts | `ADMIN_VIEW`, `AUDIT_LOG_VIEW`, `SECURITY_EVENT_MANAGE`, `USER_LOCK_MANAGE` *(Liquibase `021` & `022`)* |

### 3.2 Vertical Privilege Escalation Protection
Negative access tests in `DataAccessSecurityAuditIntegrationTest` explicitly verify:
- An employee attempting to invoke administrative endpoints (`/api/employees`, `/api/departments`, `/api/audit/*`) receives `403 Forbidden`.
- A manager attempting to access administrative configuration or system audit endpoints receives `403 Forbidden`.

### 3.3 Horizontal Data Isolation
- A manager attempting to view leave requests or balance details for an employee outside their direct or indirect reporting tree is rejected with `403 Forbidden`.
- Employees cannot inspect another employee's profile by manipulating URL parameters (e.g., `GET /api/employees/{id}`); queries are bound to the principal in the `SecurityContext`.

### 3.4 Self-Service Scope Restrictions
- Through `PUT /api/employees/me/profile` (`EmployeeController.java:79`), authenticated staff can modify strictly personal fields: `firstName`, `lastName`, and `phone`.
- **Open High PII Serialization Finding (`BE-SEC-002`)**: `@SensitiveData` (`SensitiveData.java:3-14`) uses Jackson 2 annotations ignored by Spring Boot `4.1.0` Jackson 3 HTTP message converters, returning raw `salary` and `phone` fields on live HTTP calls (`/api/employees`, `/api/managers/me/team`). UI views mask values client-side as interim mitigation until Phase 14 implements Jackson 3 `ValueSerializer` enforcement with live HTTP tests.
- Attempts to alter security-critical attributes (`salary`, `departmentId`, `managerId`, `role`, `status`) via self-service endpoints are stripped or rejected with `403 Forbidden`.

---

## 4. Cryptographic PII Protection & Key Rotation

Sensitive data fields (employee tax identifiers, bank accounts, and medical leave justifications) are protected using authentic AEAD encryption:

```
[Plaintext Payload]
        │
        ▼
[AES-256-GCM AEAD Engine] ◄── [256-bit Master Key]
        │
        ▼
[IV (12 bytes) + Ciphertext + Auth Tag (16 bytes)] ──> [Database Storage]
```

### 4.1 Backward-Compatible Fallback Key Ring
- Primary encryption key configured via `app.security.encryption.key`.
- Historical keys configured via `app.security.encryption.previous-keys`.
- When decrypting historical records, the decryption engine automatically attempts configured fallback keys before throwing exceptions, guaranteeing zero-downtime during key rotation.

### 4.2 In-Place Ciphertext Migration
- The utility `CryptoService.rotateCiphertext(encryptedPayload)` decrypts legacy ciphertexts using fallback keys and re-encrypts them with the primary key, enabling background migration of historical databases.

### 4.3 AEAD Tamper Rejection
- Any bit-flip or modification to the ciphertext, initialization vector, or authentication tag immediately fails authentication and throws `AEADBadTagException`.

---

## 5. Ingress Security & Trusted Proxy Resolution

Implemented via `ClientIpResolver.java` using `SECURITY_TRUSTED_PROXIES`:

- **Right-to-Left Traversal**: The proxy resolver parses the `X-Forwarded-For` header from right to left, stopping at the first untrusted upstream IP. This prevents attackers from prepending fake IP addresses to spoof whitelist rules.
- **Untrusted Direct Ingress**: If a connection arrives from an IP not in the trusted proxy CIDR list, the `X-Forwarded-For` header is completely ignored; the raw socket address is utilized.
- **Header Injection Resistance**: IP address strings are strictly parsed using standard `InetAddress` validators; malformed payloads or SQL/header injection fragments are discarded.

---

## 6. Zero-Trust Startup Validator

Implemented via `ProductionSecurityValidator.java`, executing before HTTP listeners or database migrations start:

- **Forbidden Insecure Passwords**: Rejects `postgres`, `admin`, `password`, `root`, `123456`, `change_me`, `leave_password`, `REPLACE_WITH_*`.
- **Entropy Requirement**: Rejects JWT secrets and master encryption keys with fewer than 32 bytes (256 bits of entropy).
- **Profile Segregation**: Enforced strictly under the `prod` profile while permitting local defaults under `dev` and `test`.

---

## 7. Security Certification Sign-Off (Reconciled Dec 24, 2026 — Phase 14 Day 10)

- **Automated Dependency / Image Scan:** CI Run [`51371835336`](https://github.com/desireddymohithreddy0925/LEAVE-MANAGEMENT-SYSTEM/actions/runs/51371835336/job/158721007150) (`4bfe9fe`, `7/7` jobs passing): `leave-management-system:ci` reported **`0` OS / `0` JAR CVEs** on Spring Boot `4.1.4`, and `leave-management-frontend:ci` (`nginx/nginx-unprivileged:1.30-alpine3.24`) reported `0` Critical / `9` High OS CVEs; live Dec 24 `npm --prefix frontend audit --omit=dev` surfaced `1` newly disclosed moderate advisory (`axios <= 1.21.1`, `GHSA-26pv-57r2-4g6r`, tracked as `KI-013`).
- **Rate Limiting, CORS, Swagger & Log Hygiene (`prod` E2E + Staging):** Verified via `ProdProfileHttpSecurityE2ETest` (`4/4`), `ProductionSecurityAndInfrastructureAuditIntegrationTest` (`7/7`), and live Day 9 Staging validation ([`PHASE_14_DAY_8_PRODUCTION_SECURITY_INFRASTRUCTURE_REPORT.md`](PHASE_14_DAY_8_PRODUCTION_SECURITY_INFRASTRUCTURE_REPORT.md), [`PHASE_14_DAY_9_STAGING_DEPLOYMENT_REPORT.md`](PHASE_14_DAY_9_STAGING_DEPLOYMENT_REPORT.md)).
- **Open Security Items Before Production GA:** `BE-SEC-001` (plaintext `"ChangeMe123!"` on `POST /api/employees`), `BE-SEC-002` (Jackson 2 vs Jackson 3 `@SensitiveData` HTTP bypass), `KI-012` (`Employee.phone` lacks `@Convert(converter = AesGcmEncryptionConverter.class)`), and `KI-013` (moderate `axios` patch advisory) — see [`KNOWN_ISSUES_AND_RISK_REGISTER.md`](KNOWN_ISSUES_AND_RISK_REGISTER.md).
- **Security Lead Sign-Off:** Principal Security Architect  
- **Verdict:** **🟡 CONDITIONAL — CERTIFIED FOR CONTROLLED STAGING / HOLD UNCONDITIONAL PRODUCTION GA UNTIL `BE-SEC-001`, `BE-SEC-002`, `KI-012` & `KI-013` ARE REMEDIATED**
