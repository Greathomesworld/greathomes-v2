import React from 'react';
import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

function cn(...inputs: Array<string | undefined | null | false>) {
  return twMerge(clsx(inputs));
}

export type SkeletonTone = 'default' | 'subtle' | 'dark';

export interface SkeletonPrimitiveProps extends React.HTMLAttributes<HTMLDivElement> {
  tone?: SkeletonTone;
}

/**
 * Great Homes Unified Skeleton Primitives
 *
 * Editorial warm neutral stone surfaces (#EAE5DC / #F2EEE7) designed for
 * Great Homes' #FAFAF8 canvas and #FFFFFF card surfaces, plus #242424 dark tone.
 * Automatically respects prefers-reduced-motion via .gh-skeleton CSS rules.
 */
export function SkeletonBox({
  className,
  tone = 'default',
  ...props
}: SkeletonPrimitiveProps) {
  return (
    <div
      aria-hidden="true"
      className={cn(
        tone === 'dark'
          ? 'gh-skeleton-dark'
          : tone === 'subtle'
          ? 'gh-skeleton-subtle'
          : 'gh-skeleton',
        'rounded-md',
        className
      )}
      {...props}
    />
  );
}

export interface SkeletonRegionProps extends React.HTMLAttributes<HTMLDivElement> {
  label?: string;
  delayedFade?: boolean;
}

/**
 * Accessible loading region wrapper with optional delayed fade-in
 * to prevent harsh skeleton flashes on near-instant navigations.
 */
export function SkeletonRegion({
  label = 'Loading content',
  delayedFade = true,
  className,
  children,
  ...props
}: SkeletonRegionProps) {
  return (
    <div
      role="status"
      aria-busy="true"
      aria-live="polite"
      className={cn(delayedFade && 'gh-skeleton-enter', className)}
      {...props}
    >
      <span className="sr-only">{label}</span>
      {children}
    </div>
  );
}

export const SkeletonLine = ({
  className,
  tone = 'default',
}: {
  className?: string;
  tone?: SkeletonTone;
}) => <SkeletonBox tone={tone} className={cn('rounded-md', className)} />;

export const SkeletonHeading = ({
  className,
  tone = 'default',
}: {
  className?: string;
  tone?: SkeletonTone;
}) => <SkeletonBox tone={tone} className={cn('h-6 rounded-md', className)} />;

export const SkeletonText = ({
  className,
  tone = 'subtle',
}: {
  className?: string;
  tone?: SkeletonTone;
}) => <SkeletonBox tone={tone} className={cn('h-4 rounded-md', className)} />;

export const SkeletonCard = ({
  className,
  tone = 'subtle',
}: {
  className?: string;
  tone?: SkeletonTone;
}) => <SkeletonBox tone={tone} className={cn('rounded-xl', className)} />;

export const SkeletonImage = ({
  className,
  tone = 'default',
}: {
  className?: string;
  tone?: SkeletonTone;
}) => <SkeletonBox tone={tone} className={cn('rounded-lg', className)} />;

export const SkeletonButton = ({
  className,
  tone = 'default',
}: {
  className?: string;
  tone?: SkeletonTone;
}) => <SkeletonBox tone={tone} className={cn('h-10 w-24 rounded-lg', className)} />;

export const SkeletonInput = ({
  className,
  tone = 'subtle',
}: {
  className?: string;
  tone?: SkeletonTone;
}) => <SkeletonBox tone={tone} className={cn('h-10 w-full rounded-lg', className)} />;

export const SkeletonBadge = ({
  className,
  tone = 'subtle',
}: {
  className?: string;
  tone?: SkeletonTone;
}) => <SkeletonBox tone={tone} className={cn('h-6 w-20 rounded-md', className)} />;

export const SkeletonPrice = ({
  showSubline = false,
  className,
}: {
  showSubline?: boolean;
  className?: string;
}) => (
  <div aria-hidden="true" className={cn('space-y-1', className)}>
    <SkeletonBox tone="subtle" className="h-2.5 w-16 rounded-xs" />
    <SkeletonBox tone="default" className="h-6 sm:h-7 w-24 rounded-md" />
    {showSubline && <SkeletonBox tone="subtle" className="h-3 w-28 rounded-xs" />}
  </div>
);

export const SkeletonFilterControl = ({
  className,
}: {
  className?: string;
}) => (
  <div
    aria-hidden="true"
    className={cn(
      'h-[34px] bg-[#FAFAF8] border border-[rgba(17,17,17,0.08)] rounded-lg px-3 flex items-center justify-between gap-2',
      className
    )}
  >
    <SkeletonBox tone="default" className="h-3 w-20 rounded-xs" />
    <SkeletonBox tone="subtle" className="h-3 w-3 rounded-xs shrink-0" />
  </div>
);

export const SkeletonTableRow = () => (
  <tr aria-hidden="true">
    {[1, 2, 3, 4].map((i) => (
      <td key={i} className="p-4">
        <SkeletonLine className="h-4 w-full" />
      </td>
    ))}
  </tr>
);
