import { z } from 'zod';
import {
  DEFAULT_BROCHURE_ACCESS_EXPIRY_DAYS,
  DEFAULT_PORTFOLIO_SHARE_EXPIRY_DAYS,
  MAX_PORTFOLIO_ITEMS,
  MAX_SHARE_EXPIRY_DAYS,
  PORTFOLIO_ITEM_TYPES,
  PORTFOLIO_RECOMMENDATION_TIERS,
  PORTFOLIO_STATUSES,
  PORTFOLIO_TRANSACTION_INTENTS,
} from '../entities/portfolioEntities';

export const MAX_CURATED_MEDIA_PER_ITEM = 8;

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isPortfolioUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value.trim());
}

const uuidSchema = z
  .string()
  .trim()
  .refine((val) => UUID_REGEX.test(val), { message: 'Must be a valid UUID' });

const trimmedOptionalText = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .transform((v) => (v.length === 0 ? null : v))
    .nullish();

const emailOptionalSchema = z
  .string()
  .trim()
  .max(254)
  .refine((v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v), {
    message: 'Invalid email address',
  })
  .transform((v) => (v.length === 0 ? null : v))
  .nullish();

const phoneOptionalSchema = z
  .string()
  .trim()
  .max(30)
  .refine((v) => v === '' || /^[+0-9()\-\s]{6,25}$/.test(v), {
    message: 'Invalid phone number format',
  })
  .transform((v) => (v.length === 0 ? null : v))
  .nullish();

const positiveFiniteAmount = z
  .number()
  .finite()
  .positive('Amount must be greater than zero')
  .max(100_000_000_000, 'Amount exceeds maximum supported bounds');

const nonNegativeBudget = z
  .number()
  .finite()
  .min(0, 'Budget cannot be negative')
  .max(100_000_000_000, 'Budget exceeds maximum supported bounds')
  .nullish();

export const ALLOWED_CLIENT_PROPERTY_TYPES = [
  'APARTMENT',
  'FLAT',
  'VILLA',
  'INDEPENDENT_HOUSE',
  'PLOT',
  'DUPLEX',
  'PENTHOUSE',
] as const;

export const createPortfolioClientSchema = z
  .object({
    customerId: z.string().trim().min(1).max(128).nullish(),
    sourceEnquiryId: z.string().trim().min(1).max(128).nullish(),
    fullName: z.string().trim().min(2, 'Client full name is required').max(160),
    email: emailOptionalSchema,
    phone: phoneOptionalSchema,
    whatsappNumber: phoneOptionalSchema,
    city: trimmedOptionalText(100),
    requirementSummary: trimmedOptionalText(1000),
    budgetMin: nonNegativeBudget,
    budgetMax: nonNegativeBudget,
    preferredBedrooms: z
      .array(z.number().finite().min(1).max(20))
      .max(10)
      .nullish(),
    preferredLocations: z.array(z.string().trim().min(1).max(160)).max(20).nullish(),
    preferredPropertyTypes: z.array(z.enum(ALLOWED_CLIENT_PROPERTY_TYPES)).max(7).nullish(),
    transactionIntent: z.enum(PORTFOLIO_TRANSACTION_INTENTS).default('BUY'),
    notes: trimmedOptionalText(2000),
    assignedStaffId: z.string().trim().min(1).max(128).nullish(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.budgetMin !== null &&
      data.budgetMin !== undefined &&
      data.budgetMax !== null &&
      data.budgetMax !== undefined &&
      data.budgetMax < data.budgetMin
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['budgetMax'],
        message: 'budgetMax must be greater than or equal to budgetMin',
      });
    }
  });

export const updatePortfolioClientSchema = z
  .object({
    customerId: z.string().trim().min(1).max(128).nullish(),
    sourceEnquiryId: z.string().trim().min(1).max(128).nullish(),
    fullName: z.string().trim().min(2).max(160).optional(),
    email: emailOptionalSchema,
    phone: phoneOptionalSchema,
    whatsappNumber: phoneOptionalSchema,
    city: trimmedOptionalText(100),
    requirementSummary: trimmedOptionalText(1000),
    budgetMin: nonNegativeBudget,
    budgetMax: nonNegativeBudget,
    preferredBedrooms: z
      .array(z.number().finite().min(1).max(20))
      .max(10)
      .nullish(),
    preferredLocations: z.array(z.string().trim().min(1).max(160)).max(20).nullish(),
    preferredPropertyTypes: z.array(z.enum(ALLOWED_CLIENT_PROPERTY_TYPES)).max(7).nullish(),
    transactionIntent: z.enum(PORTFOLIO_TRANSACTION_INTENTS).optional(),
    notes: trimmedOptionalText(2000),
    assignedStaffId: z.string().trim().min(1).max(128).nullish(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.budgetMin !== null &&
      data.budgetMin !== undefined &&
      data.budgetMax !== null &&
      data.budgetMax !== undefined &&
      data.budgetMax < data.budgetMin
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['budgetMax'],
        message: 'budgetMax must be greater than or equal to budgetMin',
      });
    }
  });

export const createPortfolioSchema = z
  .object({
    clientId: uuidSchema,
    title: z.string().trim().min(3, 'Portfolio title must be at least 3 characters').max(200),
    subtitle: trimmedOptionalText(260),
    advisorIntroNote: trimmedOptionalText(3000),
    assignedStaffId: z.string().trim().min(1).max(128).nullish(),
    advisorNameOverride: trimmedOptionalText(160),
    advisorRoleOverride: trimmedOptionalText(160),
    advisorPhoneOverride: phoneOptionalSchema,
    advisorWhatsappOverride: phoneOptionalSchema,
    advisorEmailOverride: emailOptionalSchema,
    showComparisonMatrix: z.boolean().default(true),
    defaultShareExpiryDays: z
      .number()
      .int()
      .min(1)
      .max(MAX_SHARE_EXPIRY_DAYS)
      .default(DEFAULT_PORTFOLIO_SHARE_EXPIRY_DAYS),
    defaultBrochureExpiryDays: z
      .number()
      .int()
      .min(1)
      .max(MAX_SHARE_EXPIRY_DAYS)
      .default(DEFAULT_BROCHURE_ACCESS_EXPIRY_DAYS),
  })
  .strict();

export const updatePortfolioSchema = z
  .object({
    clientId: uuidSchema.optional(),
    title: z.string().trim().min(3).max(200).optional(),
    subtitle: trimmedOptionalText(260),
    advisorIntroNote: trimmedOptionalText(3000),
    status: z.enum(PORTFOLIO_STATUSES).optional(),
    assignedStaffId: z.string().trim().min(1).max(128).nullish(),
    advisorNameOverride: trimmedOptionalText(160),
    advisorRoleOverride: trimmedOptionalText(160),
    advisorPhoneOverride: phoneOptionalSchema,
    advisorWhatsappOverride: phoneOptionalSchema,
    advisorEmailOverride: emailOptionalSchema,
    showComparisonMatrix: z.boolean().optional(),
    defaultShareExpiryDays: z.number().int().min(1).max(MAX_SHARE_EXPIRY_DAYS).optional(),
    defaultBrochureExpiryDays: z.number().int().min(1).max(MAX_SHARE_EXPIRY_DAYS).optional(),
  })
  .strict();

const curatedMediaIdsSchema = z
  .array(z.string().trim().min(1).max(160))
  .max(MAX_CURATED_MEDIA_PER_ITEM, `You can curate up to ${MAX_CURATED_MEDIA_PER_ITEM} photographs per property.`)
  .transform((ids) => Array.from(new Set(ids)))
  .nullish();

export const addPortfolioItemSchema = z
  .object({
    itemType: z.enum(PORTFOLIO_ITEM_TYPES),
    projectId: uuidSchema.nullish(),
    resaleListingId: z.string().trim().min(1).max(128).nullish(),
    rentalListingId: z.string().trim().min(1).max(128).nullish(),
    projectConfigurationId: uuidSchema.nullish(),
    advisorRecommended: z.boolean().optional(),
    recommendationTier: z.enum(PORTFOLIO_RECOMMENDATION_TIERS).nullish(),
    replaceExistingBestMatch: z.boolean().optional(),
    advisorNotes: trimmedOptionalText(2000),
    curatedMediaIds: curatedMediaIdsSchema,
    includeBrochureLink: z.boolean().default(false),
    priceOverrideAmount: positiveFiniteAmount.nullish(),
    priceOverrideLabel: trimmedOptionalText(120),
    priceOverrideNote: trimmedOptionalText(500),
  })
  .strict()
  .superRefine((data, ctx) => {
    const hasProject = Boolean(data.projectId);
    const hasResale = Boolean(data.resaleListingId);
    const hasRental = Boolean(data.rentalListingId);

    if (data.itemType === 'PROJECT') {
      if (!hasProject || hasResale || hasRental) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['projectId'],
          message: 'PROJECT item requires projectId and must not specify resaleListingId or rentalListingId',
        });
      }
    } else if (data.itemType === 'RESALE_LISTING') {
      if (!hasResale || hasProject || hasRental) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['resaleListingId'],
          message: 'RESALE_LISTING item requires resaleListingId and must not specify projectId or rentalListingId',
        });
      }
      if (data.projectConfigurationId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['projectConfigurationId'],
          message: 'projectConfigurationId is only allowed for PROJECT items',
        });
      }
      if (data.includeBrochureLink) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['includeBrochureLink'],
          message: 'Brochure access links are only permitted for PROJECT items',
        });
      }
    } else if (data.itemType === 'RENTAL_LISTING') {
      if (!hasRental || hasProject || hasResale) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['rentalListingId'],
          message: 'RENTAL_LISTING item requires rentalListingId and must not specify projectId or resaleListingId',
        });
      }
      if (data.projectConfigurationId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['projectConfigurationId'],
          message: 'projectConfigurationId is only allowed for PROJECT items',
        });
      }
      if (data.includeBrochureLink) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['includeBrochureLink'],
          message: 'Brochure access links are only permitted for PROJECT items',
        });
      }
    }

    if ((data.priceOverrideLabel || data.priceOverrideNote) && !data.priceOverrideAmount) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['priceOverrideAmount'],
        message: 'priceOverrideAmount is required when setting priceOverrideLabel or priceOverrideNote',
      });
    }
  });

export const updatePortfolioItemSchema = z
  .object({
    projectConfigurationId: uuidSchema.nullish(),
    advisorRecommended: z.boolean().optional(),
    recommendationTier: z.enum(PORTFOLIO_RECOMMENDATION_TIERS).nullish(),
    replaceExistingBestMatch: z.boolean().optional(),
    advisorNotes: trimmedOptionalText(2000),
    curatedMediaIds: curatedMediaIdsSchema,
    includeBrochureLink: z.boolean().optional(),
    priceOverrideAmount: positiveFiniteAmount.nullish(),
    priceOverrideLabel: trimmedOptionalText(120),
    priceOverrideNote: trimmedOptionalText(500),
    clearPriceOverride: z.boolean().optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.clearPriceOverride && data.priceOverrideAmount !== undefined && data.priceOverrideAmount !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['clearPriceOverride'],
        message: 'Cannot set priceOverrideAmount and clearPriceOverride together',
      });
    }
    if ((data.priceOverrideLabel || data.priceOverrideNote) && !data.priceOverrideAmount && !data.clearPriceOverride) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['priceOverrideAmount'],
        message: 'priceOverrideAmount is required when updating price override metadata',
      });
    }
  });

export const reorderPortfolioItemsSchema = z
  .object({
    itemIds: z
      .array(uuidSchema)
      .min(1, 'At least one item ID is required')
      .max(MAX_PORTFOLIO_ITEMS, `Cannot reorder more than ${MAX_PORTFOLIO_ITEMS} items`),
  })
  .strict()
  .superRefine((data, ctx) => {
    const uniqueIds = new Set(data.itemIds);
    if (uniqueIds.size !== data.itemIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['itemIds'],
        message: 'itemIds must not contain duplicate IDs',
      });
    }
  });

export const preparePortfolioVersionSchema = z
  .object({
    shareExpiryDays: z.number().int().min(1).max(MAX_SHARE_EXPIRY_DAYS).optional(),
    brochureAccessExpiryDays: z.number().int().min(1).max(MAX_SHARE_EXPIRY_DAYS).optional(),
  })
  .strict();

export const inventorySearchQuerySchema = z
  .object({
    portfolioId: uuidSchema.optional(),
    category: z.enum(['ALL', 'PROJECT', 'RESALE_LISTING', 'RENTAL_LISTING']).default('ALL'),
    q: z.string().trim().max(120).optional(),
    location: z.string().trim().max(120).optional(),
    propertyType: z.string().trim().max(60).optional(),
    bhk: z
      .number()
      .finite()
      .min(0.5)
      .max(20)
      .optional(),
    priceMode: z.enum(['ANY', 'SALE', 'RENT']).default('ANY'),
    minPrice: z.number().finite().min(0).max(100_000_000_000).optional(),
    maxPrice: z.number().finite().min(0).max(100_000_000_000).optional(),
    projectStatus: z.string().trim().max(60).optional(),
    furnishing: z.string().trim().max(60).optional(),
    brochureOnly: z.boolean().default(false),
    page: z.number().int().min(1).max(500).default(1),
    limit: z.number().int().min(1).max(30).default(12),
  })
  .superRefine((data, ctx) => {
    if (data.minPrice !== undefined && data.maxPrice !== undefined && data.maxPrice < data.minPrice) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['maxPrice'],
        message: 'maxPrice must be greater than or equal to minPrice',
      });
    }
  });

export type CreatePortfolioClientInput = z.infer<typeof createPortfolioClientSchema>;
export type UpdatePortfolioClientInput = z.infer<typeof updatePortfolioClientSchema>;
export type CreatePortfolioInput = z.infer<typeof createPortfolioSchema>;
export type UpdatePortfolioInput = z.infer<typeof updatePortfolioSchema>;
export type AddPortfolioItemInput = z.infer<typeof addPortfolioItemSchema>;
export type UpdatePortfolioItemInput = z.infer<typeof updatePortfolioItemSchema>;
export type ReorderPortfolioItemsInput = z.infer<typeof reorderPortfolioItemsSchema>;
export type PreparePortfolioVersionInput = z.infer<typeof preparePortfolioVersionSchema>;
export type InventorySearchQueryInput = z.infer<typeof inventorySearchQuerySchema>;
