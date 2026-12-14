export type PortfolioPdfOperationErrorCode = string;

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
