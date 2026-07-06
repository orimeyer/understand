# 👤 Endpoint Deep Dive: /auth/me (GET)

**File Location:** `src/auth/auth.controller.ts`
**Purpose:** Provides a simple, secure means for an already authenticated user to retrieve their own canonical profile data directly from the API. This endpoint verifies the current session's identity and provides client-side confirmation of the associated user record.

### 🛡️ Security & Logic Deep Dive
The security model is paramount here:
1.  **Authorization Guard:** The use of `@ApiBearerAuth()` ensures that the request cannot proceed without a valid, non-expired Bearer Token (JWT). This token's validity is guaranteed by prior checks in the `/auth/google` or `/auth/refresh` endpoints.
2.  **Identity Resolution:** The framework leverages the **`@CurrentUser()` decorator** to inject the identity payload decoded from the JWT directly into the controller method, bypassing explicit database lookup *for identification*.
3.  **Data Presentation:** While authentication proves *who* the user is, fetching `/auth/me` often triggers a final read from `UsersService` via internal calls to ensure all mutable fields (like name updates) are retrieved and presented in the official DTO structure.

### 🛠️ Implementation Details
*   **Method Signature:** `GET /auth/me`
*   **Authentication Required:** Yes (Bearer Token)
*   **Request Body Contract:** None. The token's validity is sufficient.
*   **Execution Flow:** Guard checks $\rightarrow$ Controller reads the user ID from the context $\rightarrow$ Service retrieves and formats the complete, public-facing profile data.

### 📚 Contract & Data Flow
*   **Input:** Valid Bearer Token in the Authorization header.
*   **Output (Success - Status 200):** Returns a lightweight but comprehensive `userSummary` object detailing the user's non-sensitive profile information (name, email, etc.). This is defined by **`src/auth/dto/auth-response.dto.ts`**.
*   **Failure Handling:** If no valid token is present or if the token has expired/been revoked, a `401 Unauthorized` response is mandatory.

### 🔗 Cross-Reference Dependencies
Relying on:
*   The JWT signing secrets in **`src/config/configuration.ts`**.
*   The User's persistent record managed by **`UsersService`** which reads from the **`UserEntity`**.