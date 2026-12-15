export type PortfolioPdfOperationErrorCode = string;

export type PortfolioPdfDiagnosticCategory =
  | 'FONT_ASSETS_MISSING'
  | 'PDFKIT_STANDARD_FONT_MISSING'
  | 'PDF_LOGO_ASSET_MISSING'
  | 'PDF_RENDER_TIMEOUT'
  | 'PDF_LAYOUT_EXCEPTION'
  | 'PDF_RENDER_EXCEPTION';

/**
 * Internal typed diagnostic error thrown at exact PDF pipeline failure points.
 * Preserves the original `cause` for server-side logs and is never serialized
 * directly to client HTTP responses.
 */
export class PortfolioPdfDiagnosticError extends Error {
  public readonly category: PortfolioPdfDiagnosticCategory;

  constructor(
    category: PortfolioPdfDiagnosticCategory,
    message: string,
    options?: { cause?: unknown }
  ) {
    super(message, options);
    this.name = 'PortfolioPdfDiagnosticError';
    this.category = category;
  }
}

export class PortfolioPdfOperationError extends Error {
  public readonly code: string;
  public readonly statusCode: number;
  public readonly details?: unknown;

  constructor(arg1: string, arg2?: string | number, arg3?: number | unknown, arg4?: unknown) {
    if (typeof arg2 === 'string') {
      super(arg2);
      this.code = arg1;
      this.statusCode = typeof arg3 === 'number' ? arg3 : 500;
      this.details = typeof arg3 === 'number' ? arg4 : arg3;
    } else {
      super(arg1);
      this.code = 'PDF_GENERATION_FAILED';
      this.statusCode = typeof arg2 === 'number' ? arg2 : 500;
      this.details = arg3;
    }
    this.name = 'PortfolioPdfOperationError';
  }
}

function collectErrorChainText(err: unknown, maxDepth = 4): string {
  const parts: string[] = [];
  let current: unknown = err;
  for (let depth = 0; depth < maxDepth && current !== undefined && current !== null; depth++) {
    if (current instanceof Error) {
      parts.push(current.name, current.message);
      const code = (current as Error & { code?: unknown }).code;
      if (typeof code === 'string') parts.push(code);
      if (current.stack) parts.push(current.stack);
      current = current.cause;
    } else {
      parts.push(String(current));
      break;
    }
  }
  return parts.join('\n');
}

/**
 * Resolves the structured internal diagnostic category for a PDF render failure.
 * Prefers explicit typed errors (`PortfolioPdfDiagnosticError` and
 * `PortfolioPdfOperationError('PDF_RENDER_TIMEOUT')`), falling back to
 * message/cause/stack inspection only for untyped third-party or injected errors.
 */
export function classifyPortfolioPdfRenderFailure(
  err: unknown
): PortfolioPdfDiagnosticCategory {
  if (err instanceof PortfolioPdfDiagnosticError) {
    return err.category;
  }
  if (err instanceof PortfolioPdfOperationError && err.code === 'PDF_RENDER_TIMEOUT') {
    return 'PDF_RENDER_TIMEOUT';
  }

  // Also check immediate cause if wrapped by another Error
  if (err instanceof Error && err.cause instanceof PortfolioPdfDiagnosticError) {
    return err.cause.category;
  }

  const message = err instanceof Error ? err.message : String(err ?? '');
  const combined = collectErrorChainText(err);

  if (
    /Missing required local portfolio PDF font assets/i.test(message) ||
    (/ENOENT/i.test(combined) && /domain\/portfolios\/pdf\/fonts|\.ttf\b/i.test(combined))
  ) {
    return 'FONT_ASSETS_MISSING';
  }

  if (
    /Cannot load the standard font/i.test(combined) ||
    /Standard font .+ is not registered/i.test(combined) ||
    /pdfkit\/js\/standard-fonts|standard-fonts\/[A-Za-z]+\.(cjs|mjs)|standardGlyphNames/i.test(
      combined
    )
  ) {
    return 'PDFKIT_STANDARD_FONT_MISSING';
  }

  if (
    /Missing required Great Homes PDF brand logo asset|Invalid PNG signature in Great Homes PDF brand logo asset/i.test(
      message
    )
  ) {
    return 'PDF_LOGO_ASSET_MISSING';
  }

  if (/timed out|timeout limit/i.test(message)) {
    return 'PDF_RENDER_TIMEOUT';
  }

  if (
    /@react-pdf\/layout|yoga-layout|yoga-wasm|resolvePagination|resolveTextLayout|layoutPage/i.test(
      combined
    )
  ) {
    return 'PDF_LAYOUT_EXCEPTION';
  }

  return 'PDF_RENDER_EXCEPTION';
}

export interface PortfolioPdfInternalErrorSummary {
  readonly errorName: string;
  readonly errorMessage: string;
  readonly errorCode: string | null;
  readonly errorStack: string | null;
  readonly cause: {
    readonly errorName: string;
    readonly errorMessage: string;
    readonly errorCode: string | null;
    readonly errorStack: string | null;
  } | null;
}

/**
 * Extracts structured server-only error + cause details for internal logging.
 * Never serialize this object to client HTTP responses.
 */
export function extractPortfolioPdfInternalErrorSummary(
  err: unknown
): PortfolioPdfInternalErrorSummary {
  const toNode = (value: unknown) => {
    if (value instanceof Error) {
      const code = (value as Error & { code?: unknown }).code;
      return {
        errorName: value.name,
        errorMessage: value.message,
        errorCode: typeof code === 'string' ? code : null,
        errorStack: value.stack ?? null,
      };
    }
    return {
      errorName: 'NonErrorThrown',
      errorMessage: String(value),
      errorCode: null,
      errorStack: null,
    };
  };

  const primary = toNode(err);
  const rawCause = err instanceof Error ? err.cause : undefined;
  return {
    ...primary,
    cause: rawCause !== undefined && rawCause !== null ? toNode(rawCause) : null,
  };
}
