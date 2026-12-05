'use client';

import { useEffect, useRef } from 'react';
import { useVisitorTelemetry } from '@/src/components/telemetry/VisitorTelemetryProvider';

interface CompareTelemetryTrackerProps {
  mode: 'PROJECTS' | 'RESALE' | 'RENTAL' | 'LOCATIONS';
  idsKey: string;
  itemCount: number;
  pagePath: string;
}

export function CompareTelemetryTracker({
  mode,
  idsKey,
  itemCount,
  pagePath,
}: CompareTelemetryTrackerProps) {
  const { trackEvent } = useVisitorTelemetry();
  const lastSentRef = useRef<string | null>(null);

  useEffect(() => {
    if (!idsKey || itemCount <= 0) return;
    const dedupeKey = `${mode}:${idsKey}`;
    if (lastSentRef.current === dedupeKey) return;
    lastSentRef.current = dedupeKey;

    trackEvent({
      eventType: 'COMPARE_VIEWED',
      entityType: 'COMPARISON',
      pagePath,
      clientEventId: `COMPARE_VIEWED:${mode}:${idsKey}:${Math.floor(Date.now() / 30000)}`,
      metadata: {
        compareMode: mode,
        itemCount,
      },
    }).catch(() => {});
  }, [mode, idsKey, itemCount, pagePath, trackEvent]);

  return null;
}
