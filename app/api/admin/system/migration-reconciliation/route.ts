import { NextRequest } from 'next/server';
import {
  createMigrationReconciliationGetHandler,
  createMigrationReconciliationMethodNotAllowedHandler,
} from '@/src/domain/system/migrationReconciliationHandler';

export const dynamic = 'force-dynamic';

const handleGet = createMigrationReconciliationGetHandler();
const handleMethodNotAllowed = createMigrationReconciliationMethodNotAllowedHandler();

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
