# 🔄 Endpoint Deep Dive: /auth/refresh (POST)

**File Location:** `src/auth/auth.controller.ts`
**Purpose:** This endpoint facilitates maintaining a continuous user session without forcing users to log in again by exchanging an old, valid refresh token for a new pair of access and refresh tokens. **This is a critical security workflow.**

### 🛡️ Security Deep Dive: Refresh Token Rotation
The key business requirement handled here is **Refresh Token Rotation**. This technique ensures that if an old token leaks, its utility is minimized because the associated "family" of tokens is immediately invalidated upon use (the *Single-Use* principle).

1.  **Token Validation:** The service validates the provided refresh token against stored records in conjunction with Google's claims to ensure it hasn't been blacklisted or already used.
2.  **Security Check (`src/auth/auth.service.ts`):** Before any new tokens are issued, the system performs checks (including handling multiple potential database index ambiguities) and commits to revoking *all* existing refresh tokens linked to the user ID. This prevents replay attacks.
3.  **Token Issuance:** A brand-new set of JWTs is signed using securely generated secrets sourced from **`src/config/configuration.ts`**.

### 🛠️ Implementation Details
*   **Method Signature:** `POST /auth/refresh`
*   **Authentication Required:** No (Public - Requires only a valid, unexpired refresh token).
*   **Request Body Contract:** Must conform to `RefreshDto`, which contains the opaque refresh token string.
*   **Execution Flow:** Controller receives the old token $\rightarrow$ Service validates and checks for reuse $\rightarrow$ Service invalidates the entire token family $\rightarrow$ New tokens are generated and returned.

### 📚 Contract & Data Flow
*   **Input:** An expired or near-expiry refresh token string (`RefreshDto`).
*   **Output (Success - Status 200):** A new `AuthResponseDto`, containing a fresh set of access and refresh tokens, allowing the client to continue seamlessly.
*   **Failure Handling:** Returns an error if the token is found to be invalid, expired, or — most critically — **already used/revoked**, triggering immediate security alerts.

### 🔗 Cross-Reference Dependencies
This workflow relies heavily on:
1.  The hashing and generation utilities in **`src/common/crypto/token.util.ts`** (Argon2id).
2.  Configuration secrets for JWT signing from **`src/config/configuration.ts`**.
3.  User record integrity maintained by `UsersService`.