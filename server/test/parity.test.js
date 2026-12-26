import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const tempDir = await mkdtemp(join(tmpdir(), 'sugar-control-parity-'));
process.env.ELECTRON_USER_DATA = tempDir;
const apiToken = 'b'.repeat(64);
process.env.SUGAR_CONTROL_API_TOKEN = apiToken;

const clinical = await import('../dist/clinical.js');
const { app } = await import('../dist/index.js');
const { initSchema, closeDb } = await import('../dist/db/index.js');

const parity = JSON.parse(
  await readFile(new URL('../../tests/parity-cases.json', import.meta.url), 'utf8')
);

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
const jsonFetch = async (url, options = {}) => {
  const response = await authorizedFetch(url, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...options.headers },
  });
  return { response, body: await response.json() };
};

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await closeDb();
  await rm(tempDir, { recursive: true, force: true });
});

test('parity: bands and classification match the shared cases', () => {
  for (const scaleKey of ['standard', 'base_custom']) {
    const scale = parity.scales[scaleKey];
    assert.deepEqual(clinical.describeBands(scale.bounds), scale.bands);
    for (const expected of scale.classification) {
      const band = clinical.classify(expected.glucose, scale.bounds);
      assert.equal(band.index, expected.index, `${scaleKey} ${expected.glucose}`);
      assert.equal(band.label, expected.label, `${scaleKey} ${expected.glucose}`);
      assert.equal(band.severity, expected.severity, `${scaleKey} ${expected.glucose}`);
    }
  }
  assert.deepEqual([...clinical.STANDARD_BOUNDS], parity.scales.standard.bounds);
  assert.deepEqual([...clinical.BASE_CUSTOM_BOUNDS], parity.scales.base_custom.bounds);
});

test('scales API: seed, CRUD, duplicate, reset, activate and safeguards', async () => {
  const { body: listed } = await jsonFetch(`${baseUrl}/scales`);
  assert.equal(listed.data.length, 2);
  const standard = listed.data.find((scale) => scale.kind === 'standard');
  const custom = listed.data.find((scale) => scale.kind === 'custom');
  assert.deepEqual(standard.bounds, parity.scales.standard.bounds);
  assert.deepEqual(custom.bounds, parity.scales.base_custom.bounds);
  assert.equal(standard.is_active, false);
  assert.equal(custom.is_active, true);

  const created = await jsonFetch(`${baseUrl}/scales`, {
    method: 'POST',
    body: JSON.stringify({ name: 'Pré-consulta', bounds: [40, 50, 60, 75, 120, 180, 250, 320] }),
  });
  assert.equal(created.response.status, 201);

  const duplicateName = await jsonFetch(`${baseUrl}/scales`, {
    method: 'POST',
    body: JSON.stringify({ name: 'pré-consulta' }),
  });
  assert.equal(duplicateName.response.status, 400);

  const reserved = await jsonFetch(`${baseUrl}/scales`, {
    method: 'POST',
    body: JSON.stringify({ name: clinical.STANDARD_SCALE_NAME }),
  });
  assert.equal(reserved.response.status, 400);

  const invalidBounds = await jsonFetch(`${baseUrl}/scales`, {
    method: 'POST',
    body: JSON.stringify({ name: 'Outra', bounds: [40, 40, 60, 70, 110, 140, 200, 300] }),
  });
  assert.equal(invalidBounds.response.status, 400);

  const updated = await jsonFetch(`${baseUrl}/scales/${created.body.id}`, {
    method: 'PUT',
    body: JSON.stringify({ name: 'Pré-consulta 2', bounds: [40, 50, 60, 80, 130, 200, 300, 350] }),
  });
  assert.equal(updated.response.status, 200);
  assert.equal(updated.body.name, 'Pré-consulta 2');

  const duplicated = await jsonFetch(`${baseUrl}/scales/${created.body.id}/duplicate`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  assert.equal(duplicated.response.status, 201);
  assert.equal(duplicated.body.name, 'Cópia de Pré-consulta 2');
  const duplicated2 = await jsonFetch(`${baseUrl}/scales/${created.body.id}/duplicate`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  assert.equal(duplicated2.body.name, 'Cópia de Pré-consulta 2 (2)');

  const reset = await jsonFetch(`${baseUrl}/scales/${duplicated.body.id}/reset`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  assert.deepEqual(reset.body.bounds, parity.scales.base_custom.bounds);

  // Padrão fixa: não edita, não exclui, não repõe; mas duplica e ativa.
  for (const [method, url, payload] of [
    ['PUT', `${baseUrl}/scales/${standard.id}`, { bounds: parity.scales.base_custom.bounds }],
    ['DELETE', `${baseUrl}/scales/${standard.id}`, undefined],
    ['POST', `${baseUrl}/scales/${standard.id}/reset`, {}],
  ]) {
    const result = await jsonFetch(url, {
      method,
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    assert.equal(result.response.status, 400, `${method} standard`);
  }
  const standardCopy = await jsonFetch(`${baseUrl}/scales/${standard.id}/duplicate`, {
    method: 'POST',
    body: JSON.stringify({ name: 'Base padrão editável' }),
  });
  assert.equal(standardCopy.body.kind, 'custom');
  assert.deepEqual(standardCopy.body.bounds, parity.scales.standard.bounds);

  // Ativa não se exclui; depois de ativar outra, já pode.
  const deleteActive = await jsonFetch(`${baseUrl}/scales/${custom.id}`, { method: 'DELETE' });
  assert.equal(deleteActive.response.status, 400);
  const activated = await jsonFetch(`${baseUrl}/scales/${created.body.id}/activate`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  assert.equal(activated.body.is_active, true);
  const deleted = await jsonFetch(`${baseUrl}/scales/${custom.id}`, { method: 'DELETE' });
  assert.equal(deleted.response.status, 200);

  const missing = await jsonFetch(`${baseUrl}/scales/999999`);
  assert.equal(missing.response.status, 404);
});

test('parity: summary, distribution and alerts match the shared dataset', async () => {
  // Repor a base inicial como ativa (foi excluída no teste anterior):
  // criar uma personalizável com os valores base e ativá-la.
  const recreated = await jsonFetch(`${baseUrl}/scales`, {
    method: 'POST',
    body: JSON.stringify({ name: parity.scales.base_custom.name, bounds: parity.scales.base_custom.bounds }),
  });
  assert.equal(recreated.response.status, 201);
  await jsonFetch(`${baseUrl}/scales/${recreated.body.id}/activate`, {
    method: 'POST',
    body: JSON.stringify({}),
  });

  const dataset = parity.summary_dataset;
  for (const [hour, glucose] of dataset.glucose_values.entries()) {
    const created = await jsonFetch(`${baseUrl}/measurements`, {
      method: 'POST',
      body: JSON.stringify({
        date: dataset.date,
        time: `${String(hour).padStart(2, '0')}:00`,
        type: dataset.type,
        glucose,
      }),
    });
    assert.equal(created.response.status, 201);
    assert.ok(created.body.classification.label);
  }

  const summaries = {};
  summaries.base_custom = (await jsonFetch(`${baseUrl}/dashboard/summary`)).body;
  const distribution = (await jsonFetch(`${baseUrl}/dashboard/distribution`)).body;
  assert.deepEqual(
    distribution.data.map((band) => band.count),
    dataset.expected.base_custom.distribution_counts
  );
  assert.equal(distribution.active_scale.kind, 'custom');

  const { body: listed } = await jsonFetch(`${baseUrl}/scales`);
  const standard = listed.data.find((scale) => scale.kind === 'standard');
  await jsonFetch(`${baseUrl}/scales/${standard.id}/activate`, {
    method: 'POST',
    body: JSON.stringify({}),
  });
  summaries.standard = (await jsonFetch(`${baseUrl}/dashboard/summary`)).body;

  for (const scaleKey of ['base_custom', 'standard']) {
    const expected = dataset.expected[scaleKey];
    const summary = summaries[scaleKey];
    assert.equal(summary.in_target_count, expected.in_target_count, scaleKey);
    assert.equal(summary.pct_in_target, expected.pct_in_target, scaleKey);
    assert.deepEqual(
      summary.distribution.map((band) => band.count),
      expected.distribution_counts,
      scaleKey
    );
    assert.deepEqual(summary.alerts, expected.alerts, scaleKey);
  }
  assert.deepEqual(
    summaries.base_custom.distribution.map((band) => band.label),
    summaries.standard.distribution.map((band) => band.label)
  );
  assert.notDeepEqual(
    summaries.base_custom.distribution.map((band) => band.range),
    summaries.standard.distribution.map((band) => band.range)
  );
});
