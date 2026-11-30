import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { processResetRequest, buttonPollDelay } from '../companion/reset.mjs';
import { qualifyingCredits } from '../companion/sync.mjs';

const now = 1_800_000_000_000;
function fixture(expiresIn = 600, changes = {}) {
  const credit = { id: 'credit-fixture', status: 'available', resetType: 'codexRateLimits', expiresAt: now / 1000 + expiresIn, ...changes };
  const result = { rateLimits: { primary: { usedPercent: 90, windowDurationMins: 10080, resetsAt: now / 1000 + 86400 } }, rateLimitResetCredits: { availableCount: 1, credits: [credit] } };
  const request = { id: 'confirmed-fixture', createdAt: now, expiresAt: credit.expiresAt };
  return { result, request };
}
async function isolated(callback) {
  const directory = await mkdtemp(join(tmpdir(), 'busy-reset-'));
  try { await callback(directory); } finally { await rm(directory, { recursive: true }); }
}
test('a confirmed request consumes only the selected credit once and uses a stable server key', async () => isolated(async directory => {
  const { result, request } = fixture();
  const calls = [];
  const options = { directory, result, qualifyingCredits, now, consume: async params => { calls.push(params); return { outcome: 'reset' }; } };
  assert.equal((await processResetRequest(request, options)).status, 'used');
  assert.equal((await processResetRequest(request, options)).status, 'used');
  assert.deepEqual(calls, [{ creditId: 'credit-fixture', idempotencyKey: 'busybar-confirmed-fixture' }]);
}));
test('an uncertain response retries the identical credit/key instead of spending another reset', async () => isolated(async directory => {
  const { result, request } = fixture();
  const calls = [];
  const options = { directory, result, qualifyingCredits, now, consume: async params => { calls.push(params); if (calls.length === 1) throw new Error('response lost'); return { outcome: 'alreadyRedeemed' }; } };
  assert.equal((await processResetRequest(request, options)).status, 'pending');
  assert.equal((await processResetRequest(request, { ...options, now: now + 5000 })).status, 'used');
  assert.deepEqual(calls[0], calls[1]);
}));
test('expired confirmations, consumed credits, wrong targets, and credits outside the final hour never call consume', async () => {
  for (const scenario of [
    { ...fixture(), age: 120001, expected: 'expired' },
    { ...fixture(600, { status: 'consumed' }), expected: 'no_credit' },
    { ...fixture(3601), expected: 'not_ready' },
    { ...fixture(86400), expected: 'no_credit' },
    { ...fixture(), wrongTarget: true, expected: 'no_credit' },
  ]) await isolated(async directory => {
    let calls = 0;
    const request = { ...scenario.request, ...(scenario.wrongTarget ? { expiresAt: scenario.request.expiresAt + 1 } : {}) };
    const action = await processResetRequest(request, { directory, result: scenario.result, qualifyingCredits, now: now + (scenario.age || 0), consume: async () => { calls++; } });
    assert.equal(action.status, scenario.expected);
    assert.equal(calls, 0);
  });
});
test('fast polling lasts only through the final hour and never polls faster than five seconds', () => {
  const data = seconds => ({ updatedAt: now, resetExpiresAt: now / 1000 + seconds });
  assert.equal(buttonPollDelay(null, now), 60000);
  assert.equal(buttonPollDelay(data(7200), now), 60000);
  assert.equal(buttonPollDelay(data(3601), now), 5000);
  assert.equal(buttonPollDelay(data(3600), now), 5000);
  assert.equal(buttonPollDelay(data(1), now), 5000);
  assert.equal(buttonPollDelay(data(0), now), 60000);
  assert.equal(buttonPollDelay({ ...data(30), updatedAt: now - 600001 }, now), 60000);
});

test('retry cannot consume after the weekly reset or after confirmation expiry', async () => {
  for (const advance of [120001, 70000]) await isolated(async directory => {
    const { result, request } = fixture(100);
    result.rateLimits.primary.resetsAt = now / 1000 + 60;
    request.expiresAt = now / 1000 + 30;
    result.rateLimitResetCredits.credits[0].expiresAt = request.expiresAt;
    let calls = 0;
    const options = { directory, result, qualifyingCredits, now, consume: async () => { calls++; throw new Error('uncertain'); } };
    assert.equal((await processResetRequest(request, options)).status, 'pending');
    assert.equal((await processResetRequest(request, { ...options, now: now + advance })).status, 'expired');
    assert.equal(calls, 1);
  });
});
