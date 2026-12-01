import { NextRequest } from 'next/server';
import {
  createMigrationCompareGetHandler,
  createMigrationCompareMethodNotAllowedHandler,
} from '@/src/domain/system/migrationCompareHandler';

export const dynamic = 'force-dynamic';

const handleGet = createMigrationCompareGetHandler();
const handleMethodNotAllowed = createMigrationCompareMethodNotAllowedHandler();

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
