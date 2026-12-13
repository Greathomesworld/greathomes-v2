'use client';

import React, { Suspense } from 'react';
import { AdminListingsManagementWorkspace } from '@/src/components/admin/listings/management/AdminListingsManagementWorkspace';
import { AdminListingsTableSkeleton } from '@/src/components/admin/listings/management/AdminListingsTableSkeleton';

export default function AdminResaleListingsPage() {
  return (
    <Suspense
      fallback={
        <div className="p-6">
          <AdminListingsTableSkeleton rows={8} />
        </div>
      }
    >
      <AdminListingsManagementWorkspace mode="RESALE" />
    </Suspense>
  );
}
