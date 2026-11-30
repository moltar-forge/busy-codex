import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import vm from 'node:vm';
import ts from 'typescript';
import { resetExpiryAlert, STALE_MS } from '../src/alerts.ts';

const source = await readFile(new URL('../src/main.ts', import.meta.url), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
test('final-hour ticks update only the alert panel, preserve the polling interval and stop on Back', async () => {
  let now = 1_800_000_000_000;
  let snapshot = { remaining: 38, windowMins: 10080, resetsAt: now / 1000 + 86400, updatedAt: now, resetExpiresAt: now / 1000 + 3599 };
  const draws = [];
  const requests = [];
  const timers = new Map();
  let nextTimer = 0;
  let input;
  let unbound = false;
  const sandbox = {
    exports: {},
    require: name => {
      if (name === '@shared/device') return { device: { DisplayDraw: async value => { draws.push(value); } } };
      if (name === '@busy-app/busy-lib') return { stack: (_props, children) => children, render: children => children };
      if (name === './appmeta/manifest.json') return { default: { id: 'app.moltar.codex' } };
      if (name === './alerts') return { resetExpiryAlert, STALE_MS };
      throw new Error('Unexpected import: ' + name);
    },
    console: { error: message => { throw new Error(message); } },
    Date: class extends Date { static now() { return now; } },
    setTimeout: (callback, delay) => { const id = ++nextTimer; timers.set(id, { callback, at: now + delay }); return id; },
    clearTimeout: id => timers.delete(id),
    listen: (_event, callback) => { input = callback; return () => { unbound = true; }; },
    fetch: async url => {
      requests.push(url);
      return { ok: true, json: async () => url.includes('/api/time') ? { timestamp: '2027-01-15T09:35:00-05:00' } : { values: { snapshot: JSON.stringify(snapshot) } } };
    },
  };
  const flush = () => new Promise(setImmediate);
  async function tick(milliseconds) {
    now += milliseconds;
    for (const [id, timer] of [...timers]) if (timer.at <= now) { timers.delete(id); timer.callback(); }
    await flush();
  }
  vm.runInNewContext(compiled, sandbox);
  await flush();
  assert.equal(draws[0].elements.length, 2);
  assert.equal(requests.length, 2);
  await tick(1000);
  assert.deepEqual(Array.from(draws[1].elements, element => element.id), ['reset_panel']);
  assert.equal(requests.length, 2, 'countdown ticks do not poll settings or time every second');
  await tick(14000);
  assert.equal(requests.length, 4, 'poll on the original fifteen-second interval');
  snapshot = { ...snapshot, resetExpiresAt: null };
  await tick(15000);
  const panel = draws.at(-1).elements.find(element => element.id === 'reset_panel');
  assert.ok(panel, 'clearing a consumed reset redraws the normal panel');
  const drawCount = draws.length;
  await tick(1000);
  assert.equal(draws.length, drawCount, 'normal mode stops second-by-second redraws');
  input({ key: 'back', action: 'short' });
  await tick(0);
  assert.equal(unbound, true);
  assert.equal(timers.size, 0, 'Back releases every timer');
});
