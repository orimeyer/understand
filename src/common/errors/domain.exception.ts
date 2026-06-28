import { HttpException, HttpStatus } from '@nestjs/common';

import { ErrorCode } from './codes';

/**
 * Base class for domain-level errors. Carries a stable `code` (mapped to
 * the frontend's `error.code` envelope field) and a user-safe `message`.
 *
 * Throw this from services when a business rule fails; the global filter
 * turns it into the standard envelope.
 */
export class DomainException extends HttpException {
  public readonly code: ErrorCode;
  public readonly details?: Record<string, unknown> | null;

  constructor(
    code: ErrorCode,
    message: string,
    httpStatus: HttpStatus = HttpStatus.BAD_REQUEST,
    details?: Record<string, unknown> | null,
  ) {
    super({ code, message, details: details ?? null }, httpStatus);
    this.code = code;
    this.details = details ?? null;
  }
}
