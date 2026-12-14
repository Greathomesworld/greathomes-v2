import { NextRequest } from 'next/server';
import {
  createMigrationCloneRehearsalMethodNotAllowedHandler,
  createMigrationCloneRehearsalPostHandler,
} from '@/src/domain/system/migrationCloneRehearsalHandler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const handlePost = createMigrationCloneRehearsalPostHandler();
const handleMethodNotAllowed = createMigrationCloneRehearsalMethodNotAllowedHandler();

export async function POST(req: NextRequest) {
  return handlePost(req);
}

export async function GET(req: NextRequest) {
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
