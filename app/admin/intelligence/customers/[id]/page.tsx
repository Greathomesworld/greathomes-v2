'use client';

import React, { use } from 'react';
import { CustomerWorkspaceClient } from '@/src/components/admin/intelligence/CustomerWorkspaceClient';

export default function AdminCustomer360DetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  return <CustomerWorkspaceClient customerId={id} />;
}
