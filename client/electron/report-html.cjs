function escapeHtml(value) {
  const replacements = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  };
  return String(value ?? '').replace(/[&<>"']/g, (character) => replacements[character]);
}

function toLocalDateString(d = new Date()) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Período do relatório como no Flet (a referência): semana de segunda a
 * hoje, mês do dia 1 a hoje, nome de ficheiro em português.
 */
function reportPeriod(period, today = new Date()) {
  const start = period === 'month'
    ? new Date(today.getFullYear(), today.getMonth(), 1)
    : new Date(today);
  if (period === 'week') {
    // getDay(): 0=domingo … 6=sábado; recuar até segunda-feira.
    start.setDate(today.getDate() - ((today.getDay() + 6) % 7));
  }
  const fromText = toLocalDateString(start);
  const toText = toLocalDateString(today);
  const monthText = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  return {
    start,
    fromText,
    toText,
    title: period === 'month'
      ? `Relatório mensal - ${String(today.getMonth() + 1).padStart(2, '0')}/${today.getFullYear()}`
      : `Relatório semanal - ${fromText} a ${toText}`,
    filename: period === 'month'
      ? `Sugar-Control-mes-${monthText}.pdf`
      : `Sugar-Control-semana-${toText}.pdf`,
  };
}

/** Faixa da escala ativa para um valor (mesma regra de fronteiras do Flet). */
function classifyBand(glucose, scale) {
  if (!scale || !Array.isArray(scale.bounds) || !Array.isArray(scale.bands)) return null;
  const b = scale.bounds;
  const value = Number(glucose);
  let index;
  if (value < b[0]) index = 0;
  else if (value < b[1]) index = 1;
  else if (value < b[2]) index = 2;
  else if (value < b[3]) index = 3;
  else if (value <= b[4]) index = 4;
  else if (value <= b[5]) index = 5;
  else if (value <= b[6]) index = 6;
  else if (value <= b[7]) index = 7;
  else index = 8;
  return scale.bands[index] ?? null;
}

/** Comentário do PDF pela escala ativa, como no Flet. */
function measurementComment(measurement, scale) {
  const band = classifyBand(measurement.glucose, scale);
  if (!band || band.severity === 'Ideal') return '';
  return `${band.label} (${band.severity}); acompanhar orientação médica.`;
}

function buildReportHtml({ period, fromText, toText, title, summary, measurements }) {
  const scale = summary.active_scale ?? null;
  const rows = measurements.map((measurement) => {
    const comment = measurementComment(measurement, scale);
    return `<tr><td>${escapeHtml(`${measurement.date} ${String(measurement.time).slice(0, 5)}`)}</td><td>${escapeHtml(measurement.type)}</td><td>${escapeHtml(measurement.glucose)} mg/dL</td><td>${escapeHtml(measurement.notes || '—')}</td><td>${escapeHtml(comment)}</td></tr>`;
  }).join('');
  const heading = title || `Relatório ${period === 'month' ? 'mensal' : 'semanal'}`;
  return `
    <html><head><meta charset="utf-8"><style>
      body { font-family: Arial, sans-serif; color: #1f2937; padding: 24px; }
      h1 { color: #1d4ed8; } table { border-collapse: collapse; width: 100%; font-size: 11px; }
      th, td { border: 1px solid #d1d5db; padding: 6px; text-align: left; }
      th { background: #eff6ff; } .summary { display: flex; flex-wrap: wrap; gap: 20px; margin-bottom: 18px; }
    </style></head><body>
      <h1>Sugar Control - ${escapeHtml(heading)}</h1>
      <p>Período: ${escapeHtml(fromText)} a ${escapeHtml(toText)}</p>
      <div class="summary"><span><b>Medições:</b> ${escapeHtml(summary.total)}</span> <span><b>Média:</b> ${escapeHtml(summary.avg_glucose)} mg/dL</span> <span><b>HbA1c estimada:</b> ${escapeHtml(summary.hba1c_estimated || '—')}%</span> <span><b>No alvo:</b> ${escapeHtml(summary.pct_in_target)}%</span>${scale ? ` <span><b>Escala ativa:</b> ${escapeHtml(scale.name)}</span>` : ''}</div>
      <table><thead><tr><th>Data/Hora</th><th>Tipo</th><th>Valor</th><th>Observações</th><th>Comentário</th></tr></thead><tbody>${rows}</tbody></table>
      <p style="margin-top: 16px; font-size: 10px; color: #6b7280;">Uso exclusivo para monitoramento pessoal. Não substitui aconselhamento médico profissional.</p>
    </body></html>
    `;
}

module.exports = {
  escapeHtml,
  toLocalDateString,
  reportPeriod,
  classifyBand,
  measurementComment,
  buildReportHtml,
};
