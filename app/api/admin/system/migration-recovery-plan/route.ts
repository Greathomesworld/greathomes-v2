import { NextRequest } from 'next/server';
import {
  createMigrationRecoveryPlanGetHandler,
  createMigrationRecoveryPlanMethodNotAllowedHandler,
} from '@/src/domain/system/migrationRecoveryPlanHandler';

export const dynamic = 'force-dynamic';

const handleGet = createMigrationRecoveryPlanGetHandler();
const handleMethodNotAllowed = createMigrationRecoveryPlanMethodNotAllowedHandler();

export async function GET(req: NextRequest) {
  return handleGet(req);
}

export async function POST(req: NextRequest) {
  return handleMethodNotAllowed(req);
}

export async function PUT(req: NextRequest) {
  return handleMethodNotAllowed(req);
}

export async function PATCH(req: NextRequest) {
  return handleMethodNotAllowed(req);
}

export async function DELETE(req: NextRequest) {
  return handleMethodNotAllowed(req);
}
