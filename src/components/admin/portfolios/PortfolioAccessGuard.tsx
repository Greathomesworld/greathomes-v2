'use client';

import React from 'react';
import Link from 'next/link';
import { Lock } from 'lucide-react';
import { useAdminAuth } from '../AdminAuthProvider';
import type { StaffCapability } from '@/src/domain/auth/capabilityModel';

interface PortfolioAccessGuardProps {
  requiredCapability?: StaffCapability;
  children: React.ReactNode;
}

export function PortfolioAccessGuard({
  requiredCapability = 'portfolio.read',
  children,
}: PortfolioAccessGuardProps) {
  const { loading, authenticated, hasCapability } = useAdminAuth();

  if (loading) {
    return (
      <div className="p-6 space-y-4">
        <div className="h-8 w-64 bg-neutral-200 rounded animate-pulse" />
        <div className="h-32 w-full bg-white border border-neutral-200 rounded-xl animate-pulse" />
      </div>
    );
  }

  if (!authenticated || !hasCapability(requiredCapability)) {
    return (
      <div className="p-6">
        <div className="max-w-xl mx-auto bg-white border border-neutral-200 rounded-xl p-8 text-center space-y-4">
          <div className="mx-auto w-12 h-12 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center">
            <Lock className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <h1 className="text-lg font-display font-bold text-neutral-900">
              Restricted Workspace
            </h1>
            <p className="text-sm font-body text-neutral-600">
              Your staff role does not include permission to access this Property Portfolio action.
              Contact an administrator if you require sales portfolio access.
            </p>
          </div>
          <div className="pt-2">
            <Link
              href="/admin"
              className="min-h-[44px] inline-flex items-center justify-center px-4 py-2 text-sm font-display font-semibold text-white bg-neutral-900 rounded-lg hover:bg-neutral-800 transition-colors"
            >
              Return to Admin Dashboard
            </Link>
          </div>
        </div>
      </div>
    );
  }

  return <>{children}</>;
}
