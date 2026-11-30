import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resetExpiryAlert, STALE_MS } from '../src/alerts.ts';

const now = 1_800_000_000_000;
const data = seconds => ({ updatedAt: now, resetExpiresAt: now / 1000 + seconds });
test('expiry warning begins at 24 hours and becomes a second countdown at one hour', () => {
  assert.equal(resetExpiryAlert(data(86401), now), null);
  assert.deepEqual(resetExpiryAlert(data(86400), now), { urgent: false, text: '24h0m' });
  assert.deepEqual(resetExpiryAlert(data(3601), now), { urgent: false, text: '1h1m' });
  assert.deepEqual(resetExpiryAlert(data(3600), now), { urgent: true, text: '60:00' });
  assert.deepEqual(resetExpiryAlert(data(3599), now), { urgent: true, text: '59:59' });
  assert.deepEqual(resetExpiryAlert(data(1), now + 500), { urgent: true, text: '00:01' });
  assert.equal(resetExpiryAlert(data(0), now), null);
  assert.equal(resetExpiryAlert(data(-1), now), null);
});
test('missing, cleared, malformed, or stale expiry details never trigger an actionable alert', () => {
  for (const resetExpiresAt of [undefined, null, NaN, Infinity, '123']) {
    assert.equal(resetExpiryAlert({ updatedAt: now, resetExpiresAt }, now), null);
  }
  assert.equal(resetExpiryAlert(null, now), null);
  assert.equal(resetExpiryAlert({ ...data(3600), updatedAt: now - STALE_MS - 1 }, now), null);
});
