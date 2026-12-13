#!/usr/bin/env node
import { spawn, execSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';

const isAiStudioContainer = Boolean(process.env.K_SERVICE) && !process.env.VERCEL;

function cleanupCaches() {
  const targets = [
    '/root/.bun/install/cache',
    '/root/.npm',
    path.resolve(process.cwd(), '.next/cache'),
    path.resolve(process.cwd(), '.next-dev/cache'),
  ];
  for (const target of targets) {
    try {
      fs.rmSync(target, { recursive: true, force: true });
    } catch {
      // ignore
    }
  }
}

function stopBackgroundDevServer() {
  if (!isAiStudioContainer) return false;
  try {
    const out = execSync('ps aux', { encoding: 'utf8' });
    const hasNextDev =
      out.includes('next-server') || out.includes('next dev');
    if (!hasNextDev) return false;

    console.log('[build] Pausing background dev server to free container RAM for production build...');
    try {
      execSync('pkill -TERM -f "next-server" || true', { stdio: 'ignore' });
      execSync('pkill -TERM -f "next dev" || true', { stdio: 'ignore' });
    } catch {
      // ignore
    }
    execSync('sleep 1');
    try {
      execSync('pkill -9 -f "next-server" || true', { stdio: 'ignore' });
      execSync('pkill -9 -f "next dev" || true', { stdio: 'ignore' });
    } catch {
      // ignore
    }
    return true;
  } catch {
    return false;
  }
}

function waitForPort3000(timeoutMs = 15000) {
  const start = Date.now();
  return new Promise((resolve) => {
    const check = () => {
      const req = http.get('http://127.0.0.1:3000/api/health', (res) => {
        res.resume();
        resolve(true);
      });
      req.on('error', () => {
        if (Date.now() - start >= timeoutMs) {
          resolve(false);
        } else {
          setTimeout(check, 500);
        }
      });
      req.setTimeout(1500, () => {
        req.destroy();
      });
    };
    check();
  });
}

async function restartBackgroundDevServer() {
  if (!isAiStudioContainer) return;
  console.log('[build] Restarting background dev server on port 3000...');
  const logFd = fs.openSync('/tmp/next-dev.log', 'a');
  const child = spawn(
    process.execPath,
    [
      '--max-old-space-size=1664',
      path.resolve(process.cwd(), 'node_modules/next/dist/bin/next'),
      'dev',
      '-H',
      '0.0.0.0',
      '-p',
      '3000',
    ],
    {
      cwd: process.cwd(),
      env: {
        ...process.env,
        NODE_ENV: 'development',
        NEXT_TELEMETRY_DISABLED: '1',
      },
      detached: true,
      stdio: ['ignore', logFd, logFd],
    }
  );
  child.unref();
  try {
    fs.closeSync(logFd);
  } catch {
    // ignore
  }
  await waitForPort3000(12000);
}

async function main() {
  cleanupCaches();
  const pausedDev = stopBackgroundDevServer();

  const buildCode = await new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [
        '--max-old-space-size=1536',
        path.resolve(process.cwd(), 'node_modules/next/dist/bin/next'),
        'build',
      ],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          NODE_ENV: 'production',
          NEXT_TELEMETRY_DISABLED: '1',
        },
        stdio: 'inherit',
      }
    );
    child.on('exit', (code) => resolve(code ?? 1));
    child.on('error', () => resolve(1));
  });

  cleanupCaches();

  if (pausedDev) {
    await restartBackgroundDevServer();
  }

  process.exit(buildCode);
}

main();
