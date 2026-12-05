import { NextRequest, NextResponse } from 'next/server';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { verifyStaffCapability } from '@/src/domain/auth/capabilities';
import { auditService } from '@/src/domain/audit/auditService';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';
import { buyingIntentService } from '@/src/domain/visitorIntelligence/services/buyingIntentService';
import { CustomerInterestValidationError } from '@/src/domain/visitorIntelligence/repositories/customerInterestRepository';
import { UpdateCustomerInterestInput } from '@/src/domain/visitorIntelligence/entities';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params?: Promise<{ id?: string; interestId?: string }> };

async function resolveIds(
  req: NextRequest,
  context?: RouteContext
): Promise<{ id: string; interestId: string }> {
  let id = req.nextUrl.searchParams.get('customerId')?.trim() || '';
  let interestId = req.nextUrl.searchParams.get('interestId')?.trim() || '';
  if ((!id || !interestId) && context?.params) {
    const resolved = await context.params;
    if (!id && resolved?.id?.trim()) id = resolved.id.trim();
    if (!interestId && resolved?.interestId?.trim()) interestId = resolved.interestId.trim();
  }
  return { id, interestId };
}

export async function PATCH(req: NextRequest, context?: RouteContext) {
  const { requestId } = extractRequestContext(req);
  const auth = await verifyStaffCapability(req, 'customer_intelligence.write');
  if (!auth.authorized || !auth.role) {
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: auth.error || 'Forbidden' },
        { status: auth.status || auth.statusCode || 403 }
      ),
      requestId
    );
  }

  try {
    await ensureSeedData();
    const { id, interestId } = await resolveIds(req, context);
    if (!id || !interestId) {
      return withCorrelationHeaders(
        NextResponse.json(
          { success: false, error: 'Customer ID and interest ID are required' },
          { status: 400 }
        ),
        requestId
      );
    }

    const body = await req.json().catch(() => null);
    if (!body || typeof body !== 'object') {
      return withCorrelationHeaders(
        NextResponse.json({ success: false, error: 'Invalid JSON request body.' }, { status: 400 }),
        requestId
      );
    }

    const patch: UpdateCustomerInterestInput = {};
    if (body.interestType !== undefined) patch.interestType = body.interestType;
    if (body.projectId !== undefined) patch.projectId = body.projectId;
    if (body.resaleListingId !== undefined) patch.resaleListingId = body.resaleListingId;
    if (body.rentalListingId !== undefined) patch.rentalListingId = body.rentalListingId;
    if (body.configurationId !== undefined) patch.configurationId = body.configurationId;
    if (body.locationId !== undefined) patch.locationId = body.locationId;
    if (body.title !== undefined) patch.title = body.title;
    if (body.preferredBhk !== undefined) patch.preferredBhk = body.preferredBhk;
    if (body.areaBasis !== undefined) patch.areaBasis = body.areaBasis;
    if (body.budgetMin !== undefined) patch.budgetMin = body.budgetMin;
    if (body.budgetMax !== undefined) patch.budgetMax = body.budgetMax;
    if (body.status !== undefined) patch.status = body.status;
    if (body.priority !== undefined) patch.priority = body.priority;
    if (body.notes !== undefined) patch.notes = body.notes;

    const updated = await buyingIntentService.updateForCustomer(id, interestId, patch);
    if (!updated) {
      return withCorrelationHeaders(
        NextResponse.json(
          { success: false, error: 'Customer buying interest not found' },
          { status: 404 }
        ),
        requestId
      );
    }

    await auditService.record(req, { id: auth.staff?.id, role: auth.role }, {
      action: 'CUSTOMER_INTEREST_UPDATED',
      resourceType: 'CUSTOMER_INTEREST',
      resourceId: updated.id,
      resourceLabel: `Updated buying interest '${updated.title}' (${updated.status})`,
      metadata: {
        customerId: id,
        interestId: updated.id,
        status: updated.status,
        priority: updated.priority,
      },
    });

    const response = NextResponse.json({
      success: true,
      item: updated,
    });
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  } catch (error: any) {
    if (error instanceof CustomerInterestValidationError) {
      return withCorrelationHeaders(
        NextResponse.json(
          { success: false, error: error.message },
          { status: error.statusCode }
        ),
        requestId
      );
    }
    console.error('[CustomerIntelligence:Interests:PATCH] Error:', error?.message || error);
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: 'Failed to update customer buying interest' },
        { status: 500 }
      ),
      requestId
    );
  }
}

export async function DELETE(req: NextRequest, context?: RouteContext) {
  const { requestId } = extractRequestContext(req);
  const auth = await verifyStaffCapability(req, 'customer_intelligence.write');
  if (!auth.authorized || !auth.role) {
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: auth.error || 'Forbidden' },
        { status: auth.status || auth.statusCode || 403 }
      ),
      requestId
    );
  }

  try {
    await ensureSeedData();
    const { id, interestId } = await resolveIds(req, context);
    if (!id || !interestId) {
      return withCorrelationHeaders(
        NextResponse.json(
          { success: false, error: 'Customer ID and interest ID are required' },
          { status: 400 }
        ),
        requestId
      );
    }

    const deleted = await buyingIntentService.deleteForCustomer(id, interestId);
    if (!deleted) {
      return withCorrelationHeaders(
        NextResponse.json(
          { success: false, error: 'Customer buying interest not found' },
          { status: 404 }
        ),
        requestId
      );
    }

    await auditService.record(req, { id: auth.staff?.id, role: auth.role }, {
      action: 'CUSTOMER_INTEREST_DELETED',
      resourceType: 'CUSTOMER_INTEREST',
      resourceId: interestId,
      resourceLabel: `Deleted buying interest ${interestId} for customer ${id}`,
      metadata: {
        customerId: id,
        interestId,
      },
    });

    const response = NextResponse.json({
      success: true,
      deletedId: interestId,
    });
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  } catch (error: any) {
    console.error('[CustomerIntelligence:Interests:DELETE] Error:', error?.message || error);
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: 'Failed to delete customer buying interest' },
        { status: 500 }
      ),
      requestId
    );
  }
}
