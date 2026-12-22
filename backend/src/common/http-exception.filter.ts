import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';

/** Uniform JSON error shape; never leaks stack traces to API clients. */
@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const res = ctx.getResponse<Response>();
    const req = ctx.getRequest<Request>();

    if (res.headersSent) {
      // Streaming responses handle their own errors.
      try {
        res.end();
      } catch {
        /* ignore */
      }
      return;
    }

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let body: Record<string, unknown> = { statusCode: status, error: 'INTERNAL_ERROR', message: 'Internal server error' };

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const response = exception.getResponse();
      body =
        typeof response === 'string'
          ? { statusCode: status, error: HttpStatus[status] ?? 'ERROR', message: response }
          : { statusCode: status, ...(response as Record<string, unknown>) };
    } else {
      this.logger.error(`${req.method} ${req.url} failed`, exception instanceof Error ? exception.stack : String(exception));
    }

    res.status(status).json({ ...body, path: req.url, timestamp: new Date().toISOString() });
  }
}
