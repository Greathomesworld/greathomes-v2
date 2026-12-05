import type { SearchIntent, SearchMode, TransactionIntent, ProjectStageOrStatus, PropertyType } from './searchIntent';
import { isValidHalfBedroomIncrement, normalizeBhk } from '../projects/typology';

function parseIndianAmount(amountStr: string, unitStr: string): number {
  const num = parseFloat(amountStr);
  if (isNaN(num) || num <= 0) return 0;
  const unit = (unitStr || '').toLowerCase().trim();
  if (unit.startsWith('cr')) {
    return Math.round(num * 10000000);
  }
  if (unit.startsWith('l') || unit.startsWith('lac')) {
    return Math.round(num * 100000);
  }
  return Math.round(num);
}

export class SearchParser {
  /**
   * Normalizes raw search query strings
   */
  normalizeQuery(raw: string): string {
    if (!raw || typeof raw !== 'string') return '';
    return raw
      .toLowerCase()
      .trim()
      .replace(/[\s]+/g, ' ')
      .replace(/[\–\—]/g, '-')
      .replace(/[^a-z0-9\s\-₹.,+]/g, '');
  }

  /**
   * Parses raw query string into a structured SearchIntent
   */
  parse(rawQuery: string, defaultMode: SearchMode = 'ALL'): SearchIntent {
    const raw = rawQuery || '';
    const normalized = this.normalizeQuery(raw);
    const tokens = normalized.split(' ').filter(Boolean);

    const intent: SearchIntent = {
      rawQuery: raw,
      normalizedQuery: normalized,
      mode: defaultMode,
      entityTypes: ['PROJECT', 'LOCATION', 'DEVELOPER', 'RESALE', 'RENTAL'],
      transactionIntent: 'UNKNOWN',
      locationIds: [],
      bhk: [],
      propertyTypes: [],
      projectStages: [],
      searchTokens: tokens,
      confidence: 'MEDIUM',
      parsedTerms: {},
      unresolvedTerms: [],
    };

    if (!normalized) {
      intent.confidence = 'LOW';
      return intent;
    }

    // 1. Transaction Intent & Mode Inference
    // Explicit mode takes precedence over inferred mode
    if (
      /\b(buy|sale|resale|for sale|purchase|buying)\b/.test(normalized)
    ) {
      intent.transactionIntent = 'BUY';
      if (defaultMode === 'ALL') {
        intent.mode = 'BUY';
      }
    } else if (
      /\b(rent|rental|lease|for rent|renting)\b/.test(normalized)
    ) {
      intent.transactionIntent = 'RENT';
      if (defaultMode === 'ALL') {
        intent.mode = 'RENT';
      }
    } else if (
      /\b(project|projects|new launch|upcoming|under construction|ready to move|ready flats)\b/.test(normalized)
    ) {
      intent.transactionIntent = 'PROJECT_DISCOVERY';
      if (defaultMode === 'ALL') {
        intent.mode = 'PROJECTS';
      }
    }

    // 2. BHK Intelligence (supports integer and half-bedroom fractional values, e.g. 2.5 BHK, 3.5 BHK, 4.5 BHK)
    // Never silently rounds invalid fractions like 1.2 or 3.7, and keeps "3 BHK" distinct from "3.5 BHK".
    const invalidBhkTerms: string[] = [];
    const multiBhkMatch = normalized.match(
      /\b(\d+(?:\.\d+)?)\s*(?:and|&|or|,|\/)\s*(\d+(?:\.\d+)?)\s*(?:bhk|bed|bedroom|bedrooms)\b/
    );
    if (multiBhkMatch) {
      const validMulti: number[] = [];
      for (const rawNum of [multiBhkMatch[1], multiBhkMatch[2]]) {
        const parsed = normalizeBhk(rawNum);
        if (parsed !== null && isValidHalfBedroomIncrement(parsed)) {
          validMulti.push(parsed);
        } else {
          invalidBhkTerms.push(`${rawNum} bhk`);
        }
      }
      if (validMulti.length > 0) {
        intent.bhk = Array.from(new Set(validMulti)).sort((a, b) => a - b);
        intent.parsedTerms.bhk = intent.bhk;
      }
    } else {
      const bhkMatches = normalized.match(/\b(\d+(?:\.\d+)?)\s*(?:bhk|bed|bedroom|bedrooms)\b/g);
      if (bhkMatches) {
        const validBhks: number[] = [];
        for (const m of bhkMatches) {
          const numMatch = m.match(/\d+(?:\.\d+)?/);
          const rawNum = numMatch ? numMatch[0] : m;
          const parsed = numMatch ? normalizeBhk(numMatch[0]) : null;
          if (parsed !== null && isValidHalfBedroomIncrement(parsed)) {
            validBhks.push(parsed);
          } else {
            invalidBhkTerms.push(`${rawNum} bhk`);
          }
        }
        if (validBhks.length > 0) {
          intent.bhk = Array.from(new Set(validBhks)).sort((a, b) => a - b);
          intent.parsedTerms.bhk = intent.bhk;
        }
      } else if (/\b(three|four|five|one|two)\s*(?:bhk|bed|bedroom|bedrooms)\b/.test(normalized)) {
        if (/\bone\b/.test(normalized)) intent.bhk.push(1);
        if (/\btwo\b/.test(normalized)) intent.bhk.push(2);
        if (/\bthree\b/.test(normalized)) intent.bhk.push(3);
        if (/\bfour\b/.test(normalized)) intent.bhk.push(4);
        if (/\bfive\b/.test(normalized)) intent.bhk.push(5);
        intent.bhk = Array.from(new Set(intent.bhk)).sort((a, b) => a - b);
        intent.parsedTerms.bhk = intent.bhk;
      }
    }

    const bhkMinMatch =
      normalized.match(/\b(\d+(?:\.\d+)?)\+\s*(?:bhk|bed|bedroom|bedrooms)\b/) ||
      normalized.match(/\b(\d+(?:\.\d+)?)\s*(?:bhk|bed|bedroom|bedrooms)\s*(?:and above|plus|\+)\b/);
    if (bhkMinMatch) {
      const parsedMin = normalizeBhk(bhkMinMatch[1]);
      if (parsedMin !== null && isValidHalfBedroomIncrement(parsedMin)) {
        intent.bhkMin = parsedMin;
        intent.parsedTerms.bhkMin = parsedMin;
      } else {
        invalidBhkTerms.push(`${bhkMinMatch[1]}+ bhk`);
      }
    }

    if (invalidBhkTerms.length > 0) {
      intent.invalidBhkTerms = Array.from(new Set(invalidBhkTerms));
      intent.unresolvedTerms.push(...intent.invalidBhkTerms);
    }

    // 3. Project Stage / Status
    if (/\b(new\s*launch)\b/.test(normalized)) {
      intent.projectStages.push('NEW LAUNCH');
    }
    if (/\b(upcoming)\b/.test(normalized)) {
      intent.projectStages.push('UPCOMING');
    }
    if (/\b(under\s*construction)\b/.test(normalized)) {
      intent.projectStages.push('UNDER CONSTRUCTION');
    }
    if (/\b(ready\s*to\s*move|ready\s*flats)\b/.test(normalized)) {
      intent.projectStages.push('READY TO MOVE');
    }

    // 4. Property Types / Structured Typologies
    if (/\b(flat|flats|apartment|apartments)\b/.test(normalized)) {
      intent.propertyTypes.push('APARTMENT', 'FLAT');
    }
    if (/\b(studio|studios)\b/.test(normalized)) {
      intent.propertyTypes.push('STUDIO');
    }
    if (/\b(villa|villas)\b/.test(normalized)) {
      intent.propertyTypes.push('VILLA');
    }
    if (/\b(bungalow|bungalows)\b/.test(normalized)) {
      intent.propertyTypes.push('BUNGALOW');
    }
    if (/\b(independent\s*house|house|independent)\b/.test(normalized)) {
      intent.propertyTypes.push('INDEPENDENT_HOUSE');
    }
    if (/\b(plot|plots|land)\b/.test(normalized)) {
      intent.propertyTypes.push('PLOT');
    }
    if (/\b(duplex|duplexes)\b/.test(normalized)) {
      intent.propertyTypes.push('DUPLEX');
    }
    if (/\b(penthouse|penthouses)\b/.test(normalized)) {
      intent.propertyTypes.push('PENTHOUSE');
    }

    // 5. Budget Intelligence (Indian Currency & Money Ranges)
    // Range: "between 80 lakh and 1.2 cr", "80 lakh to 1.2 cr", "80l to 1.2 cr"
    const rangeMatch = normalized.match(
      /(?:between\s+)?(?:₹\s*)?([0-9.]+)\s*(cr|crore|crores|lakh|lakhs|lac|lacs|l)\s*(?:and|to|-)\s*(?:₹\s*)?([0-9.]+)\s*(cr|crore|crores|lakh|lakhs|lac|lacs|l)\b/i
    );

    if (rangeMatch) {
      const minVal = parseIndianAmount(rangeMatch[1], rangeMatch[2]);
      const maxVal = parseIndianAmount(rangeMatch[3], rangeMatch[4]);
      if (minVal > 0 && maxVal > 0) {
        intent.budgetMin = Math.min(minVal, maxVal);
        intent.budgetMax = Math.max(minVal, maxVal);
        intent.parsedTerms.budgetMin = intent.budgetMin;
        intent.parsedTerms.budgetMax = intent.budgetMax;
      }
    } else {
      // Standalone or max/min expressions
      // Example: "under 1 cr", "below 1.5 crore", "80 lakh", "80L", "₹80 lakh", "0.8 crore", "100 lakh"
      const maxMatch = normalized.match(
        /(?:under|below|upto|less than|within|max(?:imum)?)\s*(?:₹\s*)?([0-9.]+)\s*(cr|crore|crores|lakh|lakhs|lac|lacs|l)\b/i
      );
      const minMatch = normalized.match(
        /(?:above|over|more than|min(?:imum)?)\s*(?:₹\s*)?([0-9.]+)\s*(cr|crore|crores|lakh|lakhs|lac|lacs|l)\b/i
      );
      const standaloneMatch = normalized.match(
        /(?:₹\s*)?([0-9.]+)\s*(cr|crore|crores|lakh|lakhs|lac|lacs|l)\b/i
      );

      if (maxMatch) {
        intent.budgetMax = parseIndianAmount(maxMatch[1], maxMatch[2]);
        intent.parsedTerms.budgetMax = intent.budgetMax;
      } else if (minMatch) {
        intent.budgetMin = parseIndianAmount(minMatch[1], minMatch[2]);
        intent.parsedTerms.budgetMin = intent.budgetMin;
      } else if (standaloneMatch) {
        const val = parseIndianAmount(standaloneMatch[1], standaloneMatch[2]);
        if (val > 0) {
          intent.budgetMax = val;
          intent.parsedTerms.budgetMax = val;
        }
      }
    }

    // 6. Entity Specific Extraction & Typo Corrections
    // Check Developer (explicit known brands or "projects by <developer>" phrasing)
    if (/\bmerlin\b/.test(normalized)) {
      intent.developerQuery = 'Merlin';
    } else {
      const byDevMatch = normalized.match(/\b(?:projects?|flats?|homes?|apartments?)\s+by\s+([a-z0-9\s]{2,40})$/);
      if (byDevMatch && byDevMatch[1]) {
        const cleanedDev = byDevMatch[1].replace(/\b(in|near|at|kolkata)\b.*$/, '').trim();
        if (cleanedDev.length >= 2) {
          intent.developerQuery = cleanedDev;
        }
      }
    }

    // Check Location & Aliases
    if (/\brajarhat\b/.test(normalized)) {
      intent.locationQuery = 'Rajarhat';
    } else if (/\b(new\s*town|newtown|newtowm)\b/.test(normalized)) {
      // "Newtowm" typo resolves to canonical "New Town"
      intent.locationQuery = 'New Town';
    } else if (/\b(em\s*bypass|e\.\s*m\.\s*bypass|eastern\s*metropolitan\s*bypass)\b/.test(normalized)) {
      intent.locationQuery = 'EM Bypass';
    } else if (/\bsouthern\s*bypass\b/.test(normalized)) {
      intent.locationQuery = 'Southern Bypass';
    } else if (/\bsalt\s*lake\b/.test(normalized)) {
      intent.locationQuery = 'Salt Lake';
    } else if (/\b(sector\s*v|sector\s*5)\b/.test(normalized)) {
      intent.locationQuery = 'Sector V';
    } else if (/\baction\s*area\s*(?:1|i)\b/.test(normalized)) {
      intent.locationQuery = 'Action Area I';
    } else if (/\baction\s*area\s*(?:2|ii)\b/.test(normalized)) {
      intent.locationQuery = 'Action Area II';
    } else if (/\baction\s*area\s*(?:3|iii)\b/.test(normalized)) {
      intent.locationQuery = 'Action Area III';
    } else if (/\btollygunge\b/.test(normalized)) {
      intent.locationQuery = 'Tollygunge';
    } else if (/\bballygunge\b/.test(normalized)) {
      intent.locationQuery = 'Ballygunge';
    } else if (/\bbehala\b/.test(normalized)) {
      intent.locationQuery = 'Behala';
    } else if (/\bjadavpur\b/.test(normalized)) {
      intent.locationQuery = 'Jadavpur';
    } else if (/\bgaria\b/.test(normalized)) {
      intent.locationQuery = 'Garia';
    } else if (/\bdum\s*dum\b/.test(normalized)) {
      intent.locationQuery = 'Dum Dum';
    } else if (/\bmadhyamgram\b/.test(normalized)) {
      intent.locationQuery = 'Madhyamgram';
    } else if (/\bbarasat\b/.test(normalized)) {
      intent.locationQuery = 'Barasat';
    } else if (/\balipore\b/.test(normalized)) {
      intent.locationQuery = 'Alipore';
    } else if (/\bhowrah\b/.test(normalized)) {
      intent.locationQuery = 'Howrah';
    } else if (/\bkolkata\b/.test(normalized)) {
      intent.locationQuery = 'Kolkata';
    }

    // Check Project & Typo corrections
    if (/\bmerlin\s*(?:rise|rize)\b/.test(normalized)) {
      // "Merlin Rize" typo resolves to canonical "Merlin Rise"
      intent.projectQuery = 'Merlin Rise';
      intent.confidence = 'HIGH';
    } else if (/\bmerlin\s*the\s*fourth\b/.test(normalized)) {
      intent.projectQuery = 'Merlin The Fourth';
      intent.confidence = 'HIGH';
    } else if (/\bmerlin\s*elements\b/.test(normalized)) {
      intent.projectQuery = 'Merlin Elements';
      intent.confidence = 'HIGH';
    } else if (/\bmerlin\s*niyasa\b/.test(normalized)) {
      intent.projectQuery = 'Merlin Niyasa';
      intent.confidence = 'HIGH';
    } else if (/\bmerlin\s*serenia\b/.test(normalized)) {
      intent.projectQuery = 'Merlin Serenia';
      intent.confidence = 'HIGH';
    } else if (/\bps\s*one10\b/.test(normalized)) {
      intent.projectQuery = 'PS One10';
      intent.confidence = 'HIGH';
    }

    return intent;
  }
}

export const searchParser = new SearchParser();
