import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const tempDir = await mkdtemp(join(tmpdir(), 'sugar-control-test-'));
process.env.ELECTRON_USER_DATA = tempDir;
const apiToken = 'a'.repeat(64);
process.env.SUGAR_CONTROL_API_TOKEN = apiToken;

const { app } = await import('../dist/index.js');
const { initSchema, closeDb } = await import('../dist/db/index.js');

await initSchema();

const server = app.listen(0);
await new Promise((resolve) => server.once('listening', resolve));
const address = server.address();
const baseUrl = `http://127.0.0.1:${address.port}/api`;
const authorizedFetch = (url, options = {}) => fetch(url, {
  ...options,
  headers: {
    ...options.headers,
    Authorization: `Bearer ${apiToken}`,
  },
});

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await closeDb();
  await rm(tempDir, { recursive: true, force: true });
});

test('health endpoint and default measurement types', async () => {
  const health = await fetch(`http://127.0.0.1:${address.port}/health`);
  assert.equal(health.status, 200);
  assert.deepEqual(await health.json(), { ok: true });

  const types = await authorizedFetch(`${baseUrl}/types`);
  assert.equal(types.status, 200);
  const payload = await types.json();
  assert.ok(payload.length >= 10);
  assert.ok(payload.some((item) => item.name === 'Jejum'));
});

test('protects API routes and does not enable cross-origin access', async () => {
  const unauthorized = await fetch(`${baseUrl}/types`, {
    headers: { Origin: 'https://untrusted.example' },
  });
  assert.equal(unauthorized.status, 401);
  assert.equal(unauthorized.headers.get('access-control-allow-origin'), null);

  const invalidToken = await fetch(`${baseUrl}/types`, {
    headers: { Authorization: 'Bearer invalid' },
  });
  assert.equal(invalidToken.status, 401);

});

test('validates and rejects invalid measurements', async () => {
  const response = await authorizedFetch(`${baseUrl}/measurements`, {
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

  const badCalendar = await authorizedFetch(`${baseUrl}/measurements`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      date: '2026-02-31',
      time: '08:30',
      type: 'Jejum',
      glucose: 95,
    }),
  });
  assert.equal(badCalendar.status, 400);

  const badId = await authorizedFetch(`${baseUrl}/measurements/not-a-number`);
  assert.equal(badId.status, 400);

  const badRange = await authorizedFetch(`${baseUrl}/dashboard/summary?from=2026-02-30`);
  assert.equal(badRange.status, 400);
});

test('creates, reads, updates and deletes a measurement', async () => {
  const created = await authorizedFetch(`${baseUrl}/measurements`, {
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

  const read = await authorizedFetch(`${baseUrl}/measurements/${measurement.id}`);
  assert.equal(read.status, 200);
  assert.equal((await read.json()).notes, 'Teste automatizado');

  const updated = await authorizedFetch(`${baseUrl}/measurements/${measurement.id}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      date: '2026-12-14',
      time: '08:45',
      type: 'Jejum',
      glucose: 102,
      notes: 'Atualizado',
    }),
  });
  assert.equal(updated.status, 200);
  assert.equal((await updated.json()).glucose, 102);

  const deleted = await authorizedFetch(`${baseUrl}/measurements/${measurement.id}`, {
    method: 'DELETE',
  });
  assert.equal(deleted.status, 200);
  assert.deepEqual(await deleted.json(), { ok: true });
});

test('rejects invalid database file during import without overwriting active db', async () => {
  const { writeFile } = await import('node:fs/promises');
  const invalidFile = join(tempDir, 'invalid.db');
  await writeFile(invalidFile, 'not a sqlite database', 'utf8');

  const response = await authorizedFetch(`${baseUrl}/database/import`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ source: invalidFile }),
  });
  assert.equal(response.status, 500);

  const types = await authorizedFetch(`${baseUrl}/types`);
  assert.equal(types.status, 200);
});

test('returns dashboard summary and trend data', async () => {
  const summary = await authorizedFetch(`${baseUrl}/dashboard/summary?from=2026-12-01&to=2026-12-31`);
  assert.equal(summary.status, 200);
  const summaryJson = await summary.json();
  assert.equal(typeof summaryJson.total, 'number');
  assert.equal(typeof summaryJson.days_with_measurements, 'number');
  assert.equal(typeof summaryJson.avg_measurements_per_day, 'number');
  assert.equal(typeof summaryJson.avg_daily_glucose, 'number');

  const trends = await authorizedFetch(`${baseUrl}/dashboard/trends?from=2026-12-01&to=2026-12-31&interval=day`);
  assert.equal(trends.status, 200);
  assert.ok(Array.isArray((await trends.json()).data));
});
