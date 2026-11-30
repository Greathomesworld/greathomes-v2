import { NextRequest, NextResponse } from 'next/server';
import { propertyDiscoveryService } from '@/src/domain/projects/services/propertyDiscoveryService';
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
    const minPrice = searchParams.has('minPrice') ? parseInt(searchParams.get('minPrice')!, 10) : undefined;
    const maxPrice = searchParams.has('maxPrice') ? parseInt(searchParams.get('maxPrice')!, 10) : undefined;
    
    let page = searchParams.has('page') ? parseInt(searchParams.get('page')!, 10) : 1;
    let pageSize = searchParams.has('pageSize') ? parseInt(searchParams.get('pageSize')!, 10) : 20;

    if (isNaN(page) || page < 1) page = 1;
    if (isNaN(pageSize) || pageSize < 1 || pageSize > 100) pageSize = 20;

    const filters = { location, bedroomCount, propertyType, minPrice, maxPrice };

    const results = await propertyDiscoveryService.discoverProjects(filters, page, pageSize);
    return NextResponse.json({ success: true, ...results });
  } catch (err: any) {
    return NextResponse.json({ success: false, error: err.message }, { status: 500 });
  }
}
