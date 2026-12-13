/**
 * Great Homes V2 — Opt-In Private Cloudflare R2 Connectivity & Security Diagnostic
 *
 * Usage:
 *   Config validation only (no remote R2 requests):
 *     npx tsx scripts/check-private-r2-config.ts
 *
 *   Live opt-in object probe against `greathomes-private` (requires explicit --execute flag):
 *     npx tsx scripts/check-private-r2-config.ts --execute
 *
 * Safety Guarantees:
 * - Never prints credentials, account IDs, endpoints, or raw private URLs.
 * - Uses only bucket-scoped object operations (PutObject, HeadObject, GetObject, DeleteObject).
 * - Never calls ListBuckets or accesses the public `greathomes-media` bucket.
 * - Always cleans up temporary probe objects inside a `finally` block.
 */
import crypto from 'node:crypto';
import dotenv from 'dotenv';
dotenv.config();

import {
  PrivateR2StorageProvider,
  extractSafePrivateStorageErrorDiagnostics,
  redactPrivateStorageSecrets,
  resolvePrivateR2Config,
  resolvePrivateStorageEnvPrefix,
} from '../src/domain/media/storage/privateStorageProvider';

async function streamToBuffer(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks.map((c) => Buffer.from(c)));
}

async function runPrivateR2Diagnostic(): Promise<void> {
  const executeLiveProbe =
    process.argv.includes('--execute') || process.env.RUN_LIVE_PRIVATE_R2_CHECK === 'true';

  console.log('=== CLOUDFLARE R2 PRIVATE STORAGE DIAGNOSTIC (SECRETS REDACTED) ===\n');

  const envPrefix = resolvePrivateStorageEnvPrefix();
  const statusRows = [
    { Check: 'Active Environment Prefix', Status: `${envPrefix}/` },
    {
      Check: 'R2_PRIVATE_ACCOUNT_ID Present',
      Status: process.env.R2_PRIVATE_ACCOUNT_ID?.trim() ? 'YES' : 'NO',
    },
    {
      Check: 'R2_PRIVATE_ENDPOINT Present',
      Status: process.env.R2_PRIVATE_ENDPOINT?.trim() ? 'YES' : 'NO',
    },
    {
      Check: 'R2_PRIVATE_REGION',
      Status: (process.env.R2_PRIVATE_REGION || 'auto').trim(),
    },
    {
      Check: 'R2_PRIVATE_BUCKET Present',
      Status: process.env.R2_PRIVATE_BUCKET?.trim() ? 'YES' : 'NO',
    },
    {
      Check: 'R2_PRIVATE_ACCESS_KEY_ID Present',
      Status: process.env.R2_PRIVATE_ACCESS_KEY_ID?.trim() ? 'YES' : 'NO',
    },
    {
      Check: 'R2_PRIVATE_SECRET_ACCESS_KEY Present',
      Status: process.env.R2_PRIVATE_SECRET_ACCESS_KEY?.trim() ? 'YES' : 'NO',
    },
  ];
  console.table(statusRows);

  // 1. Validate configuration strictly (without printing secret values)
  try {
    const resolved = resolvePrivateR2Config();
    console.log(
      `[PASS] Private R2 configuration valid (bucket configured, region="${resolved.region}", prefix="${resolved.envPrefix}/").`
    );
  } catch (err) {
    const safeMsg = redactPrivateStorageSecrets(
      err instanceof Error ? err.message : String(err)
    );
    console.error(`[FAIL] Configuration validation failed: ${safeMsg}`);
    process.exit(1);
  }

  if (!executeLiveProbe) {
    console.log(
      '\n[INFO] Dry config check complete. Re-run with `--execute` to perform the opt-in live R2 object probe.'
    );
    return;
  }

  console.log('\n--- EXECUTING OPT-IN BUCKET-SCOPED PRIVATE R2 PROBE ---');

  const provider = new PrivateR2StorageProvider();

  // Confirm no public URL capability exists on provider
  if (
    typeof (provider as unknown as Record<string, unknown>).getPublicUrl !== 'undefined' ||
    typeof (provider as unknown as Record<string, unknown>).getSignedUrl !== 'undefined'
  ) {
    throw new Error('Security violation: PrivateR2StorageProvider must not expose public or signed URL methods.');
  }
  console.log('[PASS] 0. Confirmed no getPublicUrl() or getSignedUrl() methods exist.');

  const probeId = `${Date.now()}-${crypto.randomBytes(6).toString('hex')}`;
  const relativeProbeKey = `diagnostics/r2-private-probe-${probeId}.txt`;
  const payload = Buffer.from(
    `Great Homes V2 Private R2 Probe (${envPrefix}) - ${new Date().toISOString()}`,
    'utf8'
  );

  let uploadedKey: string | null = null;
  let testFailed = false;

  try {
    // 1. Upload
    const putResult = await provider.put(relativeProbeKey, payload, {
      contentType: 'text/plain; charset=utf-8',
      cacheControl: 'private, no-cache, no-store, max-age=0',
    });
    uploadedKey = putResult.key;

    if ('url' in (putResult as unknown as Record<string, unknown>)) {
      throw new Error('Security violation: PrivateStoragePutResult unexpectedly contained a url field.');
    }
    if (!putResult.key.startsWith(`${envPrefix}/diagnostics/`)) {
      throw new Error(`Expected environment-scoped key prefix "${envPrefix}/diagnostics/".`);
    }
    console.log(
      `[PASS] 1. Uploaded temporary probe (${putResult.sizeBytes} bytes, prefix="${envPrefix}/diagnostics/", no public URL generated).`
    );

    // 2. Existence check (HeadObject)
    const exists = await provider.exists(uploadedKey);
    if (!exists) {
      throw new Error('HeadObject returned false immediately after upload.');
    }
    console.log('[PASS] 2. Verified object existence (HeadObject).');

    // 3. Buffered read (GetObject)
    const readBuf = await provider.read(uploadedKey);
    if (!readBuf || !readBuf.equals(payload)) {
      throw new Error('Buffered read did not match uploaded payload.');
    }
    console.log('[PASS] 3. Verified buffered read (GetObject) matches uploaded bytes.');

    // 4. Streaming read (GetObject -> ReadableStream)
    const streamResult = await provider.readStream(uploadedKey);
    if (!streamResult) {
      throw new Error('Streaming read returned null for existing probe object.');
    }
    const streamedBuf = await streamToBuffer(streamResult.stream);
    if (!streamedBuf.equals(payload)) {
      throw new Error('Streamed bytes did not match uploaded payload.');
    }
    console.log(
      `[PASS] 4. Verified streaming read (ReadableStream, ${streamedBuf.byteLength} bytes).`
    );
  } catch (err) {
    testFailed = true;
    const diag = extractSafePrivateStorageErrorDiagnostics(err, {
      operation: 'put',
      provider: provider.name,
      envPrefix: provider.envPrefix,
    });
    const safeMsg = redactPrivateStorageSecrets(
      err instanceof Error ? err.message : String(err),
      process.env,
      [uploadedKey]
    );
    console.error('[FAIL] Private R2 probe error:', safeMsg);
    console.error('[INFO] Sanitized diagnostics:', diag);
  } finally {
    // 5. Guaranteed cleanup even when a verification step fails
    if (uploadedKey) {
      try {
        const deleted = await provider.delete(uploadedKey);
        const stillExists = await provider.exists(uploadedKey);
        if (!deleted || stillExists) {
          testFailed = true;
          console.error('[FAIL] 5. Cleanup verification failed: temporary probe object may still exist.');
        } else {
          console.log('[PASS] 5. Deleted temporary probe object and verified cleanup (!exists).');
        }
      } catch (cleanupErr) {
        testFailed = true;
        console.error(
          '[FAIL] 5. Cleanup threw error:',
          redactPrivateStorageSecrets(
            cleanupErr instanceof Error ? cleanupErr.message : String(cleanupErr),
            process.env,
            [uploadedKey]
          )
        );
      }
    }
  }

  if (testFailed) {
    console.error('\n=== PRIVATE R2 DIAGNOSTIC FAILED ===');
    process.exit(1);
  }

  console.log('\n=== PRIVATE R2 OBJECT STORAGE CONNECTION: VERIFIED OPERATIONAL ===');
}

runPrivateR2Diagnostic().catch((err) => {
  console.error(
    'Unhandled diagnostic error:',
    redactPrivateStorageSecrets(err instanceof Error ? err.message : String(err))
  );
  process.exit(1);
});
