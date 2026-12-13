/**
 * Canonical Pan-India RERA Authority & Location Context Helpers
 * Covers all 28 Indian states and 8 Union Territories without hardcoding a single regional default.
 */

export interface StateReraMapping {
  stateName: string;
  stateSlug: string;
  aliases: string[];
  authorityCode: string;
  authorityFullName: string;
  regNumberPatterns: RegExp[];
}

export const INDIAN_STATE_AND_UT_RERA_AUTHORITIES: readonly StateReraMapping[] = [
  // 28 States
  {
    stateName: 'Andhra Pradesh',
    stateSlug: 'andhra-pradesh',
    aliases: ['andhra pradesh', 'ap'],
    authorityCode: 'APRERA',
    authorityFullName: 'Andhra Pradesh Real Estate Regulatory Authority',
    regNumberPatterns: [/^P(?:0[13-9]|1\d)\d{6,}/i, /^APRERA/i],
  },
  {
    stateName: 'Arunachal Pradesh',
    stateSlug: 'arunachal-pradesh',
    aliases: ['arunachal pradesh'],
    authorityCode: 'Arunachal Pradesh RERA',
    authorityFullName: 'Arunachal Pradesh Real Estate Regulatory Authority',
    regNumberPatterns: [/^AR\/?RERA/i],
  },
  {
    stateName: 'Assam',
    stateSlug: 'assam',
    aliases: ['assam'],
    authorityCode: 'Assam RERA',
    authorityFullName: 'Assam Real Estate Regulatory Authority',
    regNumberPatterns: [/^RERAA/i, /^ASSAM\/?RERA/i],
  },
  {
    stateName: 'Bihar',
    stateSlug: 'bihar',
    aliases: ['bihar'],
    authorityCode: 'Bihar RERA',
    authorityFullName: 'Real Estate Regulatory Authority Bihar',
    regNumberPatterns: [/^BRERAP/i, /^BRERA/i],
  },
  {
    stateName: 'Chhattisgarh',
    stateSlug: 'chhattisgarh',
    aliases: ['chhattisgarh', 'chattisgarh'],
    authorityCode: 'CG RERA',
    authorityFullName: 'Chhattisgarh Real Estate Regulatory Authority',
    regNumberPatterns: [/^PCGRERA/i, /^CGRERA/i],
  },
  {
    stateName: 'Goa',
    stateSlug: 'goa',
    aliases: ['goa'],
    authorityCode: 'Goa RERA',
    authorityFullName: 'Goa Real Estate Regulatory Authority',
    regNumberPatterns: [/^PRGO/i, /^GOARERA/i],
  },
  {
    stateName: 'Gujarat',
    stateSlug: 'gujarat',
    aliases: ['gujarat'],
    authorityCode: 'GujRERA',
    authorityFullName: 'Gujarat Real Estate Regulatory Authority',
    regNumberPatterns: [/^PR\/GJ\//i, /^PRGJ/i, /^GUJRERA/i],
  },
  {
    stateName: 'Haryana',
    stateSlug: 'haryana',
    aliases: ['haryana'],
    authorityCode: 'HRERA',
    authorityFullName: 'Haryana Real Estate Regulatory Authority',
    regNumberPatterns: [/^RC\/REP\/HARERA/i, /^HARERA/i, /^HRERA/i, /^GGM\//i, /^PKL\//i],
  },
  {
    stateName: 'Himachal Pradesh',
    stateSlug: 'himachal-pradesh',
    aliases: ['himachal pradesh', 'hp'],
    authorityCode: 'HPRERA',
    authorityFullName: 'Himachal Pradesh Real Estate Regulatory Authority',
    regNumberPatterns: [/^HPRERA/i],
  },
  {
    stateName: 'Jharkhand',
    stateSlug: 'jharkhand',
    aliases: ['jharkhand'],
    authorityCode: 'JHARERA',
    authorityFullName: 'Jharkhand Real Estate Regulatory Authority',
    regNumberPatterns: [/^JHARERA/i],
  },
  {
    stateName: 'Karnataka',
    stateSlug: 'karnataka',
    aliases: ['karnataka'],
    authorityCode: 'Karnataka RERA',
    authorityFullName: 'Karnataka Real Estate Regulatory Authority',
    regNumberPatterns: [/^PRM\/KA\/RERA/i, /^KARERA/i],
  },
  {
    stateName: 'Kerala',
    stateSlug: 'kerala',
    aliases: ['kerala'],
    authorityCode: 'K-RERA',
    authorityFullName: 'Kerala Real Estate Regulatory Authority',
    regNumberPatterns: [/^K-RERA/i, /^KRERA/i],
  },
  {
    stateName: 'Madhya Pradesh',
    stateSlug: 'madhya-pradesh',
    aliases: ['madhya pradesh', 'mp'],
    authorityCode: 'MP RERA',
    authorityFullName: 'Madhya Pradesh Real Estate Regulatory Authority',
    regNumberPatterns: [/^P-[A-Z]{3}-\d{2}-\d+/i, /^MPRERA/i],
  },
  {
    stateName: 'Maharashtra',
    stateSlug: 'maharashtra',
    aliases: ['maharashtra'],
    authorityCode: 'MahaRERA',
    authorityFullName: 'Maharashtra Real Estate Regulatory Authority',
    regNumberPatterns: [/^P5\d{2}\d{6,}/i, /^MAHARERA/i],
  },
  {
    stateName: 'Manipur',
    stateSlug: 'manipur',
    aliases: ['manipur'],
    authorityCode: 'Manipur RERA',
    authorityFullName: 'Manipur Real Estate Regulatory Authority',
    regNumberPatterns: [/^MNRERA/i],
  },
  {
    stateName: 'Meghalaya',
    stateSlug: 'meghalaya',
    aliases: ['meghalaya'],
    authorityCode: 'Meghalaya RERA',
    authorityFullName: 'Meghalaya Real Estate Regulatory Authority',
    regNumberPatterns: [/^MLRERA/i],
  },
  {
    stateName: 'Mizoram',
    stateSlug: 'mizoram',
    aliases: ['mizoram'],
    authorityCode: 'Mizoram RERA',
    authorityFullName: 'Mizoram Real Estate Regulatory Authority',
    regNumberPatterns: [/^MZRERA/i],
  },
  {
    stateName: 'Nagaland',
    stateSlug: 'nagaland',
    aliases: ['nagaland'],
    authorityCode: 'Nagaland RERA',
    authorityFullName: 'Nagaland Real Estate Regulatory Authority',
    regNumberPatterns: [/^NLRERA/i],
  },
  {
    stateName: 'Odisha',
    stateSlug: 'odisha',
    aliases: ['odisha', 'orissa'],
    authorityCode: 'ORERA',
    authorityFullName: 'Odisha Real Estate Regulatory Authority',
    regNumberPatterns: [/^RP\/\d{2}\/\d{4}/i, /^ORERA/i],
  },
  {
    stateName: 'Punjab',
    stateSlug: 'punjab',
    aliases: ['punjab'],
    authorityCode: 'Punjab RERA',
    authorityFullName: 'Real Estate Regulatory Authority Punjab',
    regNumberPatterns: [/^PBRERA/i],
  },
  {
    stateName: 'Rajasthan',
    stateSlug: 'rajasthan',
    aliases: ['rajasthan'],
    authorityCode: 'Rajasthan RERA',
    authorityFullName: 'Rajasthan Real Estate Regulatory Authority',
    regNumberPatterns: [/^RAJ\/P\//i, /^RAJRERA/i],
  },
  {
    stateName: 'Sikkim',
    stateSlug: 'sikkim',
    aliases: ['sikkim'],
    authorityCode: 'Sikkim RERA',
    authorityFullName: 'Sikkim Real Estate Regulatory Authority',
    regNumberPatterns: [/^SKRERA/i],
  },
  {
    stateName: 'Tamil Nadu',
    stateSlug: 'tamil-nadu',
    aliases: ['tamil nadu', 'tamilnadu'],
    authorityCode: 'TNRERA',
    authorityFullName: 'Tamil Nadu Real Estate Regulatory Authority',
    regNumberPatterns: [/^TN\/\d+/i, /^TNRERA/i],
  },
  {
    stateName: 'Telangana',
    stateSlug: 'telangana',
    aliases: ['telangana'],
    authorityCode: 'TS RERA',
    authorityFullName: 'Telangana State Real Estate Regulatory Authority',
    regNumberPatterns: [/^P0\d{2}\d{6,}/i, /^TSRERA/i],
  },
  {
    stateName: 'Tripura',
    stateSlug: 'tripura',
    aliases: ['tripura'],
    authorityCode: 'Tripura RERA',
    authorityFullName: 'Tripura Real Estate Regulatory Authority',
    regNumberPatterns: [/^TRRERA/i],
  },
  {
    stateName: 'Uttar Pradesh',
    stateSlug: 'uttar-pradesh',
    aliases: ['uttar pradesh', 'up'],
    authorityCode: 'UPRERA',
    authorityFullName: 'Uttar Pradesh Real Estate Regulatory Authority',
    regNumberPatterns: [/^UPRERAPRJ/i, /^UPRERA/i],
  },
  {
    stateName: 'Uttarakhand',
    stateSlug: 'uttarakhand',
    aliases: ['uttarakhand', 'uttaranchal'],
    authorityCode: 'UK RERA',
    authorityFullName: 'Uttarakhand Real Estate Regulatory Authority',
    regNumberPatterns: [/^UKREP/i, /^UKRERA/i],
  },
  {
    stateName: 'West Bengal',
    stateSlug: 'west-bengal',
    aliases: ['west bengal', 'wb'],
    authorityCode: 'WBRERA',
    authorityFullName: 'West Bengal Real Estate Regulatory Authority',
    regNumberPatterns: [/^WBRERA/i, /^HIRA\//i, /^WBHIRA/i],
  },
  // 8 Union Territories
  {
    stateName: 'Andaman & Nicobar Islands',
    stateSlug: 'andaman-and-nicobar-islands',
    aliases: ['andaman and nicobar islands', 'andaman & nicobar islands', 'andaman and nicobar'],
    authorityCode: 'Andaman & Nicobar RERA',
    authorityFullName: 'Andaman & Nicobar Islands Real Estate Regulatory Authority',
    regNumberPatterns: [/^ANRERA/i],
  },
  {
    stateName: 'Chandigarh',
    stateSlug: 'chandigarh',
    aliases: ['chandigarh'],
    authorityCode: 'Chandigarh RERA',
    authorityFullName: 'Real Estate Regulatory Authority UT Chandigarh',
    regNumberPatterns: [/^PBRERA-CHD/i, /^CHDRERA/i],
  },
  {
    stateName: 'Dadra & Nagar Haveli and Daman & Diu',
    stateSlug: 'dadra-and-nagar-haveli-and-daman-and-diu',
    aliases: [
      'dadra and nagar haveli and daman and diu',
      'dadra & nagar haveli and daman & diu',
      'daman and diu',
      'dadra and nagar haveli',
    ],
    authorityCode: 'Dadra & Nagar Haveli and Daman & Diu RERA',
    authorityFullName: 'Dadra & Nagar Haveli and Daman & Diu RERA',
    regNumberPatterns: [/^DNHRERA/i, /^DDRERA/i],
  },
  {
    stateName: 'Delhi',
    stateSlug: 'delhi',
    aliases: ['delhi', 'nct of delhi', 'new delhi', 'delhi ncr'],
    authorityCode: 'Delhi RERA',
    authorityFullName: 'Real Estate Regulatory Authority for NCT of Delhi',
    regNumberPatterns: [/^DLRERA/i],
  },
  {
    stateName: 'Jammu & Kashmir',
    stateSlug: 'jammu-and-kashmir',
    aliases: ['jammu and kashmir', 'jammu & kashmir', 'j&k'],
    authorityCode: 'J&K RERA',
    authorityFullName: 'Jammu & Kashmir Real Estate Regulatory Authority',
    regNumberPatterns: [/^JKRERA/i],
  },
  {
    stateName: 'Ladakh',
    stateSlug: 'ladakh',
    aliases: ['ladakh'],
    authorityCode: 'Ladakh RERA',
    authorityFullName: 'UT of Ladakh Real Estate Regulatory Authority',
    regNumberPatterns: [/^LARERA/i],
  },
  {
    stateName: 'Lakshadweep',
    stateSlug: 'lakshadweep',
    aliases: ['lakshadweep'],
    authorityCode: 'Lakshadweep RERA',
    authorityFullName: 'Lakshadweep Real Estate Regulatory Authority',
    regNumberPatterns: [/^LDRERA/i],
  },
  {
    stateName: 'Puducherry',
    stateSlug: 'puducherry',
    aliases: ['puducherry', 'pondicherry'],
    authorityCode: 'Puducherry RERA',
    authorityFullName: 'Puducherry Real Estate Regulatory Authority',
    regNumberPatterns: [/^PYRERA/i],
  },
];

export const ALL_INDIAN_STATE_AND_UT_NAMES: ReadonlySet<string> = new Set([
  'india',
  'west bengal, india',
  ...INDIAN_STATE_AND_UT_RERA_AUTHORITIES.flatMap((entry) => [
    entry.stateName.toLowerCase(),
    `${entry.stateName.toLowerCase()}, india`,
    ...entry.aliases,
  ]),
]);

/**
 * Major non-Kolkata Indian cities and non-Kolkata West Bengal cities/districts.
 * Used to ensure Pan-India labels never blindly append ", Kolkata".
 */
export const NON_KOLKATA_CITY_OR_DISTRICT_NAMES: ReadonlySet<string> = new Set([
  // Non-Kolkata West Bengal districts & cities
  'howrah',
  'hooghly',
  'hugli',
  'north 24 parganas',
  'south 24 parganas',
  'nadia',
  'purba bardhaman',
  'paschim bardhaman',
  'bardhaman',
  'burdwan',
  'darjeeling',
  'siliguri',
  'durgapur',
  'asansol',
  'kharagpur',
  'haldia',
  'malda',
  'kalyani',
  'serampore',
  'uttarpara',
  'chandannagar',
  'chinsurah',
  'rishra',
  'konnagar',
  'bally',
  'liluah',
  'dankuni',
  'santragachi',
  'shibpur',
  'ramrajatala',
  'barasat',
  'barrackpore',
  'baruipur',
  // Major Indian metros & Tier-1/Tier-2 cities across India
  'mumbai',
  'navi mumbai',
  'thane',
  'kalyan',
  'pune',
  'pimpri chinchwad',
  'pimpri-chinchwad',
  'nagpur',
  'nashik',
  'aurangabad',
  'bengaluru',
  'bangalore',
  'mysuru',
  'mysore',
  'mangaluru',
  'mangalore',
  'hubballi',
  'hyderabad',
  'secunderabad',
  'warangal',
  'visakhapatnam',
  'vijayawada',
  'amaravati',
  'tirupati',
  'chennai',
  'coimbatore',
  'madurai',
  'trichy',
  'tiruchirappalli',
  'salem',
  'kochi',
  'cochin',
  'thiruvananthapuram',
  'kozhikode',
  'thrissur',
  'delhi',
  'new delhi',
  'gurugram',
  'gurgaon',
  'faridabad',
  'panchkula',
  'sonipat',
  'noida',
  'greater noida',
  'ghaziabad',
  'lucknow',
  'kanpur',
  'varanasi',
  'agra',
  'prayagraj',
  'meerut',
  'ahmedabad',
  'gandhinagar',
  'surat',
  'vadodara',
  'rajkot',
  'jaipur',
  'udaipur',
  'jodhpur',
  'kota',
  'chandigarh',
  'mohali',
  'zirakpur',
  'ludhiana',
  'amritsar',
  'bhubaneswar',
  'cuttack',
  'puri',
  'rourkela',
  'indore',
  'bhopal',
  'jabalpur',
  'gwalior',
  'raipur',
  'bilaspur',
  'patna',
  'ranchi',
  'jamshedpur',
  'dhanbad',
  'guwahati',
  'panaji',
  'margao',
  'dehradun',
  'haridwar',
  'shimla',
  'srinagar',
  'jammu',
  'leh',
  'puducherry',
  'pondicherry',
  'agartala',
  'imphal',
  'shillong',
  'aizawl',
  'kohima',
  'itanagar',
  'gangtok',
  'port blair',
]);

const CITY_TO_STATE_NAME: Record<string, string> = {
  // West Bengal
  kolkata: 'West Bengal',
  howrah: 'West Bengal',
  hooghly: 'West Bengal',
  hugli: 'West Bengal',
  siliguri: 'West Bengal',
  durgapur: 'West Bengal',
  asansol: 'West Bengal',
  darjeeling: 'West Bengal',
  kharagpur: 'West Bengal',
  haldia: 'West Bengal',
  kalyani: 'West Bengal',
  'north 24 parganas': 'West Bengal',
  'south 24 parganas': 'West Bengal',
  // Maharashtra
  mumbai: 'Maharashtra',
  'navi mumbai': 'Maharashtra',
  thane: 'Maharashtra',
  pune: 'Maharashtra',
  'pimpri-chinchwad': 'Maharashtra',
  nagpur: 'Maharashtra',
  nashik: 'Maharashtra',
  // Karnataka
  bengaluru: 'Karnataka',
  bangalore: 'Karnataka',
  mysuru: 'Karnataka',
  mysore: 'Karnataka',
  mangaluru: 'Karnataka',
  // Telangana & AP
  hyderabad: 'Telangana',
  secunderabad: 'Telangana',
  visakhapatnam: 'Andhra Pradesh',
  vijayawada: 'Andhra Pradesh',
  // Tamil Nadu
  chennai: 'Tamil Nadu',
  coimbatore: 'Tamil Nadu',
  madurai: 'Tamil Nadu',
  // Kerala
  kochi: 'Kerala',
  thiruvananthapuram: 'Kerala',
  // NCR / Haryana / UP / Delhi
  delhi: 'Delhi',
  'new delhi': 'Delhi',
  gurugram: 'Haryana',
  gurgaon: 'Haryana',
  faridabad: 'Haryana',
  panchkula: 'Haryana',
  noida: 'Uttar Pradesh',
  'greater noida': 'Uttar Pradesh',
  ghaziabad: 'Uttar Pradesh',
  lucknow: 'Uttar Pradesh',
  kanpur: 'Uttar Pradesh',
  // Gujarat
  ahmedabad: 'Gujarat',
  gandhinagar: 'Gujarat',
  surat: 'Gujarat',
  vadodara: 'Gujarat',
  // Rajasthan
  jaipur: 'Rajasthan',
  udaipur: 'Rajasthan',
  jodhpur: 'Rajasthan',
  // Odisha
  bhubaneswar: 'Odisha',
  cuttack: 'Odisha',
  // Punjab & Chandigarh
  chandigarh: 'Chandigarh',
  mohali: 'Punjab',
  ludhiana: 'Punjab',
  // MP / Chhattisgarh / Bihar / Jharkhand / Assam / Goa / Uttarakhand / HP / J&K
  indore: 'Madhya Pradesh',
  bhopal: 'Madhya Pradesh',
  raipur: 'Chhattisgarh',
  patna: 'Bihar',
  ranchi: 'Jharkhand',
  jamshedpur: 'Jharkhand',
  guwahati: 'Assam',
  panaji: 'Goa',
  dehradun: 'Uttarakhand',
  shimla: 'Himachal Pradesh',
  srinagar: 'Jammu & Kashmir',
  jammu: 'Jammu & Kashmir',
};

const STATE_LOOKUP_MAP = new Map<string, StateReraMapping>();
for (const entry of INDIAN_STATE_AND_UT_RERA_AUTHORITIES) {
  STATE_LOOKUP_MAP.set(entry.stateName.toLowerCase(), entry);
  STATE_LOOKUP_MAP.set(entry.stateSlug.toLowerCase(), entry);
  for (const alias of entry.aliases) {
    STATE_LOOKUP_MAP.set(alias.toLowerCase(), entry);
  }
}

export interface LocationPathNodeLike {
  name?: string | null;
  slug?: string | null;
  type?: string | null;
}

export function resolveStateNameFromCityOrDistrict(cityOrDistrict?: string | null): string | null {
  if (!cityOrDistrict) return null;
  const clean = cityOrDistrict.trim().toLowerCase();
  return CITY_TO_STATE_NAME[clean] ?? null;
}

export function resolveReraAuthorityFromRegNumber(registrationNumber?: string | null): string | null {
  if (!registrationNumber || !registrationNumber.trim()) return null;
  const trimmed = registrationNumber.trim();
  if (/^PBRERA-CHD/i.test(trimmed)) return 'Chandigarh RERA';
  if (/^P5\d{2}\d{6,}/i.test(trimmed)) return 'MahaRERA';
  for (const entry of INDIAN_STATE_AND_UT_RERA_AUTHORITIES) {
    if (entry.regNumberPatterns.some((rx) => rx.test(trimmed))) {
      return entry.authorityCode;
    }
  }
  return null;
}

export function resolveReraAuthorityFromState(stateName?: string | null): string | null {
  if (!stateName || !stateName.trim()) return null;
  const clean = stateName.trim().toLowerCase();
  const entry = STATE_LOOKUP_MAP.get(clean);
  if (entry) return entry.authorityCode;
  return null;
}

export function resolveLocationHierarchyContext(
  location?: {
    name?: string | null;
    slug?: string | null;
    type?: string | null;
    city?: string | null;
    state?: string | null;
    path?: LocationPathNodeLike[] | string | null;
  } | null
): {
  localityName: string | null;
  cityName: string | null;
  districtName: string | null;
  stateName: string | null;
  isWestBengalOrKolkata: boolean;
} {
  if (!location) {
    return {
      localityName: null,
      cityName: null,
      districtName: null,
      stateName: null,
      isWestBengalOrKolkata: false,
    };
  }

  const rawName = location.name?.trim() || null;
  const lowerName = rawName?.toLowerCase() || '';
  const explicitType = (location.type || '').toUpperCase();

  let cityFromPath: string | null = null;
  let districtFromPath: string | null = null;
  let stateFromPath: string | null = null;

  if (Array.isArray(location.path)) {
    for (const node of location.path) {
      const nodeType = (node.type || '').toUpperCase();
      const nodeName = node.name?.trim() || null;
      if (!nodeName) continue;
      if (nodeType === 'STATE') stateFromPath = nodeName;
      else if (nodeType === 'DISTRICT') districtFromPath = nodeName;
      else if (nodeType === 'CITY') cityFromPath = nodeName;
    }
  } else if (typeof location.path === 'string' && location.path.trim()) {
    const segments = location.path
      .split('>')
      .map((s) => s.trim())
      .filter(Boolean);
    if (segments.length >= 2) {
      if (STATE_LOOKUP_MAP.has(segments[0].toLowerCase())) {
        stateFromPath = segments[0];
        cityFromPath = segments[1];
      } else {
        cityFromPath = segments[0];
      }
    } else if (segments.length === 1) {
      if (STATE_LOOKUP_MAP.has(segments[0].toLowerCase())) {
        stateFromPath = segments[0];
      } else {
        cityFromPath = segments[0];
      }
    }
  }

  const stateCandidate =
    location.state?.trim() ||
    stateFromPath ||
    (explicitType === 'STATE' || (rawName && STATE_LOOKUP_MAP.has(lowerName)) ? rawName : null) ||
    resolveStateNameFromCityOrDistrict(location.city || cityFromPath || districtFromPath || rawName);

  const cityCandidate =
    location.city?.trim() ||
    cityFromPath ||
    (explicitType === 'CITY' || (rawName && (lowerName === 'kolkata' || NON_KOLKATA_CITY_OR_DISTRICT_NAMES.has(lowerName)))
      ? rawName
      : null);

  const districtCandidate =
    districtFromPath || (explicitType === 'DISTRICT' ? rawName : null);

  const normalizedState = stateCandidate?.toLowerCase() || '';
  const normalizedCity = (cityCandidate || districtCandidate || rawName || '').toLowerCase();
  const isWestBengalOrKolkata =
    normalizedState === 'west bengal' ||
    normalizedCity === 'kolkata' ||
    normalizedCity === 'howrah' ||
    normalizedCity === 'hooghly';

  return {
    localityName: rawName,
    cityName: cityCandidate || districtCandidate || null,
    districtName: districtCandidate,
    stateName: stateCandidate || null,
    isWestBengalOrKolkata,
  };
}

export function resolveReraAuthority(input: {
  explicitAuthority?: string | null;
  registrationNumber?: string | null;
  stateName?: string | null;
  districtName?: string | null;
  cityName?: string | null;
  locationPath?: LocationPathNodeLike[] | null;
}): string | null {
  const fromReg = resolveReraAuthorityFromRegNumber(input.registrationNumber);
  const pathCtx = resolveLocationHierarchyContext(
    input.locationPath
      ? {
          path: input.locationPath,
          city: input.cityName,
          state: input.stateName,
        }
      : {
          name: input.cityName || input.districtName || input.stateName || null,
          city: input.cityName,
          state: input.stateName,
        }
  );

  const fromLocation =
    resolveReraAuthorityFromState(input.stateName) ||
    resolveReraAuthorityFromState(pathCtx.stateName) ||
    resolveReraAuthorityFromState(resolveStateNameFromCityOrDistrict(input.cityName || input.districtName));

  const explicit = input.explicitAuthority?.trim() || null;
  if (explicit) {
    // Guard against legacy blind 'WBRERA' default when registration prefix or state proves another authority
    if (explicit.toUpperCase() === 'WBRERA') {
      if (fromReg && fromReg !== 'WBRERA') return fromReg;
      if (fromLocation && fromLocation !== 'WBRERA') return fromLocation;
    }
    return explicit;
  }

  return fromReg || fromLocation || null;
}
