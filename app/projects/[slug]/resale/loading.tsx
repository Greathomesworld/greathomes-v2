import React from 'react';
import { ProjectInventorySkeleton } from '@/src/components/projects/ProjectInventorySkeleton';

export default function ProjectResaleInventoryLoading() {
  return <ProjectInventorySkeleton mode="RESALE" cardCount={6} />;
}
