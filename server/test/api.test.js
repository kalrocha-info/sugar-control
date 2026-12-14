import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const tempDir = await mkdtemp(join(tmpdir(), 'sugar-control-test-'));
process.env.ELECTRON_USER_DATA = tempDir;

const { app } = await import('../dist/index.js');
const { initSchema, closeDb } = await import('../dist/db/index.js');

await initSchema();

const server = app.listen(0);
await new Promise((resolve) => server.once('listening', resolve));
const address = server.address();
const baseUrl = `http://127.0.0.1:${address.port}/api`;

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await closeDb();
  await rm(tempDir, { recursive: true, force: true });
});

test('health endpoint and default measurement types', async () => {
  const health = await fetch(`http://127.0.0.1:${address.port}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });

  const types = await fetch(`${baseUrl}/types`);
  assert.equal(types.status, 200);
  const payload = await types.json();
  assert.ok(payload.length >= 10);
  assert.ok(payload.some((item) => item.name === 'Jejum'));
});

test('validates and rejects invalid measurements', async () => {
  const response = await fetch(`${baseUrl}/measurements`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      date: '2026-12-14',
      time: '08:30',
      type: 'Jejum',
      glucose: 700,
    }),
  });
  assert.equal(response.status, 400);
});

test('creates, reads and deletes a measurement', async () => {
  const created = await fetch(`${baseUrl}/measurements`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      date: '2026-12-14',
      time: '08:30',
      type: 'Jejum',
      glucose: 95,
      notes: 'Teste automatizado',
    }),
  });
  assert.equal(created.status, 201);
  const measurement = await created.json();

  const read = await fetch(`${baseUrl}/measurements/${measurement.id}`);
  assert.equal(read.status, 200);
  assert.equal((await read.json()).notes, 'Teste automatizado');

  const deleted = await fetch(`${baseUrl}/measurements/${measurement.id}`, {
    method: 'DELETE',
  });
  assert.equal(deleted.status, 200);
  assert.deepEqual(await deleted.json(), { ok: true });
});

test('returns dashboard summary and trend data', async () => {
  const summary = await fetch(`${baseUrl}/dashboard/summary?from=2026-12-01&to=2026-12-31`);
  assert.equal(summary.status, 200);
  assert.equal(typeof (await summary.json()).total, 'number');

  const trends = await fetch(`${baseUrl}/dashboard/trends?from=2026-12-01&to=2026-12-31&interval=day`);
  assert.equal(trends.status, 200);
  assert.ok(Array.isArray((await trends.json()).data));
});
