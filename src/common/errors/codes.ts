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

  // ── Game Rooms ────────────────────────────────────────────────────────
  RoomNotFound = 'room_not_found',
  PlayerNotInRoom = 'player_not_in_room',
  GameNotStarted = 'game_not_started',
  GameAlreadyFinished = 'game_already_finished',
  LeaveNotAllowed = 'leave_not_allowed',
  NotYourTurn = 'not_your_turn',
  ActionNotAllowed = 'action_not_allowed',
  InvalidCardId = 'invalid_card_id',
  InvalidCardCombination = 'invalid_card_combination',
  DrawSourceNotAllowed = 'draw_source_not_allowed',
  DiscardCardNotDrawable = 'discard_card_not_drawable',
  YanivNotAllowed = 'yaniv_not_allowed',
  StateVersionMismatch = 'state_version_mismatch',
  CommandAlreadyPending = 'command_already_pending',
  TurnTimeout = 'turn_timeout',
  PlayerDisconnected = 'player_disconnected',
}
