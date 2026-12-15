import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { isAiStudioRuntime, isPreviewRuntime } from '../../src/db/client';

export const KNOWN_PRODUCTION_COMPUTE_HOSTS = ['ep-royal-smoke-b3uti4fv'] as const;
export const ADVISORY_LOCK_KEY = 625629901;
export const DISPOSABLE_CLONE_URL_ENV = 'CLONE_DIRECT_URL' as const;

export type MigrationTargetKind = 'preview' | 'production';
export type MigrationMode = 'APPLY' | 'DRY_RUN' | 'PREFLIGHT' | 'PLAN' | 'VERIFY';
export type ReadinessStatus = 'READY' | 'READY_WITH_WARNINGS' | 'BLOCKED' | 'UNVERIFIED';

export interface QueryResult<T = Record<string, unknown>> {
  rows: T[];
  rowCount?: number | null;
}

export interface QueryableClient {
  query<T = Record<string, unknown>>(text: string, values?: unknown[]): Promise<QueryResult<T>>;
}

export interface JournalEntry {
  idx: number;
  version: string;
  when: number;
  tag: string;
  breakpoints: boolean;
}

interface JournalFile {
  version: string;
  dialect: string;
  entries: JournalEntry[];
}

export interface LoadedMigration extends JournalEntry {
  filePath: string;
  sql: string;
  hash: string;
  normalizedLfHash: string;
  hasCrLf: boolean;
  byteLength: number;
}

export interface MigrationSqlAnalysis {
  statementCount: number;
  requiresNonTransactional: boolean;
  nonTransactionalReasons: string[];
  hasExplicitTableLock: boolean;
  hasBlockingIndexBuild: boolean;
  hasColumnTypeAlter: boolean;
  hasDmlMutations: boolean;
  hasExtensionDdl: boolean;
  lockRisk: 'LOW' | 'MEDIUM' | 'HIGH';
  lockNotes: string[];
}

export interface TargetClassification {
  classification: 'VERIFIED_PREVIEW' | 'PRODUCTION' | 'DISPOSABLE_TEST' | 'AMBIGUOUS_TARGET' | 'BLOCKED_PRODUCTION_TARGET';
  allowedForMode: boolean;
  blockReason?: string;
  requestedTarget: MigrationTargetKind | 'unspecified';
  envSource: string | null;
  redactedUrl: string;
  hostname: string;
  baseComputeId: string;
  isKnownProductionComputeHost: boolean;
  matchesDatabaseUrlHost: boolean;
  logicalDatabaseName?: string;
  dbUser?: string;
  serverVersion?: string;
  warnings: string[];
}

export type EnvMap = Partial<NodeJS.ProcessEnv> & Record<string, string | undefined>;

export interface ClassifyTargetParams {
  target?: MigrationTargetKind;
  urlEnvName?: string;
  mode: MigrationMode;
  env?: EnvMap;
  dbMetadata?: {
    currentDatabase?: string;
    currentUser?: string;
    serverVersion?: string;
  };
  allowProductionMigrations?: boolean;
  allowProductionRead?: boolean;
  allowDisposableTest?: boolean;
  requireDirectConnection?: boolean;
}

export interface MigrationLedgerRow {
  id: number;
  hash: string;
  created_at: string | number;
}

export interface LedgerAuditResult {
  trackingTableExists: boolean;
  recordedCount: number;
  appliedMigrations: Array<{ idx: number; tag: string; when: number; id: number; hash: string }>;
  pendingMigrations: LoadedMigration[];
  checksumMismatches: Array<{ tag: string; when: number; expectedHash: string; recordedHash: string }>;
  duplicateTimestamps: number[];
  outOfOrderTags: string[];
  unknownTimestamps: number[];
}

export interface ObjectParityCheck {
  name: string;
  kind: 'table' | 'column' | 'index' | 'constraint' | 'trigger' | 'function' | 'extension' | 'enum';
  present: boolean;
  detail?: string;
}

export interface MigrationObjectReconciliation {
  idx: number;
  tag: string;
  inLedger: boolean;
  objectStatus: 'ALL_PRESENT' | 'PARTIAL' | 'MISSING' | 'NOT_APPLICABLE';
  checks: ObjectParityCheck[];
  notes: string[];
}

export interface Phase3BhkAuditSummary {
  totalConfigs: number;
  nullBedroomConfigs: number;
  invalidBedroomConfigs: number;
  minBedroomCount: string | null;
  maxBedroomCount: string | null;
  nullBedroomSamples: Array<{
    configId: string;
    configName: string;
    projectId: string;
    projectName: string;
    projectPropertyType: string;
    projectedTypology: string;
    preservedAction: 'RETAIN_NULL_BEDROOM_COUNT';
  }>;
  propertyTypeDistribution: Array<{ propertyType: string; mappedTypology: string; configCount: number }>;
  typologyColumnPresent: boolean;
  safeFor0014Data: boolean;
  blockers: string[];
}

export interface PlannedMigrationStep {
  idx: number;
  tag: string;
  when: number;
  hash: string;
  selectedForExecution: boolean;
  prerequisiteMissing: boolean;
  executionMode: 'TRANSACTIONAL' | 'NON_TRANSACTIONAL';
  lockRisk: 'LOW' | 'MEDIUM' | 'HIGH';
  lockNotes: string[];
  objectStatus: MigrationObjectReconciliation['objectStatus'];
  gateStatus: 'ALLOWED' | 'BLOCKED';
  gateReason?: string;
}

export interface PreflightReport {
  generatedAt: string;
  mode: MigrationMode;
  readiness: ReadinessStatus;
  blockers: string[];
  warnings: string[];
  target: TargetClassification;
  journalCount: number;
  ledger: {
    trackingTableExists: boolean;
    recordedCount: number;
    appliedTags: string[];
    pendingTags: string[];
    checksumMismatches: LedgerAuditResult['checksumMismatches'];
    duplicateTimestamps: number[];
    outOfOrderTags: string[];
    unknownTimestamps: number[];
  };
  schemaAudit: {
    missingTables: string[];
    missingRestrictedFks: string[];
    missingImmutabilityTriggers: string[];
    missingTriggerFunctions: string[];
    missingIndexes: string[];
    missingPhase3Checks: string[];
    bedroomCountType?: string;
    typologyColumnPresent: boolean;
    typologyNullable?: string;
    plotAreaIssues: string[];
  };
  reconciliationMatrix: MigrationObjectReconciliation[];
  phase3Readiness: Phase3BhkAuditSummary;
  plan: PlannedMigrationStep[];
}

export function sanitizeUrlValue(raw: string | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^["']|["']$/g, '').trim();
  return cleaned.length > 0 ? cleaned : null;
}

export function normalizeDatabaseUrl(rawUrl: string): string {
  if (
    rawUrl.includes('sslmode=') &&
    !rawUrl.includes('uselibpqcompat=') &&
    !rawUrl.includes('sslmode=verify-full')
  ) {
    return rawUrl.replace(/sslmode=(require|prefer|verify-ca)/g, 'sslmode=verify-full');
  }
  return rawUrl;
}

export function redactDatabaseUrl(rawUrl: string | undefined): string {
  if (!rawUrl || typeof rawUrl !== 'string' || !rawUrl.trim()) return '[empty-url]';
  try {
    const parsed = new URL(rawUrl.trim());
    const auth = parsed.username ? '***:***@' : '';
    return `${parsed.protocol}//${auth}${parsed.hostname}${parsed.port ? `:${parsed.port}` : ''}${parsed.pathname}`;
  } catch {
    return '[malformed-url]';
  }
}

export function redactSecretsInText(input: string): string {
  if (!input) return '';
  return input.replace(/postgres(?:ql)?:\/\/[^\s'"`]+/gi, (match) => redactDatabaseUrl(match));
}

export function extractComputeHostAndBase(rawUrl: string): {
  valid: boolean;
  hostname: string;
  baseComputeId: string;
  pathnameDbName: string;
  error?: string;
} {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch (err) {
    return {
      valid: false,
      hostname: '',
      baseComputeId: '',
      pathnameDbName: '',
      error: err instanceof Error ? err.message : 'Invalid URL',
    };
  }

  if (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') {
    return {
      valid: false,
      hostname: parsed.hostname.toLowerCase(),
      baseComputeId: '',
      pathnameDbName: '',
      error: `Unsupported protocol "${parsed.protocol}". Expected postgres: or postgresql:.`,
    };
  }

  const hostname = parsed.hostname.toLowerCase();
  const baseComputeId = hostname.replace(/-pooler(\.|$)/, '$1');
  const pathnameDbName = decodeURIComponent(parsed.pathname.replace(/^\/+/, ''));

  return {
    valid: true,
    hostname,
    baseComputeId,
    pathnameDbName,
  };
}

export function isKnownProductionComputeHost(hostnameOrUrl: string): boolean {
  const value = hostnameOrUrl.trim().toLowerCase();
  if (!value) return false;
  let hostname = value;
  if (value.includes('://')) {
    const info = extractComputeHostAndBase(value);
    if (!info.valid) return false;
    hostname = info.hostname;
  }
  return KNOWN_PRODUCTION_COMPUTE_HOSTS.some((id) => hostname.includes(id.toLowerCase()));
}

export function isNeonPoolerHostname(hostnameOrUrl: string): boolean {
  const value = hostnameOrUrl.trim().toLowerCase();
  if (!value) return false;
  let hostname = value;
  if (value.includes('://')) {
    const info = extractComputeHostAndBase(value);
    if (!info.valid) return false;
    hostname = info.hostname;
  }
  return /-pooler(?:\.|$)/i.test(hostname);
}

/**
 * Classifies and enforces fail-closed environment/target safety for migration commands.
 *
 * CRITICAL INVARIANTS:
 * 1. NEVER classifies a database as Production solely because current_database() contains "production"
 *    (Neon branches like `test_DB` legitimately keep logical DB name `greathomes-production`).
 * 2. NEVER classifies a target as Preview solely because NODE_ENV=development or branch labels exist.
 * 3. Always blocks KNOWN_PRODUCTION_COMPUTE_HOSTS (ep-royal-smoke-b3uti4fv) when target=preview,
 *    even if ALLOW_PRODUCTION_MIGRATIONS=true is present in env.
 * 4. Fails closed when target identity is missing, ambiguous, or contradicts URL/compute host.
 */
export function resolveAndClassifyMigrationTarget(params: ClassifyTargetParams): {
  resolvedUrl: string | null;
  classification: TargetClassification;
} {
  const env = params.env ?? process.env;
  const warnings: string[] = [];

  const cliTarget = params.target;
  const envTargetRaw = (env.MIGRATION_TARGET || '').trim().toLowerCase();
  const envTarget: MigrationTargetKind | undefined =
    envTargetRaw === 'preview' || envTargetRaw === 'production' ? envTargetRaw : undefined;

  if (envTargetRaw && !envTarget) {
    return {
      resolvedUrl: null,
      classification: {
        classification: 'AMBIGUOUS_TARGET',
        allowedForMode: false,
        blockReason: `Invalid MIGRATION_TARGET="${env.MIGRATION_TARGET}". Expected "preview" or "production".`,
        requestedTarget: 'unspecified',
        envSource: null,
        redactedUrl: '[unselected]',
        hostname: '',
        baseComputeId: '',
        isKnownProductionComputeHost: false,
        matchesDatabaseUrlHost: false,
        warnings,
      },
    };
  }

  if (cliTarget && envTarget && cliTarget !== envTarget) {
    return {
      resolvedUrl: null,
      classification: {
        classification: 'AMBIGUOUS_TARGET',
        allowedForMode: false,
        blockReason: `Conflicting migration target specification: CLI requested "${cliTarget}" while MIGRATION_TARGET="${envTarget}".`,
        requestedTarget: cliTarget,
        envSource: null,
        redactedUrl: '[unselected]',
        hostname: '',
        baseComputeId: '',
        isKnownProductionComputeHost: false,
        matchesDatabaseUrlHost: false,
        warnings,
      },
    };
  }

  const effectiveTarget = cliTarget ?? envTarget;
  let envSource: string | null = null;
  let rawUrl: string | null = null;

  if (params.urlEnvName) {
    envSource = params.urlEnvName;
    rawUrl = sanitizeUrlValue(env[params.urlEnvName]);
  } else if (effectiveTarget === 'preview') {
    envSource = 'PREVIEW_DATABASE_URL';
    rawUrl = sanitizeUrlValue(env.PREVIEW_DATABASE_URL);
  } else if (effectiveTarget === 'production') {
    envSource = 'DATABASE_URL';
    rawUrl = sanitizeUrlValue(env.DATABASE_URL);
  } else if (params.allowDisposableTest && sanitizeUrlValue(env.TEST_DATABASE_URL)) {
    envSource = 'TEST_DATABASE_URL';
    rawUrl = sanitizeUrlValue(env.TEST_DATABASE_URL);
  } else {
    // Target omitted — fail closed unless explicitly identifiable without guesswork
    const prodUrlCandidate = sanitizeUrlValue(env.DATABASE_URL);
    const previewUrlCandidate = sanitizeUrlValue(env.PREVIEW_DATABASE_URL);

    if (prodUrlCandidate && isKnownProductionComputeHost(prodUrlCandidate)) {
      envSource = 'DATABASE_URL';
      rawUrl = prodUrlCandidate;
    } else if (previewUrlCandidate && prodUrlCandidate) {
      return {
        resolvedUrl: null,
        classification: {
          classification: 'AMBIGUOUS_TARGET',
          allowedForMode: false,
          blockReason:
            'Ambiguous database target: both PREVIEW_DATABASE_URL and DATABASE_URL exist, and neither --target=preview nor --target=production was specified.',
          requestedTarget: 'unspecified',
          envSource: null,
          redactedUrl: '[ambiguous]',
          hostname: '',
          baseComputeId: '',
          isKnownProductionComputeHost: false,
          matchesDatabaseUrlHost: false,
          warnings,
        },
      };
    } else {
      envSource = previewUrlCandidate ? 'PREVIEW_DATABASE_URL' : prodUrlCandidate ? 'DATABASE_URL' : null;
      rawUrl = previewUrlCandidate ?? prodUrlCandidate;
    }
  }

  if (!rawUrl) {
    const missingVar =
      envSource ||
      (effectiveTarget === 'preview' ? 'PREVIEW_DATABASE_URL' : 'DATABASE_URL or PREVIEW_DATABASE_URL');
    return {
      resolvedUrl: null,
      classification: {
        classification: 'AMBIGUOUS_TARGET',
        allowedForMode: false,
        blockReason: `Missing connection string in ${missingVar}. Pass --target=preview with PREVIEW_DATABASE_URL or --target=production with DATABASE_URL.`,
        requestedTarget: effectiveTarget ?? 'unspecified',
        envSource,
        redactedUrl: '[empty-url]',
        hostname: '',
        baseComputeId: '',
        isKnownProductionComputeHost: false,
        matchesDatabaseUrlHost: false,
        warnings,
      },
    };
  }

  // Prevent --target=preview from ever reading DATABASE_URL or DIRECT_DATABASE_URL and vice versa
  if (
    effectiveTarget === 'preview' &&
    (envSource === 'DATABASE_URL' || envSource === 'DIRECT_DATABASE_URL')
  ) {
    return {
      resolvedUrl: null,
      classification: {
        classification: 'BLOCKED_PRODUCTION_TARGET',
        allowedForMode: false,
        blockReason: `Target "preview" cannot read from ${envSource}. Configure and use PREVIEW_DATABASE_URL or CLONE_DIRECT_URL explicitly.`,
        requestedTarget: 'preview',
        envSource,
        redactedUrl: redactDatabaseUrl(rawUrl),
        hostname: '',
        baseComputeId: '',
        isKnownProductionComputeHost: false,
        matchesDatabaseUrlHost: true,
        warnings,
      },
    };
  }

  if (effectiveTarget === 'production' && envSource === 'PREVIEW_DATABASE_URL') {
    return {
      resolvedUrl: null,
      classification: {
        classification: 'AMBIGUOUS_TARGET',
        allowedForMode: false,
        blockReason: 'Target "production" cannot read from PREVIEW_DATABASE_URL. Use DATABASE_URL.',
        requestedTarget: 'production',
        envSource,
        redactedUrl: redactDatabaseUrl(rawUrl),
        hostname: '',
        baseComputeId: '',
        isKnownProductionComputeHost: false,
        matchesDatabaseUrlHost: false,
        warnings,
      },
    };
  }

  const hostInfo = extractComputeHostAndBase(rawUrl);
  if (!hostInfo.valid) {
    return {
      resolvedUrl: null,
      classification: {
        classification: 'AMBIGUOUS_TARGET',
        allowedForMode: false,
        blockReason: `Invalid PostgreSQL URL in ${envSource}: ${hostInfo.error}`,
        requestedTarget: effectiveTarget ?? 'unspecified',
        envSource,
        redactedUrl: '[malformed-url]',
        hostname: '',
        baseComputeId: '',
        isKnownProductionComputeHost: false,
        matchesDatabaseUrlHost: false,
        warnings,
      },
    };
  }

  const isProdHost = isKnownProductionComputeHost(hostInfo.hostname);
  const redactedUrl = redactDatabaseUrl(rawUrl);
  const isDisposableCloneTarget =
    envSource === DISPOSABLE_CLONE_URL_ENV || params.requireDirectConnection === true;

  // Check compute endpoint collision against DATABASE_URL when targeting standard preview/test.
  // Disposable clone targets (CLONE_DIRECT_URL) must NEVER read DATABASE_URL or DIRECT_DATABASE_URL.
  let matchesDatabaseUrlHost = false;
  if (envSource !== 'DATABASE_URL' && envSource !== DISPOSABLE_CLONE_URL_ENV) {
    const appDbUrl = sanitizeUrlValue(env.DATABASE_URL);
    if (appDbUrl) {
      const appHost = extractComputeHostAndBase(appDbUrl);
      if (appHost.valid && appHost.baseComputeId === hostInfo.baseComputeId) {
        matchesDatabaseUrlHost = true;
      }
    }
  }

  const allowProdMigrations =
    params.allowProductionMigrations ?? env.ALLOW_PRODUCTION_MIGRATIONS === 'true';

  const dbName = (params.dbMetadata?.currentDatabase || hostInfo.pathnameDbName || '').trim();
  const dbNameLooksProduction = dbName.toLowerCase().includes('production');

  // Preview target protections (ALWAYS block production compute host or DATABASE_URL collision)
  if (effectiveTarget === 'preview') {
    if (isProdHost) {
      return {
        resolvedUrl: rawUrl,
        classification: {
          classification: 'BLOCKED_PRODUCTION_TARGET',
          allowedForMode: false,
          blockReason: isDisposableCloneTarget
            ? 'FATAL SAFETY BLOCK: Disposable clone target resolved to a known Production compute endpoint. Production must never be targeted via rehearsal workflows.'
            : `FATAL SAFETY BLOCK: Target "preview" resolved to Production Neon compute host "${hostInfo.hostname}" (${redactedUrl}). Production must never be targeted via preview workflows.`,
          requestedTarget: 'preview',
          envSource,
          redactedUrl,
          hostname: hostInfo.hostname,
          baseComputeId: hostInfo.baseComputeId,
          isKnownProductionComputeHost: true,
          matchesDatabaseUrlHost,
          logicalDatabaseName: dbName || undefined,
          dbUser: params.dbMetadata?.currentUser,
          serverVersion: params.dbMetadata?.serverVersion,
          warnings,
        },
      };
    }

    if (matchesDatabaseUrlHost) {
      return {
        resolvedUrl: rawUrl,
        classification: {
          classification: 'BLOCKED_PRODUCTION_TARGET',
          allowedForMode: false,
          blockReason: `FATAL SAFETY BLOCK: Preview compute endpoint "${hostInfo.baseComputeId}" is identical to DATABASE_URL compute endpoint. Refusing to confuse Preview with Production.`,
          requestedTarget: 'preview',
          envSource,
          redactedUrl,
          hostname: hostInfo.hostname,
          baseComputeId: hostInfo.baseComputeId,
          isKnownProductionComputeHost: false,
          matchesDatabaseUrlHost: true,
          logicalDatabaseName: dbName || undefined,
          dbUser: params.dbMetadata?.currentUser,
          serverVersion: params.dbMetadata?.serverVersion,
          warnings,
        },
      };
    }

    // Disposable clone / direct-connection enforcement (applies to all modes even when target=preview)
    if (isDisposableCloneTarget) {
      if (isNeonPoolerHostname(hostInfo.hostname) || hostInfo.hostname.includes('-pooler')) {
        return {
          resolvedUrl: rawUrl,
          classification: {
            classification: 'AMBIGUOUS_TARGET',
            allowedForMode: false,
            blockReason:
              'MIGRATION ABORTED: Disposable clone target requires a direct, unpooled Neon connection. Pooled (-pooler) hostnames are rejected.',
            requestedTarget: 'preview',
            envSource,
            redactedUrl,
            hostname: hostInfo.hostname,
            baseComputeId: hostInfo.baseComputeId,
            isKnownProductionComputeHost: false,
            matchesDatabaseUrlHost: false,
            logicalDatabaseName: dbName || undefined,
            dbUser: params.dbMetadata?.currentUser,
            serverVersion: params.dbMetadata?.serverVersion,
            warnings,
          },
        };
      }

      if (envSource === DISPOSABLE_CLONE_URL_ENV) {
        const previewUrl = sanitizeUrlValue(env.PREVIEW_DATABASE_URL);
        if (previewUrl) {
          const previewHost = extractComputeHostAndBase(previewUrl);
          if (!previewHost.valid) {
            return {
              resolvedUrl: rawUrl,
              classification: {
                classification: 'AMBIGUOUS_TARGET',
                allowedForMode: false,
                blockReason:
                  'FATAL SAFETY BLOCK: Active PREVIEW_DATABASE_URL could not be parsed to verify disposable clone endpoint isolation.',
                requestedTarget: 'preview',
                envSource,
                redactedUrl,
                hostname: hostInfo.hostname,
                baseComputeId: hostInfo.baseComputeId,
                isKnownProductionComputeHost: false,
                matchesDatabaseUrlHost: false,
                logicalDatabaseName: dbName || undefined,
                dbUser: params.dbMetadata?.currentUser,
                serverVersion: params.dbMetadata?.serverVersion,
                warnings,
              },
            };
          }

          if (
            previewHost.baseComputeId === hostInfo.baseComputeId ||
            previewHost.hostname === hostInfo.hostname
          ) {
            return {
              resolvedUrl: rawUrl,
              classification: {
                classification: 'AMBIGUOUS_TARGET',
                allowedForMode: false,
                blockReason:
                  'FATAL SAFETY BLOCK: Disposable clone target matches the active Preview database compute endpoint. Refusing to target Preview as a disposable clone.',
                requestedTarget: 'preview',
                envSource,
                redactedUrl,
                hostname: hostInfo.hostname,
                baseComputeId: hostInfo.baseComputeId,
                isKnownProductionComputeHost: false,
                matchesDatabaseUrlHost: false,
                logicalDatabaseName: dbName || undefined,
                dbUser: params.dbMetadata?.currentUser,
                serverVersion: params.dbMetadata?.serverVersion,
                warnings,
              },
            };
          }
        }
      }
    }

    if (dbNameLooksProduction) {
      warnings.push(
        isDisposableCloneTarget
          ? 'Logical database name indicates a Production branch clone on an isolated direct compute endpoint (host isolation verified).'
          : `Logical database name is "${dbName}" on isolated Preview compute host "${hostInfo.hostname}" (expected Neon branch inheritance; host isolation verified).`
      );
    }

    return {
      resolvedUrl: rawUrl,
      classification: {
        classification: 'VERIFIED_PREVIEW',
        allowedForMode: true,
        requestedTarget: 'preview',
        envSource,
        redactedUrl,
        hostname: hostInfo.hostname,
        baseComputeId: hostInfo.baseComputeId,
        isKnownProductionComputeHost: false,
        matchesDatabaseUrlHost: false,
        logicalDatabaseName: dbName || undefined,
        dbUser: params.dbMetadata?.currentUser,
        serverVersion: params.dbMetadata?.serverVersion,
        warnings,
      },
    };
  }

  // Known Production host — ALWAYS classified as PRODUCTION regardless of logical DB name
  if (isProdHost || effectiveTarget === 'production') {
    if (effectiveTarget === 'production' && isAiStudioRuntime(env as NodeJS.ProcessEnv) && params.mode === 'APPLY') {
      return {
        resolvedUrl: rawUrl,
        classification: {
          classification: 'PRODUCTION',
          allowedForMode: false,
          blockReason:
            'FATAL SAFETY BLOCK: Production migrations are blocked from AI Studio sandbox runtime (ais-dev/ais-pre). Run approved production migrations from the authorized production release pipeline only.',
          requestedTarget: 'production',
          envSource,
          redactedUrl,
          hostname: hostInfo.hostname,
          baseComputeId: hostInfo.baseComputeId,
          isKnownProductionComputeHost: isProdHost,
          matchesDatabaseUrlHost,
          logicalDatabaseName: dbName || undefined,
          dbUser: params.dbMetadata?.currentUser,
          serverVersion: params.dbMetadata?.serverVersion,
          warnings,
        },
      };
    }

    if (effectiveTarget === 'production' && isPreviewRuntime(env as NodeJS.ProcessEnv) && params.mode === 'APPLY') {
      return {
        resolvedUrl: rawUrl,
        classification: {
          classification: 'PRODUCTION',
          allowedForMode: false,
          blockReason:
            'FATAL SAFETY BLOCK: Production migrations cannot be executed from a Preview/Staging deployment runtime.',
          requestedTarget: 'production',
          envSource,
          redactedUrl,
          hostname: hostInfo.hostname,
          baseComputeId: hostInfo.baseComputeId,
          isKnownProductionComputeHost: isProdHost,
          matchesDatabaseUrlHost,
          logicalDatabaseName: dbName || undefined,
          dbUser: params.dbMetadata?.currentUser,
          serverVersion: params.dbMetadata?.serverVersion,
          warnings,
        },
      };
    }

    if (params.mode === 'APPLY' && !allowProdMigrations) {
      return {
        resolvedUrl: rawUrl,
        classification: {
          classification: 'PRODUCTION',
          allowedForMode: false,
          blockReason: `MIGRATION ABORTED: Target compute host "${hostInfo.hostname}" is guarded as PRODUCTION and ALLOW_PRODUCTION_MIGRATIONS="true" is not set.`,
          requestedTarget: effectiveTarget ?? 'unspecified',
          envSource,
          redactedUrl,
          hostname: hostInfo.hostname,
          baseComputeId: hostInfo.baseComputeId,
          isKnownProductionComputeHost: isProdHost,
          matchesDatabaseUrlHost,
          logicalDatabaseName: dbName || undefined,
          dbUser: params.dbMetadata?.currentUser,
          serverVersion: params.dbMetadata?.serverVersion,
          warnings,
        },
      };
    }

    if ((params.mode === 'APPLY' || params.mode === 'DRY_RUN') && isNeonPoolerHostname(hostInfo.hostname)) {
      return {
        resolvedUrl: rawUrl,
        classification: {
          classification: 'PRODUCTION',
          allowedForMode: false,
          blockReason: `MIGRATION ABORTED: Production migrations must use a direct, unpooled Neon connection. Pooled endpoint "${hostInfo.hostname}" (-pooler) is rejected because session-level advisory locks and transactional DDL cannot safely execute through PgBouncer transaction pooling.`,
          requestedTarget: effectiveTarget ?? 'production',
          envSource,
          redactedUrl,
          hostname: hostInfo.hostname,
          baseComputeId: hostInfo.baseComputeId,
          isKnownProductionComputeHost: isProdHost,
          matchesDatabaseUrlHost,
          logicalDatabaseName: dbName || undefined,
          dbUser: params.dbMetadata?.currentUser,
          serverVersion: params.dbMetadata?.serverVersion,
          warnings,
        },
      };
    }

    if (params.mode !== 'APPLY' && isProdHost && !params.allowProductionRead) {
      return {
        resolvedUrl: rawUrl,
        classification: {
          classification: 'PRODUCTION',
          allowedForMode: false,
          blockReason: `READ-ONLY INSPECTION BLOCKED ON PRODUCTION: Endpoint "${hostInfo.hostname}" is the Production database. Pass --allow-production-read explicitly for read-only preflight inspection.`,
          requestedTarget: effectiveTarget ?? 'unspecified',
          envSource,
          redactedUrl,
          hostname: hostInfo.hostname,
          baseComputeId: hostInfo.baseComputeId,
          isKnownProductionComputeHost: true,
          matchesDatabaseUrlHost,
          logicalDatabaseName: dbName || undefined,
          dbUser: params.dbMetadata?.currentUser,
          serverVersion: params.dbMetadata?.serverVersion,
          warnings,
        },
      };
    }

    if (isNeonPoolerHostname(hostInfo.hostname)) {
      warnings.push(
        `Pooled Neon hostname "${hostInfo.hostname}" (-pooler) detected for read-only Production inspection; Production APPLY/DRY_RUN require a direct, unpooled Neon connection string.`
      );
    }

    return {
      resolvedUrl: rawUrl,
      classification: {
        classification: 'PRODUCTION',
        allowedForMode: true,
        requestedTarget: effectiveTarget ?? 'production',
        envSource,
        redactedUrl,
        hostname: hostInfo.hostname,
        baseComputeId: hostInfo.baseComputeId,
        isKnownProductionComputeHost: isProdHost,
        matchesDatabaseUrlHost,
        logicalDatabaseName: dbName || undefined,
        dbUser: params.dbMetadata?.currentUser,
        serverVersion: params.dbMetadata?.serverVersion,
        warnings,
      },
    };
  }

  // Disposable integration test target (must have ALLOW_DISPOSABLE_DB_TESTS=1 or TEST_DATABASE_URL)
  if (envSource === 'TEST_DATABASE_URL' && params.allowDisposableTest && !matchesDatabaseUrlHost) {
    if (dbNameLooksProduction) {
      warnings.push(
        `Disposable test host "${hostInfo.hostname}" uses logical database name "${dbName}" (permitted for isolated Neon branches).`
      );
    }
    return {
      resolvedUrl: rawUrl,
      classification: {
        classification: 'DISPOSABLE_TEST',
        allowedForMode: true,
        requestedTarget: 'preview',
        envSource,
        redactedUrl,
        hostname: hostInfo.hostname,
        baseComputeId: hostInfo.baseComputeId,
        isKnownProductionComputeHost: false,
        matchesDatabaseUrlHost: false,
        logicalDatabaseName: dbName || undefined,
        dbUser: params.dbMetadata?.currentUser,
        serverVersion: params.dbMetadata?.serverVersion,
        warnings,
      },
    };
  }

  // Missing explicit --target on a non-production-host URL (including local dev where DB name may be greathomes-production):
  // Fail closed so we NEVER trust NODE_ENV=development or database name substrings blindly.
  return {
    resolvedUrl: rawUrl,
    classification: {
      classification: 'AMBIGUOUS_TARGET',
      allowedForMode: false,
      blockReason: `AMBIGUOUS TARGET: Compute host "${hostInfo.hostname}" (database: "${dbName || 'unknown'}", NODE_ENV="${env.NODE_ENV || 'unset'}") cannot be classified automatically. Pass explicit --target=preview or --target=production (and never rely on NODE_ENV or database name alone).`,
      requestedTarget: 'unspecified',
      envSource,
      redactedUrl,
      hostname: hostInfo.hostname,
      baseComputeId: hostInfo.baseComputeId,
      isKnownProductionComputeHost: false,
      matchesDatabaseUrlHost,
      logicalDatabaseName: dbName || undefined,
      dbUser: params.dbMetadata?.currentUser,
      serverVersion: params.dbMetadata?.serverVersion,
      warnings,
    },
  };
}

export function splitMigrationStatements(sqlContent: string): string[] {
  return sqlContent
    .split(/-->\s*statement-breakpoint/g)
    .map((chunk) => chunk.trim())
    .filter((chunk) => {
      if (!chunk) return false;
      const withoutLineComments = chunk
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n')
        .trim();
      return withoutLineComments.length > 0;
    });
}

export function loadAndValidateJournal(drizzleDir: string): LoadedMigration[] {
  const journalPath = path.join(drizzleDir, 'meta', '_journal.json');
  if (!fs.existsSync(journalPath)) {
    throw new Error(`Migration journal not found at ${journalPath}`);
  }
  const journal = JSON.parse(fs.readFileSync(journalPath, 'utf8')) as JournalFile;
  if (!Array.isArray(journal.entries) || journal.entries.length === 0) {
    throw new Error('Migration journal has no entries.');
  }

  const seenIdx = new Set<number>();
  const seenTags = new Set<string>();
  let prevWhen = -1;

  const validatedEntries: LoadedMigration[] = journal.entries.map((entry, position) => {
    if (typeof entry.idx !== 'number' || entry.idx !== position || seenIdx.has(entry.idx)) {
      throw new Error(`Invalid or non-contiguous journal idx at position ${position}: ${entry.idx}`);
    }
    seenIdx.add(entry.idx);

    if (typeof entry.tag !== 'string' || !entry.tag.trim() || seenTags.has(entry.tag)) {
      throw new Error(`Invalid or duplicate migration tag at idx ${entry.idx}: ${entry.tag}`);
    }
    const expectedPrefix = `${String(entry.idx).padStart(4, '0')}_`;
    if (!entry.tag.startsWith(expectedPrefix)) {
      throw new Error(
        `Migration tag "${entry.tag}" at idx ${entry.idx} must start with "${expectedPrefix}" to preserve deterministic ordering.`
      );
    }
    seenTags.add(entry.tag);

    if (typeof entry.when !== 'number' || entry.when <= prevWhen) {
      throw new Error(`Non-increasing journal timestamp at idx ${entry.idx} (${entry.tag}): ${entry.when}`);
    }
    prevWhen = entry.when;

    const filePath = path.join(drizzleDir, `${entry.tag}.sql`);
    if (!fs.existsSync(filePath)) {
      throw new Error(`Missing migration SQL file for journal entry ${entry.tag}`);
    }
    const rawBuffer = fs.readFileSync(filePath);
    const sql = rawBuffer.toString('utf8');
    const hasCrLf = sql.includes('\r\n');
    const hash = crypto.createHash('sha256').update(sql, 'utf8').digest('hex');
    const normalizedLfHash = crypto
      .createHash('sha256')
      .update(sql.replace(/\r\n/g, '\n'), 'utf8')
      .digest('hex');

    return {
      ...entry,
      filePath,
      sql,
      hash,
      normalizedLfHash,
      hasCrLf,
      byteLength: rawBuffer.byteLength,
    };
  });

  const sqlFilesOnDisk = fs
    .readdirSync(drizzleDir)
    .filter((f) => /^\d{4}_.+\.sql$/.test(f))
    .sort();
  const unregisteredFiles = sqlFilesOnDisk.filter((f) => !seenTags.has(f.replace(/\.sql$/, '')));
  if (unregisteredFiles.length > 0) {
    throw new Error(
      `Unregistered migration SQL file(s) found in ${drizzleDir} not listed in meta/_journal.json: ${unregisteredFiles.join(', ')}`
    );
  }

  return validatedEntries;
}

export function analyzeMigrationSql(sql: string, idx?: number): MigrationSqlAnalysis {
  const statements = splitMigrationStatements(sql);
  const stripped = sql
    .split('\n')
    .map((line) => {
      const commentIdx = line.indexOf('--');
      return commentIdx >= 0 ? line.slice(0, commentIdx) : line;
    })
    .join('\n');

  const nonTransactionalReasons: string[] = [];
  if (/\b(?:CREATE|DROP)\s+(?:UNIQUE\s+)?INDEX\s+CONCURRENTLY\b/i.test(stripped)) {
    nonTransactionalReasons.push('CREATE/DROP INDEX CONCURRENTLY cannot execute inside a transaction block.');
  }
  if (/\bREINDEX\b.*\bCONCURRENTLY\b/i.test(stripped)) {
    nonTransactionalReasons.push('REINDEX CONCURRENTLY cannot execute inside a transaction block.');
  }
  if (/^\s*VACUUM\b/im.test(stripped)) {
    nonTransactionalReasons.push('VACUUM cannot execute inside a transaction block.');
  }
  if (/^\s*ALTER\s+SYSTEM\b/im.test(stripped)) {
    nonTransactionalReasons.push('ALTER SYSTEM cannot execute inside a transaction block.');
  }

  const requiresNonTransactional = nonTransactionalReasons.length > 0;
  const hasExplicitTableLock = /\bLOCK\s+TABLE\b/i.test(stripped) || idx === 11;
  const hasBlockingIndexBuild =
    !requiresNonTransactional && /\bCREATE\s+(?:UNIQUE\s+)?INDEX\b/i.test(stripped);
  const hasColumnTypeAlter = /\bALTER\s+COLUMN\b[\s\S]*?\bTYPE\b/i.test(stripped);
  const hasDmlMutations = /\b(?:UPDATE|DELETE\s+FROM|INSERT\s+INTO)\b/i.test(stripped);
  const hasExtensionDdl = /\bCREATE\s+EXTENSION\b/i.test(stripped);

  const lockNotes: string[] = [];
  let lockRisk: 'LOW' | 'MEDIUM' | 'HIGH' = 'LOW';

  if (requiresNonTransactional) {
    lockNotes.push('Runs non-transactionally to support CONCURRENTLY operations.');
  }
  if (hasExplicitTableLock) {
    lockRisk = 'HIGH';
    lockNotes.push('Acquires EXCLUSIVE table lock on public.site_visits and deduplicates overlapping active slots.');
  }
  if (hasColumnTypeAlter) {
    lockRisk = 'HIGH';
    lockNotes.push('Alters column type (ACCESS EXCLUSIVE lock on project_configurations + full-table type rewrite/validation).');
  }
  if (hasBlockingIndexBuild) {
    if (lockRisk === 'LOW') lockRisk = 'MEDIUM';
    lockNotes.push('Executes standard CREATE INDEX (acquires SHARE lock blocking concurrent writes during index build).');
  }
  if (hasDmlMutations) {
    if (lockRisk === 'LOW') lockRisk = 'MEDIUM';
    lockNotes.push('Includes row-level UPDATE/INSERT DML inside migration.');
  }
  if (hasExtensionDdl) {
    if (lockRisk === 'LOW') lockRisk = 'MEDIUM';
    lockNotes.push('Installs extension (CREATE EXTENSION IF NOT EXISTS postgis).');
  }
  if (lockNotes.length === 0) {
    lockNotes.push('Additive DDL / idempotent constraints with short metadata lock.');
  }

  return {
    statementCount: statements.length,
    requiresNonTransactional,
    nonTransactionalReasons,
    hasExplicitTableLock,
    hasBlockingIndexBuild,
    hasColumnTypeAlter,
    hasDmlMutations,
    hasExtensionDdl,
    lockRisk,
    lockNotes,
  };
}

export function reconcileLedgerWithJournal(
  migrations: LoadedMigration[],
  appliedRows: MigrationLedgerRow[],
  trackingTableExists: boolean
): LedgerAuditResult {
  const appliedByWhen = new Map<number, { id: number; hash: string }>();
  const duplicateTimestamps: number[] = [];

  for (const row of appliedRows) {
    const whenNum = Number(row.created_at);
    if (appliedByWhen.has(whenNum)) {
      duplicateTimestamps.push(whenNum);
      continue;
    }
    appliedByWhen.set(whenNum, { id: row.id, hash: row.hash });
  }

  let seenPending = false;
  const appliedMigrations: LedgerAuditResult['appliedMigrations'] = [];
  const pendingMigrations: LoadedMigration[] = [];
  const checksumMismatches: LedgerAuditResult['checksumMismatches'] = [];
  const outOfOrderTags: string[] = [];

  for (const entry of migrations) {
    const recorded = appliedByWhen.get(entry.when);
    if (recorded) {
      if (seenPending) {
        outOfOrderTags.push(entry.tag);
      }
      if (recorded.hash !== entry.hash) {
        checksumMismatches.push({
          tag: entry.tag,
          when: entry.when,
          expectedHash: entry.hash,
          recordedHash: recorded.hash,
        });
      }
      appliedMigrations.push({
        idx: entry.idx,
        tag: entry.tag,
        when: entry.when,
        id: recorded.id,
        hash: recorded.hash,
      });
      appliedByWhen.delete(entry.when);
    } else {
      seenPending = true;
      pendingMigrations.push(entry);
    }
  }

  const unknownTimestamps = Array.from(appliedByWhen.keys());

  return {
    trackingTableExists,
    recordedCount: appliedRows.length,
    appliedMigrations,
    pendingMigrations,
    checksumMismatches,
    duplicateTimestamps,
    outOfOrderTags,
    unknownTimestamps,
  };
}

export function resolveMigrationSelector(
  migrations: LoadedMigration[],
  selector: string
): LoadedMigration {
  const trimmed = selector.trim();
  if (/^\d+$/.test(trimmed)) {
    const idxNum = Number(trimmed);
    const match = migrations.find((m) => m.idx === idxNum);
    if (!match) {
      throw new Error(`Migration selector "${selector}" did not match any journal idx.`);
    }
    return match;
  }

  const byExactTag = migrations.find((m) => m.tag === trimmed);
  if (byExactTag) return byExactTag;

  const paddedPrefix = /^\d{4}$/.test(trimmed) ? `${trimmed}_` : null;
  const byPrefix = paddedPrefix
    ? migrations.find((m) => m.tag.startsWith(paddedPrefix))
    : undefined;
  if (byPrefix) return byPrefix;

  throw new Error(`Migration selector "${selector}" did not match any journal entry (use idx like 0013 or exact tag).`);
}

export interface TargetSelectionOptions {
  to?: string;
  only?: string;
  approve0014?: boolean;
  approve0015?: boolean;
  approve0016?: boolean;
  approve0017?: boolean;
  approve0018?: boolean;
  approve0019?: boolean;
  approve0020?: boolean;
  approve0021?: boolean;
  approve0022?: boolean;
  approve0023?: boolean;
  approve0024?: boolean;
  approve0025?: boolean;
  prodMaintApprove0015?: boolean;
  prodMaintApprove0016?: boolean;
  prodMaintApprove0017?: boolean;
  prodMaintApprove0018?: boolean;
  prodMaintApprove0019?: boolean;
  prodMaintApprove0020?: boolean;
  prodMaintApprove0025?: boolean;
  isProductionTarget?: boolean;
  hasLedgerIntegrityErrors?: boolean;
}

export function validateIndividualMigrationApproval(
  selected: LoadedMigration[],
  options: TargetSelectionOptions
): { blockedReason?: string } {
  const individualApprovals: Array<{ idx: number; approved: boolean; tag: string }> = [
    { idx: 14, approved: Boolean(options.approve0014), tag: '0014_structured_typology_architecture' },
    { idx: 15, approved: Boolean(options.approve0015), tag: '0015_visitor_location_intelligence' },
    { idx: 16, approved: Boolean(options.approve0016), tag: '0016_customer_interests_and_perf_indexes' },
    { idx: 17, approved: Boolean(options.approve0017), tag: '0017_location_connectivity_governance' },
    { idx: 18, approved: Boolean(options.approve0018), tag: '0018_poi_coordinate_precision_governance' },
    { idx: 19, approved: Boolean(options.approve0019), tag: '0019_resale_rental_classification_and_config_linkage' },
    { idx: 20, approved: Boolean(options.approve0020), tag: '0020_furnishings_catalogue_and_listing_inventory' },
    { idx: 21, approved: Boolean(options.approve0021), tag: '0021_resale_rental_structural_property_specs' },
    { idx: 22, approved: Boolean(options.approve0022), tag: '0022_property_portfolio_engine' },
    { idx: 23, approved: Boolean(options.approve0023), tag: '0023_portfolio_recommendation_tier' },
    { idx: 24, approved: Boolean(options.approve0024), tag: '0024_portfolio_version_lifecycle' },
    { idx: 25, approved: Boolean(options.approve0025), tag: '0025_portfolio_perf_indexes' },
  ];

  for (const mGate of individualApprovals) {
    if (selected.some((m) => m.idx === mGate.idx) && !mGate.approved) {
      return {
        blockedReason: `MIGRATION ${String(mGate.idx).padStart(4, '0')} APPROVAL REQUIRED: Pending execution includes ${mGate.tag}, which requires explicit human approval (--approve-${String(mGate.idx).padStart(4, '0')} / APPROVE_MIGRATION_${mGate.idx}=true).`,
      };
    }
  }
  return {};
}

export function validateProductionMaintenanceApproval(
  selected: LoadedMigration[],
  options: TargetSelectionOptions
): { blockedReason?: string } {
  if (!options.isProductionTarget) {
    return {};
  }
  const productionMaintenanceApprovals: Array<{ idx: number; approved: boolean; tag: string }> = [
    { idx: 15, approved: Boolean(options.prodMaintApprove0015), tag: '0015_visitor_location_intelligence' },
    { idx: 16, approved: Boolean(options.prodMaintApprove0016), tag: '0016_customer_interests_and_perf_indexes' },
    { idx: 17, approved: Boolean(options.prodMaintApprove0017), tag: '0017_location_connectivity_governance' },
    { idx: 18, approved: Boolean(options.prodMaintApprove0018), tag: '0018_poi_coordinate_precision_governance' },
    { idx: 19, approved: Boolean(options.prodMaintApprove0019), tag: '0019_resale_rental_classification_and_config_linkage' },
    { idx: 20, approved: Boolean(options.prodMaintApprove0020), tag: '0020_furnishings_catalogue_and_listing_inventory' },
    { idx: 25, approved: Boolean(options.prodMaintApprove0025), tag: '0025_portfolio_perf_indexes' },
  ];

  for (const mGate of productionMaintenanceApprovals) {
    if (selected.some((m) => m.idx === mGate.idx) && !mGate.approved) {
      return {
        blockedReason: `PRODUCTION MAINTENANCE APPROVAL REQUIRED: Pending production execution includes ${mGate.tag} (idx ${mGate.idx}), which requires explicit Production maintenance approval (--prod-maint-approve-${String(mGate.idx).padStart(4, '0')} / PROD_MAINT_APPROVE_${mGate.idx}=true).`,
      };
    }
  }
  return {};
}

export function selectMigrationsForExecution(
  migrations: LoadedMigration[],
  ledger: LedgerAuditResult,
  options: TargetSelectionOptions = {}
): {
  selected: LoadedMigration[];
  blockedReason?: string;
  warnings: string[];
} {
  const warnings: string[] = [];

  if (ledger.duplicateTimestamps.length > 0) {
    return {
      selected: [],
      blockedReason: `Duplicate applied migration timestamp(s) in __drizzle_migrations: ${ledger.duplicateTimestamps.join(', ')}`,
      warnings,
    };
  }
  if (ledger.outOfOrderTags.length > 0) {
    return {
      selected: [],
      blockedReason: `Out-of-order migration history detected at: ${ledger.outOfOrderTags.join(', ')}`,
      warnings,
    };
  }
  if (ledger.checksumMismatches.length > 0) {
    const first = ledger.checksumMismatches[0];
    return {
      selected: [],
      blockedReason: `Checksum mismatch for already-applied migration ${first.tag}. Expected ${first.expectedHash}, recorded ${first.recordedHash}.`,
      warnings,
    };
  }
  if (ledger.unknownTimestamps.length > 0) {
    return {
      selected: [],
      blockedReason: `Database contains unknown migration record(s) not present in _journal.json: ${ledger.unknownTimestamps.join(', ')}`,
      warnings,
    };
  }

  if (options.to && options.only) {
    return {
      selected: [],
      blockedReason: 'Conflicting flags: specify either --to or --only, not both.',
      warnings,
    };
  }

  const pending = ledger.pendingMigrations;
  let selected = pending;

  if (options.only) {
    const target = resolveMigrationSelector(migrations, options.only);
    const isPending = pending.some((m) => m.idx === target.idx);
    if (!isPending) {
      warnings.push(`Target migration ${target.tag} is already recorded as applied in __drizzle_migrations.`);
      return { selected: [], warnings };
    }
    const missingPrereqs = pending.filter((m) => m.idx < target.idx);
    if (missingPrereqs.length > 0) {
      return {
        selected: [],
        blockedReason: `PREREQUISITE MIGRATIONS UNRESOLVED: Cannot run ${target.tag} via --only while earlier migration(s) remain unrecorded in __drizzle_migrations: ${missingPrereqs.map((m) => m.tag).join(', ')}. Reconcile or apply prerequisites first.`,
        warnings,
      };
    }
    selected = [target];
  } else if (options.to) {
    const boundary = resolveMigrationSelector(migrations, options.to);
    selected = pending.filter((m) => m.idx <= boundary.idx);
    if (selected.length === 0) {
      warnings.push(`All migrations up through ${boundary.tag} are already applied.`);
      return { selected: [], warnings };
    }
  }

  const indRes = validateIndividualMigrationApproval(selected, options);
  if (indRes.blockedReason) {
    return { selected: [], blockedReason: indRes.blockedReason, warnings };
  }

  const maintRes = validateProductionMaintenanceApproval(selected, options);
  if (maintRes.blockedReason) {
    return { selected: [], blockedReason: maintRes.blockedReason, warnings };
  }

  return { selected, warnings };
}

export function mapPropertyTypeToTypology(propertyType: string): string {
  switch ((propertyType || '').trim().toUpperCase()) {
    case 'APARTMENT':
    case 'FLAT':
      return 'APARTMENT';
    case 'VILLA':
      return 'VILLA';
    case 'DUPLEX':
      return 'DUPLEX';
    case 'PENTHOUSE':
      return 'PENTHOUSE';
    case 'INDEPENDENT_HOUSE':
      return 'BUNGALOW';
    case 'PLOT':
      return 'OTHER';
    default:
      return 'APARTMENT';
  }
}

export async function auditPhase3BhkReadiness(client: QueryableClient): Promise<Phase3BhkAuditSummary> {
  const statsRes = await client.query<{
    total_configs: number;
    null_bedroom_configs: number;
    invalid_bedroom_configs: number;
    min_bedroom: string | null;
    max_bedroom: string | null;
  }>(`
    SELECT
      count(*)::int AS total_configs,
      count(*) FILTER (WHERE bedroom_count IS NULL)::int AS null_bedroom_configs,
      count(*) FILTER (
        WHERE bedroom_count IS NOT NULL
          AND (
            bedroom_count::numeric < 1.0
            OR bedroom_count::numeric > 99.5
            OR MOD((bedroom_count::numeric * 2), 1) <> 0
          )
      )::int AS invalid_bedroom_configs,
      MIN(bedroom_count)::text AS min_bedroom,
      MAX(bedroom_count)::text AS max_bedroom
    FROM public.project_configurations
  `);

  const stats = statsRes.rows[0] || {
    total_configs: 0,
    null_bedroom_configs: 0,
    invalid_bedroom_configs: 0,
    min_bedroom: null,
    max_bedroom: null,
  };

  const nullRowsRes = await client.query<{
    config_id: string;
    config_name: string;
    project_id: string;
    project_name: string;
    property_type: string;
  }>(`
    SELECT
      pc.id::text AS config_id,
      pc.name AS config_name,
      p.id::text AS project_id,
      p.name AS project_name,
      p.property_type::text AS property_type
    FROM public.project_configurations pc
    JOIN public.projects p ON p.id = pc.project_id
    WHERE pc.bedroom_count IS NULL
    ORDER BY p.name ASC, pc.name ASC
  `);

  const distRes = await client.query<{ property_type: string; config_count: number }>(`
    SELECT p.property_type::text AS property_type, count(*)::int AS config_count
    FROM public.project_configurations pc
    JOIN public.projects p ON p.id = pc.project_id
    GROUP BY p.property_type::text
    ORDER BY count(*) DESC, p.property_type::text ASC
  `);

  const typColRes = await client.query<{ column_name: string }>(`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'project_configurations'
      AND column_name = 'typology'
  `);

  const blockers: string[] = [];
  if (Number(stats.invalid_bedroom_configs) > 0) {
    blockers.push(
      `Found ${stats.invalid_bedroom_configs} invalid non-null bedroom_count record(s) violating 1.0..99.5 half-step rules.`
    );
  }

  return {
    totalConfigs: Number(stats.total_configs),
    nullBedroomConfigs: Number(stats.null_bedroom_configs),
    invalidBedroomConfigs: Number(stats.invalid_bedroom_configs),
    minBedroomCount: stats.min_bedroom,
    maxBedroomCount: stats.max_bedroom,
    nullBedroomSamples: nullRowsRes.rows.map((r) => ({
      configId: r.config_id,
      configName: r.config_name,
      projectId: r.project_id,
      projectName: r.project_name,
      projectPropertyType: r.property_type,
      projectedTypology: mapPropertyTypeToTypology(r.property_type),
      preservedAction: 'RETAIN_NULL_BEDROOM_COUNT',
    })),
    propertyTypeDistribution: distRes.rows.map((r) => ({
      propertyType: r.property_type,
      mappedTypology: mapPropertyTypeToTypology(r.property_type),
      configCount: Number(r.config_count),
    })),
    typologyColumnPresent: typColRes.rows.length > 0,
    safeFor0014Data: blockers.length === 0,
    blockers,
  };
}

export async function runReadOnlyPreflightReport(params: {
  client: QueryableClient;
  target: TargetClassification;
  drizzleDir: string;
  mode: MigrationMode;
  to?: string;
  only?: string;
  approve0014?: boolean;
  approve0015?: boolean;
  approve0016?: boolean;
  approve0017?: boolean;
  approve0018?: boolean;
  approve0019?: boolean;
  approve0020?: boolean;
  approve0021?: boolean;
  approve0022?: boolean;
  approve0023?: boolean;
  approve0024?: boolean;
  approve0025?: boolean;
  prodMaintApprove0015?: boolean;
  prodMaintApprove0016?: boolean;
  prodMaintApprove0017?: boolean;
  prodMaintApprove0018?: boolean;
  prodMaintApprove0019?: boolean;
  prodMaintApprove0020?: boolean;
  prodMaintApprove0025?: boolean;
}): Promise<PreflightReport> {
  const { client, target, drizzleDir, mode } = params;
  const migrations = loadAndValidateJournal(drizzleDir);
  const blockers: string[] = [];
  const warnings: string[] = [...target.warnings];

  // Check ledger
  const trackingRes = await client.query<{ reg: string | null }>(
    `SELECT to_regclass('drizzle.__drizzle_migrations')::text AS reg`
  );
  const trackingTableExists = Boolean(trackingRes.rows[0]?.reg);

  let appliedRows: MigrationLedgerRow[] = [];
  if (trackingTableExists) {
    const rowsRes = await client.query<MigrationLedgerRow>(
      `SELECT id, hash, created_at FROM "drizzle"."__drizzle_migrations" ORDER BY created_at ASC, id ASC`
    );
    appliedRows = rowsRes.rows;
  } else {
    warnings.push('drizzle.__drizzle_migrations ledger table does not exist yet in target database.');
  }

  const ledger = reconcileLedgerWithJournal(migrations, appliedRows, trackingTableExists);
  if (ledger.checksumMismatches.length > 0) {
    blockers.push(
      ...ledger.checksumMismatches.map(
        (m) => `Ledger checksum mismatch on ${m.tag}: DB=${m.recordedHash}, repo=${m.expectedHash}`
      )
    );
  }
  if (ledger.duplicateTimestamps.length > 0) {
    blockers.push(`Duplicate timestamps in __drizzle_migrations: ${ledger.duplicateTimestamps.join(', ')}`);
  }
  if (ledger.outOfOrderTags.length > 0) {
    blockers.push(`Out-of-order ledger entries detected: ${ledger.outOfOrderTags.join(', ')}`);
  }
  if (ledger.unknownTimestamps.length > 0) {
    blockers.push(`Unknown timestamps in ledger absent from _journal.json: ${ledger.unknownTimestamps.join(', ')}`);
  }

  // Inspect live schema objects (read-only metadata queries)
  const requiredTables = [
    'projects',
    'project_configurations',
    'project_considerations',
    'location_market_snapshots',
    'market_events',
    'data_quality_issues',
    'editorial_articles',
    'customers',
    'customer_otp_challenges',
    'customer_auth_sessions',
    'customer_partner_profiles',
    'customer_partner_audit_history',
    'property_submissions',
    'property_submission_reviews',
    'partner_attestations',
    'property_submission_duplicate_flags',
    'property_submission_change_requests',
    'resale_listings',
    'rental_listings',
    'site_visits',
    'enquiries',
    'audit_logs',
    'media_assets',
    'notifications',
    'rate_limit_buckets',
  ];

  const tablesRes = await client.query<{ tablename: string }>(
    `SELECT tablename FROM pg_tables WHERE schemaname = 'public'`
  );
  const existingTables = new Set(tablesRes.rows.map((r) => r.tablename));
  const missingTables = requiredTables.filter((t) => !existingTables.has(t));

  // Column metadata across key modified tables (0008..0014)
  const keyColsRes = await client.query<{
    table_name: string;
    column_name: string;
    data_type: string;
    numeric_precision: number | null;
    numeric_scale: number | null;
    is_nullable: string;
  }>(`
    SELECT table_name, column_name, data_type, numeric_precision, numeric_scale, is_nullable
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name IN (
        'customer_otp_challenges',
        'media_assets',
        'enquiries',
        'resale_listings',
        'rental_listings',
        'project_configurations',
        'property_submissions',
        'notifications',
        'staff_users'
      )
  `);
  const colKeySet = new Set(keyColsRes.rows.map((r) => `${r.table_name}.${r.column_name}`));
  const findCol = (t: string, c: string) =>
    keyColsRes.rows.find((r) => r.table_name === t && r.column_name === c);

  // Evidentiary ON DELETE RESTRICT FKs
  const fkRes = await client.query<{ conname: string; relname: string; confdeltype: string }>(`
    SELECT c.conname, cls.relname, c.confdeltype::text AS confdeltype
    FROM pg_constraint c
    JOIN pg_class cls ON cls.oid = c.conrelid
    WHERE c.contype = 'f'
      AND cls.relname IN (
        'property_submissions',
        'property_submission_reviews',
        'partner_attestations',
        'customer_partner_profiles',
        'customer_partner_audit_history'
      )
  `);
  const restrictChecks = [
    { table: 'property_submissions', pattern: 'submitter_customer_id' },
    { table: 'property_submission_reviews', pattern: 'submission_id' },
    { table: 'partner_attestations', pattern: 'fk_partner_attestation_ownership' },
    { table: 'customer_partner_profiles', pattern: 'customer_id' },
    { table: 'customer_partner_audit_history', pattern: 'customer_id' },
  ];
  const missingRestrictedFks: string[] = [];
  for (const chk of restrictChecks) {
    const match = fkRes.rows.filter((r) => r.relname === chk.table && r.conname.includes(chk.pattern));
    if (match.length === 0 || match.some((r) => r.confdeltype !== 'r')) {
      missingRestrictedFks.push(`${chk.table}.${chk.pattern}`);
    }
  }

  // Immutability triggers & functions
  const trgRes = await client.query<{ tgname: string; relname: string }>(`
    SELECT t.tgname, cls.relname
    FROM pg_trigger t
    JOIN pg_class cls ON cls.oid = t.tgrelid
    WHERE NOT t.tgisinternal
      AND t.tgname IN (
        'trg_partner_attestations_immutable',
        'trg_property_submission_reviews_immutable',
        'trg_customer_partner_audit_immutable',
        'trg_prevent_truncate_attestations',
        'trg_prevent_truncate_reviews',
        'trg_prevent_truncate_audit'
      )
  `);
  const existingTriggers = new Set(trgRes.rows.map((r) => r.tgname));
  const expectedTriggers = [
    'trg_partner_attestations_immutable',
    'trg_property_submission_reviews_immutable',
    'trg_customer_partner_audit_immutable',
    'trg_prevent_truncate_attestations',
    'trg_prevent_truncate_reviews',
    'trg_prevent_truncate_audit',
  ];
  const missingImmutabilityTriggers = expectedTriggers.filter((t) => !existingTriggers.has(t));

  const procRes = await client.query<{ proname: string }>(`
    SELECT p.proname
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN ('prevent_modification', 'prevent_truncate')
  `);
  const existingProcs = new Set(procRes.rows.map((r) => r.proname));
  const missingTriggerFunctions = ['prevent_modification', 'prevent_truncate'].filter(
    (fn) => !existingProcs.has(fn)
  );

  // Extensions
  const extRes = await client.query<{ extname: string }>(`SELECT extname FROM pg_extension`);
  const existingExtensions = new Set(extRes.rows.map((r) => r.extname));

  // Indexes
  const idxRes = await client.query<{ indexname: string }>(
    `SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`
  );
  const existingIndexes = new Set(idxRes.rows.map((r) => r.indexname));
  const requiredIndexes = [
    'idx_customers_canonical_phone_unique',
    'idx_media_assets_customer',
    'idx_media_assets_entity_sort',
    'uq_enquiries_idempotency_key',
    'idx_rate_limit_buckets_expires_at',
    'uq_site_visits_active_enquiry_slot',
    'uq_resale_listings_slug_not_null',
    'uq_rental_listings_slug_not_null',
    'idx_property_submissions_customer_status_updated',
    'idx_project_configurations_typology_bhk',
  ];
  const missingIndexes = requiredIndexes.filter((i) => !existingIndexes.has(i));

  // Phase 3 constraints
  const checkRes = await client.query<{ conname: string }>(`
    SELECT c.conname
    FROM pg_constraint c
    JOIN pg_class cls ON cls.oid = c.conrelid
    JOIN pg_namespace ns ON ns.oid = cls.relnamespace
    WHERE ns.nspname = 'public'
      AND cls.relname = 'project_configurations'
      AND c.contype = 'c'
  `);
  const existingConfigChecks = new Set(checkRes.rows.map((r) => r.conname));
  const missingPhase3Checks = [
    'chk_project_configurations_typology',
    'chk_project_configurations_bedroom_count_half_step',
  ].filter((c) => !existingConfigChecks.has(c));

  // plot_area precision check
  const plotAreaIssues: string[] = [];
  for (const tbl of ['resale_listings', 'rental_listings']) {
    const col = findCol(tbl, 'plot_area');
    if (!col) {
      plotAreaIssues.push(`${tbl}.plot_area missing`);
    } else if (col.data_type !== 'numeric' || Number(col.numeric_precision) !== 12 || Number(col.numeric_scale) !== 2) {
      plotAreaIssues.push(`${tbl}.plot_area is ${col.data_type}(${col.numeric_precision},${col.numeric_scale}) instead of numeric(12,2)`);
    }
  }

  const bedroomCol = findCol('project_configurations', 'bedroom_count');
  const typologyCol = findCol('project_configurations', 'typology');
  const bedroomCountType = bedroomCol
    ? bedroomCol.numeric_precision != null && bedroomCol.data_type === 'numeric'
      ? `numeric(${bedroomCol.numeric_precision},${bedroomCol.numeric_scale})`
      : bedroomCol.data_type
    : undefined;

  // Build 0008..0014 Object Reconciliation Matrix
  const appliedSet = new Set(ledger.appliedMigrations.map((m) => m.idx));
  const evaluateStatus = (checks: ObjectParityCheck[]): MigrationObjectReconciliation['objectStatus'] => {
    if (checks.length === 0) return 'NOT_APPLICABLE';
    const presentCount = checks.filter((c) => c.present).length;
    if (presentCount === checks.length) return 'ALL_PRESENT';
    if (presentCount === 0) return 'MISSING';
    return 'PARTIAL';
  };

  const reconciliationSpecs: Array<{
    idx: number;
    tag: string;
    checks: ObjectParityCheck[];
    notes: string[];
  }> = [
    {
      idx: 8,
      tag: '0008_customer_phone_change_security',
      checks: [
        { name: 'customer_otp_challenges.purpose', kind: 'column', present: colKeySet.has('customer_otp_challenges.purpose') },
        { name: 'customer_otp_challenges.target_phone', kind: 'column', present: colKeySet.has('customer_otp_challenges.target_phone') },
        { name: 'idx_customers_canonical_phone_unique', kind: 'index', present: existingIndexes.has('idx_customers_canonical_phone_unique') },
      ],
      notes: ['Checks canonical phone duplicate fail-closed guard before index creation.'],
    },
    {
      idx: 9,
      tag: '0009_submission_media_assets',
      checks: [
        { name: 'media_assets.customer_id', kind: 'column', present: colKeySet.has('media_assets.customer_id') },
        { name: 'idx_media_assets_customer', kind: 'index', present: existingIndexes.has('idx_media_assets_customer') },
        { name: 'idx_media_assets_entity_sort', kind: 'index', present: existingIndexes.has('idx_media_assets_entity_sort') },
      ],
      notes: ['Safe additive migration using IF NOT EXISTS.'],
    },
    {
      idx: 10,
      tag: '0010_pp10b_enquiry_idempotency_and_rate_limits',
      checks: [
        { name: 'enquiries.idempotency_key', kind: 'column', present: colKeySet.has('enquiries.idempotency_key') },
        { name: 'uq_enquiries_idempotency_key', kind: 'index', present: existingIndexes.has('uq_enquiries_idempotency_key') },
        { name: 'rate_limit_buckets', kind: 'table', present: existingTables.has('rate_limit_buckets') },
        { name: 'idx_rate_limit_buckets_expires_at', kind: 'index', present: existingIndexes.has('idx_rate_limit_buckets_expires_at') },
      ],
      notes: ['Safe additive migration using IF NOT EXISTS.'],
    },
    {
      idx: 11,
      tag: '0011_pp10c2_site_visit_active_slot_uniqueness_and_index_alignment',
      checks: [
        { name: 'uq_enquiries_idempotency_key', kind: 'index', present: existingIndexes.has('uq_enquiries_idempotency_key') },
        { name: 'site_visits', kind: 'table', present: existingTables.has('site_visits') },
        { name: 'uq_site_visits_active_enquiry_slot', kind: 'index', present: existingIndexes.has('uq_site_visits_active_enquiry_slot') },
      ],
      notes: [
        'Executes UPDATE site_visits SET status = CANCELLED for duplicate active slots and acquires EXCLUSIVE lock on site_visits in runner.',
      ],
    },
    {
      idx: 12,
      tag: '0012_post_property_phase1_full_parity',
      checks: [
        { name: 'postgis extension', kind: 'extension', present: existingExtensions.has('postgis') },
        { name: 'property_submissions', kind: 'table', present: existingTables.has('property_submissions') },
        { name: 'property_submission_reviews', kind: 'table', present: existingTables.has('property_submission_reviews') },
        { name: 'partner_attestations', kind: 'table', present: existingTables.has('partner_attestations') },
        { name: 'customer_partner_profiles', kind: 'table', present: existingTables.has('customer_partner_profiles') },
        { name: 'customer_partner_audit_history', kind: 'table', present: existingTables.has('customer_partner_audit_history') },
        { name: 'prevent_modification()', kind: 'function', present: existingProcs.has('prevent_modification') },
        { name: 'prevent_truncate()', kind: 'function', present: existingProcs.has('prevent_truncate') },
        { name: 'trg_partner_attestations_immutable', kind: 'trigger', present: existingTriggers.has('trg_partner_attestations_immutable') },
        { name: 'trg_property_submission_reviews_immutable', kind: 'trigger', present: existingTriggers.has('trg_property_submission_reviews_immutable') },
        { name: 'trg_customer_partner_audit_immutable', kind: 'trigger', present: existingTriggers.has('trg_customer_partner_audit_immutable') },
        { name: 'trg_prevent_truncate_attestations', kind: 'trigger', present: existingTriggers.has('trg_prevent_truncate_attestations') },
        { name: 'trg_prevent_truncate_reviews', kind: 'trigger', present: existingTriggers.has('trg_prevent_truncate_reviews') },
        { name: 'trg_prevent_truncate_audit', kind: 'trigger', present: existingTriggers.has('trg_prevent_truncate_audit') },
        { name: 'ON DELETE RESTRICT FKs (5)', kind: 'constraint', present: missingRestrictedFks.length === 0, detail: missingRestrictedFks.join(', ') || 'All 5 RESTRICT FKs verified' },
        { name: 'uq_resale_listings_slug_not_null', kind: 'index', present: existingIndexes.has('uq_resale_listings_slug_not_null') },
        { name: 'uq_rental_listings_slug_not_null', kind: 'index', present: existingIndexes.has('uq_rental_listings_slug_not_null') },
      ],
      notes: [
        'Note: CREATE TABLE IF NOT EXISTS will NOT alter FK delete rules if a pre-existing table used non-RESTRICT FKs.',
      ],
    },
    {
      idx: 13,
      tag: '0013_post_property_perf_indexes',
      checks: [
        {
          name: 'idx_property_submissions_customer_status_updated',
          kind: 'index',
          present: existingIndexes.has('idx_property_submissions_customer_status_updated'),
          detail: `prereq columns present=${
            colKeySet.has('property_submissions.submitter_customer_id') &&
            colKeySet.has('property_submissions.submission_status') &&
            colKeySet.has('property_submissions.updated_at')
          }`,
        },
      ],
      notes: ['Additive performance index; missing index confirmed in Preview test_DB preflight.'],
    },
    {
      idx: 14,
      tag: '0014_structured_typology_architecture',
      checks: [
        {
          name: 'project_configurations.bedroom_count = numeric(4,1)',
          kind: 'column',
          present: Boolean(bedroomCol && bedroomCol.data_type === 'numeric' && Number(bedroomCol.numeric_precision) === 4 && Number(bedroomCol.numeric_scale) === 1),
          detail: bedroomCountType || 'MISSING',
        },
        {
          name: 'project_configurations.typology NOT NULL',
          kind: 'column',
          present: Boolean(typologyCol && typologyCol.is_nullable === 'NO'),
          detail: typologyCol ? `nullable=${typologyCol.is_nullable}` : 'MISSING',
        },
        { name: 'chk_project_configurations_typology', kind: 'constraint', present: existingConfigChecks.has('chk_project_configurations_typology') },
        { name: 'chk_project_configurations_bedroom_count_half_step', kind: 'constraint', present: existingConfigChecks.has('chk_project_configurations_bedroom_count_half_step') },
        { name: 'idx_project_configurations_typology_bhk', kind: 'index', present: existingIndexes.has('idx_project_configurations_typology_bhk') },
      ],
      notes: [
        'STATUS: Unapproved until Preview reconciliation completes. Preserves NULL bedroom_count rows (e.g., Ascon Advika) without converting to STUDIO.',
      ],
    },
  ];

  const reconciliationMatrix: MigrationObjectReconciliation[] = reconciliationSpecs.map((spec) => ({
    idx: spec.idx,
    tag: spec.tag,
    inLedger: appliedSet.has(spec.idx),
    objectStatus: evaluateStatus(spec.checks),
    checks: spec.checks,
    notes: spec.notes,
  }));

  // Phase 3 data readiness audit
  const phase3Readiness = existingTables.has('project_configurations')
    ? await auditPhase3BhkReadiness(client)
    : {
        totalConfigs: 0,
        nullBedroomConfigs: 0,
        invalidBedroomConfigs: 0,
        minBedroomCount: null,
        maxBedroomCount: null,
        nullBedroomSamples: [],
        propertyTypeDistribution: [],
        typologyColumnPresent: false,
        safeFor0014Data: false,
        blockers: ['project_configurations table missing in public schema.'],
      };

  if (phase3Readiness.nullBedroomConfigs > 0) {
    warnings.push(
      `Retained NULL bedroom_count exception count: ${phase3Readiness.nullBedroomConfigs} (${phase3Readiness.nullBedroomSamples
        .map((s) => `${s.projectName}/${s.configName}`)
        .join(', ')}). Preserved cleanly under 0014 CHECK constraint.`
    );
  }
  blockers.push(...phase3Readiness.blockers);

  // Detect ledger/schema divergence explicitly (e.g., ledger stops at 0007 while 0012 objects exist or are partial)
  const matrixByIdx = new Map(reconciliationMatrix.map((m) => [m.idx, m]));
  const unrecordedButPresent = reconciliationMatrix.filter(
    (m) => m.idx >= 8 && m.idx <= 12 && !m.inLedger && (m.objectStatus === 'ALL_PRESENT' || m.objectStatus === 'PARTIAL')
  );
  if (unrecordedButPresent.length > 0) {
    warnings.push(
      `Schema-vs-ledger divergence detected: migrations [${unrecordedButPresent
        .map((m) => `${String(m.idx).padStart(4, '0')}(${m.objectStatus})`)
        .join(', ')}] have live schema objects while missing from drizzle.__drizzle_migrations.`
    );
  }

  // Execution Plan
  const selectionPreview = selectMigrationsForExecution(migrations, ledger, {
    to: params.to,
    only: params.only,
    approve0014: params.approve0014,
    approve0015: params.approve0015,
    approve0016: params.approve0016,
    approve0017: params.approve0017,
    approve0018: params.approve0018,
    approve0019: params.approve0019,
    approve0020: params.approve0020,
    approve0021: params.approve0021,
    approve0022: params.approve0022,
    approve0023: params.approve0023,
    approve0024: params.approve0024,
    approve0025: params.approve0025,
    prodMaintApprove0015: params.prodMaintApprove0015,
    prodMaintApprove0016: params.prodMaintApprove0016,
    prodMaintApprove0017: params.prodMaintApprove0017,
    prodMaintApprove0018: params.prodMaintApprove0018,
    prodMaintApprove0019: params.prodMaintApprove0019,
    prodMaintApprove0020: params.prodMaintApprove0020,
    prodMaintApprove0025: params.prodMaintApprove0025,
    isProductionTarget: target.classification === 'PRODUCTION',
  });
  const selectedSet = new Set(selectionPreview.selected.map((m) => m.idx));
  const firstPendingIdx = ledger.pendingMigrations[0]?.idx ?? Infinity;

  const maintenanceApprovalsMap: Record<number, { approved: boolean; tag: string }> = {
    14: { approved: Boolean(params.approve0014), tag: '0014_structured_typology_architecture' },
    15: { approved: target.classification === 'PRODUCTION' ? Boolean(params.prodMaintApprove0015) : Boolean(params.approve0015), tag: '0015_visitor_location_intelligence' },
    16: { approved: target.classification === 'PRODUCTION' ? Boolean(params.prodMaintApprove0016) : Boolean(params.approve0016), tag: '0016_customer_interests_and_perf_indexes' },
    17: { approved: target.classification === 'PRODUCTION' ? Boolean(params.prodMaintApprove0017) : Boolean(params.approve0017), tag: '0017_location_connectivity_governance' },
    18: { approved: target.classification === 'PRODUCTION' ? Boolean(params.prodMaintApprove0018) : Boolean(params.approve0018), tag: '0018_poi_coordinate_precision_governance' },
    19: { approved: target.classification === 'PRODUCTION' ? Boolean(params.prodMaintApprove0019) : Boolean(params.approve0019), tag: '0019_resale_rental_classification_and_config_linkage' },
    20: { approved: target.classification === 'PRODUCTION' ? Boolean(params.prodMaintApprove0020) : Boolean(params.approve0020), tag: '0020_furnishings_catalogue_and_listing_inventory' },
    21: { approved: Boolean(params.approve0021), tag: '0021_resale_rental_structural_property_specs' },
    22: { approved: Boolean(params.approve0022), tag: '0022_property_portfolio_engine' },
    23: { approved: Boolean(params.approve0023), tag: '0023_portfolio_recommendation_tier' },
    24: { approved: Boolean(params.approve0024), tag: '0024_portfolio_version_lifecycle' },
    25: { approved: target.classification === 'PRODUCTION' ? Boolean(params.prodMaintApprove0025) : Boolean(params.approve0025), tag: '0025_portfolio_perf_indexes' },
  };

  const plan: PlannedMigrationStep[] = ledger.pendingMigrations.map((m) => {
    const analysis = analyzeMigrationSql(m.sql, m.idx);
    const recon = matrixByIdx.get(m.idx);
    const prerequisiteMissing = m.idx > firstPendingIdx && Boolean(params.only);
    let gateStatus: 'ALLOWED' | 'BLOCKED' = 'ALLOWED';
    let gateReason: string | undefined;

    const approvalGate = maintenanceApprovalsMap[m.idx];
    if (approvalGate && !approvalGate.approved) {
      gateStatus = 'BLOCKED';
      gateReason = `Requires explicit approval for ${approvalGate.tag}.`;
    } else if (m.idx === 14 && ledger.pendingMigrations.some((p) => p.idx < 14)) {
      gateStatus = 'BLOCKED';
      gateReason = 'Prerequisite migrations (0008..0013) are not yet reconciled in __drizzle_migrations.';
    } else if (params.only && selectedSet.size === 0 && Number(params.only) === m.idx && selectionPreview.blockedReason) {
      gateStatus = 'BLOCKED';
      gateReason = selectionPreview.blockedReason;
    }

    return {
      idx: m.idx,
      tag: m.tag,
      when: m.when,
      hash: m.hash,
      selectedForExecution: selectedSet.has(m.idx),
      prerequisiteMissing,
      executionMode: analysis.requiresNonTransactional ? 'NON_TRANSACTIONAL' : 'TRANSACTIONAL',
      lockRisk: analysis.lockRisk,
      lockNotes: analysis.lockNotes,
      objectStatus: recon?.objectStatus ?? 'NOT_APPLICABLE',
      gateStatus,
      gateReason,
    };
  });

  // In verify mode, missing schema objects are blockers
  if (mode === 'VERIFY') {
    if (missingTables.length > 0) blockers.push(`Missing tables: ${missingTables.join(', ')}`);
    if (missingRestrictedFks.length > 0) blockers.push(`Missing ON DELETE RESTRICT FKs: ${missingRestrictedFks.join(', ')}`);
    if (missingImmutabilityTriggers.length > 0) blockers.push(`Missing immutability triggers: ${missingImmutabilityTriggers.join(', ')}`);
    if (missingTriggerFunctions.length > 0) blockers.push(`Missing trigger functions: ${missingTriggerFunctions.join(', ')}`);
    if (missingIndexes.length > 0) blockers.push(`Missing required indexes: ${missingIndexes.join(', ')}`);
    if (missingPhase3Checks.length > 0) blockers.push(`Missing Phase 3 CHECK constraints: ${missingPhase3Checks.join(', ')}`);
    if (plotAreaIssues.length > 0) blockers.push(...plotAreaIssues);
    if (ledger.pendingMigrations.length > 0) {
      blockers.push(`Unapplied pending migrations in ledger: ${ledger.pendingMigrations.map((m) => m.tag).join(', ')}`);
    }
  } else {
    // In preflight/plan mode, highlight missing objects for already-recorded migrations or partial 0012 as warnings/blockers
    if (missingRestrictedFks.length > 0 && existingTables.has('property_submissions')) {
      blockers.push(
        `Evidentiary tables exist WITHOUT all ON DELETE RESTRICT FKs (${missingRestrictedFks.join(', ')}); manual FK reconciliation needed because CREATE TABLE IF NOT EXISTS in 0012 will not alter existing FKs.`
      );
    }
    if (missingImmutabilityTriggers.length > 0) {
      warnings.push(`Missing immutability trigger(s) in current DB: ${missingImmutabilityTriggers.join(', ')}`);
    }
    if (missingTriggerFunctions.length > 0) {
      warnings.push(`Missing trigger function(s) in current DB: ${missingTriggerFunctions.join(', ')}`);
    }
  }

  let readiness: ReadinessStatus = 'READY';
  if (blockers.length > 0) {
    readiness = 'BLOCKED';
  } else if (warnings.length > 0 || ledger.pendingMigrations.length > 0) {
    readiness = 'READY_WITH_WARNINGS';
  }

  return {
    generatedAt: new Date().toISOString(),
    mode,
    readiness,
    blockers,
    warnings,
    target,
    journalCount: migrations.length,
    ledger: {
      trackingTableExists,
      recordedCount: ledger.recordedCount,
      appliedTags: ledger.appliedMigrations.map((m) => m.tag),
      pendingTags: ledger.pendingMigrations.map((m) => m.tag),
      checksumMismatches: ledger.checksumMismatches,
      duplicateTimestamps: ledger.duplicateTimestamps,
      outOfOrderTags: ledger.outOfOrderTags,
      unknownTimestamps: ledger.unknownTimestamps,
    },
    schemaAudit: {
      missingTables,
      missingRestrictedFks,
      missingImmutabilityTriggers,
      missingTriggerFunctions,
      missingIndexes,
      missingPhase3Checks,
      bedroomCountType,
      typologyColumnPresent: Boolean(typologyCol),
      typologyNullable: typologyCol?.is_nullable,
      plotAreaIssues,
    },
    reconciliationMatrix,
    phase3Readiness,
    plan,
  };
}
