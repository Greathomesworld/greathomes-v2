'use client';

import React from 'react';
import Link from 'next/link';
import { Building2, CheckCircle2, MapPin } from 'lucide-react';
import {
  ProjectDiscoveryCardDto,
  RentDiscoveryCardDto,
  ResaleDiscoveryCardDto,
} from '@/src/domain/projects/dto/discoveryDto';
import {
  formatAreaDetails,
  formatIndianPrice,
  formatListingDisplayTitle,
} from '@/src/components/discovery/formatters';
import { SaveButton } from '@/src/components/customer/SaveButton';

interface SimilarPropertyCardProps {
  mode: 'RESALE' | 'RENTAL';
  item: ResaleDiscoveryCardDto | RentDiscoveryCardDto;
  imageFailed: boolean;
  onImageError: (url?: string | null) => void;
}

export function SimilarPropertyCard({
  mode,
  item,
  imageFailed,
  onImageError,
}: SimilarPropertyCardProps) {
  const isResale = mode === 'RESALE';
  const href = isResale ? `/buy/${item.slug || item.id}` : `/rent/${item.slug || item.id}`;
  const areaInfo = formatAreaDetails(
    item.carpetArea,
    item.builtUpArea,
    item.superBuiltUpArea,
    item.plotArea,
    item.propertyType
  );
  const subtitle =
    item.project?.name ||
    item.customProjectDisplay ||
    item.location?.name ||
    item.customLocalityDisplay ||
    'Kolkata';
  const displayTitle = formatListingDisplayTitle({
    configuration: item.configuration,
    bedroomCount: item.bedroomCount,
    propertyType: item.propertyType,
    furnishing: item.furnishing,
    plotArea: item.plotArea,
    mode,
    projectName: item.project?.name || item.customProjectDisplay,
  });
  const hasValidImg = Boolean(item.featuredImageUrl && !imageFailed);
  const priceDisplay = isResale
    ? formatIndianPrice((item as ResaleDiscoveryCardDto).askingPrice)
    : `${formatIndianPrice((item as RentDiscoveryCardDto).monthlyRent)} / mo`;

  return (
    <Link
      href={href}
      className="min-w-[232px] max-w-[264px] sm:min-w-[240px] sm:max-w-[272px] flex-1 rounded-xl border border-[#E6E2DC] bg-[#FAFAF8] hover:bg-white hover:border-[#111111]/25 transition-all overflow-hidden flex flex-col justify-between group shrink-0 snap-start"
    >
      <div className="relative aspect-[4/3] w-full bg-gradient-to-br from-[#F5F2EB] via-[#EDE7DC] to-[#E4DEC9] border-b border-[#E6E2DC] overflow-hidden">
        {hasValidImg ? (
          <img
            src={item.featuredImageUrl!}
            alt={`${displayTitle.title}${isResale ? '' : ' rental'} in ${subtitle}`}
            referrerPolicy="no-referrer"
            onError={() => onImageError(item.featuredImageUrl)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-center px-3 space-y-1.5">
            <div
              className={`w-9 h-9 rounded-lg bg-white/85 border border-[#DFD8CA] flex items-center justify-center ${
                isResale ? 'text-[#E85D3F]' : 'text-[#218C5A]'
              }`}
            >
              <Building2 className="w-4 h-4" />
            </div>
            <span className="text-[11px] font-display font-semibold text-[#111111]/65 truncate max-w-full">
              {isResale ? displayTitle.bhkBadge : `${displayTitle.bhkBadge} Rental`}
            </span>
          </div>
        )}

        <div
          className="absolute top-2.5 right-2.5 z-10"
          onClick={(e) => e.preventDefault()}
        >
          <SaveButton
            resourceType={isResale ? 'RESALE_LISTING' : 'RENTAL_LISTING'}
            resourceId={item.id}
            className="!p-1.5 !rounded-full !bg-white/90"
          />
        </div>
      </div>

      <div className="p-3.5 space-y-1.5">
        <p className="text-xs sm:text-[13px] font-display font-bold text-[#111111] truncate">
          {displayTitle.bhkBadge}
          {areaInfo.primaryValue && !displayTitle.bhkBadge.includes('sq.ft.')
            ? ` · ${areaInfo.primaryValue}`
            : ''}
        </p>

        {areaInfo.primaryValue && (
          <p className="text-[11px] font-body text-[#111111]/55 truncate">
            {areaInfo.primaryLabel}
          </p>
        )}

        <p className="text-sm sm:text-[15px] font-display font-bold text-[#111111] tabular-nums pt-0.5">
          {priceDisplay}
        </p>

        <div className="flex items-center gap-1.5 text-[11px] font-body text-[#111111]/65 pt-0.5 min-w-0">
          {item.verificationStatus === 'VERIFIED' && (
            <>
              <span className="inline-flex items-center gap-0.5 text-[#218C5A] font-display font-semibold shrink-0">
                <CheckCircle2 className="w-3 h-3" />
                <span>Verified</span>
              </span>
              <span aria-hidden="true" className="text-[#111111]/25">
                ·
              </span>
            </>
          )}
          <span className="truncate">{subtitle}</span>
        </div>
      </div>
    </Link>
  );
}

interface RelatedProjectCardProps {
  project: ProjectDiscoveryCardDto;
  imageFailed: boolean;
  onImageError: (url?: string | null) => void;
}

export function RelatedProjectCard({
  project,
  imageFailed,
  onImageError,
}: RelatedProjectCardProps) {
  const hasValidImg = Boolean(project.featuredImageUrl && !imageFailed);

  return (
    <Link
      href={`/projects/${project.slug}`}
      className="min-w-[220px] max-w-[260px] flex-1 rounded-xl border border-[#E6E2DC] bg-[#FAFAF8] hover:bg-white hover:border-[#111111]/25 transition-all overflow-hidden flex flex-col justify-between group shrink-0 snap-start"
    >
      <div className="relative aspect-[4/3] w-full bg-gradient-to-br from-[#F5F2EB] via-[#EDE7DC] to-[#E4DEC9] border-b border-[#E6E2DC] overflow-hidden">
        {hasValidImg ? (
          <img
            src={project.featuredImageUrl!}
            alt={project.name}
            referrerPolicy="no-referrer"
            onError={() => onImageError(project.featuredImageUrl)}
            className="w-full h-full object-cover transition-transform duration-300 group-hover:scale-105"
          />
        ) : (
          <div className="w-full h-full flex flex-col items-center justify-center text-center px-3 space-y-1.5">
            <div className="w-9 h-9 rounded-lg bg-white/85 border border-[#DFD8CA] flex items-center justify-center text-[#E85D3F]">
              <Building2 className="w-4 h-4" />
            </div>
            <span className="text-[11px] font-display font-semibold text-[#111111]/65 truncate max-w-full">
              {project.name}
            </span>
          </div>
        )}
      </div>

      <div className="p-3.5 space-y-1.5">
        <h3 className="text-xs sm:text-[13px] font-display font-bold text-[#111111] truncate">
          {project.name}
        </h3>
        <p className="text-[11px] font-body text-[#111111]/65 flex items-center gap-1 truncate">
          <MapPin className="w-3 h-3 text-[#E85D3F] shrink-0" />
          <span className="truncate">{project.location?.name || 'Kolkata'}</span>
        </p>
        {project.startingPrice && (
          <p className="text-xs font-display font-semibold text-[#111111] tabular-nums pt-0.5">
            From {formatIndianPrice(project.startingPrice)}
          </p>
        )}
      </div>
    </Link>
  );
}
