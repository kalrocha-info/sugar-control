import type { ActiveScaleSummary, ClinicalBand, ClinicalScale } from './api';

/**
 * Classificação no cliente a partir da escala ativa vinda da API.
 * Os rótulos, severidades e cores vêm sempre das faixas da escala
 * (iguais na padrão e nas personalizáveis); aqui só se calcula em que
 * faixa um valor cai e se formatam intervalos para pré-visualização.
 * A regra de fronteiras espelha clinical.py / server/src/clinical.ts.
 */

export function bandIndexFor(glucose: number, bounds: number[]): number {
  const value = Number(glucose);
  if (value < bounds[0]) return 0;
  if (value < bounds[1]) return 1;
  if (value < bounds[2]) return 2;
  if (value < bounds[3]) return 3;
  if (value <= bounds[4]) return 4;
  if (value <= bounds[5]) return 5;
  if (value <= bounds[6]) return 6;
  if (value <= bounds[7]) return 7;
  return 8;
}

export function classifyWithScale(
  glucose: number,
  scale: ClinicalScale | ActiveScaleSummary
): ClinicalBand {
  return scale.bands[bandIndexFor(glucose, scale.bounds)];
}

export function formatBandRange(bounds: number[], index: number): string {
  if (index === 0) return `< ${bounds[0]}`;
  if (index >= 1 && index <= 3) return `${bounds[index - 1]}–<${bounds[index]}`;
  if (index === 4) return `${bounds[3]}–${bounds[4]}`;
  if (index >= 5 && index <= 7) return `>${bounds[index - 1]}–${bounds[index]}`;
  return `> ${bounds[7]}`;
}

/** Faixas de pré-visualização: rótulos/cores da escala modelo, intervalos novos. */
export function previewBands(template: ClinicalScale, bounds: number[]): ClinicalBand[] {
  return template.bands.map((band) => ({
    ...band,
    range: formatBandRange(bounds, band.index),
  }));
}

/** Validação local dos 8 limites; o servidor volta a validar ao salvar. */
export function validateBounds(bounds: number[]): string | null {
  if (bounds.length !== 8) return 'A escala precisa de 8 limites.';
  for (const value of bounds) {
    if (!Number.isInteger(value)) return 'Informe limites inteiros.';
    if (value < 20 || value > 600) return 'Limites fora da faixa válida (20–600 mg/dL).';
  }
  for (let i = 1; i < bounds.length; i += 1) {
    if (bounds[i] <= bounds[i - 1]) {
      return 'Os limites devem ser estritamente crescentes, sem buracos nem sobreposições.';
    }
  }
  return null;
}
