import { NextRequest, NextResponse } from 'next/server';
import { ensureSeedData } from '@/src/infrastructure/seed';
import { verifyStaffCapability, hasCapability } from '@/src/domain/auth/capabilities';
import { auditService } from '@/src/domain/audit/auditService';
import { extractRequestContext, withCorrelationHeaders } from '@/src/lib/requestContext';
import { customerRepository } from '@/src/domain/customer/repositories/index';
import { buyingIntentService } from '@/src/domain/visitorIntelligence/services/buyingIntentService';
import { CustomerInterestValidationError } from '@/src/domain/visitorIntelligence/repositories/customerInterestRepository';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

type RouteContext = { params?: Promise<{ id?: string }> };

async function resolveCustomerId(req: NextRequest, context?: RouteContext): Promise<string> {
  const fromQuery = req.nextUrl.searchParams.get('customerId')?.trim();
  if (fromQuery) return fromQuery;
  if (context?.params) {
    const resolved = await context.params;
    if (resolved?.id?.trim()) return resolved.id.trim();
  }
  return '';
}

export async function GET(req: NextRequest, context?: RouteContext) {
  const { requestId } = extractRequestContext(req);
  const auth = await verifyStaffCapability(req, 'customer_intelligence.read');
  if (!auth.authorized || !auth.role) {
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: auth.error || 'Unauthorized' },
        { status: auth.status || auth.statusCode || 401 }
      ),
      requestId
    );
  }

  try {
    await ensureSeedData();
    const id = await resolveCustomerId(req, context);
    if (!id) {
      return withCorrelationHeaders(
        NextResponse.json({ success: false, error: 'Customer ID is required' }, { status: 400 }),
        requestId
      );
    }

    const cust = await customerRepository.findById(id);
    if (!cust) {
      return withCorrelationHeaders(
        NextResponse.json({ success: false, error: 'Customer not found' }, { status: 404 }),
        requestId
      );
    }

    const statusParam = req.nextUrl.searchParams.get('status') || 'ALL';
    const items = await buyingIntentService.listForCustomer(id, { status: statusParam as any });
    const canWrite = hasCapability(auth.role, 'customer_intelligence.write');

    const response = NextResponse.json({
      success: true,
      items,
      canWrite,
    });
    response.headers.set('Cache-Control', 'no-store');
    return withCorrelationHeaders(response, requestId);
  } catch (error: any) {
    console.error('[CustomerIntelligence:Interests:GET] Error:', error?.message || error);
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: 'Failed to load customer buying interests' },
        { status: 500 }
      ),
      requestId
    );
  }
}

export async function POST(req: NextRequest, context?: RouteContext) {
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
    const id = await resolveCustomerId(req, context);
    if (!id) {
      return withCorrelationHeaders(
        NextResponse.json({ success: false, error: 'Customer ID is required' }, { status: 400 }),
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

    if (body.mode === 'RECONCILE_SIGNALS') {
      const result = await buyingIntentService.reconcileCustomerInterestsFromSignals(id);
      await auditService.record(req, { id: auth.staff?.id, role: auth.role }, {
        action: 'CUSTOMER_INTERESTS_SYNCED',
        resourceType: 'CUSTOMER_INTEREST',
        resourceId: id,
        resourceLabel: `Synchronized buying interests for customer ${id}`,
        metadata: {
          customerId: id,
          createdCount: result.createdCount,
          updatedCount: result.updatedCount,
        },
      });
      const response = NextResponse.json({
        success: true,
        mode: 'RECONCILE_SIGNALS',
        createdCount: result.createdCount,
        updatedCount: result.updatedCount,
        items: result.interests,
      });
      response.headers.set('Cache-Control', 'no-store');
      return withCorrelationHeaders(response, requestId);
    }

    const created = await buyingIntentService.createForCustomer(id, {
      visitorId: typeof body.visitorId === 'string' ? body.visitorId : undefined,
      sourceEnquiryId: typeof body.sourceEnquiryId === 'string' ? body.sourceEnquiryId : undefined,
      interestType: body.interestType,
      projectId: typeof body.projectId === 'string' ? body.projectId : null,
      resaleListingId: typeof body.resaleListingId === 'string' ? body.resaleListingId : null,
      rentalListingId: typeof body.rentalListingId === 'string' ? body.rentalListingId : null,
      configurationId: typeof body.configurationId === 'string' ? body.configurationId : null,
      locationId: typeof body.locationId === 'string' ? body.locationId : null,
      title: typeof body.title === 'string' ? body.title : '',
      preferredBhk: body.preferredBhk,
      areaBasis: body.areaBasis,
      budgetMin: body.budgetMin,
      budgetMax: body.budgetMax,
      status: body.status,
      priority: body.priority,
      notes: typeof body.notes === 'string' ? body.notes : null,
    });

    await auditService.record(req, { id: auth.staff?.id, role: auth.role }, {
      action: 'CUSTOMER_INTEREST_CREATED',
      resourceType: 'CUSTOMER_INTEREST',
      resourceId: created.id,
      resourceLabel: `Created ${created.interestType} interest '${created.title}' for customer ${id}`,
      metadata: {
        customerId: id,
        interestId: created.id,
        interestType: created.interestType,
        status: created.status,
      },
    });

    const response = NextResponse.json(
      {
        success: true,
        item: created,
      },
      { status: 201 }
    );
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
    console.error('[CustomerIntelligence:Interests:POST] Error:', error?.message || error);
    return withCorrelationHeaders(
      NextResponse.json(
        { success: false, error: 'Failed to save customer buying interest' },
        { status: 500 }
      ),
      requestId
    );
  }
}
