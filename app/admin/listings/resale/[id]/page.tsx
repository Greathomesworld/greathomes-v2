'use client';

import React from 'react';
import { useParams } from 'next/navigation';
import { AdminListingDetailWorkspace } from '@/src/components/admin/listings/detail/AdminListingDetailWorkspace';

export default function ResaleDetailPage() {
  const params = useParams();
  const id = typeof params?.id === 'string' ? params.id : '';

  return <AdminListingDetailWorkspace mode="RESALE" listingId={id} />;
}
