/**
 * Stable machine-readable error codes returned to clients in the error envelope.
 * snake_case per `front_contract.md` §4. Adding a new error: append here, never inline a string.
 */
export enum ErrorCode {
  // ── Generic ────────────────────────────────────────────────────────────
  InvalidRequest = 'invalid_request',
  Unauthenticated = 'unauthenticated',
  InternalError = 'internal_error',

  // ── Auth ───────────────────────────────────────────────────────────────
  InvalidGoogleToken = 'invalid_google_token',
  InvalidRefreshToken = 'invalid_refresh_token',
  AccountDisabled = 'account_disabled',

  // ── Health ─────────────────────────────────────────────────────────────
  ServiceUnavailable = 'service_unavailable',

  // ── Lobbies ────────────────────────────────────────────────────────────
  LobbyNotFound = 'lobby_not_found',
  LobbyFull = 'lobby_full',
  LobbyAlreadyStarted = 'lobby_already_started',
  AlreadyInLobby = 'already_in_lobby',
  NotHost = 'not_host',
  NotInLobby = 'not_in_lobby',
}
