const assert = require('node:assert/strict');
const test = require('node:test');
const {
  escapeHtml,
  reportPeriod,
  classifyBand,
  measurementComment,
  buildReportHtml,
} = require('../electron/report-html.cjs');

test('escapes markup and script-breaking characters in report values', () => {
  assert.equal(
    escapeHtml('<script>alert("x")</script> & \''),
    '&lt;script&gt;alert(&quot;x&quot;)&lt;/script&gt; &amp; &#39;'
  );
});

test('weekly report starts on Monday, like the Flet version', () => {
  // 17 dez 2026 é quinta-feira; a semana começa segunda, 14 dez.
  const thursday = reportPeriod('week', new Date(2026, 11, 17));
  assert.equal(thursday.fromText, '2026-12-14');
  assert.equal(thursday.toText, '2026-12-17');
  assert.equal(thursday.filename, 'Sugar-Control-semana-2026-12-17.pdf');
  // Domingo pertence à semana que começou na segunda anterior.
  const sunday = reportPeriod('week', new Date(2026, 11, 20));
  assert.equal(sunday.fromText, '2026-12-14');
  // Segunda começa nela própria.
  const monday = reportPeriod('week', new Date(2026, 11, 14));
  assert.equal(monday.fromText, '2026-12-14');
});

test('monthly report covers the current month with Portuguese filename', () => {
  const month = reportPeriod('month', new Date(2026, 11, 17));
  assert.equal(month.fromText, '2026-12-01');
  assert.equal(month.toText, '2026-12-17');
  assert.equal(month.filename, 'Sugar-Control-mes-2026-12.pdf');
});

const baseCustomScale = {
  name: 'Personalizada — base inicial',
  bounds: [40, 50, 70, 80, 130, 200, 300, 350],
  bands: [
    { index: 0, label: 'Hipoglicemia extrema', severity: 'Extremo' },
    { index: 1, label: 'Hipoglicemia grave', severity: 'Grave' },
    { index: 2, label: 'Hipoglicemia moderada', severity: 'Crítico' },
    { index: 3, label: 'Alerta de hipoglicemia', severity: 'Alerta' },
    { index: 4, label: 'Normoglicemia / No alvo', severity: 'Ideal' },
    { index: 5, label: 'Hiperglicemia leve', severity: 'Alerta' },
    { index: 6, label: 'Hiperglicemia moderada', severity: 'Crítico' },
    { index: 7, label: 'Hiperglicemia grave', severity: 'Grave' },
    { index: 8, label: 'Hiperglicemia extrema', severity: 'Extremo' },
  ],
};

test('report comments follow the active scale, like the Flet PDF', () => {
  assert.equal(classifyBand(80, baseCustomScale).severity, 'Ideal');
  assert.equal(classifyBand(130, baseCustomScale).severity, 'Ideal');
  assert.equal(measurementComment({ glucose: 115 }, baseCustomScale), '');
  assert.equal(
    measurementComment({ glucose: 220 }, baseCustomScale),
    'Hiperglicemia moderada (Crítico); acompanhar orientação médica.'
  );
  assert.equal(
    measurementComment({ glucose: 65 }, baseCustomScale),
    'Hipoglicemia moderada (Crítico); acompanhar orientação médica.'
  );
});

test('report HTML names the active scale and does not duplicate notes', () => {
  const html = buildReportHtml({
    period: 'week',
    fromText: '2026-12-14',
    toText: '2026-12-17',
    title: 'Relatório semanal - 2026-12-14 a 2026-12-17',
    summary: {
      total: 1,
      avg_glucose: 115,
      hba1c_estimated: 5.6,
      pct_in_target: 100,
      active_scale: baseCustomScale,
    },
    measurements: [
      { date: '2026-12-16', time: '08:00', type: 'Jejum', glucose: 115, notes: 'nota única' },
    ],
  });
  assert.match(html, /Escala ativa:<\/b> Personalizada — base inicial/);
  assert.equal(html.split('nota única').length - 1, 1);
});
