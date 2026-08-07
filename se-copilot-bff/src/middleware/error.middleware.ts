import { NextFunction, Request, Response } from 'express';
import { ApiError } from '../utils/errors';

/**
 * Centralized error handler. Ensures every error path (validation,
 * auth, RBAC, downstream service failures, unexpected exceptions) is
 * logged with structured context and mapped to a well-formed API error
 * body — never a stack trace or raw exception message (Error Handling
 * policy: no errors are silently swallowed, no internals leak).
 */
export function errorHandler() {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  return (err: unknown, req: Request, res: Response, _next: NextFunction): void => {
    if (err instanceof ApiError) {
      if (err.statusCode >= 500) {
        // eslint-disable-next-line no-console
        console.error('[error]', {
          route: req.originalUrl,
          method: req.method,
          code: err.code,
          message: err.message,
        });
      }
      if (err.retryAfter !== undefined) {
        res.setHeader('Retry-After', String(err.retryAfter));
      }
      res.status(err.statusCode).json({ error: err.toBody() });
      return;
    }

    // eslint-disable-next-line no-console
    console.error('[unhandled-error]', {
      route: req.originalUrl,
      method: req.method,
      error: err instanceof Error ? err.stack ?? err.message : String(err),
    });

    res.status(500).json({
      error: { code: 'INTERNAL_ERROR', message: 'An unexpected error occurred' },
    });
  };
}
