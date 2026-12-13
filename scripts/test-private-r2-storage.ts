/**
 * Great Homes V2 — Private R2 Storage Isolated Unit & Security Test Suite
 *
 * Run with:
 *   npx tsx scripts/test-private-r2-storage.ts
 *
 * Strictly isolated — NEVER contacts live Cloudflare R2 buckets or modifies production/preview storage.
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  LocalPrivateStorageProvider,
  PrivateR2StorageProvider,
  TestSandboxPrivateStorageProvider,
  extractSafePrivateStorageErrorDiagnostics,
  getPrivateStorageProvider,
  normalizePrivateStorageKey,
  redactPrivateStorageSecrets,
  resetPrivateStorageProviderForTesting,
  resolvePrivateR2Config,
  resolvePrivateStorageEnvPrefix,
} from '../src/domain/media/storage/privateStorageProvider';
import { getStorageProvider } from '../src/domain/media/storage/storageProvider';
import {
  resetConfigCacheForTesting,
  validateAndGetConfig,
} from '../src/lib/config';
import { TEST_PRIVATE_STORAGE_DIR } from '../src/lib/testIsolationContext';

let passed = 0;
let failed = 0;

async function runTest(name: string, fn: () => void | Promise<void>): Promise<void> {
  try {
    await fn();
    passed += 1;
    console.log(`[PASS] ${name}`);
  } catch (err) {
    failed += 1;
    console.error(`[FAIL] ${name}`);
    console.error(err);
  }
}

async function withEnv(
  overrides: Record<string, string | undefined>,
  fn: () => void | Promise<void>
): Promise<void> {
  const previous: Record<string, string | undefined> = {};
  for (const key of Object.keys(overrides)) {
    previous[key] = process.env[key];
    if (overrides[key] === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = overrides[key];
    }
  }
  resetPrivateStorageProviderForTesting();
  resetConfigCacheForTesting();
  try {
    await fn();
  } finally {
    for (const key of Object.keys(overrides)) {
      if (previous[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = previous[key];
      }
    }
    resetPrivateStorageProviderForTesting();
    resetConfigCacheForTesting();
  }
}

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

const VALID_ACCOUNT_ID = '0123456789abcdef0123456789abcdef';
const VALID_ENDPOINT = `https://${VALID_ACCOUNT_ID}.r2.cloudflarestorage.com`;

const CLEAN_ENV_BASE: Record<string, string | undefined> = {
  NODE_ENV: 'development',
  VERCEL_ENV: undefined,
  APP_ENV: undefined,
  GH_DEPLOYMENT_ENV: undefined,
  NEXT_PUBLIC_APP_ENV: undefined,
  K_SERVICE: undefined,
  MEDIA_TEST_ISOLATED: undefined,
  R2_PRIVATE_ACCOUNT_ID: undefined,
  R2_PRIVATE_ENDPOINT: undefined,
  R2_PRIVATE_REGION: undefined,
  R2_PRIVATE_BUCKET: undefined,
  R2_PRIVATE_ACCESS_KEY_ID: undefined,
  R2_PRIVATE_SECRET_ACCESS_KEY: undefined,
  S3_BUCKET: 'greathomes-media',
  S3_ENDPOINT: 'https://public-acct-000000000000000000.r2.cloudflarestorage.com',
  S3_ACCESS_KEY_ID: 'public-key-should-never-be-used',
  S3_SECRET_ACCESS_KEY: 'public-secret-should-never-be-used',
  R2_BUCKET: 'greathomes-media',
  R2_ENDPOINT: 'https://public-acct-000000000000000000.r2.cloudflarestorage.com',
  R2_ACCESS_KEY_ID: 'public-r2-key-should-never-be-used',
  R2_SECRET_ACCESS_KEY: 'public-r2-secret-should-never-be-used',
};

async function main(): Promise<void> {
  console.log('=== Great Homes V2 — Private R2 Storage Unit & Security Tests ===\n');

  await runTest('1. Missing private credentials fail closed in production without falling back to public S3_* vars', async () => {
    await withEnv(
      {
        ...CLEAN_ENV_BASE,
        NODE_ENV: 'production',
        VERCEL_ENV: 'production',
      },
      () => {
        assert.throws(
          () => getPrivateStorageProvider(),
          /Missing required server-only environment variables.*R2_PRIVATE_BUCKET.*R2_PRIVATE_ACCESS_KEY_ID.*R2_PRIVATE_SECRET_ACCESS_KEY/
        );
      }
    );
  });

  await runTest('2. Missing private credentials fail closed in Vercel Preview without local fallback', async () => {
    await withEnv(
      {
        ...CLEAN_ENV_BASE,
        NODE_ENV: 'production',
        VERCEL_ENV: 'preview',
      },
      () => {
        assert.throws(
          () => getPrivateStorageProvider(),
          /Private R2 configuration is incomplete/
        );
      }
    );
  });

  await runTest('3. Partial private credentials in dev fail loudly instead of silently using public or local storage', async () => {
    await withEnv(
      {
        ...CLEAN_ENV_BASE,
        R2_PRIVATE_BUCKET: 'greathomes-private',
      },
      () => {
        assert.throws(
          () => getPrivateStorageProvider(),
          /Missing required server-only environment variables/
        );
      }
    );
  });

  await runTest('4. Never falls back to public S3_* or R2_* credentials even when fully populated', async () => {
    await withEnv(
      {
        ...CLEAN_ENV_BASE,
      },
      () => {
        assert.throws(
          () => resolvePrivateR2Config(),
          /R2_PRIVATE_BUCKET/
        );
      }
    );
  });

  await runTest('5. Bucket collision protection blocks greathomes-media, S3_BUCKET, and R2_BUCKET', async () => {
    await withEnv(
      {
        ...CLEAN_ENV_BASE,
        S3_BUCKET: 'custom-public-bucket',
        R2_PRIVATE_ACCOUNT_ID: VALID_ACCOUNT_ID,
        R2_PRIVATE_ENDPOINT: VALID_ENDPOINT,
        R2_PRIVATE_ACCESS_KEY_ID: 'priv-key-id',
        R2_PRIVATE_SECRET_ACCESS_KEY: 'priv-secret-key',
        R2_PRIVATE_BUCKET: 'greathomes-media',
      },
      () => {
        assert.throws(() => resolvePrivateR2Config(), /must not equal the public media bucket/);
      }
    );

    await withEnv(
      {
        ...CLEAN_ENV_BASE,
        S3_BUCKET: 'custom-public-bucket',
        R2_PRIVATE_ACCOUNT_ID: VALID_ACCOUNT_ID,
        R2_PRIVATE_ENDPOINT: VALID_ENDPOINT,
        R2_PRIVATE_ACCESS_KEY_ID: 'priv-key-id',
        R2_PRIVATE_SECRET_ACCESS_KEY: 'priv-secret-key',
        R2_PRIVATE_BUCKET: 'custom-public-bucket',
      },
      () => {
        assert.throws(() => resolvePrivateR2Config(), /must not equal the public media bucket/);
      }
    );
  });

  await runTest('6. Production enforces canonical bucket name greathomes-private', async () => {
    await withEnv(
      {
        ...CLEAN_ENV_BASE,
        NODE_ENV: 'production',
        VERCEL_ENV: 'production',
        R2_PRIVATE_ACCOUNT_ID: VALID_ACCOUNT_ID,
        R2_PRIVATE_ENDPOINT: VALID_ENDPOINT,
        R2_PRIVATE_ACCESS_KEY_ID: 'priv-key-id',
        R2_PRIVATE_SECRET_ACCESS_KEY: 'priv-secret-key',
        R2_PRIVATE_BUCKET: 'some-other-bucket',
      },
      () => {
        assert.throws(
          () => resolvePrivateR2Config(),
          /R2_PRIVATE_BUCKET must be "greathomes-private"/
        );
      }
    );

    await withEnv(
      {
        ...CLEAN_ENV_BASE,
        NODE_ENV: 'production',
        VERCEL_ENV: 'production',
        R2_PRIVATE_ACCOUNT_ID: VALID_ACCOUNT_ID,
        R2_PRIVATE_ENDPOINT: VALID_ENDPOINT,
        R2_PRIVATE_ACCESS_KEY_ID: 'priv-key-id',
        R2_PRIVATE_SECRET_ACCESS_KEY: 'priv-secret-key',
        R2_PRIVATE_BUCKET: 'greathomes-private',
      },
      () => {
        const cfg = resolvePrivateR2Config();
        assert.equal(cfg.bucket, 'greathomes-private');
        assert.equal(cfg.envPrefix, 'prod');
        assert.equal(cfg.region, 'auto');
      }
    );
  });

  await runTest('7. Endpoint and Account ID consistency validation & r2.dev rejection', async () => {
    // Mismatched account ID vs endpoint
    await withEnv(
      {
        ...CLEAN_ENV_BASE,
        R2_PRIVATE_ACCOUNT_ID: VALID_ACCOUNT_ID,
        R2_PRIVATE_ENDPOINT: 'https://ffffffffffffffffffffffffffffffff.r2.cloudflarestorage.com',
        R2_PRIVATE_BUCKET: 'greathomes-private',
        R2_PRIVATE_ACCESS_KEY_ID: 'priv-key-id',
        R2_PRIVATE_SECRET_ACCESS_KEY: 'priv-secret-key',
      },
      () => {
        assert.throws(() => resolvePrivateR2Config(), /does not match R2_PRIVATE_ACCOUNT_ID/);
      }
    );

    // Reject public r2.dev endpoint
    await withEnv(
      {
        ...CLEAN_ENV_BASE,
        R2_PRIVATE_ENDPOINT: 'https://pub-8e680bcad96e4b29adac1756755a344b.r2.dev',
        R2_PRIVATE_BUCKET: 'greathomes-private',
        R2_PRIVATE_ACCESS_KEY_ID: 'priv-key-id',
        R2_PRIVATE_SECRET_ACCESS_KEY: 'priv-secret-key',
      },
      () => {
        assert.throws(() => resolvePrivateR2Config(), /never a public \*\.r2\.dev URL/);
      }
    );

    // Derive endpoint cleanly from R2_PRIVATE_ACCOUNT_ID alone
    await withEnv(
      {
        ...CLEAN_ENV_BASE,
        R2_PRIVATE_ACCOUNT_ID: VALID_ACCOUNT_ID,
        R2_PRIVATE_BUCKET: 'greathomes-private',
        R2_PRIVATE_ACCESS_KEY_ID: 'priv-key-id',
        R2_PRIVATE_SECRET_ACCESS_KEY: 'priv-secret-key',
      },
      () => {
        const cfg = resolvePrivateR2Config();
        assert.equal(cfg.endpoint, VALID_ENDPOINT);
      }
    );
  });

  await runTest('8. Environment prefix selection isolates prod, preview, and dev', async () => {
    assert.equal(
      resolvePrivateStorageEnvPrefix({ NODE_ENV: 'production', VERCEL_ENV: 'production' } as NodeJS.ProcessEnv),
      'prod'
    );
    assert.equal(
      resolvePrivateStorageEnvPrefix({ NODE_ENV: 'production', VERCEL_ENV: 'preview' } as NodeJS.ProcessEnv),
      'preview'
    );
    assert.equal(
      resolvePrivateStorageEnvPrefix({ NODE_ENV: 'development', K_SERVICE: 'ais-dev-xyz' } as NodeJS.ProcessEnv),
      'preview'
    );
    assert.equal(
      resolvePrivateStorageEnvPrefix({ NODE_ENV: 'development' } as NodeJS.ProcessEnv),
      'dev'
    );
  });

  await runTest('9. Storage key validation, path traversal protection, and cross-env prefix rejection', async () => {
    // Valid relative key gets env prefix
    assert.equal(
      normalizePrivateStorageKey('portfolios/pf_123/v1/doc.pdf', 'prod'),
      'prod/portfolios/pf_123/v1/doc.pdf'
    );
    // Valid already-prefixed key matching env is preserved
    assert.equal(
      normalizePrivateStorageKey('preview/portfolios/pf_123/v1/doc.pdf', 'preview'),
      'preview/portfolios/pf_123/v1/doc.pdf'
    );

    const invalidKeys = [
      '',
      '   ',
      '/leading/slash.pdf',
      'portfolios//double-slash.pdf',
      '../secret.pdf',
      'portfolios/../../etc/passwd',
      'portfolios/./doc.pdf',
      'portfolios/foo..bar/doc.pdf',
      'portfolios\\windows\\doc.pdf',
      'portfolios/null\0byte.pdf',
      'portfolios/newline\n.pdf',
      'https://evil.example/doc.pdf',
      'portfolios/space in name.pdf',
      'a'.repeat(600),
      'prod', // prefix only, no object path
    ];

    for (const bad of invalidKeys) {
      assert.throws(
        () => normalizePrivateStorageKey(bad, 'prod'),
        /Security violation/,
        `Expected key "${bad}" to be rejected`
      );
    }

    // Cross-environment mismatch must throw
    assert.throws(
      () => normalizePrivateStorageKey('preview/portfolios/pf_1/v1/doc.pdf', 'prod'),
      /Cross-environment private storage key rejected/
    );
    assert.throws(
      () => normalizePrivateStorageKey('prod/portfolios/pf_1/v1/doc.pdf', 'preview'),
      /Cross-environment private storage key rejected/
    );
  });

  await runTest('10. LocalPrivateStorageProvider writes strictly outside public/ and rejects public/ baseDir', async () => {
    await withEnv({ ...CLEAN_ENV_BASE }, () => {
      const localProvider = new LocalPrivateStorageProvider();
      const baseDir = localProvider.getBaseDirectory();
      const publicDir = path.resolve(process.cwd(), 'public');
      assert.ok(baseDir.endsWith('.local-private-storage'), `Unexpected baseDir: ${baseDir}`);
      assert.equal(baseDir.startsWith(publicDir), false, 'Must NEVER store inside public/');

      // Explicitly reject public/uploads as baseDir
      assert.throws(
        () =>
          new LocalPrivateStorageProvider({
            baseDir: path.join(publicDir, 'uploads'),
          }),
        /must never be inside public\//
      );
    });

    // Reject LocalPrivateStorageProvider in Vercel Preview or Production
    await withEnv({ ...CLEAN_ENV_BASE, NODE_ENV: 'production', VERCEL_ENV: 'preview' }, () => {
      assert.throws(
        () => new LocalPrivateStorageProvider(),
        /strictly prohibited in production and Vercel Preview/
      );
    });
  });

  await runTest('11. TestSandboxPrivateStorageProvider isolates to /tmp and stays independent from public getStorageProvider()', async () => {
    await withEnv(
      {
        ...CLEAN_ENV_BASE,
        MEDIA_TEST_ISOLATED: 'true',
      },
      async () => {
        const priv = getPrivateStorageProvider();
        const pub = getStorageProvider();

        assert.ok(priv instanceof TestSandboxPrivateStorageProvider);
        assert.equal(priv.name, 'test_sandbox');
        assert.notEqual(priv as unknown, pub as unknown);
        assert.equal(
          (priv as TestSandboxPrivateStorageProvider).getBaseDirectory(),
          path.resolve(TEST_PRIVATE_STORAGE_DIR)
        );

        // Full put / exists / read / readStream / delete roundtrip in sandbox
        const sample = Buffer.from('%PDF-1.4 sandbox private test %%EOF', 'utf8');
        const putRes = await priv.put('portfolios/test_pf/v1/sample.pdf', sample, {
          contentType: 'application/pdf',
        });
        assert.equal(putRes.key, 'dev/portfolios/test_pf/v1/sample.pdf');
        assert.equal(putRes.provider, 'test_sandbox');
        assert.equal(putRes.sizeBytes, sample.byteLength);
        assert.equal('url' in (putRes as unknown as Record<string, unknown>), false);

        assert.equal(await priv.exists(putRes.key), true);
        const readBack = await priv.read(putRes.key);
        assert.ok(readBack && readBack.equals(sample));

        const streamRes = await priv.readStream(putRes.key);
        assert.ok(streamRes);
        const streamed = await streamToBuffer(streamRes.stream);
        assert.ok(streamed.equals(sample));

        assert.equal(await priv.delete(putRes.key), true);
        assert.equal(await priv.exists(putRes.key), false);
        assert.equal(await priv.read(putRes.key), null);
        assert.equal(await priv.readStream(putRes.key), null);

        // Traversal rejected on all methods
        await assert.rejects(() => priv.put('../escape.pdf', sample, { contentType: 'application/pdf' }), /Security violation/);
        await assert.rejects(() => priv.read('../escape.pdf'), /Security violation/);
        await assert.rejects(() => priv.readStream('../escape.pdf'), /Security violation/);
        await assert.rejects(() => priv.exists('../escape.pdf'), /Security violation/);
        await assert.rejects(() => priv.delete('../escape.pdf'), /Security violation/);
      }
    );
  });

  await runTest('12. No public URL or signed URL capability exists on any PrivateStorageProvider class', async () => {
    await withEnv(
      {
        ...CLEAN_ENV_BASE,
        R2_PRIVATE_ACCOUNT_ID: VALID_ACCOUNT_ID,
        R2_PRIVATE_ENDPOINT: VALID_ENDPOINT,
        R2_PRIVATE_BUCKET: 'greathomes-private',
        R2_PRIVATE_ACCESS_KEY_ID: 'priv-key-id',
        R2_PRIVATE_SECRET_ACCESS_KEY: 'priv-secret-key',
      },
      () => {
        const r2 = new PrivateR2StorageProvider();
        const local = new LocalPrivateStorageProvider();
        const sandbox = new TestSandboxPrivateStorageProvider();

        for (const p of [r2, local, sandbox]) {
          const obj = p as unknown as Record<string, unknown>;
          assert.equal(typeof obj.getPublicUrl, 'undefined', `${p.name} must not have getPublicUrl`);
          assert.equal(typeof obj.getSignedUrl, 'undefined', `${p.name} must not have getSignedUrl`);
        }
      }
    );
  });

  await runTest('13. NEXT_PUBLIC_* secret leak guard rejects NEXT_PUBLIC_R2_PRIVATE_* and NEXT_PUBLIC_*ACCESS_KEY_ID', async () => {
    const leakedVars = [
      'NEXT_PUBLIC_R2_PRIVATE_BUCKET',
      'NEXT_PUBLIC_R2_PRIVATE_ENDPOINT',
      'NEXT_PUBLIC_R2_PRIVATE_ACCESS_KEY_ID',
      'NEXT_PUBLIC_R2_PRIVATE_SECRET_ACCESS_KEY',
      'NEXT_PUBLIC_S3_ACCESS_KEY_ID',
    ];

    for (const varName of leakedVars) {
      await withEnv(
        {
          ...CLEAN_ENV_BASE,
          PERSISTENCE_PROVIDER: 'memory',
          [varName]: 'leaked-test-value',
        },
        () => {
          assert.throws(
            () => validateAndGetConfig(),
            new RegExp(`SECURITY VIOLATION.*${varName}`)
          );
        }
      );
    }
  });

  await runTest('14. Credential, endpoint, and object key redaction strips sensitive values from logs/diagnostics', async () => {
    const fakeEnv = {
      R2_PRIVATE_ACCOUNT_ID: VALID_ACCOUNT_ID,
      R2_PRIVATE_ENDPOINT: VALID_ENDPOINT,
      R2_PRIVATE_ACCESS_KEY_ID: 'AKIA_FAKE_PRIVATE_KEY_ID',
      R2_PRIVATE_SECRET_ACCESS_KEY: 'SUPER_SECRET_PRIVATE_VALUE_999',
    } as NodeJS.ProcessEnv;

    const rawErrorText = `Failed request to ${VALID_ENDPOINT}/greathomes-private/prod/portfolios/p1/v1/secret.pdf with key=AKIA_FAKE_PRIVATE_KEY_ID secret=SUPER_SECRET_PRIVATE_VALUE_999 X-Amz-Signature=deadbeef1234`;
    const redacted = redactPrivateStorageSecrets(rawErrorText, fakeEnv, [
      'prod/portfolios/p1/v1/secret.pdf',
    ]);

    assert.equal(redacted.includes(VALID_ACCOUNT_ID), false);
    assert.equal(redacted.includes('r2.cloudflarestorage.com'), false);
    assert.equal(redacted.includes('AKIA_FAKE_PRIVATE_KEY_ID'), false);
    assert.equal(redacted.includes('SUPER_SECRET_PRIVATE_VALUE_999'), false);
    assert.equal(redacted.includes('deadbeef1234'), false);
    assert.equal(redacted.includes('prod/portfolios/p1/v1/secret.pdf'), false);

    const diag = extractSafePrivateStorageErrorDiagnostics(
      {
        name: 'AccessDenied',
        Code: 'AccessDenied',
        $metadata: { httpStatusCode: 403 },
      },
      {
        operation: 'put',
        provider: 'r2_private',
        envPrefix: 'prod',
      }
    );
    assert.deepEqual(diag, {
      errorName: 'AccessDenied',
      s3ErrorCode: 'AccessDenied',
      httpStatus: 403,
      operation: 'put',
      provider: 'r2_private',
      envPrefix: 'prod',
    });
  });

  // Clean up private test sandbox directory created during tests
  try {
    if (fs.existsSync(TEST_PRIVATE_STORAGE_DIR)) {
      fs.rmSync(TEST_PRIVATE_STORAGE_DIR, { recursive: true, force: true });
    }
  } catch {
    // ignore
  }

  console.log(`\n=== SUMMARY: ${passed} passed, ${failed} failed ===`);
  if (failed > 0) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error('Unhandled test runner error:', err);
  process.exit(1);
});
