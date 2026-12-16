#!/usr/bin/env node
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const frontendDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(frontendDir, '..');

const backendUrl = (process.env.E2E_BACKEND_URL || 'http://127.0.0.1:8089').replace(/\/$/, '');
const backendPort = new URL(backendUrl).port || '8089';
const previewUrl = (process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:4173').replace(/\/$/, '');
const previewPort = new URL(previewUrl).port || '4173';
const skipBuild = process.env.SKIP_E2E_BUILD === 'true';

const runStep = (cmd, args, cwd, extraEnv = {}) =>
  new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      cwd,
      env: { ...process.env, ...extraEnv },
      stdio: 'inherit',
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      if (code === 0) {
        resolve();
      } else {
        reject(new Error(`Command failed (${code}): ${cmd} ${args.join(' ')}`));
      }
    });
  });

const checkHttpOk = async (url) => {
  try {
    const res = await fetch(url);
    return res.ok;
  } catch {
    return false;
  }
};

const waitForHttp = async (url, label, timeoutMs, isAlive) => {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (isAlive && !isAlive()) {
      throw new Error(`${label} exited prematurely before becoming healthy at ${url}`);
    }
    if (await checkHttpOk(url)) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  throw new Error(`Timed out waiting ${Math.round(timeoutMs / 1000)}s for ${label} at ${url}`);
};

const killProcessTree = (child) => {
  if (!child || child.killed || !child.pid) return;
  try {
    process.kill(-child.pid, 'SIGTERM');
  } catch {
    try {
      child.kill('SIGTERM');
    } catch {
      // Ignore already exited processes
    }
  }
};

let backendChild = null;
let previewChild = null;

try {
  if (!skipBuild) {
    console.log('[e2e] 1/4 Verifying TypeScript & building production dist/ bundle...');
    await runStep('npm', ['run', 'typecheck'], frontendDir);
    await runStep('npm', ['run', 'e2e:typecheck'], frontendDir);
    await runStep('npm', ['run', 'build'], frontendDir, { VITE_API_BASE_URL: '/' });
    await runStep('npm', ['run', 'verify:build'], frontendDir, { EXPECT_SAME_ORIGIN_API: 'true' });
  } else {
    console.log('[e2e] SKIP_E2E_BUILD=true: reusing existing frontend/dist/ production build.');
  }

  const externalTarget = Boolean(process.env.PLAYWRIGHT_BASE_URL);
  if (!externalTarget) {
    const backendAlreadyUp = await checkHttpOk(`${backendUrl}/actuator/health`);
    if (backendAlreadyUp) {
      console.log(`[e2e] 2/4 Reusing healthy Spring Boot backend at ${backendUrl}.`);
    } else {
      console.log(`[e2e] 2/4 Starting Spring Boot backend (test profile) at ${backendUrl}...`);
      const targetClasses = path.join(repoRoot, 'target', 'classes');
      if (!fs.existsSync(targetClasses)) {
        console.log('[e2e] Pre-compiling Spring Boot classes...');
        await runStep('./mvnw', ['-o', '-B', 'test-compile'], repoRoot);
      }

      const logDir = path.join(repoRoot, 'target', 'playwright-logs');
      fs.mkdirSync(logDir, { recursive: true });
      const backendLogPath = path.join(logDir, 'spring-boot-e2e.log');
      const backendLogStream = fs.openSync(backendLogPath, 'w');

      const jwtSecret =
        process.env.JWT_SECRET || crypto.randomBytes(48).toString('base64url');
      const encKey =
        process.env.ENCRYPTION_KEY || crypto.randomBytes(24).toString('base64url');

      backendChild = spawn(
        './mvnw',
        [
          '-o',
          '-B',
          'spring-boot:run',
          `-Dspring-boot.run.arguments=--spring.profiles.active=test --server.port=${backendPort} --app.jwt.secret=${jwtSecret} --jwt.secret=${jwtSecret} --app.security.encryption.key=${encKey}`,
        ],
        {
          cwd: repoRoot,
          detached: true,
          stdio: ['ignore', backendLogStream, backendLogStream],
        }
      );

      let backendAlive = true;
      backendChild.on('exit', () => {
        backendAlive = false;
      });

      try {
        await waitForHttp(
          `${backendUrl}/actuator/health`,
          'Spring Boot E2E backend',
          180_000,
          () => backendAlive
        );
      } catch (err) {
        if (fs.existsSync(backendLogPath)) {
          const tail = fs.readFileSync(backendLogPath, 'utf8').split('\n').slice(-50).join('\n');
          console.error(`[e2e] Spring Boot startup log tail (${backendLogPath}):\n${tail}`);
        }
        throw err;
      }
      console.log(`[e2e] Spring Boot healthy at ${backendUrl}/actuator/health`);
    }

    const previewAlreadyUp = await checkHttpOk(previewUrl);
    if (previewAlreadyUp) {
      console.log(`[e2e] 3/4 Reusing production preview server at ${previewUrl}.`);
    } else {
      console.log(`[e2e] 3/4 Serving production frontend/dist/ via Vite preview at ${previewUrl}...`);
      const previewLogDir = path.join(frontendDir, 'test-results');
      fs.mkdirSync(previewLogDir, { recursive: true });
      const previewLogStream = fs.openSync(path.join(previewLogDir, 'vite-preview.log'), 'w');

      previewChild = spawn(
        'npx',
        ['vite', 'preview', '--host', '127.0.0.1', '--port', previewPort, '--strictPort'],
        {
          cwd: frontendDir,
          detached: true,
          env: {
            ...process.env,
            VITE_DEV_PROXY_TARGET: backendUrl,
          },
          stdio: ['ignore', previewLogStream, previewLogStream],
        }
      );

      let previewAlive = true;
      previewChild.on('exit', () => {
        previewAlive = false;
      });

      await waitForHttp(
        `${previewUrl}/actuator/health`,
        'Vite production preview proxy',
        45_000,
        () => previewAlive
      );
      console.log(`[e2e] Production frontend + API proxy ready at ${previewUrl}`);
    }
  } else {
    console.log(`[e2e] 2-3/4 Targeting configured PLAYWRIGHT_BASE_URL=${previewUrl}`);
  }

  console.log('[e2e] 4/4 Executing Playwright Chromium test suite...');
  await runStep('npx', ['playwright', 'test', ...process.argv.slice(2)], frontendDir, {
    PLAYWRIGHT_BASE_URL: previewUrl,
    E2E_BACKEND_URL: backendUrl,
  });
} finally {
  killProcessTree(previewChild);
  killProcessTree(backendChild);
}
