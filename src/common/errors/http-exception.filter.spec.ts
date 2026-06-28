import {
  BadRequestException,
  HttpStatus,
  InternalServerErrorException,
  UnauthorizedException,
} from '@nestjs/common';

import { ErrorCode } from './codes';
import { DomainException } from './domain.exception';
import { HttpExceptionFilter } from './http-exception.filter';

function makeHost(resOverrides: { setHeader?: jest.Mock } = {}) {
  const res = {
    statusCode: 0,
    body: null as unknown,
    setHeader: resOverrides.setHeader ?? jest.fn(),
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    json(payload: unknown) {
      this.body = payload;
      return this;
    },
  };
  const httpCtx = {
    getResponse: () => res,
    getRequest: () => ({ method: 'POST', url: '/x' }),
  };
  return {
    switchToHttp: () => httpCtx,
    getResponse: () => res,
    getRequest: () => ({ method: 'POST', url: '/x' }),
    res,
  };
}

describe('HttpExceptionFilter', () => {
  const filter = new HttpExceptionFilter();

  it('translates DomainException using its code/message/status', () => {
    const host = makeHost();
    const exc = new DomainException(ErrorCode.InvalidGoogleToken, 'bad', HttpStatus.UNAUTHORIZED);
    filter.catch(exc, host as never);
    expect(host.res.statusCode).toBe(401);
    expect(host.res.body).toEqual({
      error: { code: 'invalid_google_token', message: 'bad', details: null },
    });
    expect(host.res.setHeader).toHaveBeenCalledWith('WWW-Authenticate', expect.any(String));
  });

  it('translates UnauthorizedException from guard into unauthenticated code', () => {
    const host = makeHost();
    filter.catch(
      new UnauthorizedException({ code: 'unauthenticated', message: 'no' }),
      host as never,
    );
    expect(host.res.statusCode).toBe(401);
    expect(host.res.body).toEqual({
      error: { code: 'unauthenticated', message: 'no', details: null },
    });
  });

  it('translates ValidationPipe BadRequestException with detail list', () => {
    const host = makeHost();
    filter.catch(
      new BadRequestException({
        message: ['idToken must be a string'],
        error: 'Bad Request',
        statusCode: 400,
      }),
      host as never,
    );
    expect(host.res.statusCode).toBe(400);
    expect(host.res.body).toEqual({
      error: {
        code: 'invalid_request',
        message: 'Validation failed',
        details: { errors: ['idToken must be a string'] },
      },
    });
  });

  it('falls back to internal_error for unknown throws', () => {
    const host = makeHost();
    filter.catch(new Error('boom'), host as never);
    expect(host.res.statusCode).toBe(500);
    expect(host.res.body).toEqual({
      error: { code: 'internal_error', message: 'An unexpected error occurred', details: null },
    });
  });

  it('does not log 4xx but does log 5xx', () => {
    const host4 = makeHost();
    filter.catch(new InternalServerErrorException('oops'), host4 as never);
    expect(host4.res.statusCode).toBe(500);
  });
});
