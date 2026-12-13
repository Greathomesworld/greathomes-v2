'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { RefreshCw, Home, AlertCircle } from 'lucide-react';

export default function Error({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error('Unhandled app error:', error);
  }, [error]);

  const isChunkError =
    error?.name === 'ChunkLoadError' ||
    /Loading chunk [^\s]+ failed|Failed to load chunk|ChunkLoadError/i.test(error?.message || '');

  const handleRetry = () => {
    if (isChunkError && typeof window !== 'undefined') {
      window.location.reload();
      return;
    }
    reset();
  };

  return (
    <div className="min-h-[70vh] flex items-center justify-center px-4 py-16 bg-neutral-50/50">
      <div className="max-w-md w-full text-center space-y-6">
        <div className="inline-flex items-center justify-center h-16 w-16 rounded-2xl bg-rose-50 text-rose-600 mb-2">
          <AlertCircle className="h-8 w-8" />
        </div>

        <div className="space-y-2">
          <h1 className="text-2xl font-bold text-neutral-900 font-display">
            Something went wrong
          </h1>
          <p className="text-xs text-neutral-600 font-body leading-relaxed">
            We encountered an unexpected error while loading this page. You can try refreshing or returning to the home page.
          </p>
        </div>

        <div className="pt-2 flex flex-col sm:flex-row items-center justify-center gap-3">
          <button
            type="button"
            onClick={handleRetry}
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-[#E85D3F] text-white text-xs font-semibold font-display hover:bg-[#d54e32] transition-colors cursor-pointer min-h-[44px]"
          >
            <RefreshCw className="h-4 w-4" />
            <span>Try Again</span>
          </button>

          <Link
            href="/"
            className="w-full sm:w-auto inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-xl bg-white border border-neutral-200 text-neutral-700 text-xs font-semibold font-display hover:bg-neutral-50 transition-colors min-h-[44px]"
          >
            <Home className="h-4 w-4" />
            <span>Go to Home</span>
          </Link>
        </div>
      </div>
    </div>
  );
}
