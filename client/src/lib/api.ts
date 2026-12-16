interface ElectronApiResponse {
  ok: boolean;
  status: number;
  data: unknown;
}

declare global {
  interface Window {
    electronAPI?: {
      apiRequest: (
        endpoint: string,
        options?: { method?: string; body?: string }
      ) => Promise<ElectronApiResponse>;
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
}

export interface MeasurementsResponse {
  data: Measurement[];
  total: number;
  limit: number;
  offset: number;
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
  alerts: {
    hipo_alerta: number;
    hiper_alerta: number;
    grave: number;
    gravissimo: number;
  };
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
  data: Array<{ range: string; count: number }>;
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
  data: Array<{ dow: number; hour: number; avg_glucose: number; count: number }>;
}

export interface CreateMeasurementInput {
  date: string;
  time: string;
  type: string;
  glucose: number;
  notes?: string;
}

export const api = {
  getTypes: () => fetchJson<MeasurementType[]>('/types'),
  getMeasurements: (params?: { from?: string; to?: string; type?: string; limit?: number; offset?: number }) => {
    const search = new URLSearchParams();
    if (params?.from) search.set('from', params.from);
    if (params?.to) search.set('to', params.to);
    if (params?.type) search.set('type', params.type);
    if (params?.limit) search.set('limit', String(params.limit));
    if (params?.offset) search.set('offset', String(params.offset));
    return fetchJson<MeasurementsResponse>(`/measurements?${search.toString()}`);
  },
  createMeasurement: (input: CreateMeasurementInput) => fetchJson<Measurement>('/measurements', {
    method: 'POST',
    body: JSON.stringify(input),
  }),
  deleteMeasurement: (id: number) => fetchJson<{ ok: boolean }>(`/measurements/${id}`, { method: 'DELETE' }),
  getSummary: (from?: string, to?: string) => {
    const search = new URLSearchParams();
    if (from) search.set('from', from);
    if (to) search.set('to', to);
    return fetchJson<DashboardSummary>(`/dashboard/summary?${search.toString()}`);
  },
  getTrends: (from?: string, to?: string, interval = 'day') => {
    const search = new URLSearchParams();
    if (from) search.set('from', from);
    if (to) search.set('to', to);
    search.set('interval', interval);
    return fetchJson<TrendsResponse>(`/dashboard/trends?${search.toString()}`);
  },
  getDistribution: (from?: string, to?: string) => {
    const search = new URLSearchParams();
    if (from) search.set('from', from);
    if (to) search.set('to', to);
    return fetchJson<DistributionResponse>(`/dashboard/distribution?${search.toString()}`);
  },
  getByType: (from?: string, to?: string) => {
    const search = new URLSearchParams();
    if (from) search.set('from', from);
    if (to) search.set('to', to);
    return fetchJson<ByTypeResponse>(`/dashboard/by-type?${search.toString()}`);
  },
  getWeekly: (from?: string, to?: string) => {
    const search = new URLSearchParams();
    if (from) search.set('from', from);
    if (to) search.set('to', to);
    return fetchJson<WeeklyResponse>(`/dashboard/weekly?${search.toString()}`);
  },
};