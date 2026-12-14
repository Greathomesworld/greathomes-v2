import { NextRequest, NextResponse } from 'next/server';
import { buildCsrfForbiddenResponse, validateMutationCsrf } from '@/src/lib/csrf';

export async function middleware(req: NextRequest) {
  const csrfResult = await validateMutationCsrf(req);
  if (!csrfResult.ok) {
    return buildCsrfForbiddenResponse(req, csrfResult);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/api/:path*'],
};
