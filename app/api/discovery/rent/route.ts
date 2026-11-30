import { NextRequest, NextResponse } from 'next/server';
import { propertyDiscoveryService } from '@/src/domain/projects/services/propertyDiscoveryService';
import { isPersistenceUnavailableError } from '@/src/lib/persistenceGuard';
import { parseBhkQueryParamStrict } from '@/src/domain/projects/typology';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const location = searchParams.get('location') || undefined;
    const rawBedroomCount = searchParams.get('bedroomCount');
    const rawBhk = searchParams.get('bhk');
    const bhkRaw =
      rawBedroomCount !== null && rawBedroomCount.trim() !== '' ? rawBedroomCount : rawBhk;
    const parsedBhk = parseBhkQueryParamStrict(bhkRaw);
    if (parsedBhk.status === 'invalid') {
      return NextResponse.json(
        { success: false, code: 'INVALID_BHK_FILTER', error: parsedBhk.error },
        { status: 400 }
      );
    }
    const bedroomCount = parsedBhk.value;
    const propertyType = searchParams.get('typology') || searchParams.get('propertyType') || undefined;
    const minPrice = searchParams.has('minPrice') ? parseInt(searchParams.get('minPrice')!) : undefined;
    const maxPrice = searchParams.has('maxPrice') ? parseInt(searchParams.get('maxPrice')!) : undefined;
    
    let page = searchParams.has('page') ? parseInt(searchParams.get('page')!) : 1;
    let pageSize = searchParams.has('pageSize') ? parseInt(searchParams.get('pageSize')!) : 20;

    if (isNaN(page) || page < 1) page = 1;
    if (isNaN(pageSize) || pageSize < 1 || pageSize > 100) pageSize = 20;

    const filters = { location, bedroomCount, propertyType, minPrice, maxPrice };

    const results = await propertyDiscoveryService.discoverRent(filters, page, pageSize);
    return NextResponse.json({ success: true, ...results });
  } catch (err: any) {
    if (isPersistenceUnavailableError(err)) {
      return NextResponse.json(
        { success: false, code: 'PERSISTENCE_UNAVAILABLE', error: err.message },
        { status: 503 }
      );
    }
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
