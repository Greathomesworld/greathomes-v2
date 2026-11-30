import fs from 'node:fs';
import path from 'node:path';
import dotenv from 'dotenv';
import {
  analyzeMigrationSql,
  loadAndValidateJournal,
  redactSecretsInText,
  resolveAndClassifyMigrationTarget,
  type PreflightReport,
} from './lib/migration-safety';
import { parseMigrationCliArgs, runMigrations } from './run-migrations';

export function formatPreflightReportText(report: PreflightReport): string {
  const lines: string[] = [];
  lines.push('================================================================================');
  lines.push(`GREAT HOMES V2 — MIGRATION ${report.mode} REPORT (${report.readiness})`);
  lines.push('================================================================================');
  lines.push(`Generated At    : ${report.generatedAt}`);
  lines.push(`Classification  : ${report.target.classification}`);
  lines.push(`Target Flag     : ${report.target.requestedTarget} (env=${report.target.envSource || 'none'})`);
  lines.push(`Compute Host    : ${report.target.hostname || 'N/A'} (base=${report.target.baseComputeId || 'N/A'})`);
  lines.push(`Database Name   : ${report.target.logicalDatabaseName || 'N/A'} | User: ${report.target.dbUser || 'N/A'}`);
  lines.push(`Redacted URL    : ${report.target.redactedUrl}`);
  lines.push('');

  lines.push('--- LEDGER RECONCILIATION ---');
  lines.push(`Journal Entries : ${report.journalCount}`);
  lines.push(`Ledger Exists   : ${report.ledger.trackingTableExists ? 'YES' : 'NO'}`);
  lines.push(`Recorded Count  : ${report.ledger.recordedCount}`);
  lines.push(`Applied Tags    : ${report.ledger.appliedTags.join(', ') || 'NONE'}`);
  lines.push(`Pending Tags    : ${report.ledger.pendingTags.join(', ') || 'NONE'}`);
  lines.push('');

  lines.push('--- 0008..0014 OBJECT RECONCILIATION MATRIX ---');
  for (const item of report.reconciliationMatrix) {
    lines.push(
      `  [${String(item.idx).padStart(4, '0')}] ${item.tag} | ledger=${item.inLedger ? 'YES' : 'NO'} | objects=${item.objectStatus}`
    );
    for (const chk of item.checks) {
      lines.push(
        `      - ${chk.present ? 'PRESENT' : 'MISSING'} [${chk.kind}] ${chk.name}${chk.detail ? ` (${chk.detail})` : ''}`
      );
    }
  }
  lines.push('');

  lines.push('--- PHASE 3 (0014) DATA & EXCEPTION AUDIT ---');
  lines.push(`Total Configs         : ${report.phase3Readiness.totalConfigs}`);
  lines.push(`Invalid BHK Count     : ${report.phase3Readiness.invalidBedroomConfigs}`);
  lines.push(`NULL BHK Count        : ${report.phase3Readiness.nullBedroomConfigs}`);
  lines.push(
    `BHK Range             : min=${report.phase3Readiness.minBedroomCount ?? 'N/A'}, max=${report.phase3Readiness.maxBedroomCount ?? 'N/A'}`
  );
  lines.push(`Typology Column Live  : ${report.phase3Readiness.typologyColumnPresent ? 'YES' : 'NO'}`);
  for (const sample of report.phase3Readiness.nullBedroomSamples) {
    lines.push(
      `  * Preserved NULL Exception: ${sample.projectName} / ${sample.configName} (${sample.configId}) -> projected typology=${sample.projectedTypology}, action=${sample.preservedAction}`
    );
  }
  lines.push('');

  if (report.plan.length > 0) {
    lines.push('--- MIGRATION EXECUTION PLAN (PENDING) ---');
    for (const step of report.plan) {
      lines.push(
        `  [${String(step.idx).padStart(4, '0')}] ${step.tag} | mode=${step.executionMode} | lockRisk=${step.lockRisk} | objects=${step.objectStatus} | gate=${step.gateStatus}${step.gateReason ? ` (${step.gateReason})` : ''}`
      );
      for (const note of step.lockNotes) {
        lines.push(`      note: ${note}`);
      }
    }
    lines.push('');
  }

  if (report.warnings.length > 0) {
    lines.push('--- WARNINGS ---');
    for (const w of report.warnings) lines.push(`  [WARN] ${w}`);
    lines.push('');
  }

  if (report.blockers.length > 0) {
    lines.push('--- BLOCKERS ---');
    for (const b of report.blockers) lines.push(`  [BLOCKER] ${b}`);
    lines.push('');
  }

  lines.push(`FINAL READINESS: ${report.readiness}`);
  lines.push('================================================================================');
  return lines.join('\n');
}

async function main() {
  const argv = process.argv.slice(2);
  const offlineJournalOnly = argv.includes('--offline-journal');
  const parsed = parseMigrationCliArgs(argv);

  const mode = parsed.verifyOnly
    ? 'VERIFY'
    : parsed.planOnly
      ? 'PLAN'
      : 'PREFLIGHT';

  const drizzleDir = path.resolve(process.cwd(), 'drizzle');
  const migrations = loadAndValidateJournal(drizzleDir);

  if (offlineJournalOnly) {
    console.log(`[db:migration:${mode.toLowerCase()}] Offline journal & static SQL audit (${migrations.length} migrations):`);
    for (const m of migrations) {
      const analysis = analyzeMigrationSql(m.sql, m.idx);
      console.log(
        `  [${String(m.idx).padStart(4, '0')}] ${m.tag} | when=${m.when} | sha256=${m.hash} | mode=${analysis.requiresNonTransactional ? 'NON_TRANSACTIONAL' : 'TRANSACTIONAL'} | lockRisk=${analysis.lockRisk}`
      );
    }
    process.exit(0);
  }

  const staticCheck = resolveAndClassifyMigrationTarget({
    target: parsed.target,
    urlEnvName: parsed.urlEnvName,
    mode,
    env: process.env,
    allowProductionRead: parsed.allowProductionRead,
  });

  if (!staticCheck.resolvedUrl || !staticCheck.classification.allowedForMode) {
    console.error('================================================================================');
    console.error(`GREAT HOMES V2 — MIGRATION ${mode} REPORT (UNVERIFIED)`);
    console.error('================================================================================');
    console.error(
      `[UNVERIFIED] ${staticCheck.classification.blockReason || 'Database target could not be verified safely.'}`
    );
    console.error(
      `Local Journal Check : PASS (${migrations.length} contiguous migrations 0000..${String(migrations.length - 1).padStart(4, '0')})`
    );
    console.error('Database Access     : NOT ATTEMPTED (zero writes, zero SQL executed).');
    process.exit(2);
  }

  const result = await runMigrations({
    ...parsed,
    preflightOnly: mode === 'PREFLIGHT',
    planOnly: mode === 'PLAN',
    verifyOnly: mode === 'VERIFY',
  });

  if (result.report) {
    if (parsed.json) {
      console.log(JSON.stringify(result.report, null, 2));
    } else {
      console.log(formatPreflightReportText(result.report));
    }
    if (result.report.readiness === 'BLOCKED') {
      process.exit(1);
    }
  }
}

const isCliEntry = process.argv[1] && path.resolve(process.argv[1]).endsWith('migration-preflight.ts');
if (isCliEntry) {
  for (const envFile of ['.env.local', '.env']) {
    const envPath = path.resolve(process.cwd(), envFile);
    if (fs.existsSync(envPath)) {
      dotenv.config({ path: envPath, override: false });
    }
  }
  main().catch((err) => {
    console.error(
      '[db:migration:preflight] ERROR:',
      redactSecretsInText(err instanceof Error ? err.message : String(err))
    );
    process.exit(1);
  });
}
