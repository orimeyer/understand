# 🌐 Endpoint Deep Dive: /auth/google (POST)

**File Location:** `src/auth/auth.controller.ts`
**Purpose:** This is the primary entry point for a new user attempting to log in using their Google identity. It acts as an OAuth callback processor, exchanging platform-specific credentials for internal application tokens.

### 🔒 Security & Logic Deep Dive
The success of this endpoint relies on a complex coordination between external APIs and core security services:

1.  **Token Validation:** The input token must be validated against Google's API using the `google-verifier` utility (external dependency).
2.  **User Synchronization:** Upon successful validation, it calls **`AuthService.loginWithGoogle()`**. This service method executes critical logic found in **`src/users/users.service.ts`**:
    *   It attempts to find an existing user using the Google ID (`uid`).
    *   If no user exists, it uses `findOrCreateFromGoogleProfile` to create a new record while preserving necessary email or user details from the profile payload.

### 🛠️ Implementation Details
*   **Method Signature:** `POST /auth/google`
*   **Authentication Required:** No (Public - Publicly accessible OAuth callback)
*   **Request Body Contract:** Requires a body conforming to `GoogleLoginDto`, containing the Google-issued ID token string.
*   **Execution Flow:** The controller extracts the token, passes it to the service layer, which handles the user finding/creating and then proceeds to token issuance.

### 📚 Contract & Data Flow
*   **Input:** Must provide a valid Google credential payload (`GoogleLoginDto`).
*   **Output (Success - Status 200):** Returns an `AuthResponseDto`, containing:
    *   `accessToken`: The JWT for immediate use.
    *   `refreshToken`: The refresh token to be stored and used later.
    *   `userSummary`: A read-only summary of the user's persistent data (e.g., name, email).
*   **Failure Handling:** Catches errors during external verification (invalid Google token) or internal service failures (database connectivity), returning a clear `401 Unauthorized` or `5xx` error with specific guidance.

### 🔗 Cross-Reference Dependencies
This endpoint is the central point of interaction between external identity providers and the application's core user persistence logic (`UsersService`). It directly relies on secure token generation primitives from **`src/common/crypto/token.util.ts`** when issuing new session credentials.