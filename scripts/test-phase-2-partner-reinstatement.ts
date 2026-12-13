/**
 * Great Homes V2 — Phase 2: Partner Administration & Reinstatement Verification Suite
 *
 * Covers all 19 mandatory Phase 2 test scenarios hermetically without writing to
 * Production or the shared Neon Preview database:
 *  - Lifecycle (1-5): REVOKED/SUSPENDED reinstatement, ACTIVE rejection, invalid transitions,
 *    and concurrent/repeated reinstatement serialization with zero duplicate audits.
 *  - Permissions (6-9): ADMIN & SUPER_ADMIN allowed; unauthorised staff roles rejected (403);
 *    partner/customer & unauthenticated requests rejected (401); direct API route enforcement.
 *  - Audit History (10-14): SUSPEND, REVOKE, REINSTATE audit records; prior history preserved;
 *    failed transitions create zero successful audit events.
 *  - Live Listing Protection (15-18): Suspending, revoking, and reinstating leave all existing
 *    PUBLISHED, DRAFT, SUBMITTED, UNDER_REVIEW, and DEACTIVATED listings/submissions untouched.
 *  - Repository Parity (19): Identical behavior across both PostgreSQL transactional path
 *    (FOR UPDATE + conditional CAS update + immutable audit insert) and Test In-Memory path,
 *    plus fail-closed verification against Preview/Production memory mode.
 */

import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import {
  PartnerService,
  partnerService,
  PartnerDomainError,
  resolvePartnerAdminTransition,
  derivePartnerAuditAction,
  type AdminPartnerListItem,
  type PartnerAdminAction,
} from '../src/domain/customer/partnerService.ts';
import { POST as partnerActionPost } from '../app/api/admin/partners/[id]/action/route.ts';
import { GET as partnerDetailGet } from '../app/api/admin/partners/[id]/route.ts';
import { GET as partnerListGet } from '../app/api/admin/partners/route.ts';
import { PropertySubmissionRepository } from '../src/domain/propertySubmission/repository.ts';
import {
  customerPartnerProfiles,
  customerPartnerAuditHistory,
  customers,
} from '../src/db/schema.ts';
import {
  getActiveTestRunnerSecret,
  readSandboxJson,
  writeSandboxJson,
  TEST_AUDIT_FILE,
} from '../src/lib/testIsolationContext.ts';
import { notificationService } from '../src/domain/customer/services/notificationService.ts';
import type { StaffUserRecord } from '../src/domain/auth/authorizationBoundary.ts';
import type { StaffRole } from '../src/domain/auth/roles.ts';

// Ensure strict isolated test environment BEFORE any persistence checks
(process.env as Record<string, string | undefined>).NODE_ENV = 'test';
process.env.PERSISTENCE_PROVIDER = 'memory';
process.env.MEDIA_TEST_ISOLATED = 'true';
process.env.GH_STAFF_TEST_SHARED_SECRET =
  process.env.GH_STAFF_TEST_SHARED_SECRET || 'phase2-partner-test-runner-secret-0123456789';
delete process.env.VERCEL_ENV;
delete process.env.APP_ENV;
delete process.env.GH_DEPLOYMENT_ENV;
delete process.env.K_SERVICE;

const TEST_SECRET = getActiveTestRunnerSecret()!;
assert.ok(TEST_SECRET && TEST_SECRET.length >= 32, 'Test runner secret must be initialized');

let passed = 0;
let failed = 0;

async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`  PASS: ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`  FAIL: ${name}`);
    console.error('   ', err instanceof Error ? err.stack || err.message : err);
  }
}

function makeStaff(role: StaffRole, id = `staff_${role.toLowerCase()}`): StaffUserRecord {
  return {
    id,
    email: `${id}@greathomes.in`,
    name: `Test ${role}`,
    role,
    enabled: true,
    sessionVersion: 0,
  };
}

function makeStaffRequest(
  url: string,
  options: {
    method?: string;
    role?: StaffRole;
    staffId?: string;
    body?: unknown;
    includeStaffHeaders?: boolean;
    customHeaders?: Record<string, string>;
  } = {}
): NextRequest {
  const headers = new Headers(options.customHeaders || {});
  headers.set('x-test-isolated', 'true');
  if (options.includeStaffHeaders !== false && options.role) {
    headers.set('x-staff-test-token', TEST_SECRET);
    headers.set('x-staff-role', options.role);
    headers.set('x-staff-user', options.staffId || `staff_${options.role.toLowerCase()}`);
    headers.set('x-staff-email', `${options.role.toLowerCase()}@greathomes.in`);
  }
  if (options.body !== undefined) {
    headers.set('content-type', 'application/json');
  }
  return new NextRequest(url, {
    method: options.method || (options.body !== undefined ? 'POST' : 'GET'),
    headers,
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
}

function makeSeedProfile(
  overrides: Partial<AdminPartnerListItem> = {}
): AdminPartnerListItem {
  const nowIso = new Date('2026-01-10T10:00:00.000Z').toISOString();
  return {
    id: overrides.id || 'partner_p2_001',
    customerId: overrides.customerId || 'cust_partner_p2_001',
    customerName: overrides.customerName || 'Rohan Sen',
    customerPhone: overrides.customerPhone ?? '+919830011223',
    customerEmail: overrides.customerEmail ?? 'rohan@ballygungeestates.in',
    customerStatus: overrides.customerStatus || 'ACTIVE',
    accountType: overrides.accountType ?? 'LISTING_PARTNER',
    status: overrides.status || 'ACTIVE',
    agencyName: overrides.agencyName ?? 'Ballygunge Estates LLP',
    businessAddress: overrides.businessAddress ?? '42 Gariahat Road, Ballygunge',
    locality: overrides.locality ?? 'Ballygunge',
    city: overrides.city ?? 'Kolkata',
    agencyContactPhone: overrides.agencyContactPhone ?? '+919830011223',
    declarationAccepted: overrides.declarationAccepted ?? true,
    declarationAcceptedAt: overrides.declarationAcceptedAt ?? nowIso,
    approvedByStaffId: overrides.approvedByStaffId ?? 'staff_initial_admin',
    approvedAt: overrides.approvedAt ?? nowIso,
    rejectionReason: overrides.rejectionReason ?? null,
    suspensionReason: overrides.suspensionReason ?? null,
    revocationReason: overrides.revocationReason ?? null,
    submissionCount: overrides.submissionCount ?? 3,
    createdAt: overrides.createdAt || nowIso,
    updatedAt: overrides.updatedAt || nowIso,
  };
}

/**
 * Faithful transactional PostgreSQL Drizzle mock for verifying the exact
 * PostgreSQL execution path of PartnerService (FOR UPDATE row lock,
 * compare-and-swap conditional UPDATE, immutable customer_partner_audit_history INSERT,
 * and zero writes to resale_listings / rental_listings / property_submissions)
 * WITHOUT ever opening a connection to Preview or Production PostgreSQL.
 */
function createMockPostgresDb() {
  interface PgProfileRow {
    id: string;
    customer_id: string;
    status: string;
    agency_name: string | null;
    business_address: string | null;
    locality: string | null;
    city: string | null;
    agency_contact_phone: string | null;
    declaration_accepted: boolean;
    declaration_text: string | null;
    declaration_accepted_at: Date | null;
    approved_by_staff_id: string | null;
    approved_at: Date | null;
    rejection_reason: string | null;
    suspension_reason: string | null;
    revocation_reason: string | null;
    created_at: Date;
    updated_at: Date;
  }

  interface PgCustomerRow {
    id: string;
    name: string;
    phone: string | null;
    email: string | null;
    status: string;
    account_type: string | null;
  }

  interface PgAuditRow {
    id: string;
    customerId: string;
    previousStatus: string | null;
    newStatus: string;
    actingStaffUserId: string | null;
    reason: string | null;
    createdAt: Date;
  }

  const profiles = new Map<string, PgProfileRow>();
  const customerRows = new Map<string, PgCustomerRow>();
  const auditRows: PgAuditRow[] = [];
  const executedSqlLog: string[] = [];
  const mutatedTables: string[] = [];
  let txLockChain: Promise<void> = Promise.resolve();

  function flattenSqlChunks(queryObj: any): { text: string; params: any[] } {
    const parts: string[] = [];
    const params: any[] = [];
    const walk = (node: any) => {
      if (node === null || node === undefined) return;
      if (typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean' || node instanceof Date) {
        params.push(node);
        parts.push('?');
      } else if (Array.isArray(node.value)) {
        parts.push(node.value.join(''));
      } else if (Array.isArray(node.queryChunks)) {
        for (const chunk of node.queryChunks) {
          walk(chunk);
        }
      } else if (node && typeof node === 'object' && 'name' in node && typeof node.name === 'string') {
        parts.push(node.name);
      } else if (node && typeof node === 'object' && 'value' in node) {
        params.push(node.value);
        parts.push('?');
      } else {
        params.push(node);
        parts.push('?');
      }
    };
    walk(queryObj);
    return { text: parts.join(' '), params };
  }

  function extractTableName(table: any): string {
    if (table === customerPartnerProfiles) return 'customer_partner_profiles';
    if (table === customerPartnerAuditHistory) return 'customer_partner_audit_history';
    if (table === customers) return 'customers';
    return String(table?.[Symbol.for('drizzle:Name')] || 'unknown');
  }

  function extractWhereEquals(whereExpr: any): Record<string, any> {
    const out: Record<string, any> = {};
    const visit = (node: any) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node.queryChunks)) {
        const chunks = node.queryChunks;
        for (let i = 0; i < chunks.length - 2; i++) {
          const col = chunks[i];
          const op = chunks[i + 1];
          const paramNode = chunks[i + 2];
          if (
            col?.name &&
            typeof col.name === 'string' &&
            Array.isArray(op?.value) &&
            op.value.join('').includes('=')
          ) {
            out[col.name] =
              paramNode && typeof paramNode === 'object' && 'value' in paramNode
                ? paramNode.value
                : paramNode;
          }
        }
        for (const c of chunks) visit(c);
      }
    };
    visit(whereExpr);
    return out;
  }

  function makeExecutor(state: {
    profiles: Map<string, PgProfileRow>;
    auditRows: PgAuditRow[];
  }) {
    return {
      async execute(queryObj: any) {
        const { text, params } = flattenSqlChunks(queryObj);
        executedSqlLog.push(text.replace(/\s+/g, ' ').trim());

        if (text.includes('information_schema.columns')) {
          return {
            rows: [
              { table_name: 'customers', column_name: 'account_type' },
              { table_name: 'customer_partner_profiles', column_name: 'agency_name' },
            ],
          };
        }

        if (text.includes('FROM customer_partner_profiles') && text.includes('FOR UPDATE')) {
          const targetId = String(params[0] ?? '');
          // Simulate brief async DB round-trip so concurrent callers genuinely contend on lock
          await new Promise((r) => setTimeout(r, 10));
          for (const row of state.profiles.values()) {
            if (row.id === targetId || row.customer_id === targetId) {
              return { rows: [{ ...row }] };
            }
          }
          return { rows: [] };
        }

        if (text.includes('FROM customer_partner_profiles p') && text.includes('INNER JOIN customers c')) {
          const targetId = String(params[0] ?? '');
          for (const row of state.profiles.values()) {
            if (row.id === targetId || row.customer_id === targetId) {
              const c = customerRows.get(row.customer_id);
              return {
                rows: [
                  {
                    ...row,
                    customer_name: c?.name || 'Partner Owner',
                    customer_phone: c?.phone ?? null,
                    customer_email: c?.email ?? null,
                    customer_status: c?.status || 'ACTIVE',
                    account_type: c?.account_type || 'LISTING_PARTNER',
                    submission_count: 2,
                  },
                ],
              };
            }
          }
          return { rows: [] };
        }

        return { rows: [] };
      },

      select() {
        return {
          from(table: any) {
            const tableName = extractTableName(table);
            return {
              where(whereExpr: any) {
                const conds = extractWhereEquals(whereExpr);
                const runSelect = () => {
                  if (tableName === 'customer_partner_audit_history') {
                    return state.auditRows
                      .filter((r) => !conds.customer_id || r.customerId === conds.customer_id)
                      .map((r) => ({ ...r }));
                  }
                  return [];
                };
                return {
                  orderBy() {
                    return Promise.resolve(
                      runSelect().sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
                    );
                  },
                  limit(n: number) {
                    return Promise.resolve(runSelect().slice(0, n));
                  },
                  then(resolve: any, reject: any) {
                    return Promise.resolve(runSelect()).then(resolve, reject);
                  },
                };
              },
            };
          },
        };
      },

      update(table: any) {
        const tableName = extractTableName(table);
        mutatedTables.push(tableName);
        return {
          set(patch: Record<string, any>) {
            return {
              where(whereExpr: any) {
                const conds = extractWhereEquals(whereExpr);
                const applyUpdate = () => {
                  if (tableName === 'customer_partner_profiles') {
                    const row = state.profiles.get(String(conds.id || ''));
                    if (!row) return [];
                    if (conds.status && row.status !== conds.status) {
                      // Conditional CAS mismatch
                      return [];
                    }
                    if ('status' in patch) row.status = patch.status;
                    if ('approvedByStaffId' in patch) row.approved_by_staff_id = patch.approvedByStaffId;
                    if ('approvedAt' in patch) row.approved_at = patch.approvedAt;
                    if ('rejectionReason' in patch) row.rejection_reason = patch.rejectionReason;
                    if ('suspensionReason' in patch) row.suspension_reason = patch.suspensionReason;
                    if ('revocationReason' in patch) row.revocation_reason = patch.revocationReason;
                    if ('updatedAt' in patch) row.updated_at = patch.updatedAt;
                    return [{ id: row.id, status: row.status }];
                  }
                  if (tableName === 'customers') {
                    return [];
                  }
                  return [];
                };
                return {
                  returning() {
                    return Promise.resolve(applyUpdate());
                  },
                  then(resolve: any, reject: any) {
                    return Promise.resolve(applyUpdate()).then(resolve, reject);
                  },
                };
              },
            };
          },
        };
      },

      insert(table: any) {
        const tableName = extractTableName(table);
        mutatedTables.push(tableName);
        return {
          values(vals: any) {
            if (tableName === 'customer_partner_audit_history') {
              state.auditRows.push({
                id: vals.id,
                customerId: vals.customerId,
                previousStatus: vals.previousStatus ?? null,
                newStatus: vals.newStatus,
                actingStaffUserId: vals.actingStaffUserId ?? null,
                reason: vals.reason ?? null,
                createdAt: vals.createdAt instanceof Date ? vals.createdAt : new Date(vals.createdAt),
              });
            }
            return Promise.resolve();
          },
        };
      },
    };
  }

  const db: any = {
    ...makeExecutor({ profiles, auditRows }),
    async transaction<T>(fn: (tx: any) => Promise<T>): Promise<T> {
      // Serialize transaction execution (simulates row-level FOR UPDATE lock + atomic commit/rollback)
      const prev = txLockChain;
      let release!: () => void;
      txLockChain = prev.then(() => new Promise<void>((r) => { release = r; }));
      await prev;
      try {
        // Snapshot for atomic rollback if tx throws
        const snapshotProfiles = new Map<string, PgProfileRow>();
        for (const [k, v] of profiles.entries()) snapshotProfiles.set(k, { ...v });
        const snapshotAudit = auditRows.map((a) => ({ ...a }));

        const tx = makeExecutor({ profiles: snapshotProfiles, auditRows: snapshotAudit });
        const result = await fn(tx);

        // Commit snapshot
        profiles.clear();
        for (const [k, v] of snapshotProfiles.entries()) profiles.set(k, v);
        auditRows.length = 0;
        auditRows.push(...snapshotAudit);
        return result;
      } finally {
        release();
      }
    },
  };

  return {
    db,
    seed(profile: AdminPartnerListItem, history: PgAuditRow[] = []) {
      customerRows.set(profile.customerId, {
        id: profile.customerId,
        name: profile.customerName,
        phone: profile.customerPhone,
        email: profile.customerEmail,
        status: profile.customerStatus,
        account_type: profile.accountType,
      });
      profiles.set(profile.id, {
        id: profile.id,
        customer_id: profile.customerId,
        status: profile.status,
        agency_name: profile.agencyName,
        business_address: profile.businessAddress,
        locality: profile.locality,
        city: profile.city,
        agency_contact_phone: profile.agencyContactPhone,
        declaration_accepted: profile.declarationAccepted,
        declaration_text: 'Agency confirmed single login and owner-consent compliance.',
        declaration_accepted_at: profile.declarationAcceptedAt ? new Date(profile.declarationAcceptedAt) : null,
        approved_by_staff_id: profile.approvedByStaffId,
        approved_at: profile.approvedAt ? new Date(profile.approvedAt) : null,
        rejection_reason: profile.rejectionReason,
        suspension_reason: profile.suspensionReason,
        revocation_reason: profile.revocationReason,
        created_at: new Date(profile.createdAt),
        updated_at: new Date(profile.updatedAt),
      });
      auditRows.push(...history);
    },
    getAuditRows: () => [...auditRows],
    getProfile: (id: string) => profiles.get(id),
    getExecutedSqlLog: () => [...executedSqlLog],
    getMutatedTables: () => [...mutatedTables],
  };
}

async function run() {
  console.log('\n=== Phase 2: Partner Administration & Reinstatement Verification ===\n');

  // Avoid non-blocking notification DB attempts in hermetic tests
  const originalCreateNotification = notificationService.createNotification.bind(notificationService);
  (notificationService as any).createNotification = async () => null;

  // Activate strict test memory mode on singleton partnerService (used by API route handlers)
  partnerService.enableTestMemoryMode();
  partnerService.resetMemoryStoreForTesting();
  writeSandboxJson(TEST_AUDIT_FILE, []);

  try {
    // -------------------------------------------------------------------------
    // LIFECYCLE TESTS (1-5)
    // -------------------------------------------------------------------------
    console.log('1) Lifecycle Transitions & Concurrency Guards');

    await test('Scenario 1: Revoked partner can be reinstated to ACTIVE (REINSTATE & REACTIVATE alias)', async () => {
      partnerService.resetMemoryStoreForTesting();
      partnerService.seedMemoryPartnerForTesting({
        profile: makeSeedProfile({
          id: 'p_revoked_1',
          customerId: 'cust_revoked_1',
          status: 'REVOKED',
          revocationReason: 'Compliance verification lapse',
        }),
        auditHistory: [
          {
            id: 'pah_prev_revoke',
            previousStatus: 'ACTIVE',
            newStatus: 'REVOKED',
            actingStaffUserId: 'staff_admin_0',
            reason: 'Compliance verification lapse',
            createdAt: '2026-02-01T10:00:00.000Z',
          },
        ],
      });

      const res = await partnerService.executeAdminPartnerAction(
        'p_revoked_1',
        makeStaff('ADMIN', 'staff_admin_reinstate'),
        null,
        { action: 'REINSTATE', reason: 'Updated compliance documentation verified by admin' }
      );
      assert.equal(res.profile.status, 'ACTIVE');
      assert.equal(res.profile.revocationReason, null);
      assert.equal(res.profile.approvedByStaffId, 'staff_admin_reinstate');
      assert.ok(res.profile.approvedAt);
      assert.equal(res.auditHistory[0].action, 'REINSTATE');
      assert.equal(res.auditHistory[0].previousStatus, 'REVOKED');
      assert.equal(res.auditHistory[0].newStatus, 'ACTIVE');

      // Also verify backwards-compatible REACTIVATE alias works from REVOKED
      partnerService.seedMemoryPartnerForTesting({
        profile: makeSeedProfile({
          id: 'p_revoked_alias',
          customerId: 'cust_revoked_alias',
          status: 'REVOKED',
          revocationReason: 'Initial revocation',
        }),
      });
      const aliasRes = await partnerService.executeAdminPartnerAction(
        'p_revoked_alias',
        makeStaff('SUPER_ADMIN', 'staff_sa_1'),
        null,
        { action: 'REACTIVATE' }
      );
      assert.equal(aliasRes.profile.status, 'ACTIVE');
      assert.equal(aliasRes.auditHistory[0].action, 'REINSTATE');
      assert.equal(aliasRes.auditHistory[0].previousStatus, 'REVOKED');
    });

    await test('Scenario 2: Suspended partner can be reinstated to ACTIVE', async () => {
      partnerService.resetMemoryStoreForTesting();
      partnerService.seedMemoryPartnerForTesting({
        profile: makeSeedProfile({
          id: 'p_susp_1',
          customerId: 'cust_susp_1',
          status: 'SUSPENDED',
          suspensionReason: 'Temporary audit hold',
        }),
        auditHistory: [
          {
            id: 'pah_prev_susp',
            previousStatus: 'ACTIVE',
            newStatus: 'SUSPENDED',
            actingStaffUserId: 'staff_admin_0',
            reason: 'Temporary audit hold',
            createdAt: '2026-02-05T10:00:00.000Z',
          },
        ],
      });

      const res = await partnerService.executeAdminPartnerAction(
        'p_susp_1',
        makeStaff('ADMIN', 'staff_admin_2'),
        null,
        { action: 'REINSTATE', reason: 'Audit hold resolved' }
      );
      assert.equal(res.profile.status, 'ACTIVE');
      assert.equal(res.profile.suspensionReason, null);
      assert.equal(res.auditHistory[0].action, 'REINSTATE');
      assert.equal(res.auditHistory[0].previousStatus, 'SUSPENDED');
      assert.equal(res.auditHistory[0].newStatus, 'ACTIVE');
    });

    await test('Scenario 3: Active partner cannot be reinstated (409 INVALID_PARTNER_TRANSITION)', async () => {
      partnerService.resetMemoryStoreForTesting();
      partnerService.seedMemoryPartnerForTesting({
        profile: makeSeedProfile({ id: 'p_active_1', customerId: 'cust_active_1', status: 'ACTIVE' }),
      });

      await assert.rejects(
        () =>
          partnerService.executeAdminPartnerAction('p_active_1', makeStaff('ADMIN'), null, {
            action: 'REINSTATE',
          }),
        (err: any) =>
          err instanceof PartnerDomainError &&
          err.statusCode === 409 &&
          err.code === 'INVALID_PARTNER_TRANSITION'
      );
    });

    await test('Scenario 4: Invalid transitions and missing reasons are rejected cleanly', async () => {
      const invalidCases: Array<{ from: AdminPartnerListItem['status']; action: PartnerAdminAction; reason: string; expectedStatus: number; expectedCode: string }> = [
        { from: 'PENDING', action: 'REINSTATE', reason: '', expectedStatus: 409, expectedCode: 'INVALID_PARTNER_TRANSITION' },
        { from: 'REJECTED', action: 'REINSTATE', reason: '', expectedStatus: 409, expectedCode: 'INVALID_PARTNER_TRANSITION' },
        { from: 'PENDING', action: 'SUSPEND', reason: 'Not yet active', expectedStatus: 409, expectedCode: 'INVALID_PARTNER_TRANSITION' },
        { from: 'SUSPENDED', action: 'SUSPEND', reason: 'Already suspended', expectedStatus: 409, expectedCode: 'INVALID_PARTNER_TRANSITION' },
        { from: 'REVOKED', action: 'REVOKE', reason: 'Already revoked', expectedStatus: 409, expectedCode: 'INVALID_PARTNER_TRANSITION' },
        { from: 'ACTIVE', action: 'SUSPEND', reason: 'abc', expectedStatus: 400, expectedCode: 'REASON_REQUIRED' },
        { from: 'ACTIVE', action: 'REVOKE', reason: '', expectedStatus: 400, expectedCode: 'REASON_REQUIRED' },
      ];

      for (const c of invalidCases) {
        assert.throws(
          () =>
            resolvePartnerAdminTransition({
              previousStatus: c.from,
              action: c.action,
              reason: c.reason,
              staffId: 'staff_admin_1',
              now: new Date(),
            }),
          (err: any) =>
            err instanceof PartnerDomainError &&
            err.statusCode === c.expectedStatus &&
            err.code === c.expectedCode,
          `Expected ${c.from} + ${c.action} to fail with ${c.expectedStatus} ${c.expectedCode}`
        );
      }
    });

    await test('Scenario 5: Concurrent/repeated reinstatement requests succeed once with zero duplicate audits', async () => {
      partnerService.resetMemoryStoreForTesting();
      partnerService.seedMemoryPartnerForTesting({
        profile: makeSeedProfile({
          id: 'p_conc_1',
          customerId: 'cust_conc_1',
          status: 'REVOKED',
          revocationReason: 'Prior policy breach',
        }),
        auditHistory: [
          {
            id: 'pah_seed_revoke',
            previousStatus: 'ACTIVE',
            newStatus: 'REVOKED',
            actingStaffUserId: 'staff_admin_0',
            reason: 'Prior policy breach',
            createdAt: '2026-02-01T10:00:00.000Z',
          },
        ],
      });

      const results = await Promise.allSettled([
        partnerService.executeAdminPartnerAction('p_conc_1', makeStaff('ADMIN', 'staff_a1'), null, {
          action: 'REINSTATE',
          reason: 'Reinstatement attempt 1',
        }),
        partnerService.executeAdminPartnerAction('p_conc_1', makeStaff('ADMIN', 'staff_a2'), null, {
          action: 'REINSTATE',
          reason: 'Reinstatement attempt 2',
        }),
        partnerService.executeAdminPartnerAction('p_conc_1', makeStaff('SUPER_ADMIN', 'staff_sa'), null, {
          action: 'REACTIVATE',
          reason: 'Reinstatement attempt 3',
        }),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
      assert.equal(fulfilled.length, 1, 'Exactly one concurrent reinstatement must succeed');
      assert.equal(rejected.length, 2, 'Remaining concurrent reinstatements must be rejected');
      for (const r of rejected) {
        assert.equal(r.reason.statusCode, 409);
        assert.equal(r.reason.code, 'INVALID_PARTNER_TRANSITION');
      }

      const finalDetail = await partnerService.getPartnerDetailForAdmin('p_conc_1');
      assert.equal(finalDetail.profile.status, 'ACTIVE');
      const reinstateEntries = finalDetail.auditHistory.filter((h) => h.action === 'REINSTATE');
      assert.equal(reinstateEntries.length, 1, 'Must have exactly one REINSTATE audit entry');
      assert.equal(finalDetail.auditHistory.length, 2, 'Prior revocation entry + 1 reinstatement entry');
    });

    // -------------------------------------------------------------------------
    // PERMISSIONS & DIRECT API TESTS (6-9)
    // -------------------------------------------------------------------------
    console.log('\n2) Permissions & Server-Side API Enforcement');

    await test('Scenario 6: Authorised ADMIN and SUPER_ADMIN succeed via API route handlers', async () => {
      partnerService.resetMemoryStoreForTesting();
      partnerService.seedMemoryPartnerForTesting({
        profile: makeSeedProfile({ id: 'p_api_auth', customerId: 'cust_api_auth', status: 'ACTIVE' }),
      });

      // ADMIN suspends
      const suspReq = makeStaffRequest('http://localhost:3000/api/admin/partners/p_api_auth/action', {
        role: 'ADMIN',
        staffId: 'staff_admin_api',
        body: { action: 'SUSPEND', reason: 'Temporary verification check' },
      });
      const suspRes = await partnerActionPost(suspReq, { params: Promise.resolve({ id: 'p_api_auth' }) });
      assert.equal(suspRes.status, 200);
      const suspJson = await suspRes.json();
      assert.equal(suspJson.success, true);
      assert.equal(suspJson.profile.status, 'SUSPENDED');

      // ADMIN revokes
      const revReq = makeStaffRequest('http://localhost:3000/api/admin/partners/p_api_auth/action', {
        role: 'ADMIN',
        staffId: 'staff_admin_api',
        body: { action: 'REVOKE', reason: 'Escalated compliance revocation' },
      });
      const revRes = await partnerActionPost(revReq, { params: Promise.resolve({ id: 'p_api_auth' }) });
      assert.equal(revRes.status, 200);
      const revJson = await revRes.json();
      assert.equal(revJson.profile.status, 'REVOKED');

      // SUPER_ADMIN reinstates
      const reinReq = makeStaffRequest('http://localhost:3000/api/admin/partners/p_api_auth/action', {
        role: 'SUPER_ADMIN',
        staffId: 'staff_sa_api',
        body: { action: 'REINSTATE', reason: 'Cleared by leadership review' },
      });
      const reinRes = await partnerActionPost(reinReq, { params: Promise.resolve({ id: 'p_api_auth' }) });
      assert.equal(reinRes.status, 200);
      const reinJson = await reinRes.json();
      assert.equal(reinJson.success, true);
      assert.equal(reinJson.profile.status, 'ACTIVE');
      assert.equal(reinJson.auditHistory[0].action, 'REINSTATE');

      // GET detail and list succeed for ADMIN
      const detailRes = await partnerDetailGet(
        makeStaffRequest('http://localhost:3000/api/admin/partners/p_api_auth', { role: 'ADMIN' }),
        { params: Promise.resolve({ id: 'p_api_auth' }) }
      );
      assert.equal(detailRes.status, 200);

      const listRes = await partnerListGet(
        makeStaffRequest('http://localhost:3000/api/admin/partners?status=ACTIVE', { role: 'ADMIN' })
      );
      assert.equal(listRes.status, 200);
    });

    await test('Scenario 7: Unauthorised staff roles rejected with 403 across actions and read endpoints', async () => {
      partnerService.resetMemoryStoreForTesting();
      partnerService.seedMemoryPartnerForTesting({
        profile: makeSeedProfile({ id: 'p_unauth_staff', customerId: 'cust_unauth_staff', status: 'REVOKED' }),
      });

      const forbiddenRoles: StaffRole[] = [
        'VERIFICATION_EXECUTIVE',
        'CONTENT_MANAGER',
        'PROPERTY_MANAGER',
        'SALES_MANAGER',
        'SALES_EXECUTIVE',
        'TELECALLER',
        'SALES',
        'ANALYST',
      ];

      for (const role of forbiddenRoles) {
        const res = await partnerActionPost(
          makeStaffRequest('http://localhost:3000/api/admin/partners/p_unauth_staff/action', {
            role,
            body: { action: 'REINSTATE', reason: 'Unauthorized attempt' },
          }),
          { params: Promise.resolve({ id: 'p_unauth_staff' }) }
        );
        assert.equal(res.status, 403, `Expected 403 for role ${role} on REINSTATE`);

        const getRes = await partnerDetailGet(
          makeStaffRequest('http://localhost:3000/api/admin/partners/p_unauth_staff', { role }),
          { params: Promise.resolve({ id: 'p_unauth_staff' }) }
        );
        assert.equal(getRes.status, 403, `Expected 403 for role ${role} on GET detail`);
      }

      // Partner must remain REVOKED with zero audit rows added
      const detail = await partnerService.getPartnerDetailForAdmin('p_unauth_staff');
      assert.equal(detail.profile.status, 'REVOKED');
      assert.equal(detail.auditHistory.length, 0);
    });

    await test('Scenario 8: Partner / customer users and unauthenticated callers rejected with 401', async () => {
      partnerService.resetMemoryStoreForTesting();
      partnerService.seedMemoryPartnerForTesting({
        profile: makeSeedProfile({ id: 'p_cust_block', customerId: 'cust_block', status: 'REVOKED' }),
      });

      // Unauthenticated request
      const unauthReq = makeStaffRequest('http://localhost:3000/api/admin/partners/p_cust_block/action', {
        includeStaffHeaders: false,
        body: { action: 'REINSTATE' },
      });
      const unauthRes = await partnerActionPost(unauthReq, { params: Promise.resolve({ id: 'p_cust_block' }) });
      assert.equal(unauthRes.status, 401);

      // Customer/partner cookie & bearer token (non-staff session)
      const custReq = makeStaffRequest('http://localhost:3000/api/admin/partners/p_cust_block/action', {
        includeStaffHeaders: false,
        customHeaders: {
          cookie: 'gh_customer_session=fake-customer-partner-token',
          authorization: 'Bearer customer-partner-jwt-token',
        },
        body: { action: 'REINSTATE' },
      });
      const custRes = await partnerActionPost(custReq, { params: Promise.resolve({ id: 'p_cust_block' }) });
      assert.equal(custRes.status, 401);

      const custGetRes = await partnerDetailGet(
        makeStaffRequest('http://localhost:3000/api/admin/partners/p_cust_block', {
          includeStaffHeaders: false,
          customHeaders: { cookie: 'gh_customer_session=fake-customer-partner-token' },
        }),
        { params: Promise.resolve({ id: 'p_cust_block' }) }
      );
      assert.equal(custGetRes.status, 401);
    });

    await test('Scenario 9: Direct API calls enforce action validation and state-machine rules bypassing UI', async () => {
      partnerService.resetMemoryStoreForTesting();
      partnerService.seedMemoryPartnerForTesting({
        profile: makeSeedProfile({ id: 'p_direct_api', customerId: 'cust_direct_api', status: 'ACTIVE' }),
      });

      // Direct call attempting REINSTATE on ACTIVE partner -> 409
      const activeReinstate = await partnerActionPost(
        makeStaffRequest('http://localhost:3000/api/admin/partners/p_direct_api/action', {
          role: 'ADMIN',
          body: { action: 'REINSTATE' },
        }),
        { params: Promise.resolve({ id: 'p_direct_api' }) }
      );
      assert.equal(activeReinstate.status, 409);

      // Direct call with unsupported action -> 400
      const bogusAction = await partnerActionPost(
        makeStaffRequest('http://localhost:3000/api/admin/partners/p_direct_api/action', {
          role: 'SUPER_ADMIN',
          body: { action: 'DELETE_ALL_LISTINGS' },
        }),
        { params: Promise.resolve({ id: 'p_direct_api' }) }
      );
      assert.equal(bogusAction.status, 400);

      // Direct call with empty reason on SUSPEND -> 400
      const missingReason = await partnerActionPost(
        makeStaffRequest('http://localhost:3000/api/admin/partners/p_direct_api/action', {
          role: 'ADMIN',
          body: { action: 'SUSPEND', reason: 'hi' },
        }),
        { params: Promise.resolve({ id: 'p_direct_api' }) }
      );
      assert.equal(missingReason.status, 400);
    });

    // -------------------------------------------------------------------------
    // AUDIT HISTORY TESTS (10-14)
    // -------------------------------------------------------------------------
    console.log('\n3) Audit History Accuracy & Immutability');

    await test('Scenarios 10-13: SUSPEND, REVOKE, and REINSTATE record full audit fields while preserving all prior history', async () => {
      partnerService.resetMemoryStoreForTesting();
      writeSandboxJson(TEST_AUDIT_FILE, []);
      partnerService.seedMemoryPartnerForTesting({
        profile: makeSeedProfile({ id: 'p_audit_1', customerId: 'cust_audit_1', status: 'ACTIVE' }),
        auditHistory: [
          {
            id: 'pah_initial_approve',
            previousStatus: 'PENDING',
            newStatus: 'ACTIVE',
            actingStaffUserId: 'staff_initial',
            reason: 'Initial partner approval',
            createdAt: '2026-01-10T10:00:00.000Z',
          },
        ],
      });

      const req = makeStaffRequest('http://localhost:3000/api/admin/partners/p_audit_1/action', {
        role: 'ADMIN',
        staffId: 'staff_auditor_1',
      });

      // Step 1: SUSPEND
      await partnerService.executeAdminPartnerAction('p_audit_1', makeStaff('ADMIN', 'staff_suspender'), req, {
        action: 'SUSPEND',
        reason: 'Pending agency document refresh',
      });
      await new Promise((r) => setTimeout(r, 5));

      // Step 2: REVOKE
      await partnerService.executeAdminPartnerAction('p_audit_1', makeStaff('ADMIN', 'staff_revoker'), req, {
        action: 'REVOKE',
        reason: 'Unresolved compliance complaint',
      });
      await new Promise((r) => setTimeout(r, 5));

      // Step 3: REINSTATE
      const detail = await partnerService.executeAdminPartnerAction(
        'p_audit_1',
        makeStaff('SUPER_ADMIN', 'staff_reinstater'),
        req,
        {
          action: 'REINSTATE',
          reason: 'Complaint resolved and agency re-verified',
        }
      );

      assert.equal(detail.auditHistory.length, 4, 'All 4 lifecycle events must be retained');

      // Ordered newest first
      const [reinstateEvt, revokeEvt, suspendEvt, approveEvt] = detail.auditHistory;

      assert.equal(reinstateEvt.partnerId, 'p_audit_1');
      assert.equal(reinstateEvt.customerId, 'cust_audit_1');
      assert.equal(reinstateEvt.action, 'REINSTATE');
      assert.equal(reinstateEvt.previousStatus, 'REVOKED');
      assert.equal(reinstateEvt.newStatus, 'ACTIVE');
      assert.equal(reinstateEvt.actingStaffUserId, 'staff_reinstater');
      assert.equal(reinstateEvt.reason, 'Complaint resolved and agency re-verified');
      assert.ok(Date.parse(reinstateEvt.createdAt) > 0);

      assert.equal(revokeEvt.action, 'REVOKE');
      assert.equal(revokeEvt.previousStatus, 'SUSPENDED');
      assert.equal(revokeEvt.newStatus, 'REVOKED');
      assert.equal(revokeEvt.actingStaffUserId, 'staff_revoker');
      assert.equal(revokeEvt.reason, 'Unresolved compliance complaint');

      assert.equal(suspendEvt.action, 'SUSPEND');
      assert.equal(suspendEvt.previousStatus, 'ACTIVE');
      assert.equal(suspendEvt.newStatus, 'SUSPENDED');
      assert.equal(suspendEvt.actingStaffUserId, 'staff_suspender');
      assert.equal(suspendEvt.reason, 'Pending agency document refresh');

      assert.equal(approveEvt.action, 'APPROVE');
      assert.equal(approveEvt.previousStatus, 'PENDING');
      assert.equal(approveEvt.newStatus, 'ACTIVE');

      // Verify central auditService logs also captured REINSTATE, REVOKE, SUSPEND with listingsModified=false
      const sandboxAudits = readSandboxJson<any[]>(TEST_AUDIT_FILE, []);
      assert.equal(sandboxAudits.length, 3);
      assert.equal(sandboxAudits[0].action, 'REINSTATE');
      assert.equal(sandboxAudits[0].metadata.listingsModified, false);
      assert.equal(sandboxAudits[0].before.status, 'REVOKED');
      assert.equal(sandboxAudits[0].after.status, 'ACTIVE');
      assert.equal(sandboxAudits[1].action, 'REVOKE');
      assert.equal(sandboxAudits[2].action, 'SUSPEND');
    });

    await test('Scenario 14: Failed transitions do NOT create successful audit events', async () => {
      partnerService.resetMemoryStoreForTesting();
      writeSandboxJson(TEST_AUDIT_FILE, []);
      partnerService.seedMemoryPartnerForTesting({
        profile: makeSeedProfile({ id: 'p_fail_audit', customerId: 'cust_fail_audit', status: 'ACTIVE' }),
      });

      const req = makeStaffRequest('http://localhost:3000/api/admin/partners/p_fail_audit/action', {
        role: 'ADMIN',
      });

      // Attempt invalid REINSTATE on ACTIVE
      await assert.rejects(() =>
        partnerService.executeAdminPartnerAction('p_fail_audit', makeStaff('ADMIN'), req, {
          action: 'REINSTATE',
        })
      );
      // Attempt SUSPEND with short reason
      await assert.rejects(() =>
        partnerService.executeAdminPartnerAction('p_fail_audit', makeStaff('ADMIN'), req, {
          action: 'SUSPEND',
          reason: 'no',
        })
      );

      const detail = await partnerService.getPartnerDetailForAdmin('p_fail_audit');
      assert.equal(detail.auditHistory.length, 0, 'No partner audit rows on failed transitions');
      const sandboxAudits = readSandboxJson<any[]>(TEST_AUDIT_FILE, []);
      assert.equal(sandboxAudits.length, 0, 'No successful auditService events on failed transitions');
    });

    // -------------------------------------------------------------------------
    // LIVE LISTING PROTECTION TESTS (15-18)
    // -------------------------------------------------------------------------
    console.log('\n4) Live Listing & Submission Protection');

    await test('Scenarios 15-18: Suspending, revoking, and reinstating leave all partner listings & submissions untouched', async () => {
      partnerService.resetMemoryStoreForTesting();
      const subRepo = PropertySubmissionRepository.createForTesting({
        allowTestMemoryPersistence: true,
      });
      subRepo.clearMemoryForTesting();

      const partnerCustomerId = 'cust_partner_listings_guard';
      const partnerId = 'p_listings_guard';

      partnerService.seedMemoryPartnerForTesting({
        profile: makeSeedProfile({
          id: partnerId,
          customerId: partnerCustomerId,
          status: 'ACTIVE',
          submissionCount: 5,
        }),
      });
      await subRepo.setMemoryCustomerAccountTypeForTesting(partnerCustomerId, {
        accountType: 'LISTING_PARTNER',
        name: 'Rohan Sen',
        phone: '+919830011223',
        email: 'rohan@ballygungeestates.in',
      });
      await subRepo.setMemoryPartnerProfileForTesting(partnerCustomerId, 'ACTIVE');

      // Seed partner submissions across live (PUBLISHED), DRAFT, SUBMITTED, UNDER_REVIEW, and DEACTIVATED states
      const draftSub = await subRepo.createDraft({
        submitterCustomerId: partnerCustomerId,
        listingType: 'RESALE',
        listingSource: 'PARTNER',
        payload: {
          propertyTitle: 'Partner Draft 3BHK in Ballygunge',
          locality: 'Ballygunge',
          city: 'Kolkata',
          askingPrice: 14500000,
        },
      });
      const publishedResaleSub = await subRepo.createDraft({
        submitterCustomerId: partnerCustomerId,
        listingType: 'RESALE',
        listingSource: 'PARTNER',
        payload: {
          propertyTitle: 'Partner Live Resale Flat in Salt Lake',
          locality: 'Salt Lake',
          city: 'Kolkata',
          askingPrice: 12000000,
        },
      });
      const publishedRentalSub = await subRepo.createDraft({
        submitterCustomerId: partnerCustomerId,
        listingType: 'RENTAL',
        listingSource: 'PARTNER',
        payload: {
          propertyTitle: 'Partner Live Rental Flat in Park Street',
          locality: 'Park Street',
          city: 'Kolkata',
          monthlyRent: 45000,
        },
      });
      const underReviewSub = await subRepo.createDraft({
        submitterCustomerId: partnerCustomerId,
        listingType: 'RESALE',
        listingSource: 'PARTNER',
        payload: {
          propertyTitle: 'Partner Under Review Villa in Rajarhat',
          locality: 'Rajarhat',
          city: 'Kolkata',
          askingPrice: 22000000,
        },
      });
      const deactivatedSub = await subRepo.createDraft({
        submitterCustomerId: partnerCustomerId,
        listingType: 'RENTAL',
        listingSource: 'PARTNER',
        payload: {
          propertyTitle: 'Partner Deactivated Rental in New Town',
          locality: 'New Town',
          city: 'Kolkata',
          monthlyRent: 32000,
        },
      });

      subRepo.setSubmissionStatusForTesting(publishedResaleSub.id, 'PUBLISHED');
      subRepo.setSubmissionStatusForTesting(publishedRentalSub.id, 'PUBLISHED');
      subRepo.setSubmissionStatusForTesting(underReviewSub.id, 'UNDER_REVIEW');
      subRepo.setSubmissionStatusForTesting(deactivatedSub.id, 'DEACTIVATED');

      const seededIds = [
        draftSub.id,
        publishedResaleSub.id,
        publishedRentalSub.id,
        underReviewSub.id,
        deactivatedSub.id,
      ];

      const snapshotSubmissionStates = async () => {
        const list = await Promise.all(seededIds.map((id) => subRepo.getById(id)));
        return list
          .filter((s): s is NonNullable<typeof s> => Boolean(s))
          .map((s) => ({
            id: s.id,
            listingType: s.listingType,
            status: s.submissionStatus,
            resaleListingId: s.resaleListingId,
            rentalListingId: s.rentalListingId,
            updatedAt: s.updatedAt.toISOString(),
          }))
          .sort((a, b) => a.id.localeCompare(b.id));
      };

      const beforeSuspend = await snapshotSubmissionStates();
      assert.equal(beforeSuspend.length, 5);
      assert.equal(beforeSuspend.filter((s) => s.status === 'PUBLISHED').length, 2);
      assert.equal(beforeSuspend.filter((s) => s.status === 'DEACTIVATED').length, 1);

      // 15. SUSPEND partner -> existing live resale & rental listings MUST remain PUBLISHED
      const afterSuspendPartner = await partnerService.executeAdminPartnerAction(
        partnerId,
        makeStaff('ADMIN'),
        null,
        { action: 'SUSPEND', reason: 'Temporary governance review' }
      );
      assert.equal(afterSuspendPartner.profile.status, 'SUSPENDED');
      assert.deepEqual(
        await snapshotSubmissionStates(),
        beforeSuspend,
        'Suspending partner MUST NOT modify any partner submissions or live listings'
      );

      // 16. REVOKE partner -> existing live resale & rental listings MUST remain PUBLISHED
      const afterRevokePartner = await partnerService.executeAdminPartnerAction(
        partnerId,
        makeStaff('ADMIN'),
        null,
        { action: 'REVOKE', reason: 'Compliance revocation test' }
      );
      assert.equal(afterRevokePartner.profile.status, 'REVOKED');
      assert.deepEqual(
        await snapshotSubmissionStates(),
        beforeSuspend,
        'Revoking partner MUST NOT modify any partner submissions or live listings'
      );

      // 17. REINSTATE partner from REVOKED -> NO listings reactivated, published, or modified
      const afterReinstatePartner = await partnerService.executeAdminPartnerAction(
        partnerId,
        makeStaff('SUPER_ADMIN'),
        null,
        { action: 'REINSTATE', reason: 'Compliance verified and reinstated' }
      );
      assert.equal(afterReinstatePartner.profile.status, 'ACTIVE');
      assert.deepEqual(
        await snapshotSubmissionStates(),
        beforeSuspend,
        'Reinstating partner MUST NOT reactivate, publish, or modify any existing listings/submissions'
      );

      // 18. Verify individual statuses explicitly: PUBLISHED stayed PUBLISHED, DRAFT stayed DRAFT, DEACTIVATED stayed DEACTIVATED
      assert.equal((await subRepo.getById(publishedResaleSub.id))?.submissionStatus, 'PUBLISHED');
      assert.equal((await subRepo.getById(publishedRentalSub.id))?.submissionStatus, 'PUBLISHED');
      assert.equal((await subRepo.getById(draftSub.id))?.submissionStatus, 'DRAFT');
      assert.equal((await subRepo.getById(underReviewSub.id))?.submissionStatus, 'UNDER_REVIEW');
      assert.equal((await subRepo.getById(deactivatedSub.id))?.submissionStatus, 'DEACTIVATED');
    });

    // -------------------------------------------------------------------------
    // REPOSITORY PARITY & POSTGRESQL TRANSACTION TESTS (19)
    // -------------------------------------------------------------------------
    console.log('\n5) PostgreSQL Transactional Path & Repository Parity');

    await test('Scenario 19a: PostgreSQL transactional path enforces FOR UPDATE, CAS guard, audit preservation, and zero listing mutations', async () => {
      writeSandboxJson(TEST_AUDIT_FILE, []);
      const mockPg = createMockPostgresDb();
      mockPg.seed(
        makeSeedProfile({
          id: 'p_pg_001',
          customerId: 'cust_pg_001',
          status: 'ACTIVE',
        }),
        [
          {
            id: 'pah_pg_init',
            customerId: 'cust_pg_001',
            previousStatus: 'PENDING',
            newStatus: 'ACTIVE',
            actingStaffUserId: 'staff_init',
            reason: 'Initial approval',
            createdAt: new Date('2026-01-10T10:00:00.000Z'),
          },
        ]
      );

      const pgPartnerService = new PartnerService({
        dbResolver: () => mockPg.db,
        allowTestMemoryPersistence: false,
      });

      // 1. SUSPEND in Postgres path
      const susp = await pgPartnerService.executeAdminPartnerAction(
        'p_pg_001',
        makeStaff('ADMIN', 'staff_pg_admin'),
        null,
        { action: 'SUSPEND', reason: 'Postgres suspension audit test' }
      );
      assert.equal(susp.profile.status, 'SUSPENDED');
      assert.equal(susp.auditHistory[0].action, 'SUSPEND');

      // 2. REVOKE in Postgres path
      const rev = await pgPartnerService.executeAdminPartnerAction(
        'p_pg_001',
        makeStaff('ADMIN', 'staff_pg_admin'),
        null,
        { action: 'REVOKE', reason: 'Postgres revocation audit test' }
      );
      assert.equal(rev.profile.status, 'REVOKED');
      assert.equal(rev.auditHistory[0].action, 'REVOKE');

      // 3. Concurrent REINSTATE in Postgres path (FOR UPDATE serialization)
      const concResults = await Promise.allSettled([
        pgPartnerService.executeAdminPartnerAction('p_pg_001', makeStaff('SUPER_ADMIN', 'staff_pg_sa1'), null, {
          action: 'REINSTATE',
          reason: 'Postgres reinstatement 1',
        }),
        pgPartnerService.executeAdminPartnerAction('p_pg_001', makeStaff('ADMIN', 'staff_pg_a2'), null, {
          action: 'REINSTATE',
          reason: 'Postgres reinstatement 2',
        }),
      ]);

      const okCount = concResults.filter((r) => r.status === 'fulfilled').length;
      const errResults = concResults.filter((r) => r.status === 'rejected') as PromiseRejectedResult[];
      assert.equal(okCount, 1, 'Postgres FOR UPDATE transaction must allow only 1 reinstatement');
      assert.equal(errResults.length, 1);
      assert.equal(errResults[0].reason.statusCode, 409);
      assert.equal(errResults[0].reason.code, 'INVALID_PARTNER_TRANSITION');

      // 4. Verify SQL & mutated tables: FOR UPDATE used, ZERO mutations to listings/submissions
      const sqlLog = mockPg.getExecutedSqlLog();
      assert.ok(
        sqlLog.some((q) => q.includes('FOR UPDATE')),
        'PostgreSQL transaction must acquire FOR UPDATE row lock'
      );

      const mutatedTables = new Set(mockPg.getMutatedTables());
      assert.ok(mutatedTables.has('customer_partner_profiles'));
      assert.ok(mutatedTables.has('customer_partner_audit_history'));
      assert.equal(mutatedTables.has('resale_listings'), false, 'Must NEVER touch resale_listings');
      assert.equal(mutatedTables.has('rental_listings'), false, 'Must NEVER touch rental_listings');
      assert.equal(mutatedTables.has('property_submissions'), false, 'Must NEVER touch property_submissions');

      // 5. Verify full audit history preserved in PostgreSQL
      const pgAudits = mockPg.getAuditRows();
      assert.equal(pgAudits.length, 4, 'Initial approval + SUSPEND + REVOKE + 1 REINSTATE');
      assert.equal(pgAudits[1].newStatus, 'SUSPENDED');
      assert.equal(pgAudits[2].newStatus, 'REVOKED');
      assert.equal(pgAudits[3].previousStatus, 'REVOKED');
      assert.equal(pgAudits[3].newStatus, 'ACTIVE');
      assert.equal(derivePartnerAuditAction(pgAudits[3].previousStatus, pgAudits[3].newStatus), 'REINSTATE');

      // 6. Verify failed transition in Postgres rolls back cleanly with ZERO new audit rows
      await assert.rejects(() =>
        pgPartnerService.executeAdminPartnerAction('p_pg_001', makeStaff('ADMIN'), null, {
          action: 'REINSTATE',
        })
      );
      assert.equal(mockPg.getAuditRows().length, 4, 'Failed transition must NOT insert audit row');
    });

    await test('Scenario 19b: Fail-closed guard prohibits test in-memory mode in Preview and Production', async () => {
      const isolated = new PartnerService();

      process.env.VERCEL_ENV = 'preview';
      assert.throws(
        () => isolated.enableTestMemoryMode(),
        (err: any) => err instanceof PartnerDomainError && err.statusCode === 503
      );

      process.env.VERCEL_ENV = 'production';
      assert.throws(
        () => isolated.enableTestMemoryMode(),
        (err: any) => err instanceof PartnerDomainError && err.statusCode === 503
      );

      delete process.env.VERCEL_ENV;
    });
  } finally {
    (notificationService as any).createNotification = originalCreateNotification;
    partnerService.resetMemoryStoreForTesting();
    partnerService.disableTestMemoryMode();
    writeSandboxJson(TEST_AUDIT_FILE, []);
  }

  console.log(`\nPhase 2 Verification Summary: ${passed} passed, ${failed} failed\n`);
  if (failed > 0) {
    process.exit(1);
  }
}

run().catch((err) => {
  console.error('Unexpected test runner error:', err);
  process.exit(1);
});
