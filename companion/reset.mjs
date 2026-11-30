import { readFile, writeFile, rename } from 'node:fs/promises';
import { join } from 'node:path';

export const REQUEST_TTL_MS = 120000;
async function save(path, value) {
  await writeFile(path + '.next', JSON.stringify(value), { mode: 0o600 });
  await rename(path + '.next', path);
}

/** A physical confirmation authorizes one specific expiry, never a replacement credit. */
export async function processResetRequest(request, { directory, result, qualifyingCredits, consume, now = Date.now() }) {
  if (!request || typeof request.id !== 'string' || !/^[a-z0-9-]{8,64}$/i.test(request.id) ||
      !Number.isFinite(request.createdAt) || !Number.isFinite(request.expiresAt)) return null;
  const path = join(directory, 'reset-action.json');
  let previous = null;
  try { previous = JSON.parse(await readFile(path, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (previous?.id === request.id && previous.status !== 'pending') return previous;
  let action = previous?.id === request.id ? previous : { id: request.id, status: 'pending' };
  const finish = async status => { action = { ...action, status }; await save(path, action); return action; };
  if (request.createdAt > now + 5000 || now - request.createdAt > REQUEST_TTL_MS || request.expiresAt * 1000 <= now) return finish('expired');
  if (!action.creditId) {
    const credit = qualifyingCredits(result, now).find(credit => credit.expiresAt === request.expiresAt && typeof credit.id === 'string');
    if (!credit) return finish('no_credit');
    if (credit.expiresAt * 1000 - now > 3600000) return finish('not_ready');
    const bucket = result.rateLimitsByLimitId?.codex ?? result.rateLimits;
    const weekly = [bucket?.primary, bucket?.secondary].find(window => window?.windowDurationMins === 10080);
    action = { ...action, creditId: credit.id, weeklyResetsAt: weekly.resetsAt };
    // Persist before sending: an uncertain response must retry the same credit and key.
    await save(path, action);
  }
  if (now >= action.weeklyResetsAt * 1000) return finish('expired');
  try {
    const response = await consume({ creditId: action.creditId, idempotencyKey: 'busybar-' + request.id });
    const statuses = { reset: 'used', alreadyRedeemed: 'used', nothingToReset: 'not_needed', noCredit: 'no_credit' };
    const completed = await finish(statuses[response?.outcome] || 'failed');
    return { ...completed, refresh: true };
  } catch {
    // Only retry while the original confirmation is fresh. The server key prevents double use.
    return { id: request.id, status: 'pending' };
  }
}

/** Fast mailbox polling is needed only in the final hour of a fresh eligible expiry. */
export function buttonPollDelay(usage, now = Date.now()) {
  if (!usage || now - usage.updatedAt > 600000 || !Number.isFinite(usage.resetExpiresAt)) return 60000;
  const until = usage.resetExpiresAt * 1000 - now;
  if (until <= 0) return 60000;
  if (until <= 3600000) return 5000;
  return Math.min(60000, Math.max(5000, until - 3600000));
}

export function resetButtonReady(usage, now = Date.now()) {
  return !!usage && now - usage.updatedAt <= 600000 && Number.isFinite(usage.resetExpiresAt) &&
    usage.resetExpiresAt * 1000 > now && usage.resetExpiresAt * 1000 - now <= 3600000;
}
