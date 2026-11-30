import { NextRequest } from 'next/server';
import {
  createMigrationDiagnosticGetHandler,
  createMigrationDiagnosticMethodNotAllowedHandler,
} from '@/src/domain/system/migrationDiagnosticHandler';

export const dynamic = 'force-dynamic';

const handleGet = createMigrationDiagnosticGetHandler();
const handleMethodNotAllowed = createMigrationDiagnosticMethodNotAllowedHandler();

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
