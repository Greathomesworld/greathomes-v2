import React from 'react';
import { IntelligenceCacheProvider } from '@/src/components/admin/intelligence/IntelligenceCacheContext';

/**
 * Shared layout for /admin/intelligence/* routes.
 * Preserves the session- and role-isolated IntelligenceCacheProvider across all six
 * Unified Intelligence sections without affecting sibling Project Intelligence pages.
 */
export default function AdminIntelligenceLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <IntelligenceCacheProvider>{children}</IntelligenceCacheProvider>;
}
