import React from 'react';
import { ProjectInventorySkeleton } from '@/src/components/projects/ProjectInventorySkeleton';

export default function ProjectRentInventoryLoading() {
  return <ProjectInventorySkeleton mode="RENTAL" cardCount={6} />;
}
