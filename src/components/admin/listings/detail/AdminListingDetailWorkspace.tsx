'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ArrowLeft, Edit3, X } from 'lucide-react';
import { AdminPageHeader } from '@/src/components/admin/AdminPageHeader';
import { AdminConfirmDialog } from '@/src/components/admin/AdminConfirmDialog';
import { AdminLoadingState } from '@/src/components/admin/AdminLoadingState';
import { AdminErrorState } from '@/src/components/admin/AdminErrorState';
import { useAdminAuth } from '@/src/components/admin/AdminAuthProvider';
import { MediaDropzone } from '@/src/components/admin/media/MediaDropzone';
import { getAdminHeaders } from '@/src/lib/adminAuth';
import { safeFetchJson, getSafeApiErrorTitle } from '@/src/lib/safeApiFetch';
import { canViewListingPrivateContacts } from '@/src/domain/projects/adminListingPrivacy';
import type { AdminResaleListingDto } from '@/src/domain/projects/dto/resaleDto';
import type { AdminRentalListingDto } from '@/src/domain/projects/dto/rentalDto';
import type { SelectableAmenityItem } from '@/src/components/admin/amenities/AdminAmenitySelector';
import {
  type AdminDetailListingData,
  type AdminDetailListingKind,
  resolveListingDetailHeadline,
} from '../listingDetailFormatters';
import { AdminListingOverviewCard } from './AdminListingOverviewCard';
import { AdminListingSpecificationsCard } from './AdminListingSpecificationsCard';
import { AdminListingPricingCard } from './AdminListingPricingCard';
import { AdminListingMediaGallerySection } from './AdminListingMediaGallerySection';
import { AdminListingAmenitiesSection } from './AdminListingAmenitiesSection';
import { AdminListingFurnishingInventorySection } from './AdminListingFurnishingInventorySection';
import { AdminListingLocationProjectCard } from './AdminListingLocationProjectCard';
import { AdminListingOwnerPartnerCard } from './AdminListingOwnerPartnerCard';

const VALID_LIFECYCLE_TRANSITIONS: Record<string, string[]> = {
  DRAFT: ['SUBMITTED'],
  SUBMITTED: ['UNDER_REVIEW', 'DRAFT'],
  UNDER_REVIEW: ['APPROVED', 'DRAFT', 'SUBMITTED'],
  APPROVED: ['PUBLISHED', 'DRAFT'],
  PUBLISHED: ['PAUSED', 'SOLD_RENTED', 'ARCHIVED'],
  PAUSED: ['PUBLISHED', 'SOLD_RENTED', 'ARCHIVED'],
  SOLD_RENTED: ['ARCHIVED'],
  ARCHIVED: ['DRAFT'],
};

const MEDIA_UPLOAD_CATEGORIES = [
  { value: 'INTERIOR', label: 'Interior' },
  { value: 'EXTERIOR', label: 'Exterior' },
  { value: 'LIVING_ROOM', label: 'Living Room' },
  { value: 'BEDROOM', label: 'Bedroom' },
  { value: 'KITCHEN', label: 'Kitchen' },
  { value: 'BATHROOM', label: 'Bathroom' },
  { value: 'BALCONY_VIEW', label: 'Balcony / View' },
  { value: 'LOBBY', label: 'Lobby' },
  { value: 'AMENITIES', label: 'Amenities' },
  { value: 'FLOOR_PLAN', label: 'Floor Plan' },
  { value: 'BUILDING', label: 'Building' },
  { value: 'PLOT', label: 'Plot / Land' },
];

interface AdminListingDetailWorkspaceProps {
  mode: AdminDetailListingKind;
  listingId: string;
}

export function AdminListingDetailWorkspace({
  mode,
  listingId,
}: AdminListingDetailWorkspaceProps) {
  const router = useRouter();
  const { role, hasCapability } = useAdminAuth();

  const isResale = mode === 'RESALE';
  const apiBase = isResale ? `/api/resale/${listingId}` : `/api/rent/${listingId}`;
  const listRoute = isResale ? '/admin/listings/resale' : '/admin/listings/rent';
  const editRoute = `${listRoute}/${listingId}/edit`;
  const entityLabel = isResale ? 'Resale Listing' : 'Rental Listing';

  // Capability checks aligned with Great Homes V2 RBAC
  const canEdit = isResale
    ? hasCapability('resale.update') || hasCapability('MANAGE_RESALE')
    : hasCapability('rental.update') || hasCapability('MANAGE_RENTAL');
  const canVerify = isResale
    ? hasCapability('resale.manageVerification') || hasCapability('MANAGE_RESALE')
    : hasCapability('rental.manageVerification') || hasCapability('MANAGE_RENTAL');
  const canTransition = isResale
    ? hasCapability('resale.submit') ||
      hasCapability('resale.review') ||
      hasCapability('resale.approve') ||
      hasCapability('resale.publish') ||
      hasCapability('resale.pause') ||
      hasCapability('MANAGE_RESALE')
    : hasCapability('rental.submit') ||
      hasCapability('rental.review') ||
      hasCapability('rental.approve') ||
      hasCapability('rental.publish') ||
      hasCapability('rental.pause') ||
      hasCapability('MANAGE_RENTAL');
  const canDelete = isResale
    ? hasCapability('resale.archive') || hasCapability('MANAGE_RESALE')
    : hasCapability('rental.archive') || hasCapability('MANAGE_RENTAL');
  const canManageMedia = isResale
    ? hasCapability('resale.manageMedia') ||
      hasCapability('MANAGE_MEDIA') ||
      hasCapability('MANAGE_RESALE')
    : hasCapability('rental.manageMedia') ||
      hasCapability('MANAGE_MEDIA') ||
      hasCapability('MANAGE_RENTAL');
  const canManageAmenities = isResale
    ? hasCapability('resale.manageAmenities') || hasCapability('MANAGE_RESALE')
    : hasCapability('rental.manageAmenities') || hasCapability('MANAGE_RENTAL');
  const canManageFurnishings = isResale
    ? hasCapability('resale.manageFurnishings') || hasCapability('MANAGE_RESALE')
    : hasCapability('rental.manageFurnishings') || hasCapability('MANAGE_RENTAL');
  const canViewContacts = canViewListingPrivateContacts(role);

  const [listing, setListing] = useState<AdminDetailListingData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [allAmenities, setAllAmenities] = useState<SelectableAmenityItem[]>([]);
  const [allProjects, setAllProjects] = useState<
    Array<{ id: string; name: string; location?: { name?: string } | null }>
  >([]);

  const [actionLoading, setActionLoading] = useState(false);
  const [actionError, setActionError] = useState<{ title: string; message: string } | null>(null);

  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  const [unlinkConfirmOpen, setUnlinkConfirmOpen] = useState(false);
  const [transitionConfirm, setTransitionConfirm] = useState<{
    open: boolean;
    targetStatus: string;
  } | null>(null);

  const [showAddMedia, setShowAddMedia] = useState(false);
  const [mediaCategory, setMediaCategory] = useState('INTERIOR');

  const [showLinkProject, setShowLinkProject] = useState(false);
  const [selectedProjectId, setSelectedProjectId] = useState('');

  const fetchListing = useCallback(
    async (silent = false) => {
      if (!listingId) return;
      try {
        if (!silent) setLoading(true);
        setError(null);

        const res = await safeFetchJson<{ data?: AdminDetailListingData }>(apiBase, {
          headers: getAdminHeaders(),
          credentials: 'same-origin',
          cache: 'no-store',
        });

        if (!res.ok || !res.data?.data) {
          setError(res.error || `Failed to load ${entityLabel.toLowerCase()}.`);
          return;
        }

        setListing(res.data.data);
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : `Error loading ${entityLabel.toLowerCase()}.`);
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [apiBase, entityLabel, listingId]
  );

  useEffect(() => {
    void fetchListing();
  }, [fetchListing]);

  useEffect(() => {
    let cancelled = false;
    async function loadLookups() {
      try {
        const requests: Array<Promise<void>> = [];

        if (canManageAmenities) {
          requests.push(
            safeFetchJson<{ data?: SelectableAmenityItem[] }>('/api/admin/amenities', {
              headers: getAdminHeaders(),
              credentials: 'same-origin',
            }).then((amenRes) => {
              if (!cancelled && amenRes.ok && Array.isArray(amenRes.data?.data)) {
                setAllAmenities(amenRes.data.data);
              }
            })
          );
        }

        if (canEdit) {
          requests.push(
            safeFetchJson<{
              data?: Array<{ id: string; name: string; location?: { name?: string } | null }>;
            }>('/api/projects?limit=100', {
              headers: getAdminHeaders(),
              credentials: 'same-origin',
            }).then((projRes) => {
              if (!cancelled && projRes.ok && Array.isArray(projRes.data?.data)) {
                setAllProjects(projRes.data.data);
              }
            })
          );
        }

        await Promise.all(requests);
      } catch {
        // Non-critical lookup failure must not block reading the listing detail page.
      }
    }

    void loadLookups();
    return () => {
      cancelled = true;
    };
  }, [canEdit, canManageAmenities]);

  const handleLifecycleTransition = async (status: string) => {
    try {
      setActionLoading(true);
      setActionError(null);
      const res = await safeFetchJson(`${apiBase}/status`, {
        method: 'POST',
        headers: getAdminHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({ action: 'transition', status }),
      });

      if (!res.ok) {
        setActionError({
          title: getSafeApiErrorTitle(res.errorCategory),
          message: res.error || 'Status transition failed.',
        });
        setTransitionConfirm(null);
        return;
      }

      setTransitionConfirm(null);
      await fetchListing(true);
    } catch (err: unknown) {
      setActionError({
        title: 'Network Error',
        message: err instanceof Error ? err.message : 'Status transition failed.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleVerificationToggle = async () => {
    if (!listing) return;
    try {
      setActionLoading(true);
      setActionError(null);
      const targetStatus = listing.verificationStatus === 'VERIFIED' ? 'UNVERIFIED' : 'VERIFIED';
      const res = await safeFetchJson(`${apiBase}/status`, {
        method: 'POST',
        headers: getAdminHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({
          action: 'verify',
          status: targetStatus,
          verifiedBy: isResale ? 'Great Homes Verification Desk' : 'Great Homes Lease Desk',
        }),
      });

      if (!res.ok) {
        setActionError({
          title: getSafeApiErrorTitle(res.errorCategory),
          message: res.error || 'Verification update failed.',
        });
        return;
      }

      await fetchListing(true);
    } catch (err: unknown) {
      setActionError({
        title: 'Network Error',
        message: err instanceof Error ? err.message : 'Verification update failed.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleLinkProject = async () => {
    if (!selectedProjectId) return;
    try {
      setActionLoading(true);
      setActionError(null);
      const res = await safeFetchJson(apiBase, {
        method: 'PATCH',
        headers: getAdminHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({ projectId: selectedProjectId }),
      });
      if (!res.ok) {
        setActionError({
          title: getSafeApiErrorTitle(res.errorCategory),
          message: res.error || 'Failed to link project.',
        });
        return;
      }
      setShowLinkProject(false);
      setSelectedProjectId('');
      await fetchListing(true);
    } catch (err: unknown) {
      setActionError({
        title: 'Network Error',
        message: err instanceof Error ? err.message : 'Failed to link project.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleUnlinkProject = async () => {
    try {
      setActionLoading(true);
      setActionError(null);
      const res = await safeFetchJson(apiBase, {
        method: 'PATCH',
        headers: getAdminHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({ projectId: null }),
      });
      if (!res.ok) {
        setActionError({
          title: getSafeApiErrorTitle(res.errorCategory),
          message: res.error || 'Failed to unlink project.',
        });
        setUnlinkConfirmOpen(false);
        return;
      }
      setUnlinkConfirmOpen(false);
      await fetchListing(true);
    } catch (err: unknown) {
      setActionError({
        title: 'Network Error',
        message: err instanceof Error ? err.message : 'Failed to unlink project.',
      });
      setUnlinkConfirmOpen(false);
    } finally {
      setActionLoading(false);
    }
  };

  const handleRemoveMedia = async (mediaId: string) => {
    try {
      setActionLoading(true);
      setActionError(null);
      const res = await safeFetchJson(`${apiBase}/media/${mediaId}`, {
        method: 'DELETE',
        headers: getAdminHeaders(),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        setActionError({
          title: getSafeApiErrorTitle(res.errorCategory),
          message: res.error || 'Failed to remove media.',
        });
        return;
      }
      await fetchListing(true);
    } catch (err: unknown) {
      setActionError({
        title: 'Network Error',
        message: err instanceof Error ? err.message : 'Failed to remove media.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleMoveMedia = async (index: number, direction: 'left' | 'right') => {
    const currentMedia = [...(listing?.media || [])].sort(
      (a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)
    );
    const targetIndex = direction === 'left' ? index - 1 : index + 1;
    if (targetIndex < 0 || targetIndex >= currentMedia.length) return;

    const swapped = [...currentMedia];
    const [moved] = swapped.splice(index, 1);
    swapped.splice(targetIndex, 0, moved);

    const items = swapped.map((m, idx) => ({ id: m.id, sortOrder: idx }));

    try {
      setActionLoading(true);
      setActionError(null);
      const res = await safeFetchJson(`${apiBase}/media`, {
        method: 'PATCH',
        headers: getAdminHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({ items }),
      });
      if (!res.ok) {
        setActionError({
          title: getSafeApiErrorTitle(res.errorCategory),
          message: res.error || 'Failed to reorder media.',
        });
        return;
      }
      await fetchListing(true);
    } catch (err: unknown) {
      setActionError({
        title: 'Network Error',
        message: err instanceof Error ? err.message : 'Failed to reorder media.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleSetFeaturedMedia = async (mediaId: string) => {
    try {
      setActionLoading(true);
      setActionError(null);
      const res = await safeFetchJson(`${apiBase}/media/${mediaId}`, {
        method: 'PATCH',
        headers: getAdminHeaders(),
        credentials: 'same-origin',
        body: JSON.stringify({ isFeatured: true }),
      });
      if (!res.ok) {
        setActionError({
          title: getSafeApiErrorTitle(res.errorCategory),
          message: res.error || 'Failed to set featured photo.',
        });
        return;
      }
      await fetchListing(true);
    } catch (err: unknown) {
      setActionError({
        title: 'Network Error',
        message: err instanceof Error ? err.message : 'Failed to set featured photo.',
      });
    } finally {
      setActionLoading(false);
    }
  };

  const handleAttachAmenitiesBatch = async (
    amenityIds: string[]
  ): Promise<{ ok: boolean; message?: string; error?: string }> => {
    if (!amenityIds.length) {
      return { ok: false, error: 'Select at least one amenity to attach.' };
    }
    try {
      setActionError(null);
      const res = await safeFetchJson<{
        data?: AdminDetailListingData['amenities'];
        attachedCount?: number;
        skippedCount?: number;
      }>(`${apiBase}/amenities`, {
        method: 'POST',
        headers: getAdminHeaders(),
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({ amenityIds }),
      });

      if (!res.ok) {
        const msg = res.error || 'Failed to attach selected amenities.';
        setActionError({ title: getSafeApiErrorTitle(res.errorCategory), message: msg });
        return { ok: false, error: msg };
      }

      if (Array.isArray(res.data?.data)) {
        const updatedAmenities = res.data.data;
        setListing((prev) =>
          prev ? ({ ...prev, amenities: updatedAmenities } as AdminDetailListingData) : prev
        );
      }
      await fetchListing(true);

      const attachedCount =
        typeof res.data?.attachedCount === 'number' ? res.data.attachedCount : amenityIds.length;
      const skippedCount =
        typeof res.data?.skippedCount === 'number' ? res.data.skippedCount : 0;
      return {
        ok: true,
        message:
          skippedCount > 0
            ? `Attached ${attachedCount} new amenity association(s) (${skippedCount} already attached skipped).`
            : `Attached ${attachedCount} amenity association(s).`,
      };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to attach selected amenities.';
      setActionError({ title: 'Network Error', message: msg });
      return { ok: false, error: msg };
    }
  };

  const handleRemoveAmenity = async (
    amenityId: string
  ): Promise<{ ok: boolean; message?: string; error?: string }> => {
    try {
      setActionError(null);
      const res = await safeFetchJson<{ data?: AdminDetailListingData['amenities'] }>(
        `${apiBase}/amenities?amenityId=${encodeURIComponent(amenityId)}`,
        {
          method: 'DELETE',
          headers: getAdminHeaders(),
          credentials: 'same-origin',
          cache: 'no-store',
        }
      );

      if (!res.ok) {
        const msg = res.error || 'Failed to remove amenity association.';
        setActionError({ title: getSafeApiErrorTitle(res.errorCategory), message: msg });
        return { ok: false, error: msg };
      }

      if (Array.isArray(res.data?.data)) {
        const updatedAmenities = res.data.data;
        setListing((prev) =>
          prev ? ({ ...prev, amenities: updatedAmenities } as AdminDetailListingData) : prev
        );
      }
      await fetchListing(true);
      return { ok: true };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Failed to remove amenity association.';
      setActionError({ title: 'Network Error', message: msg });
      return { ok: false, error: msg };
    }
  };

  const handleDeleteListing = async () => {
    try {
      setActionLoading(true);
      setActionError(null);
      const res = await safeFetchJson(apiBase, {
        method: 'DELETE',
        headers: getAdminHeaders(),
        credentials: 'same-origin',
      });
      if (!res.ok) {
        setActionError({
          title: getSafeApiErrorTitle(res.errorCategory),
          message: res.error || 'Failed to delete listing.',
        });
        setDeleteConfirmOpen(false);
        setActionLoading(false);
        return;
      }
      router.push(listRoute);
    } catch (err: unknown) {
      setActionError({
        title: 'Network Error',
        message: err instanceof Error ? err.message : 'Failed to delete listing.',
      });
      setDeleteConfirmOpen(false);
      setActionLoading(false);
    }
  };

  if (loading) {
    return (
      <AdminLoadingState
        message={
          isResale ? 'Loading resale listing details...' : 'Loading rental listing details...'
        }
      />
    );
  }

  if (error || !listing) {
    return (
      <AdminErrorState
        title="Listing Not Found"
        error={error || `Unable to retrieve ${entityLabel.toLowerCase()}.`}
        onRetry={() => void fetchListing()}
      />
    );
  }

  const allowedTransitions = VALID_LIFECYCLE_TRANSITIONS[listing.lifecycleStatus] || [];
  const { primaryHeadline } = resolveListingDetailHeadline(listing, mode);

  const headerSubtitle = listing.project
    ? `${listing.project.name}${listing.project.location?.name ? ` · ${listing.project.location.name}` : ''}`
    : listing.location?.name
      ? `Standalone ${isResale ? 'Resale' : 'Rental'} · ${listing.location.name}`
      : `Standalone ${isResale ? 'Resale' : 'Rental'} Listing`;

  return (
    <div className="space-y-6 pb-20">
      <AdminPageHeader
        title={primaryHeadline}
        description={headerSubtitle}
        breadcrumbs={[
          { label: 'Listings', href: listRoute },
          { label: isResale ? 'Resale' : 'Rent', href: listRoute },
          { label: listing.configuration || listing.id.slice(0, 12) },
        ]}
        primaryAction={
          canEdit
            ? {
                label: 'Edit Listing',
                onClick: () => router.push(editRoute),
                icon: <Edit3 className="h-4 w-4" />,
              }
            : undefined
        }
        secondaryActions={[
          {
            label: 'Back to Listings',
            onClick: () => router.push(listRoute),
            icon: <ArrowLeft className="h-4 w-4" />,
          },
        ]}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 space-y-6">
        {actionError && (
          <div
            role="alert"
            className="p-4 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-body flex items-start justify-between gap-4"
          >
            <div>
              <strong className="font-semibold font-display">{actionError.title}: </strong>
              {actionError.message}
            </div>
            <button
              type="button"
              onClick={() => setActionError(null)}
              className="text-xs font-semibold font-display text-rose-700 hover:text-rose-900 shrink-0 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Section A: Listing Overview + Status & Workflow Controls */}
        <AdminListingOverviewCard
          listing={listing}
          mode={mode}
          allowedTransitions={allowedTransitions}
          actionLoading={actionLoading}
          canVerify={canVerify}
          canTransition={canTransition}
          canDelete={canDelete}
          onVerificationToggle={() => void handleVerificationToggle()}
          onRequestTransition={(targetStatus) =>
            setTransitionConfirm({ open: true, targetStatus })
          }
          onRequestDelete={() => setDeleteConfirmOpen(true)}
        />

        {/* Two-Column Responsive Layout */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Primary Column (8 cols on desktop) */}
          <div className="lg:col-span-8 space-y-6 min-w-0">
            {/* Section B: Property Specifications */}
            <AdminListingSpecificationsCard listing={listing} />

            {/* Section C: Pricing & Commercial Details */}
            <AdminListingPricingCard
              mode={mode}
              resaleListing={isResale ? (listing as AdminResaleListingDto) : undefined}
              rentalListing={!isResale ? (listing as AdminRentalListingDto) : undefined}
            />

            {/* Section F: Media Gallery */}
            <AdminListingMediaGallerySection
              media={listing.media}
              listingLabel={entityLabel}
              canManageMedia={canManageMedia}
              actionLoading={actionLoading}
              onOpenAddMedia={() => setShowAddMedia(true)}
              onMoveMedia={(idx, dir) => void handleMoveMedia(idx, dir)}
              onSetFeaturedMedia={(mediaId) => void handleSetFeaturedMedia(mediaId)}
              onRemoveMedia={(mediaId) => void handleRemoveMedia(mediaId)}
            />

            {/* Section D: Amenities (strictly separate from Furnishings) */}
            <AdminListingAmenitiesSection
              entityLabel={entityLabel}
              attachedAmenities={listing.amenities || []}
              allMasterAmenities={allAmenities}
              canManageAmenities={canManageAmenities}
              onAttachMany={handleAttachAmenitiesBatch}
              onRemoveOne={handleRemoveAmenity}
            />

            {/* Section E: Furnishing Inventory (strictly separate from Amenities) */}
            <AdminListingFurnishingInventorySection
              furnishings={listing.furnishings}
              furnishingStatus={listing.furnishing}
              propertyType={listing.propertyType}
              editHref={editRoute}
              canManageFurnishings={canManageFurnishings}
            />
          </div>

          {/* Secondary Sidebar Column (4 cols on desktop) */}
          <div className="lg:col-span-4 space-y-6 min-w-0">
            {/* Section G: Location & Project Information */}
            <AdminListingLocationProjectCard
              listing={listing}
              canUpdateLinkage={canEdit}
              actionLoading={actionLoading}
              onOpenLinkProject={() => setShowLinkProject(true)}
              onUnlinkProject={() => setUnlinkConfirmOpen(true)}
            />

            {/* Section H: Owner / Partner Information & Record Audit */}
            <AdminListingOwnerPartnerCard
              listing={listing}
              mode={mode}
              canViewPrivateContacts={canViewContacts}
            />
          </div>
        </div>
      </div>

      {/* Modal: Add Media */}
      {showAddMedia && canManageMedia && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Add Listing Media"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs"
        >
          <div className="bg-white border border-neutral-200 rounded-2xl shadow-xl max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-neutral-100">
              <h3 className="text-base font-bold text-neutral-900 font-display">
                Add {isResale ? 'Resale' : 'Rental'} Photography
              </h3>
              <button
                type="button"
                onClick={() => setShowAddMedia(false)}
                className="text-neutral-400 hover:text-neutral-700 p-1 rounded-lg cursor-pointer"
                aria-label="Close add media modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div>
              <label className="block text-xs font-semibold text-neutral-700 font-display mb-1">
                Category
              </label>
              <select
                value={mediaCategory}
                onChange={(e) => setMediaCategory(e.target.value)}
                className="w-full px-3 py-2 bg-[#FAFAF8] border border-neutral-300 rounded-lg text-xs font-body"
              >
                {MEDIA_UPLOAD_CATEGORIES.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <MediaDropzone
              entityType={mode}
              entityId={listingId}
              category={mediaCategory}
              title={`Drag & Drop ${isResale ? 'Resale' : 'Rental'} Images`}
              subtitle="Upload photos using the existing Great Homes watermarking and WebP optimization pipeline"
              onBatchComplete={() => {
                void fetchListing(true);
                setShowAddMedia(false);
              }}
            />
          </div>
        </div>
      )}

      {/* Modal: Link to Project */}
      {showLinkProject && canEdit && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Link Listing to Project"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50 backdrop-blur-xs"
        >
          <div className="bg-white border border-neutral-200 rounded-xl shadow-xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-base font-bold text-neutral-900 font-display">
              Link Listing to Catalog Project
            </h3>
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-neutral-700 font-display mb-1">
                  Select Project
                </label>
                <select
                  value={selectedProjectId}
                  onChange={(e) => setSelectedProjectId(e.target.value)}
                  className="w-full px-3 py-2 bg-white border border-neutral-300 rounded-lg text-xs font-body"
                >
                  <option value="">-- Choose Project --</option>
                  {allProjects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} {p.location?.name ? `(${p.location.name})` : ''}
                    </option>
                  ))}
                </select>
              </div>
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setShowLinkProject(false)}
                  className="px-4 py-2 text-xs font-semibold text-neutral-600 bg-white border border-neutral-300 rounded-lg hover:bg-neutral-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!selectedProjectId || actionLoading}
                  onClick={() => void handleLinkProject()}
                  className="px-4 py-2 text-xs font-semibold text-white bg-neutral-900 hover:bg-neutral-800 rounded-lg disabled:opacity-50 cursor-pointer"
                >
                  {actionLoading ? 'Linking...' : 'Confirm Link'}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Confirm Dialog: Unlink Project */}
      <AdminConfirmDialog
        isOpen={unlinkConfirmOpen}
        title="Unlink from Catalog Project"
        message={`Are you sure you want to decouple this ${entityLabel.toLowerCase()} from its linked catalog project? It will operate as a standalone listing.`}
        confirmLabel="Unlink Project"
        cancelLabel="Cancel"
        onConfirm={() => void handleUnlinkProject()}
        onCancel={() => setUnlinkConfirmOpen(false)}
        isLoading={actionLoading}
      />

      {/* Confirm Dialog: Lifecycle Transition */}
      <AdminConfirmDialog
        isOpen={Boolean(transitionConfirm)}
        title={`Transition to ${transitionConfirm?.targetStatus.replace(/_/g, ' ') || ''}`}
        message={`Are you sure you want to transition this ${entityLabel.toLowerCase()} from "${listing.lifecycleStatus}" to "${transitionConfirm?.targetStatus || ''}"?`}
        confirmLabel={`Move to ${transitionConfirm?.targetStatus.replace(/_/g, ' ') || ''}`}
        cancelLabel="Cancel"
        onConfirm={() =>
          transitionConfirm && void handleLifecycleTransition(transitionConfirm.targetStatus)
        }
        onCancel={() => setTransitionConfirm(null)}
        isLoading={actionLoading}
      />

      {/* Confirm Dialog: Delete */}
      <AdminConfirmDialog
        isOpen={deleteConfirmOpen}
        title={`Delete ${entityLabel}`}
        message={`Are you sure you want to permanently delete this ${entityLabel.toLowerCase()}? Associated media, amenity links, and inventory records will also be removed.`}
        confirmLabel="Delete Listing"
        cancelLabel="Cancel"
        isDestructive={true}
        onConfirm={() => void handleDeleteListing()}
        onCancel={() => setDeleteConfirmOpen(false)}
        isLoading={actionLoading}
      />
    </div>
  );
}
