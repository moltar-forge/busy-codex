import assert from 'node:assert/strict';
import { test } from 'node:test';
import { resetExpiryAlert, resetExpiryPanel, STALE_MS } from '../src/alerts.ts';

const now = 1_800_000_000_000;
const data = seconds => ({ updatedAt: now, resetExpiresAt: now / 1000 + seconds });
test('upcoming expiry stays visible, warns at 24 hours and counts seconds in the final hour', () => {
  assert.deepEqual(resetExpiryAlert(data(26 * 3600), now), { urgent: false, warning: false, text: '1d2h' });
  assert.deepEqual(resetExpiryAlert(data(86401), now), { urgent: false, warning: false, text: '1d0h' });
  assert.deepEqual(resetExpiryAlert(data(86400), now), { urgent: false, warning: true, text: '24h0m' });
  assert.deepEqual(resetExpiryAlert(data(3601), now), { urgent: false, warning: true, text: '1h1m' });
  assert.deepEqual(resetExpiryAlert(data(3600), now), { urgent: true, warning: true, text: '60:00' });
  assert.deepEqual(resetExpiryAlert(data(3599), now), { urgent: true, warning: true, text: '59:59' });
  assert.deepEqual(resetExpiryAlert(data(1), now + 500), { urgent: true, warning: true, text: '00:01' });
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

test('early expiry rotates every thirty seconds but last-day warnings stay pinned', () => {
  const start = Math.floor(now / 60000) * 60000;
  const upcoming = { updatedAt: start, resetExpiresAt: start / 1000 + 26 * 3600 };
  assert.ok(resetExpiryPanel(upcoming, start));
  assert.ok(resetExpiryPanel(upcoming, start + 29999));
  assert.equal(resetExpiryPanel(upcoming, start + 30000), null);
  assert.equal(resetExpiryPanel(upcoming, start + 59999), null);
  assert.ok(resetExpiryPanel(upcoming, start + 60000));
  for (const seconds of [86400, 3600, 60]) {
    const warning = { updatedAt: start, resetExpiresAt: start / 1000 + seconds };
    assert.ok(resetExpiryPanel(warning, start));
    assert.ok(resetExpiryPanel(warning, start + 30000));
  }
  assert.equal(resetExpiryPanel(null, start), null);
});
