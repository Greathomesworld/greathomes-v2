import Link from 'next/link';
import { CustomerWorkspaceClient } from '@/src/components/admin/intelligence/CustomerWorkspaceClient';

export const dynamic = 'force-dynamic';

export default async function AdminCustomerDetailWorkspacePage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string }>;
}) {
  const resolved = await searchParams;
  const customerId = resolved?.id?.trim() || '';

  if (!customerId) {
    return (
      <div className="p-8 space-y-4">
        <p className="text-sm text-neutral-600">No customer identifier was provided.</p>
        <Link
          href="/admin/intelligence/customers"
          className="inline-flex items-center text-sm font-medium text-neutral-900 underline"
        >
          Back to Customer Intelligence Directory
        </Link>
      </div>
    );
  }

  return <CustomerWorkspaceClient customerId={customerId} />;
}
