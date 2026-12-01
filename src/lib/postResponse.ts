import { after } from 'next/server';

/**
 * Schedules non-critical post-response work using Next.js `after()` lifecycle.
 *
 * In Next.js App Router runtime requests (Preview and Production serverless/Node),
 * `after()` keeps the execution context alive until the task completes after the
 * HTTP response has already been flushed to the client, while isolating all errors.
 *
 * When a route handler is invoked directly inside a unit test outside a Next.js
 * request AsyncLocalStorage scope, falls back safely to error-isolated execution
 * so tests do not fail with "after was called outside a request scope".
 */
export function schedulePostResponseTask(
  task: () => Promise<void>,
  label: string = 'post-response-task'
): void {
  const safeTask = async () => {
    try {
      await task();
    } catch (err: any) {
      console.warn(
        `[${label}] Deferred task failed (non-blocking):`,
        err?.message || 'Unexpected error'
      );
    }
  };

  try {
    after(safeTask);
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (
      msg.includes('outside a request scope') ||
      msg.includes('workUnitAsyncStorage') ||
      msg.includes('Invariant:')
    ) {
      void safeTask();
    } else {
      console.warn(
        `[${label}] Failed to schedule via Next.js after(); running isolated fallback:`,
        msg || 'Unexpected error'
      );
      void safeTask();
    }
  }
}
