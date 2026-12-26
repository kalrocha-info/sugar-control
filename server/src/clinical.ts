/**
 * Regras clínicas de classificação da glicemia do Sugar Control.
 *
 * Espelho exato de clinical.py (versão Flet, a referência): mesmas faixas,
 * rótulos médicos, severidades, cores e fronteiras, para as duas
 * implementações classificarem da mesma forma. A paridade é verificada por
 * tests/parity-cases.json, executado pelos testes Python e Node.
 *
 * Uma escala é definida por 8 limites crescentes, que dividem os valores
 * em 9 faixas (a faixa 4, Normoglicemia, é inclusiva nos dois extremos).
 */

export const GLUCOSE_MIN = 20;
export const GLUCOSE_MAX = 600;

export interface BandDefinition {
  key: string;
  label: string;
  severity: string;
  color: string;
}

export interface ClinicalBand extends BandDefinition {
  index: number;
  range: string;
}

// Ordem fixa das faixas: chave, rótulo médico, severidade, cor.
export const BAND_DEFINITIONS: readonly BandDefinition[] = [
  { key: 'hypoglycemia_extreme', label: 'Hipoglicemia extrema', severity: 'Extremo', color: '#7f1d1d' },
  { key: 'hypoglycemia_severe', label: 'Hipoglicemia grave', severity: 'Grave', color: '#dc2626' },
  { key: 'hypoglycemia_moderate', label: 'Hipoglicemia moderada', severity: 'Crítico', color: '#ea580c' },
  { key: 'hypoglycemia_alert', label: 'Alerta de hipoglicemia', severity: 'Alerta', color: '#ca8a04' },
  { key: 'normoglycemia', label: 'Normoglicemia / No alvo', severity: 'Ideal', color: '#16a34a' },
  { key: 'hyperglycemia_mild', label: 'Hiperglicemia leve', severity: 'Alerta', color: '#ca8a04' },
  { key: 'hyperglycemia_moderate', label: 'Hiperglicemia moderada', severity: 'Crítico', color: '#ea580c' },
  { key: 'hyperglycemia_severe', label: 'Hiperglicemia grave', severity: 'Grave', color: '#dc2626' },
  { key: 'hyperglycemia_extreme', label: 'Hiperglicemia extrema', severity: 'Extremo', color: '#7f1d1d' },
];

export const BAND_COUNT = BAND_DEFINITIONS.length;
export const BOUNDARY_COUNT = BAND_COUNT - 1;

// Escala padrão médica fixa (Ideal 70–110). Não editável nem excluível.
export const STANDARD_SCALE_NAME = 'Padrão médica';
export const STANDARD_BOUNDS: readonly number[] = [40, 50, 60, 70, 110, 140, 200, 300];

// Personalização de Carlos: base inicial das escalas personalizáveis
// (Ideal 80–130). É a primeira escala personalizável e a ativa por omissão.
export const BASE_CUSTOM_SCALE_NAME = 'Personalizada — base inicial';
export const BASE_CUSTOM_BOUNDS: readonly number[] = [40, 50, 70, 80, 130, 200, 300, 350];

export class ClinicalScaleError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = 'ClinicalScaleError';
    this.status = status;
  }
}

/**
 * Valida os 8 limites de uma escala e devolve-os como array de inteiros.
 * Levanta ClinicalScaleError com mensagem em português se os limites não
 * forem 8 números inteiros estritamente crescentes dentro da faixa válida.
 */
export function validateBounds(bounds: unknown): number[] {
  if (bounds === null || bounds === undefined) {
    throw new ClinicalScaleError('Informe os limites da escala.');
  }
  if (!Array.isArray(bounds)) {
    throw new ClinicalScaleError('Os limites da escala devem ser uma lista de números.');
  }
  if (bounds.length !== BOUNDARY_COUNT) {
    throw new ClinicalScaleError(
      `A escala precisa de ${BOUNDARY_COUNT} limites; foram informados ${bounds.length}.`
    );
  }
  const result: number[] = [];
  for (const value of bounds) {
    if (typeof value !== 'number' || !Number.isInteger(value)) {
      throw new ClinicalScaleError(`Limite inválido: ${String(value)}. Informe números inteiros.`);
    }
    result.push(value);
  }
  for (const value of result) {
    if (value < GLUCOSE_MIN || value > GLUCOSE_MAX) {
      throw new ClinicalScaleError(
        `Limite fora da faixa válida (${GLUCOSE_MIN}–${GLUCOSE_MAX} mg/dL): ${value}.`
      );
    }
  }
  for (let i = 1; i < result.length; i += 1) {
    if (result[i] <= result[i - 1]) {
      throw new ClinicalScaleError(
        'Os limites devem ser estritamente crescentes, sem buracos ' +
          `nem sobreposições (${result[i - 1]} seguido de ${result[i]}).`
      );
    }
  }
  return result;
}

/** Índice (0–8) da faixa de um valor de glicemia numa escala. */
export function bandIndexFor(glucose: number, bounds: readonly number[]): number {
  const b = validateBounds(bounds);
  const value = Number(glucose);
  if (value < b[0]) return 0;
  if (value < b[1]) return 1;
  if (value < b[2]) return 2;
  if (value < b[3]) return 3;
  if (value <= b[4]) return 4;
  if (value <= b[5]) return 5;
  if (value <= b[6]) return 6;
  if (value <= b[7]) return 7;
  return 8;
}

/** Texto do intervalo de uma faixa, ex.: '< 40', '70–110', '> 350'. */
export function formatBandRange(bounds: readonly number[], index: number): string {
  const b = validateBounds(bounds);
  if (index === 0) return `< ${b[0]}`;
  if (index >= 1 && index <= 3) return `${b[index - 1]}–<${b[index]}`;
  if (index === 4) return `${b[3]}–${b[4]}`;
  if (index >= 5 && index <= 7) return `>${b[index - 1]}–${b[index]}`;
  return `> ${b[7]}`;
}

/** Lista das 9 faixas de uma escala, com rótulo, severidade, cor e intervalo. */
export function describeBands(bounds: readonly number[]): ClinicalBand[] {
  const b = validateBounds(bounds);
  return BAND_DEFINITIONS.map((definition, index) => ({
    index,
    ...definition,
    range: formatBandRange(b, index),
  }));
}

/** Classifica um valor de glicemia: devolve a faixa completa. */
export function classify(glucose: number, bounds: readonly number[]): ClinicalBand {
  return describeBands(bounds)[bandIndexFor(glucose, bounds)];
}
