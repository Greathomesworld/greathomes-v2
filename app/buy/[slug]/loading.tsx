import React from 'react';
import { PropertyLoadingSkeleton } from '@/src/components/properties/detail/PropertyLoadingSkeleton';

export default function BuyPropertyDetailLoading() {
  return <PropertyLoadingSkeleton mode="RESALE" />;
}
