import assert from 'node:assert/strict';
import { normalize } from './sync.mjs';
const window = (usedPercent, windowDurationMins = 10080) => ({ usedPercent, windowDurationMins, resetsAt: 1794527558 });
assert.deepEqual(normalize({ rateLimits: { primary: window(62) } }, 100), { remaining: 38, windowMins: 10080, resetsAt: 1794527558, updatedAt: 100, resetExpiresAt: null });
assert.equal(normalize({ rateLimits: { primary: window(20), secondary: window(95, 300) } }).remaining, 5);
assert.equal(normalize({ rateLimitsByLimitId: { codex: { primary: window(100) } }, rateLimits: { primary: window(0) } }).remaining, 0);
assert.throws(() => normalize({ rateLimits: { primary: window(NaN) } }));
assert.throws(() => normalize({ rateLimits: {} }));
console.log('Usage normalization checks passed');

const now = 1_800_000_000_000;
const weeklyReset = now / 1000 + 4 * 86400;
const credit = (expiresAt, changes = {}) => ({ status: 'available', resetType: 'codexRateLimits', expiresAt, ...changes });
const payload = credits => ({ rateLimits: { primary: { ...window(40), resetsAt: weeklyReset } }, rateLimitResetCredits: { availableCount: 4, credits } });
const soon = now / 1000 + 3600;
assert.equal(normalize(payload([credit(soon + 100), credit(soon)]), now).resetExpiresAt, soon);
for (const c of [credit(now / 1000), credit(soon, { status: 'consumed' }), credit(soon, { resetType: 'other' }), credit(null), credit(NaN), credit(Infinity), credit(weeklyReset), credit(weeklyReset + 1)]) {
  assert.equal(normalize(payload([c]), now).resetExpiresAt, null);
}
assert.equal(normalize({ ...payload([credit(soon)]), rateLimitResetCredits: { availableCount: 0, credits: [credit(soon)] } }, now).resetExpiresAt, null);
assert.equal(normalize({ ...payload([credit(soon)]), rateLimits: { primary: { ...window(95, 300), resetsAt: soon - 10 }, secondary: { ...window(40), resetsAt: weeklyReset } } }, now).resetExpiresAt, soon, 'use the weekly deadline even when the short quota window is most depleted');
assert.equal(normalize({ ...payload([credit(soon)]), rateLimits: { primary: window(40, 300) } }, now).resetExpiresAt, null, 'no weekly deadline means no qualified expiry alert');
assert.ok(JSON.stringify(normalize(payload([credit(soon)]), now)).length <= 255, 'snapshot fits existing settings schema');
