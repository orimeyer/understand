import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Request, Response } from 'express';

import { ErrorCode } from './codes';
import { DomainException } from './domain.exception';

interface ErrorEnvelope {
  error: {
    code: string;
    message: string;
    details: Record<string, unknown> | null;
  };
}

/**
 * Translates every thrown error into the frontend's envelope:
 *
 *   { "error": { "code": "snake_case", "message": "...", "details": null } }
 *
 * - `DomainException` → uses its code, message, details; keeps its HTTP status.
 * - `HttpException` (including `BadRequestException` from ValidationPipe,
 *    `UnauthorizedException` from the guard) → tries to extract `code` from
 *    the response body, otherwise falls back to a generic code by status.
 * - Anything else → `500 internal_error` with a generic message (never leaks
 *   the stack trace or framework internals).
 *
 * The `WWW-Authenticate: Bearer error="invalid_token"` header is added on 401
 * per `front_contract.md` §5.
 */
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(HttpExceptionFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const { status, code, message, details } = this.resolve(exception);

    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      // Server-side faults get logged in full; client-side faults are noise.
      this.logger.error(
        `${request.method} ${request.url} → ${status} ${code}: ${
          exception instanceof Error ? exception.stack : String(exception)
        }`,
      );
    }

    const envelope: ErrorEnvelope = {
      error: { code, message, details },
    };

    if (status === HttpStatus.UNAUTHORIZED) {
      response.setHeader(
        'WWW-Authenticate',
        `Bearer error="invalid_token", error_description="${message.replace(/"/g, "'")}"`,
      );
    }

    response.status(status).json(envelope);
  }

  private resolve(exception: unknown): {
    status: number;
    code: string;
    message: string;
    details: Record<string, unknown> | null;
  } {
    if (exception instanceof DomainException) {
      return {
        status: exception.getStatus(),
        code: exception.code,
        message: exception.message,
        details: exception.details ?? null,
      };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();

      // ValidationPipe + custom throw → object body with `message` array.
      if (typeof body === 'object' && body !== null) {
        const b = body as Record<string, unknown>;
        const rawMessage = b.message;
        const message = Array.isArray(rawMessage)
          ? 'Validation failed'
          : typeof rawMessage === 'string'
            ? rawMessage
            : exception.message;
        return {
          status,
          code: typeof b.code === 'string' ? b.code : this.fallbackCode(status),
          message,
          details:
            typeof b.details === 'object' && b.details !== null
              ? (b.details as Record<string, unknown>)
              : Array.isArray(rawMessage)
                ? { errors: rawMessage }
                : null,
        };
      }

      return {
        status,
        code: this.fallbackCode(status),
        message: typeof body === 'string' ? body : exception.message,
        details: null,
      };
    }

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      code: ErrorCode.InternalError,
      message: 'An unexpected error occurred',
      details: null,
    };
  }

  private fallbackCode(status: number): string {
    switch (status) {
      case HttpStatus.BAD_REQUEST:
        return ErrorCode.InvalidRequest;
      case HttpStatus.UNAUTHORIZED:
        return ErrorCode.Unauthenticated;
      case HttpStatus.FORBIDDEN:
        return 'forbidden';
      case HttpStatus.NOT_FOUND:
        return 'not_found';
      case HttpStatus.CONFLICT:
        return 'conflict';
      case HttpStatus.TOO_MANY_REQUESTS:
        return 'rate_limited';
      case HttpStatus.SERVICE_UNAVAILABLE:
        return ErrorCode.ServiceUnavailable;
      default:
        return status >= 500 ? ErrorCode.InternalError : ErrorCode.InvalidRequest;
    }
  }
}
