# 🛡️ Project Overview: Yaniv Backend API Architecture Documentation

This document provides an exhaustive, layered view of the backend API's architecture. It is designed to serve as the single source of truth for understanding how any given endpoint operates—from the initial HTTP request through all core business logic, data access, and security checks.

## 🔄 High-Level Request Flow

A typical inbound request follows a defined pipeline:
1.  **Client Request:** Initiates an HTTP call (e.g., `POST /auth/google`).
2.  **Middleware & Startup (`src/main.ts`, `ormconfig.ts`):** The application is initialized. Core middleware like CORS, global logging interceptors, and authentication guards (defined in `src/common/index.ts`) process the request first. Crucially, database connections are established here via **`ormconfig.ts`**, ensuring all subsequent operations have a live connection pool.
3.  **Routing & Controller Layer:** The request hits the specific controller (`src/auth/auth.controller.ts`). This layer is responsible for validating input (using DTOs like `RefreshDto`) and mapping HTTP verbs to service calls. **Example:** A `POST` to `/auth/google` triggers a call to `AuthService.loginWithGoogle()`.
4.  **Service Business Logic Layer (`src/service/*.ts`):** The controller delegates all core logic to the appropriate service (e.g., `AuthService` or `UsersService`). This is where business rules live, such as:
    *   Token generation and validation within `AuthService`.
    *   Complex merging of external profiles with internal data in `UsersService.findOrCreateFromGoogleProfile()`.
5.  **Utility/Infrastructure Layer:** Critical security or infrastructure tasks are offloaded to utility modules, such as cryptographic hashing performed by **`src/common/crypto/token.util.ts`**.

## 🔒 Core Domain Deep Dive: Authentication & User Management

The two most critical operational domains are User Identity and Session Management.

### A. User Identity (`src/users/*`)
This domain manages the canonical `UserEntity`.
*   **Data Model:** The `UserEntity` in **`src/users/entities/user.entity.ts`** defines the database structure, ensuring consistency for fields like `uid`, `email`, and `provider`.
*   **Business Logic (`src/users/users.service.ts`):** The system ensures user integrity via methods like `findOrCreateFromGoogleProfile`. This logic handles necessary fallback mechanisms (e.g., preserving an existing email even if the Google profile updates a name).

### B. Session and Access Control (`src/auth/*`)
This domain manages the entire token lifecycle, which is arguably the most security-critical part of the application.
*   **Service Core:** **`src/auth/auth.service.ts`** orchestrates all token actions:
    1.  **Login Flow (`loginWithGoogle`):** Calls external verifiers and coordinates user record creation via `UsersService`.
    2.  **Refresh Cycle (`refresh`):** Implements robust security logic to detect **refresh token reuse**. If a refresh token is used, the service revokes *all* associated tokens (the "token family") before issuing a new set, effectively locking out any leaked/stolen tokens.
*   **Security Primitives:** All raw refresh tokens are hashed using **Argon2id** (defined in `src/common/crypto/token.util.ts`). This hashing is configured with high costs (19 MiB memory, 2 passes) to make brute-forcing prohibitively expensive.

## ✨ API Contracts & Client Facing Layer
The contracts for data exchange are formally defined in the Data Transfer Objects (DTOs):
*   **`src/auth/dto/auth-response.dto.ts`**: Defines the expected payload upon successful authentication, including both access and refresh tokens.
*   **API Controllers:** The controllers (`src/app.controller.ts`, `src/auth/auth.controller.ts`) act as the API gateway, translating HTTP verbs into service method calls while enforcing input contracts using these DTOs.

## 💡 Exhaustive Coverage Guarantee
The documentation for every endpoint will cross-reference:
1.  **Contract:** Which DTO is used for request/response (e.g., `RefreshDto`).
2.  **Execution:** Which controller method handles the route (`src/auth/auth.controller.ts`).
3.  **Logic:** The exact service methods that execute the business logic (`AuthService` $\rightarrow$ Token hashing or `UsersService` $\rightarrow$ Profile merging).

This multi-layered cross-referencing ensures that any question about "Why can't I log in?" can be answered by pointing to a failure in token validation, and "What does this user get back on success?" can be answered by citing the specific DTO contract.