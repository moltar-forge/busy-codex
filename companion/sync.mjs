import { execFile } from 'node:child_process';
import { readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { realpathSync } from 'node:fs';
import { APP_ID, loadConfig } from './config.mjs';
import { codexCall } from './codex.mjs';
import { processResetRequest, buttonPollDelay, resetButtonReady } from './reset.mjs';

const DIRECTORY = dirname(fileURLToPath(import.meta.url));
const STATE = fileURLToPath(new URL('./last-sync.json', import.meta.url));
export function qualifyingCredits(result, now = Date.now()) {
  const bucket = result.rateLimitsByLimitId?.codex ?? result.rateLimits;
  const weekly = [bucket?.primary, bucket?.secondary].find(window => window?.windowDurationMins === 10080 && Number.isFinite(window.resetsAt));
  const resets = result.rateLimitResetCredits;
  if (!weekly || resets?.availableCount === 0 || !Array.isArray(resets?.credits)) return [];
  return resets.credits.filter(credit => credit?.status === 'available' && credit.resetType === 'codexRateLimits' &&
    Number.isFinite(credit.expiresAt) && credit.expiresAt > now / 1000 && credit.expiresAt < weekly.resetsAt)
    .sort((a, b) => a.expiresAt - b.expiresAt);
}

export function normalize(result, now = Date.now()) {
  const bucket = result.rateLimitsByLimitId?.codex ?? result.rateLimits;
  const windows = [bucket?.primary, bucket?.secondary].filter(window =>
    window && Number.isFinite(window.usedPercent) && window.usedPercent >= 0 && window.usedPercent <= 100 &&
    Number.isFinite(window.windowDurationMins) && window.windowDurationMins > 0 && Number.isFinite(window.resetsAt));
  if (!windows.length) throw new Error('No percentage-based Codex usage limit is available');
  const limiting = windows.reduce((a, b) => a.usedPercent >= b.usedPercent ? a : b);
  const resetExpiresAt = qualifyingCredits(result, now)[0]?.expiresAt ?? null;
  return { remaining: 100 - limiting.usedPercent, windowMins: limiting.windowDurationMins, resetsAt: limiting.resetsAt, updatedAt: now, resetExpiresAt };
}
function curl(base, path, body, allowMissing = false) {
  const args = ['--fail-with-body', '--silent', '--show-error', '--max-time', '8', '--noproxy', '*'];
  if (body !== undefined) args.push('-X', 'PUT', '-H', 'Content-Type: application/json', '--data-binary', body);
  args.push(base + path);
  if (allowMissing) args.push('--write-out', '\n%{http_code}');
  return new Promise((resolve, reject) => execFile('/usr/bin/curl', args, { timeout: 10000 }, (error, stdout) => {
    if (allowMissing && /\n(400|404)$/.test(stdout)) { resolve(null); return; }
    if (error) reject(new Error('BUSY Bar USB connection failed: ' + (error.stderr?.trim() || error.message))); else resolve(stdout);
  }));
}
async function readButtonRequest(config) {
  const raw = await curl(config.barUrl, '/api/storage/read?path=/ext/apps_data/jsrunner/' + APP_ID + '.localstorage.json', undefined, true);
  try { return JSON.parse(JSON.parse(raw?.replace(/\n\d{3}$/, '') || '{}').data?.reset_request || 'null'); }
  catch { return null; }
}
async function syncOnce(config, request) {
  await curl(config.barUrl, '/api/version');
  let result = await codexCall(config.codexPath, 'account/rateLimits/read');
  if (request === undefined) request = await readButtonRequest(config);
  const action = await processResetRequest(request, {
    directory: DIRECTORY, result, qualifyingCredits,
    consume: params => codexCall(config.codexPath, 'account/rateLimitResetCredit/consume', params),
  });
  if (action?.refresh) result = await codexCall(config.codexPath, 'account/rateLimits/read');
  const usage = { ...normalize(result), ...(action ? { actionId: action.id, action: action.status } : {}) };
  let previous;
  try { previous = JSON.parse(await readFile(STATE, 'utf8')); } catch {}
  if (previous && previous.remaining === usage.remaining && previous.windowMins === usage.windowMins &&
      previous.resetsAt === usage.resetsAt && previous.resetExpiresAt === usage.resetExpiresAt && previous.actionId === usage.actionId && previous.action === usage.action && usage.updatedAt - previous.updatedAt < 300000) return usage;
  await curl(config.barUrl, '/api/apps/settings?app_id=' + APP_ID, JSON.stringify({ version: 1, values: { snapshot: JSON.stringify(usage) } }));
  await writeFile(STATE + '.next', JSON.stringify(usage), { mode: 0o600 });
  await rename(STATE + '.next', STATE);
  console.log(new Date().toISOString() + ': synced ' + usage.remaining + '% remaining');
  return usage;
}
async function main() {
  const config = await loadConfig(DIRECTORY);
  if (!process.argv.includes('--watch')) { await syncOnce(config); return; }
  let usage = null;
  let nextUsageAt = 0;
  let nextRetryAt = 0;
  let backoff = 0;
  for (;;) {
    try {
      let request;
      if (resetButtonReady(usage)) request = await readButtonRequest(config);
      const newRequest = request?.id && request.id !== usage?.actionId;
      const retry = request?.id === usage?.actionId && usage?.action === 'pending' && Date.now() >= nextRetryAt;
      if (Date.now() >= nextUsageAt || newRequest || retry) {
        usage = await syncOnce(config, request);
        nextUsageAt = Date.now() + 60000;
        nextRetryAt = Date.now() + 5000;
      }
      backoff = 0;
    } catch (error) {
      console.error(new Date().toISOString() + ': ' + error.message);
      backoff = Math.min(60000, backoff ? backoff * 2 : 5000);
    }
    await new Promise(resolve => setTimeout(resolve, backoff || buttonPollDelay(usage)));
  }
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => { console.error(new Date().toISOString() + ': ' + error.message); process.exitCode = 1; });
}
