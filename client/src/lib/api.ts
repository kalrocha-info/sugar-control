interface ElectronApiResponse {
  ok: boolean;
  status: number;
  data: unknown;
}

export interface ElectronDatabaseResult {
  canceled?: boolean;
  path?: string;
  dir?: string;
}

declare global {
  interface Window {
    electronAPI?: {
      apiRequest: (
        endpoint: string,
        options?: { method?: string; body?: string }
      ) => Promise<ElectronApiResponse>;
      getVersion: () => Promise<string>;
      getName: () => Promise<string>;
      databaseBackupNow: () => Promise<ElectronDatabaseResult>;
      databaseExport: () => Promise<ElectronDatabaseResult>;
      databaseImport: () => Promise<ElectronDatabaseResult>;
      databaseGetBackupDir: () => Promise<ElectronDatabaseResult>;
      databaseSetBackupDir: () => Promise<ElectronDatabaseResult>;
      databaseReportPdf: (period: 'week' | 'month') => Promise<ElectronDatabaseResult>;
    };
  }
}

const API_BASE = import.meta.env.VITE_API_BASE || 'http://127.0.0.1:3001/api';

function responseError(data: unknown, status: number): string {
  if (
    typeof data === 'object' &&
    data !== null &&
    'error' in data &&
    typeof data.error === 'string'
  ) {
    return data.error;
  }
  return `HTTP ${status}`;
}

export async function fetchJson<T>(endpoint: string, options?: RequestInit): Promise<T> {
  if (typeof window !== 'undefined' && window.electronAPI) {
    const body = options?.body;
    if (body !== undefined && typeof body !== 'string') {
      throw new Error('O corpo da requisição não pode ser serializado para a API Electron.');
    }
    const result = await window.electronAPI.apiRequest(endpoint, {
      method: options?.method,
      body,
    });
    if (!result.ok) throw new Error(responseError(result.data, result.status));
    return result.data as T;
  }

  const res = await fetch(`${API_BASE}${endpoint}`, {
    headers: { 'Content-Type': 'application/json', ...options?.headers },
    ...options,
  });
  if (!res.ok) {
    const errorData: unknown = await res.json().catch(() => null);
    throw new Error(responseError(errorData, res.status));
  }
  return res.json();
}

export interface MeasurementType {
  id: number;
  name: string;
  display_order: number;
  description: string;
}

/** Faixa clínica tal como vem da API (rótulos iguais nas duas escalas). */
export interface ClinicalBand {
  index: number;
  key: string;
  label: string;
  severity: string;
  color: string;
  range: string;
}

export interface ClinicalScale {
  id: number;
  name: string;
  kind: 'standard' | 'custom';
  is_system: boolean;
  is_active: boolean;
  bounds: number[];
  bands: ClinicalBand[];
}

export interface ActiveScaleSummary {
  id: number;
  name: string;
  kind: 'standard' | 'custom';
  bounds: number[];
  bands: ClinicalBand[];
}

export interface ScalesResponse {
  data: ClinicalScale[];
}

export interface Measurement {
  id: number;
  date: string;
  time: string;
  glucose: number;
  notes: string;
  hba1c_estimated: number;
  created_at: string;
  type: string;
  display_order: number;
  classification?: ClinicalBand;
}

export interface MeasurementsResponse {
  data: Measurement[];
  total: number;
  limit: number;
  offset: number;
  active_scale?: ActiveScaleSummary;
}

export interface SeverityCounts {
  Alerta: number;
  'Crítico': number;
  Grave: number;
  Extremo: number;
  total: number;
}

export interface DashboardSummary {
  total: number;
  avg_glucose: number;
  days_with_measurements: number;
  avg_measurements_per_day: number;
  avg_daily_glucose: number;
  min_glucose: number;
  max_glucose: number;
  hba1c_estimated: number | null;
  is_diabetic: boolean;
  pct_in_target: number;
  in_target_count: number;
  active_scale: ActiveScaleSummary;
  alerts: {
    hypoglycemia: SeverityCounts;
    hyperglycemia: SeverityCounts;
  };
  distribution: Array<ClinicalBand & { count: number }>;
  last_measurement: Measurement | null;
  by_type: Array<{
    type: string;
    count: number;
    avg_glucose: number;
    min_glucose: number;
    max_glucose: number;
  }>;
}

export interface TrendsResponse {
  interval: string;
  data: Array<{ period: string; avg_glucose: number; count: number }>;
}

export interface DistributionResponse {
  data: Array<ClinicalBand & { count: number }>;
  active_scale: ActiveScaleSummary;
}

export interface ByTypeResponse {
  data: Array<{
    type: string;
    display_order: number;
    glucose_values: string;
    count: number;
    avg_glucose: number;
    min_glucose: number;
    max_glucose: number;
    values: number[];
  }>;
}

export interface WeeklyResponse {
  data: Array<{
    dow: number;
    hour: number;
    avg_glucose: number;
    count: number;
    classification: ClinicalBand;
  }>;
  active_scale: ActiveScaleSummary;
}

export interface CreateMeasurementInput {
  date: string;
  time: string;
  type: string;
  glucose: number;
  notes?: string;
}
