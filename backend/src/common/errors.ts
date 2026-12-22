import { HttpException, HttpStatus } from '@nestjs/common';

export class AppError extends HttpException {
  constructor(message: string, status: HttpStatus = HttpStatus.BAD_REQUEST, public readonly code = 'APP_ERROR') {
    super({ statusCode: status, error: code, message }, status);
  }
}

export class NotConfiguredError extends AppError {
  constructor(what: string) {
    super(`${what} is not configured for this client`, HttpStatus.NOT_IMPLEMENTED, 'NOT_CONFIGURED');
  }
}

export class PermissionDeniedError extends AppError {
  constructor(permission: string) {
    super(`Missing permission: ${permission}`, HttpStatus.FORBIDDEN, 'PERMISSION_DENIED');
  }
}

export class UpstreamError extends AppError {
  constructor(message: string) {
    super(message, HttpStatus.BAD_GATEWAY, 'UPSTREAM_ERROR');
  }
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return String(err);
}
