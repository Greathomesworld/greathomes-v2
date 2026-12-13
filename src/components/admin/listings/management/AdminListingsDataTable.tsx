'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Building2,
  CheckCircle2,
  Edit3,
  Eye,
  Play,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { AdminBadge } from '@/src/components/admin/AdminBadge';
import type { StaffCapability } from '@/src/domain/auth/capabilityModel';
import {
  getAuthorizedLifecycleTransitions,
  type AdminListingListItemDto,
  type AdminListingMode,
  type AdminListingSortBy,
} from '@/src/domain/projects/adminListingListContract';
import {
  formatAdminRowArea,
  formatAdminRowCommercial,
  formatAdminRowHeadline,
  formatAdminRowTypeAndConfig,
  formatCompactAdminDate,
  formatLifecycleActionLabel,
  formatShortListingId,
} from './listingManagementFormatters';

interface AdminListingsDataTableProps {
  mode: AdminListingMode;
  items: AdminListingListItemDto[];
  sortBy: AdminListingSortBy;
  canEdit: boolean;
  canVerify: boolean;
  canDelete: boolean;
  hasCapability: (cap: StaffCapability) => boolean;
  actionLoadingId: string | null;
  onSortChange: (nextSort: AdminListingSortBy) => void;
  onRequestVerifyToggle: (item: AdminListingListItemDto) => void;
  onRequestTransition: (item: AdminListingListItemDto, targetStatus: string) => void;
  onRequestDelete: (item: AdminListingListItemDto) => void;
}

function ListingThumbnail({ item, title }: { item: AdminListingListItemDto; title: string }) {
  const [imgFailed, setImgFailed] = useState(false);
  const thumb = item.thumbnail;

  if (!thumb || imgFailed) {
    return (
      <div
        className="h-11 w-14 rounded-lg bg-[#F4F3EF] border border-neutral-200/80 flex items-center justify-center text-neutral-400 shrink-0"
        aria-hidden="true"
      >
        <Building2 className="h-4 w-4" />
      </div>
    );
  }

  if (thumb.mediaType === 'VIDEO') {
    return (
      <div
        className="h-11 w-14 rounded-lg bg-neutral-900 border border-neutral-700 flex items-center justify-center text-white shrink-0 relative"
        title="Video walkthrough"
      >
        <Play className="h-4 w-4 fill-current" aria-hidden="true" />
      </div>
    );
  }

  return (
    <div className="h-11 w-14 rounded-lg overflow-hidden bg-[#F4F3EF] border border-neutral-200/80 shrink-0 relative">
      <img
        src={thumb.url}
        alt={thumb.altText || title}
        referrerPolicy="no-referrer"
        onError={() => setImgFailed(true)}
        className="h-full w-full object-cover"
      />
    </div>
  );
}

function SortableHeaderButton({
  label,
  activeAsc,
  activeDesc,
  onClick,
  align = 'left',
}: {
  label: string;
  activeAsc: boolean;
  activeDesc: boolean;
  onClick: () => void;
  align?: 'left' | 'right';
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1 text-xs font-semibold font-display transition-colors cursor-pointer hover:text-neutral-900 whitespace-nowrap ${
        activeAsc || activeDesc ? 'text-neutral-900' : 'text-neutral-600'
      } ${align === 'right' ? 'justify-end ml-auto' : ''}`}
    >
      <span>{label}</span>
      {activeAsc ? (
        <ArrowUp className="h-3 w-3 text-accent" aria-hidden="true" />
      ) : activeDesc ? (
        <ArrowDown className="h-3 w-3 text-accent" aria-hidden="true" />
      ) : (
        <ArrowUpDown className="h-3 w-3 text-neutral-400" aria-hidden="true" />
      )}
    </button>
  );
}

function RowActions({
  item,
  mode,
  detailHref,
  editHref,
  canEdit,
  canVerify,
  canDelete,
  authorizedTransitions,
  isBusy,
  onRequestVerifyToggle,
  onRequestTransition,
  onRequestDelete,
}: {
  item: AdminListingListItemDto;
  mode: AdminListingMode;
  detailHref: string;
  editHref: string;
  canEdit: boolean;
  canVerify: boolean;
  canDelete: boolean;
  authorizedTransitions: string[];
  isBusy: boolean;
  onRequestVerifyToggle: (item: AdminListingListItemDto) => void;
  onRequestTransition: (item: AdminListingListItemDto, targetStatus: string) => void;
  onRequestDelete: (item: AdminListingListItemDto) => void;
}) {
  return (
    <div className="flex items-center justify-end gap-1.5 flex-wrap">
      <Link
        href={detailHref}
        title="View Details"
        aria-label={`View details for ${item.id}`}
        className="inline-flex items-center justify-center h-8 w-8 rounded-md text-neutral-600 hover:text-neutral-900 hover:bg-neutral-100 border border-transparent hover:border-neutral-200 transition-colors"
      >
        <Eye className="h-4 w-4" />
      </Link>

      {canEdit && (
        <Link
          href={editHref}
          title="Edit Listing"
          aria-label={`Edit listing ${item.id}`}
          className="inline-flex items-center justify-center h-8 w-8 rounded-md text-neutral-600 hover:text-accent hover:bg-[#FFF5F2] border border-transparent hover:border-accent/20 transition-colors"
        >
          <Edit3 className="h-4 w-4" />
        </Link>
      )}

      {canVerify && (
        <button
          type="button"
          disabled={isBusy}
          onClick={() => onRequestVerifyToggle(item)}
          title={item.isVerified ? 'Mark as Unverified' : 'Verify Listing'}
          aria-label={
            item.isVerified
              ? `Mark listing ${item.id} as unverified`
              : `Verify listing ${item.id}`
          }
          className={`inline-flex items-center justify-center h-8 w-8 rounded-md border border-transparent transition-colors cursor-pointer disabled:opacity-40 ${
            item.isVerified
              ? 'text-success hover:bg-emerald-50 hover:border-emerald-200'
              : 'text-neutral-500 hover:text-success hover:bg-emerald-50 hover:border-emerald-200'
          }`}
        >
          {item.isVerified ? (
            <CheckCircle2 className="h-4 w-4" />
          ) : (
            <ShieldAlert className="h-4 w-4" />
          )}
        </button>
      )}

      {authorizedTransitions.length > 0 && (
        <select
          aria-label={`Change lifecycle status for ${item.id}`}
          value=""
          disabled={isBusy}
          onChange={(e) => {
            const target = e.target.value;
            if (target) {
              onRequestTransition(item, target);
            }
          }}
          className="h-8 px-2 text-[11px] font-semibold font-display bg-white border border-neutral-300 rounded-md text-neutral-700 hover:border-neutral-400 focus:outline-hidden focus:ring-2 focus:ring-accent/30 cursor-pointer disabled:opacity-40"
        >
          <option value="">Status…</option>
          {authorizedTransitions.map((target) => (
            <option key={target} value={target}>
              {formatLifecycleActionLabel(target, mode)}
            </option>
          ))}
        </select>
      )}

      {canDelete && (
        <button
          type="button"
          disabled={isBusy}
          onClick={() => onRequestDelete(item)}
          title="Delete Listing"
          aria-label={`Delete listing ${item.id}`}
          className="inline-flex items-center justify-center h-8 w-8 rounded-md text-neutral-500 hover:text-rose-600 hover:bg-rose-50 border border-transparent hover:border-rose-200 transition-colors cursor-pointer disabled:opacity-40"
        >
          <Trash2 className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function AdminListingsDataTable({
  mode,
  items,
  sortBy,
  canEdit,
  canVerify,
  canDelete,
  hasCapability,
  actionLoadingId,
  onSortChange,
  onRequestVerifyToggle,
  onRequestTransition,
  onRequestDelete,
}: AdminListingsDataTableProps) {
  const isResale = mode === 'RESALE';
  const baseRoute = isResale ? '/admin/listings/resale' : '/admin/listings/rent';
  const priceAscSort: AdminListingSortBy = isResale ? 'price_asc' : 'rent_asc';
  const priceDescSort: AdminListingSortBy = isResale ? 'price_desc' : 'rent_desc';

  const toggleCommercialSort = () => {
    onSortChange(sortBy === priceDescSort ? priceAscSort : priceDescSort);
  };

  const toggleAreaSort = () => {
    onSortChange(sortBy === 'area_desc' ? 'area_asc' : 'area_desc');
  };

  const toggleStatusSort = () => {
    onSortChange(sortBy === 'status_asc' ? 'status_desc' : 'status_asc');
  };

  const toggleDateSort = () => {
    onSortChange(sortBy === 'updated_desc' ? 'created_desc' : 'updated_desc');
  };

  return (
    <div className="bg-white border border-neutral-200/90 rounded-xl overflow-hidden">
      {/* Desktop Compact Management Table */}
      <div className="hidden lg:block overflow-x-auto">
        <table className="w-full text-left text-sm font-body border-collapse">
          <thead>
            <tr className="bg-[#F8F7F4] border-b border-neutral-200 text-neutral-600">
              <th className="px-4 py-3 text-xs font-semibold font-display min-w-[270px]">
                Property
              </th>
              <th className="px-3 py-3 text-xs font-semibold font-display whitespace-nowrap">
                Type &amp; Config
              </th>
              <th className="px-3 py-3 text-xs font-semibold font-display min-w-[170px]">
                Project / Locality
              </th>
              <th className="px-3 py-3 text-right whitespace-nowrap">
                <SortableHeaderButton
                  label="Area"
                  align="right"
                  activeAsc={sortBy === 'area_asc'}
                  activeDesc={sortBy === 'area_desc'}
                  onClick={toggleAreaSort}
                />
              </th>
              <th className="px-3 py-3 text-right whitespace-nowrap">
                <SortableHeaderButton
                  label={isResale ? 'Expected Price' : 'Monthly Rent'}
                  align="right"
                  activeAsc={sortBy === priceAscSort}
                  activeDesc={sortBy === priceDescSort}
                  onClick={toggleCommercialSort}
                />
              </th>
              <th className="px-3 py-3 whitespace-nowrap">
                <SortableHeaderButton
                  label="Status & Verification"
                  activeAsc={sortBy === 'status_asc'}
                  activeDesc={sortBy === 'status_desc'}
                  onClick={toggleStatusSort}
                />
              </th>
              <th className="px-3 py-3 whitespace-nowrap">
                <SortableHeaderButton
                  label={sortBy === 'created_desc' ? 'Created' : 'Updated'}
                  activeAsc={false}
                  activeDesc={sortBy === 'updated_desc' || sortBy === 'created_desc'}
                  onClick={toggleDateSort}
                />
              </th>
              <th className="px-4 py-3 text-xs font-semibold font-display text-right whitespace-nowrap">
                Actions
              </th>
            </tr>
          </thead>

          <tbody className="divide-y divide-neutral-100 text-neutral-800">
            {items.map((item) => {
              const headline = formatAdminRowHeadline(item);
              const { typeSummary, configText } = formatAdminRowTypeAndConfig(item);
              const area = formatAdminRowArea(item);
              const commercial = formatAdminRowCommercial(item);
              const detailHref = `${baseRoute}/${item.id}`;
              const editHref = `${baseRoute}/${item.id}/edit`;
              const authorizedTransitions = getAuthorizedLifecycleTransitions(
                item.lifecycleStatus,
                mode,
                hasCapability
              );
              const isBusy = actionLoadingId === item.id;

              return (
                <tr
                  key={item.id}
                  className="hover:bg-[#FAFAF8] transition-colors align-middle"
                >
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Link href={detailHref} className="shrink-0">
                        <ListingThumbnail item={item} title={headline} />
                      </Link>
                      <div className="min-w-0 flex-1">
                        <Link
                          href={detailHref}
                          className="font-display font-semibold text-sm text-neutral-900 hover:text-accent transition-colors line-clamp-1"
                        >
                          {headline}
                        </Link>
                        <div className="flex items-center gap-1.5 text-[11px] text-neutral-500 mt-0.5">
                          <span className="font-mono tabular-nums" title={item.id}>
                            {formatShortListingId(item.id)}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="truncate">
                            {item.contactPartyName
                              ? `${item.listingPartyLabel} (${item.contactPartyName})`
                              : item.listingPartyLabel}
                          </span>
                          {item.legacyWarnings.length > 0 && (
                            <span
                              title="Preserved legacy record warning"
                              className="inline-flex items-center text-amber-600 shrink-0"
                            >
                              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                  </td>

                  <td className="px-3 py-3 whitespace-nowrap">
                    <div className="text-xs font-display font-semibold text-neutral-900">
                      {typeSummary}
                    </div>
                    {configText ? (
                      <div className="text-[11px] text-neutral-500 mt-0.5 truncate max-w-[160px]">
                        {configText}
                      </div>
                    ) : (
                      <div className="text-[11px] text-neutral-400 mt-0.5">—</div>
                    )}
                  </td>

                  <td className="px-3 py-3">
                    <div className="min-w-0 max-w-[200px]">
                      {item.project ? (
                        <Link
                          href={`/admin/projects/${item.project.id}`}
                          className="text-xs font-display font-semibold text-neutral-900 hover:text-accent transition-colors line-clamp-1"
                        >
                          {item.project.name}
                        </Link>
                      ) : item.customProjectDisplay ? (
                        <span className="text-xs font-display font-medium text-neutral-800 line-clamp-1">
                          {item.customProjectDisplay}
                        </span>
                      ) : (
                        <span className="text-xs text-neutral-400 font-body">Standalone</span>
                      )}
                      <div className="text-[11px] text-neutral-500 line-clamp-1 mt-0.5">
                        {item.locationName || 'Locality not specified'}
                      </div>
                    </div>
                  </td>

                  <td className="px-3 py-3 text-right whitespace-nowrap">
                    <div className="text-xs font-display font-semibold text-neutral-900 tabular-nums">
                      {area.primary}
                    </div>
                    {area.sublabel && (
                      <div className="text-[11px] text-neutral-500 mt-0.5">{area.sublabel}</div>
                    )}
                  </td>

                  <td className="px-3 py-3 text-right whitespace-nowrap">
                    <div className="text-xs font-display font-bold text-neutral-900 tabular-nums">
                      {commercial.primary}
                    </div>
                    {commercial.secondary && (
                      <div className="text-[11px] text-neutral-500 tabular-nums mt-0.5">
                        {commercial.secondary}
                      </div>
                    )}
                  </td>

                  <td className="px-3 py-3 whitespace-nowrap">
                    <div className="flex flex-col items-start gap-1">
                      <AdminBadge
                        size="sm"
                        variant={item.lifecycleStatus || 'DRAFT'}
                        label={
                          item.lifecycleStatus === 'SOLD_RENTED'
                            ? isResale
                              ? 'Sold'
                              : 'Rented'
                            : undefined
                        }
                      />
                      <AdminBadge
                        size="sm"
                        variant={item.isVerified ? 'VERIFIED' : 'UNVERIFIED'}
                        label={item.verificationStatus || 'UNVERIFIED'}
                      />
                    </div>
                  </td>

                  <td className="px-3 py-3 whitespace-nowrap">
                    <div className="text-xs font-mono tabular-nums text-neutral-800">
                      {formatCompactAdminDate(item.updatedAt)}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-neutral-400 mt-0.5">
                      Cr. {formatCompactAdminDate(item.createdAt)}
                    </div>
                  </td>

                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <RowActions
                      item={item}
                      mode={mode}
                      detailHref={detailHref}
                      editHref={editHref}
                      canEdit={canEdit}
                      canVerify={canVerify}
                      canDelete={canDelete}
                      authorizedTransitions={authorizedTransitions}
                      isBusy={isBusy}
                      onRequestVerifyToggle={onRequestVerifyToggle}
                      onRequestTransition={onRequestTransition}
                      onRequestDelete={onRequestDelete}
                    />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Responsive Mobile & Tablet Compact Card List */}
      <div className="lg:hidden divide-y divide-neutral-100">
        {items.map((item) => {
          const headline = formatAdminRowHeadline(item);
          const { typeSummary, configText } = formatAdminRowTypeAndConfig(item);
          const area = formatAdminRowArea(item);
          const commercial = formatAdminRowCommercial(item);
          const detailHref = `${baseRoute}/${item.id}`;
          const editHref = `${baseRoute}/${item.id}/edit`;
          const authorizedTransitions = getAuthorizedLifecycleTransitions(
            item.lifecycleStatus,
            mode,
            hasCapability
          );
          const isBusy = actionLoadingId === item.id;

          return (
            <article key={item.id} className="p-4 space-y-3">
              <div className="flex items-start gap-3">
                <Link href={detailHref} className="shrink-0">
                  <ListingThumbnail item={item} title={headline} />
                </Link>
                <div className="min-w-0 flex-1">
                  <Link
                    href={detailHref}
                    className="font-display font-semibold text-sm text-neutral-900 hover:text-accent transition-colors line-clamp-2"
                  >
                    {headline}
                  </Link>
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-neutral-500 mt-1">
                    <span className="font-mono tabular-nums">{formatShortListingId(item.id)}</span>
                    <span aria-hidden="true">·</span>
                    <span>{typeSummary}</span>
                    {configText && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{configText}</span>
                      </>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs pt-2 border-t border-neutral-100">
                <div>
                  <span className="text-[11px] text-neutral-500 block">Project / Locality</span>
                  <span className="font-display font-semibold text-neutral-900 line-clamp-1">
                    {item.project?.name || item.customProjectDisplay || 'Standalone'}
                  </span>
                  <span className="text-[11px] text-neutral-500 line-clamp-1">
                    {item.locationName || 'Locality not specified'}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-[11px] text-neutral-500 block">
                    {isResale ? 'Expected Price' : 'Monthly Rent'}
                  </span>
                  <span className="font-display font-bold text-neutral-900 tabular-nums">
                    {commercial.primary}
                  </span>
                  <span className="text-[11px] text-neutral-500 block tabular-nums">
                    {area.primary !== '—' ? `${area.primary} (${area.sublabel || 'Area'})` : 'Area —'}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-neutral-100">
                <div className="flex items-center gap-1.5 flex-wrap">
                  <AdminBadge
                    size="sm"
                    variant={item.lifecycleStatus || 'DRAFT'}
                    label={
                      item.lifecycleStatus === 'SOLD_RENTED'
                        ? isResale
                          ? 'Sold'
                          : 'Rented'
                        : undefined
                    }
                  />
                  <AdminBadge
                    size="sm"
                    variant={item.isVerified ? 'VERIFIED' : 'UNVERIFIED'}
                    label={item.verificationStatus || 'UNVERIFIED'}
                  />
                  <span className="text-[11px] font-mono tabular-nums text-neutral-400">
                    {formatCompactAdminDate(item.updatedAt)}
                  </span>
                </div>

                <RowActions
                  item={item}
                  mode={mode}
                  detailHref={detailHref}
                  editHref={editHref}
                  canEdit={canEdit}
                  canVerify={canVerify}
                  canDelete={canDelete}
                  authorizedTransitions={authorizedTransitions}
                  isBusy={isBusy}
                  onRequestVerifyToggle={onRequestVerifyToggle}
                  onRequestTransition={onRequestTransition}
                  onRequestDelete={onRequestDelete}
                />
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
