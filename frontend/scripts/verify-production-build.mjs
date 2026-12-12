#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';

const distDir = path.resolve(process.cwd(), 'dist');

const walkFiles = (dir) => {
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...walkFiles(fullPath));
    } else if (entry.isFile()) {
      files.push(fullPath);
    }
  }
  return files;
};

const fail = (message) => {
  console.error(`[verify:build] FAIL: ${message}`);
  process.exit(1);
};

if (!fs.existsSync(distDir)) {
  fail(`Missing build directory: ${distDir}. Run "npm run build" first.`);
}

const indexHtmlPath = path.join(distDir, 'index.html');
if (!fs.existsSync(indexHtmlPath)) {
  fail(`Missing compiled entry point: ${indexHtmlPath}`);
}

const indexHtml = fs.readFileSync(indexHtmlPath, 'utf8');
if (!indexHtml.includes('<div id="root"></div>')) {
  fail('dist/index.html is missing the React mount element <div id="root"></div>.');
}
if (!indexHtml.includes('assets/')) {
  fail('dist/index.html does not reference bundled /assets/ scripts.');
}

const allFiles = walkFiles(distDir);
const jsAssets = allFiles.filter((file) => file.endsWith('.js'));
if (jsAssets.length === 0) {
  fail('No compiled JavaScript bundles found in dist/assets/.');
}

const forbiddenPatterns = [
  { name: 'Private Key PEM block', regex: /-----BEGIN [A-Z ]*PRIVATE KEY-----/ },
  { name: 'AWS Access Key ID', regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { name: 'GitHub Classic PAT', regex: /\bghp_[A-Za-z0-9]{20,}\b/ },
  { name: 'GitHub Fine-Grained PAT', regex: /\bgithub_pat_[A-Za-z0-9_]{20,}\b/ },
  { name: 'Slack Token', regex: /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/ },
  { name: 'Backend JWT_SECRET symbol or literal', regex: /\bJWT_SECRET\b|testOnlySecretKeyForUnitAndIntegrationTests|c2VjdXJlUmFuZG9tSldUU2VjcmV0S2V5/ },
  { name: 'Backend ENCRYPTION_KEY symbol or literal', regex: /\bENCRYPTION_KEY\b|testOnlyMasterEncryptionKeyForUnitAndIntegrationTests|ci-test-master-encryption-key/ },
  { name: 'Backend database credential symbol or CI secret', regex: /\bDB_PASSWORD\b|\bPOSTGRES_PASSWORD\b|\bSPRING_DATASOURCE_PASSWORD\b|CiSecureDeploymentPassword/ },
  { name: 'Default/seeded password literal', regex: /\bAdmin@123\b|\bPassword@123\b/ },
];

const expectSameOrigin =
  process.env.EXPECT_SAME_ORIGIN_API === 'true' ||
  process.env.VITE_API_BASE_URL === '' ||
  process.env.VITE_API_BASE_URL === '/';

if (expectSameOrigin) {
  forbiddenPatterns.push({
    name: 'Hardcoded local dev backend origin in same-origin production bundle',
    regex: /https?:\/\/localhost:8080|https?:\/\/127\.0\.0\.1:8080/,
  });
}

const scannableExtensions = new Set(['.html', '.js', '.css', '.map', '.json']);
const findings = [];
let totalBytes = 0;

for (const filePath of allFiles) {
  const stat = fs.statSync(filePath);
  totalBytes += stat.size;

  const ext = path.extname(filePath).toLowerCase();
  if (!scannableExtensions.has(ext)) {
    continue;
  }

  const content = fs.readFileSync(filePath, 'utf8');
  for (const rule of forbiddenPatterns) {
    if (rule.regex.test(content)) {
      findings.push({
        file: path.relative(process.cwd(), filePath),
        rule: rule.name,
      });
    }
  }
}

if (findings.length > 0) {
  for (const item of findings) {
    console.error(`[verify:build] Embedded secret/config leak in ${item.file}: ${item.rule}`);
  }
  fail(`${findings.length} disallowed pattern(s) detected in compiled production artifacts.`);
}

console.log(
  `[verify:build] PASS: Verified ${allFiles.length} artifact file(s) (${jsAssets.length} JS bundle(s), ${(
    totalBytes / 1024
  ).toFixed(1)} KB total). Same-origin check=${expectSameOrigin ? 'enforced' : 'skipped'}. Zero secrets embedded.`
);
