import { CallHandler, ExecutionContext, Injectable, Logger, NestInterceptor } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Observable, tap } from 'rxjs';

/**
 * Logs every HTTP request as a single line, JSON-formatted by Nest's logger.
 * Format: `METHOD path uid=<id|-> status=<code> duration=<ms>ms`.
 *
 * Never logs the body (idToken, refreshToken) or authorization header.
 */
@Injectable()
export class LoggingInterceptor implements NestInterceptor {
  private readonly logger = new Logger('HTTP');

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    if (context.getType() !== 'http') {
      return next.handle();
    }

    const http = context.switchToHttp();
    const req = http.getRequest<Request & { user?: { uid?: string } }>();
    const res = http.getResponse<Response>();
    const start = Date.now();

    return next.handle().pipe(
      tap({
        next: () => this.log(req, res, start),
        error: () => this.log(req, res, start),
      }),
    );
  }

  private log(req: Request, res: Response, start: number): void {
    const user = req.user as { uid?: string } | undefined;
    const uid = user?.uid ?? '-';
    const duration = Date.now() - start;
    this.logger.log(
      `${req.method} ${req.originalUrl ?? req.url} uid=${uid} status=${res.statusCode} duration=${duration}ms`,
    );
  }
}
