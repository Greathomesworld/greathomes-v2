'use client';

import React from 'react';
import { useRouter } from 'next/navigation';
import { Compass } from 'lucide-react';
import { useLocationIntelligence } from './LocationIntelligenceContext';
import type { LocationTriggerContext } from '@/src/domain/locationIntelligence/entities';

interface FindPropertiesNearMeButtonProps {
  variant?: 'primary' | 'outline' | 'compact';
  triggerContext?: LocationTriggerContext;
  className?: string;
}

export function FindPropertiesNearMeButton({
  variant = 'outline',
  triggerContext = 'FIND_NEAR_ME',
  className = '',
}: FindPropertiesNearMeButtonProps) {
  const router = useRouter();
  const { context, activeCoords, openGpsConsentModal } = useLocationIntelligence();

  const hasActiveGps = Boolean(activeCoords || context?.activeSessionGps?.shared);

  const handleClick = () => {
    if (hasActiveGps) {
      router.push('/nearby');
      return;
    }

    openGpsConsentModal(triggerContext, () => {
      router.push('/nearby');
    });
  };

  if (variant === 'compact') {
    return (
      <button
        type="button"
        onClick={handleClick}
        data-testid="find-near-me-btn"
        className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-display font-semibold transition-colors cursor-pointer shrink-0 ${
          hasActiveGps
            ? 'bg-[#FFF5EE] text-[#E85D3F] border border-[rgba(232,93,63,0.35)] hover:bg-[#FDEAE0]'
            : 'bg-[#111111] text-white hover:bg-neutral-800 border border-[#111111]'
        } ${className}`}
      >
        <Compass className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{hasActiveGps ? 'Near Me (Active)' : 'Near Me'}</span>
      </button>
    );
  }

  if (variant === 'primary') {
    return (
      <button
        type="button"
        onClick={handleClick}
        data-testid="find-near-me-btn"
        className={`inline-flex items-center justify-center gap-2 px-5 py-2.5 rounded-lg bg-[#111111] hover:bg-neutral-800 text-white text-xs sm:text-sm font-display font-semibold transition-colors cursor-pointer ${className}`}
      >
        <Compass className="w-4 h-4 text-[#E85D3F] shrink-0" aria-hidden="true" />
        <span>{hasActiveGps ? 'View Properties Near Me' : 'Find Properties Near Me'}</span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      data-testid="find-near-me-btn"
      className={`inline-flex items-center gap-1.5 text-xs sm:text-sm font-display font-bold py-2 px-4 rounded-lg border transition-colors cursor-pointer ${
        hasActiveGps
          ? 'bg-[#FFF5EE] text-[#E85D3F] border-[rgba(232,93,63,0.45)] hover:bg-[#FDEAE0]'
          : 'bg-[#111111] text-white border-[#111111] hover:bg-neutral-800'
      } ${className}`}
    >
      <Compass className="w-3.5 h-3.5 text-[#E85D3F] shrink-0" aria-hidden="true" />
      <span>{hasActiveGps ? 'Near Me' : 'Find Properties Near Me'}</span>
    </button>
  );
}
