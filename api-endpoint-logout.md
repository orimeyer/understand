# 🚪 Endpoint Deep Dive: /auth/logout (POST)

**File Location:** `src/auth/auth.controller.ts`
**Purpose:** Provides a mechanism for clients to explicitly and securely terminate all active sessions associated with their user account by revoking refresh tokens on the backend. This is an essential feature for security compliance, allowing users to "Log out of all devices."

### 🛡️ Security & Logic Deep Dive: Token Revocation
This endpoint does not just invalidate the current token; it must perform a cascade revocation across the entire active token family.

1.  **Authorization Guard:** Requires a valid Bearer Token (`@ApiBearerAuth()`) to confirm *which* user account is requesting the logout action.
2.  **Token Revocation Logic:** The controller delegates to `AuthService.revokeAllTokens(userId)`. This service method uses database lookups (scoped by the authenticated user's ID) to find and mark all related refresh tokens as invalid or deleted, preventing their reuse even if they were previously compromised or leaked.
3.  **Idempotency:** The process must be idempotent; calling logout multiple times should result in no error but a confirmed successful state change (all tokens remain revoked).

### 🛠️ Implementation Details
*   **Method Signature:** `POST /auth/logout`
*   **Authentication Required:** Yes (Bearer Token)
*   **Request Body Contract:** None. The user's identity is derived solely from the valid Bearer Token in the Authorization header.
*   **Execution Flow:** Authenticate $\rightarrow$ Extract User ID $\rightarrow$ Call `AuthService` to wipe associated tokens from the persistence layer.

### 📚 Contract & Data Flow
*   **Input:** Valid Bearer Token (source of truth for user identity).
*   **Output (Success - Status 200):** A simple success message or an empty body, confirming that all session tokens have been successfully invalidated on the server side. **No credentials are returned.**
*   **Failure Handling:** Failure occurs if no active tokens can be found or if the token used for authorization has already expired/been revoked, requiring proper error signaling to the client application.

### 🔗 Cross-Reference Dependencies
Directly interacts with:
1.  The current user's identity derived from the JWT.
2.  The persistence layer logic within **`AuthService`**, which must interact with the `RefreshTokenEntity`.
3.  Configuration secrets in **`src/config/configuration.ts`** to ensure the correct token lifetime policies are applied during revocation checks.