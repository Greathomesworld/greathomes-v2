'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Building2, CheckCircle2, ArrowRight } from 'lucide-react';
import { PropertyDetailProjectViewModel } from '@/src/domain/projects/viewModels/listingDetailViewModel';

interface PropertyProjectSectionProps {
  project: PropertyDetailProjectViewModel;
}

/**
 * PropertyProjectSection
 *
 * Single authoritative Parent Project section (rendered ONLY for project-linked listings).
 * Shows project name, developer, status, locality, approved summary, RERA status (if verified),
 * and link to the project detail page without repeating Location & Connectivity details.
 */
export function PropertyProjectSection({ project }: PropertyProjectSectionProps) {
  const [imgError, setImgError] = useState(false);
  const showImage = Boolean(project.featuredImageUrl && !imgError);

  const metaParts = [
    project.developerName ? `By ${project.developerName}` : null,
    project.statusDisplay || null,
    project.locationName || null,
    project.bhkSummary || null,
  ].filter((p): p is string => Boolean(p));

  return (
    <section
      id="project"
      aria-labelledby="parent-project-heading"
      className="scroll-mt-32"
    >
      <div className="bg-white rounded-2xl border border-[#E6E2DC] p-5 sm:p-6 shadow-2xs space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <span className="text-[11px] font-display tracking-wide text-[#E85D3F] font-semibold block">
              Parent Project
            </span>
            <h2
              id="parent-project-heading"
              className="text-base sm:text-lg font-display font-bold text-[#111111]"
            >
              {project.name}
            </h2>
          </div>

          {project.reraVerified && (
            <span className="inline-flex items-center gap-1.5 text-xs font-display font-semibold text-[#218C5A]">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>RERA Verified</span>
            </span>
          )}
        </div>

        <div className="flex flex-col sm:flex-row gap-4 sm:gap-5 items-stretch sm:items-center pt-1">
          {/* Project Thumbnail */}
          <div className="w-full sm:w-44 h-40 sm:h-32 rounded-xl overflow-hidden bg-gradient-to-br from-[#F5F2EB] via-[#EDE7DC] to-[#E4DEC9] border border-[#DFD8CA] shrink-0 flex items-center justify-center">
            {showImage ? (
              <img
                src={project.featuredImageUrl!}
                alt={project.name}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="flex flex-col items-center justify-center text-center px-3 py-2 space-y-1">
                <div className="w-9 h-9 rounded-lg bg-white/85 border border-[#DFD8CA] flex items-center justify-center text-[#E85D3F]">
                  <Building2 className="w-5 h-5" />
                </div>
                <span className="text-[10px] font-display font-semibold text-[#111111]/65">
                  Parent Project
                </span>
              </div>
            )}
          </div>

          {/* Project Details */}
          <div className="flex-1 min-w-0 space-y-2">
            {metaParts.length > 0 && (
              <p className="text-xs font-body text-[#111111]/70 leading-relaxed">
                {metaParts.join(' · ')}
              </p>
            )}

            {project.shortDescription && (
              <p className="text-xs sm:text-sm text-[#111111]/75 font-body line-clamp-3 leading-relaxed">
                {project.shortDescription}
              </p>
            )}

            <div className="pt-1">
              <Link
                href={project.url}
                className="inline-flex items-center justify-center gap-1.5 min-h-[40px] py-2 px-4 rounded-xl bg-white hover:bg-[#FFF5F0] text-[#E85D3F] border border-[#E85D3F]/50 text-xs font-display font-semibold transition-colors shadow-2xs whitespace-nowrap"
              >
                <span>View Project Details</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
