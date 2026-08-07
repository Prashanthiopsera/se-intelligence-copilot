/**
 * Structured logger for the BFF service.
 * Emits JSON lines to stdout/stderr for ingestion by the central logging pipeline.
 */

export interface LogContext {
  [key: string]: unknown;
}

function formatEntry(level: string, message: string, context?: LogContext): string {
  return JSON.stringify({
    level,
    message,
    ...context,
    timestamp: new Date().toISOString(),
  });
}

export const logger = {
  error(message: string, context?: LogContext): void {
    console.error(formatEntry('error', message, context));
  },

  warn(message: string, context?: LogContext): void {
    console.warn(formatEntry('warn', message, context));
  },

  info(message: string, context?: LogContext): void {
    console.log(formatEntry('info', message, context));
  },

  debug(message: string, context?: LogContext): void {
    if (process.env.LOG_LEVEL === 'debug') {
      console.log(formatEntry('debug', message, context));
    }
  },
};
