import { NextRequest, NextResponse } from 'next/server';
import { verifyCustomerAuth } from '@/src/domain/customer/customerAuth';
import { watchlistService } from '@/src/domain/customer/services/watchlistService';
import { customerIntelligenceService } from '@/src/domain/visitorIntelligence/services/customerIntelligenceService';
import { buyingIntentService } from '@/src/domain/visitorIntelligence/services/buyingIntentService';
import { isOptedOutRequest } from '@/src/domain/visitorIntelligence/validation';
import { schedulePostResponseTask } from '@/src/lib/postResponse';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';

export async function GET(req: NextRequest) {
  const { requestId } = extractRequestContext(req);
  const auth = await verifyCustomerAuth(req);

  if (!auth.authorized || !auth.customerId) {
    const response = NextResponse.json(
      { success: false, error: auth.error || 'Unauthorized' },
      { status: auth.statusCode || 401 }
    );
    return withCorrelationHeaders(response, requestId);
  }

  try {
    const items = await watchlistService.getProjectWatchlist(auth.customerId);
    const response = NextResponse.json({ success: true, items });
    return withCorrelationHeaders(response, requestId);
  } catch (error: any) {
    const response = NextResponse.json(
      { success: false, error: error.message || 'Failed to list project watchlist' },
      { status: 500 }
    );
    return withCorrelationHeaders(response, requestId);
  }
}

export async function POST(req: NextRequest) {
  const { requestId } = extractRequestContext(req);
  const auth = await verifyCustomerAuth(req);

  if (!auth.authorized || !auth.customerId) {
    const response = NextResponse.json(
      { success: false, error: auth.error || 'Unauthorized' },
      { status: auth.statusCode || 401 }
    );
    return withCorrelationHeaders(response, requestId);
  }

  try {
    const body = await req.json();
    const { projectId, enabled } = body;

    if (!projectId) {
      const response = NextResponse.json(
        { success: false, error: 'projectId is required' },
        { status: 400 }
      );
      return withCorrelationHeaders(response, requestId);
    }

    const isEnabled = enabled !== false;
    const watch = await watchlistService.watchProject(auth.customerId, projectId, isEnabled);
    const customerId = auth.customerId;
    const { ipAddress } = extractRequestContext(req);
    const optedOut = isOptedOutRequest(req);
    const telemetryHeaders = new Headers();
    const ua = req.headers.get('user-agent');
    if (ua) telemetryHeaders.set('user-agent', ua);
    const cookieHdr = req.headers.get('cookie');
    if (cookieHdr) telemetryHeaders.set('cookie', cookieHdr);
    const snapshotReq = new Request(req.url, { headers: telemetryHeaders });

    schedulePostResponseTask(async () => {
      if (!optedOut) {
        await customerIntelligenceService.ingestEvent(
          snapshotReq,
          {
            eventType: isEnabled ? 'PROJECT_WATCHED' : 'PROJECT_UNWATCHED',
            pagePath: `/projects/${projectId}`,
            entityType: 'PROJECT',
            entityId: projectId,
            clientEventId: `PROJ_WATCH:${customerId}:${projectId}:${isEnabled ? '1' : '0'}:${Math.floor(Date.now() / 5000)}`,
          },
          customerId,
          ipAddress
        );
      }
      if (isEnabled) {
        await buyingIntentService.upsertDerivedInterestSignal({
          customerId,
          interestType: 'PROJECT',
          projectId,
          title: projectId,
          priority: 35,
          evidenceSource: 'PROJECT_WATCHED',
          evidenceDetail: 'Customer enabled project watchlist alerts',
        });
      }
    }, 'project-watch-signal');

    const response = NextResponse.json({ success: true, watch }, { status: 201 });
    return withCorrelationHeaders(response, requestId);
  } catch (error: any) {
    const response = NextResponse.json(
      { success: false, error: error.message || 'Failed to watch project' },
      { status: 400 }
    );
    return withCorrelationHeaders(response, requestId);
  }
}

export async function DELETE(req: NextRequest) {
  const { requestId } = extractRequestContext(req);
  const auth = await verifyCustomerAuth(req);

  if (!auth.authorized || !auth.customerId) {
    const response = NextResponse.json(
      { success: false, error: auth.error || 'Unauthorized' },
      { status: auth.statusCode || 401 }
    );
    return withCorrelationHeaders(response, requestId);
  }

  try {
    const { searchParams } = new URL(req.url);
    const projectId = searchParams.get('projectId');

    if (!projectId) {
      const response = NextResponse.json(
        { success: false, error: 'projectId is required' },
        { status: 400 }
      );
      return withCorrelationHeaders(response, requestId);
    }

    const unwatched = await watchlistService.unwatchProject(auth.customerId, projectId);
    if (unwatched && !isOptedOutRequest(req)) {
      const customerId = auth.customerId;
      const { ipAddress } = extractRequestContext(req);
      const telemetryHeaders = new Headers();
      const ua = req.headers.get('user-agent');
      if (ua) telemetryHeaders.set('user-agent', ua);
      const cookieHdr = req.headers.get('cookie');
      if (cookieHdr) telemetryHeaders.set('cookie', cookieHdr);
      const snapshotReq = new Request(req.url, { headers: telemetryHeaders });

      schedulePostResponseTask(async () => {
        await customerIntelligenceService.ingestEvent(
          snapshotReq,
          {
            eventType: 'PROJECT_UNWATCHED',
            pagePath: `/projects/${projectId}`,
            entityType: 'PROJECT',
            entityId: projectId,
            clientEventId: `PROJ_UNWATCH:${customerId}:${projectId}:${Math.floor(Date.now() / 5000)}`,
          },
          customerId,
          ipAddress
        );
      }, 'project-unwatch-telemetry');
    }

    const response = NextResponse.json({ success: true, deleted: unwatched });
    return withCorrelationHeaders(response, requestId);
  } catch (error: any) {
    const response = NextResponse.json(
      { success: false, error: error.message || 'Failed to unwatch project' },
      { status: 400 }
    );
    return withCorrelationHeaders(response, requestId);
  }
}
