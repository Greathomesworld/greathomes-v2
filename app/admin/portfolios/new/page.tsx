'use client';

import React, { Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { PortfolioAccessGuard } from '@/src/components/admin/portfolios/PortfolioAccessGuard';
import { PortfolioWorkspaceNav } from '@/src/components/admin/portfolios/PortfolioWorkspaceNav';
import { PortfolioForm } from '@/src/components/admin/portfolios/PortfolioForm';

function CreatePortfolioContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const clientId = searchParams.get('clientId');

  return (
    <div className="pb-16">
      <AdminPageHeader
        title="Create Property Portfolio"
        description="Start a tailored residential portfolio draft for a client. Property curation and PDF preparation follow in subsequent stages."
        breadcrumbs={[
          { label: 'Admin', href: '/admin' },
          { label: 'Property Portfolios', href: '/admin/portfolios' },
          { label: 'Create Portfolio' },
        ]}
        secondaryActions={[
          {
            label: 'Back to Portfolios',
            href: '/admin/portfolios',
          },
        ]}
      />

      <PortfolioWorkspaceNav activeSection="create" />

      <div className="px-4 sm:px-6 pt-6 max-w-4xl">
        <div className="bg-white border border-neutral-200 rounded-xl p-6">
          <PortfolioForm
            mode="create"
            initialClientId={clientId}
            onCancel={() => router.push('/admin/portfolios')}
            onSuccess={(created) => {
              router.push(`/admin/portfolios/${encodeURIComponent(created.id)}`);
            }}
          />
        </div>
      </div>
    </div>
  );
}

export default function CreatePortfolioPage() {
  return (
    <PortfolioAccessGuard requiredCapability="portfolio.create">
      <Suspense
        fallback={
          <div className="p-6">
            <div className="h-64 bg-white border border-neutral-200 rounded-xl animate-pulse" />
          </div>
        }
      >
        <CreatePortfolioContent />
      </Suspense>
    </PortfolioAccessGuard>
  );
}
