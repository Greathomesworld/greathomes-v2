import React from 'react';
import { PropertyLoadingSkeleton } from '@/src/components/properties/detail/PropertyLoadingSkeleton';

export default function RentPropertyDetailLoading() {
  return <PropertyLoadingSkeleton mode="RENTAL" />;
}
