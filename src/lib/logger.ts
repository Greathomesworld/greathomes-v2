import { sanitizeAuditPayload } from '../domain/audit/auditSanitizer.ts';
import { redactConnectionSecrets } from '../db/client.ts';
import { isProduction } from './config.ts';

export type LogLevel = 'DEBUG' | 'INFO' | 'WARN' | 'ERROR';

export interface LogContext {
  requestId?: string;
  route?: string;
  method?: string;
  status?: number;
  durationMs?: number;
  staffId?: string;
  action?: string;
  resourceType?: string;
  resourceId?: string;
  errorCode?: string;
  [key: string]: any;
}

function scrubDatabaseUris(value: unknown): unknown {
  if (typeof value === 'string') {
    return redactConnectionSecrets(value);
  }
  if (Array.isArray(value)) {
    return value.map((item) => scrubDatabaseUris(item));
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = scrubDatabaseUris(v);
    }
    return out;
  }
  return value;
}

export class Logger {
  private formatLog(level: LogLevel, message: string, context?: LogContext): string {
    const sanitizedContext = context ? sanitizeAuditPayload(context) : {};

    // Strip out sensitive system vars from logged objects
    if (sanitizedContext) {
      delete sanitizedContext.DATABASE_URL;
      delete sanitizedContext.databaseUrl;
      delete sanitizedContext.PREVIEW_DATABASE_URL;
      delete sanitizedContext.previewDatabaseUrl;
      delete sanitizedContext.TEST_DATABASE_URL;
      delete sanitizedContext.testDatabaseUrl;
      delete sanitizedContext.GEMINI_API_KEY;
      delete sanitizedContext.geminiApiKey;
    }

    const scrubbedContext = (scrubDatabaseUris(sanitizedContext) as Record<string, unknown>) || {};

    const logObject = {
      timestamp: new Date().toISOString(),
      level,
      message: redactConnectionSecrets(message),
      ...scrubbedContext,
    };

    return JSON.stringify(logObject);
  }

  debug(message: string, context?: LogContext): void {
    if (!isProduction()) {
      console.debug(this.formatLog('DEBUG', message, context));
    }
  }

  info(message: string, context?: LogContext): void {
    console.info(this.formatLog('INFO', message, context));
  }

  warn(message: string, context?: LogContext): void {
    console.warn(this.formatLog('WARN', message, context));
  }

  error(message: string, context?: LogContext): void {
    console.error(this.formatLog('ERROR', message, context));
  }
}

export const logger = new Logger();
