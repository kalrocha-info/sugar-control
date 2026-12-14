import { useEffect, useState } from 'react';
import { StatCard, MeasurementCard } from '../components/ui/StatCard';
import { TrendsChart } from '../components/charts/TrendsChart';
import { DistributionChart } from '../components/charts/DistributionChart';
import { ByTypeChart } from '../components/charts/ByTypeChart';
import { WeeklyHeatmap } from '../components/charts/WeeklyHeatmap';
import { MeasurementForm } from '../components/forms/MeasurementForm';
import { DateRangePicker } from '../components/forms/DateRangePicker';

interface MeasurementType {
  id: number;
  name: string;
  display_order: number;
  description: string;
}

interface Measurement {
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

interface DashboardSummary {
  total: number;
  avg_glucose: number;
  min_glucose: number;
  max_glucose: number;
  hba1c_estimated: number | null;
  pct_in_target: number;
  last_measurement: Measurement | null;
  by_type: Array<{
    type: string;
    count: number;
    avg_glucose: number;
    min_glucose: number;
    max_glucose: number;
  }>;
}

interface TrendsData {
  period: string;
  avg_glucose: number;
  count: number;
}

interface DistributionData {
  range: string;
  count: number;
}

interface ByTypeData {
  type: string;
  display_order: number;
  count: number;
  avg_glucose: number;
  min_glucose: number;
  max_glucose: number;
  values: number[];
}

interface WeeklyData {
  dow: number;
  hour: number;
  avg_glucose: number;
  count: number;
}

const isElectron = typeof window !== 'undefined' && (window.navigator?.userAgent?.includes('Electron') || (window as any).process?.type === 'renderer');
const API_BASE = isElectron ? 'http://localhost:3001/api' : '/api';

async function fetchJson<T>(endpoint: string): Promise<T> {
  const res = await fetch(`${API_BASE}${endpoint}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

function getHbA1cColor(hba1c: number | null): string {
  if (hba1c === null) return 'text-gray-500';
  if (hba1c < 5.7) return 'text-green-700';
  if (hba1c < 6.5) return 'text-yellow-700';
  return 'text-red-700';
}

function getHbA1cLabel(hba1c: number | null): string {
  if (hba1c === null) return '—';
  if (hba1c < 5.7) return 'Normal';
  if (hba1c < 6.5) return 'Pré-diabetes';
  return 'Diabetes';
}

function cn(...classes: (string | undefined | null | false)[]) {
  return classes.filter(Boolean).join(' ');
}

export function Dashboard() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [measurements, setMeasurements] = useState<Measurement[]>([]);
  const [types, setTypes] = useState<MeasurementType[]>([]);
  const [trends, setTrends] = useState<TrendsData[]>([]);
  const [distribution, setDistribution] = useState<DistributionData[]>([]);
  const [byType, setByType] = useState<ByTypeData[]>([]);
  const [weekly, setWeekly] = useState<WeeklyData[]>([]);
  const [from, setFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return d.toISOString().split('T')[0];
  });
  const [to, setTo] = useState(() => new Date().toISOString().split('T')[0]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [activeTab, setActiveTab] = useState<'overview' | 'trends' | 'distribution' | 'bytype' | 'weekly' | 'all'>('overview');
  const [trendInterval, setTrendInterval] = useState<'hour' | 'day' | 'week' | 'month' | 'year'>('day');
  const [trendChartType, setTrendChartType] = useState<'line' | 'bar'>('line');
  const [measurementSort, setMeasurementSort] = useState<'date-desc' | 'date-asc' | 'type-asc' | 'glucose-desc' | 'glucose-asc'>('date-desc');

  const fetchData = async () => {
    setLoading(true);
    try {
      const [sortBy, sortDirection] = measurementSort.split('-');
      const sortByParam = sortBy === 'glucose' ? 'glucose' : sortBy === 'type' ? 'type' : 'date';
      const sortParam = sortDirection;
      const [s, m, t, tr, d, bt, w] = await Promise.all([
        fetchJson<DashboardSummary>(`/dashboard/summary?from=${from}&to=${to}`),
        fetchJson<{ data: Measurement[] }>(`/measurements?from=${from}&to=${to}&limit=1000&sort_by=${sortByParam}&sort=${sortParam}`),
        fetchJson<MeasurementType[]>(`/types`),
        fetchJson<{ data: TrendsData[] }>(`/dashboard/trends?from=${from}&to=${to}&interval=${trendInterval}`),
        fetchJson<{ data: DistributionData[] }>(`/dashboard/distribution?from=${from}&to=${to}`),
        fetchJson<{ data: ByTypeData[] }>(`/dashboard/by-type?from=${from}&to=${to}`),
        fetchJson<{ data: WeeklyData[] }>(`/dashboard/weekly?from=${from}&to=${to}`),
      ]);
      setSummary(s);
      setMeasurements(m.data);
      setTypes(t);
      setTrends(tr.data);
      setDistribution(d.data);
      setByType(bt.data);
      setWeekly(w.data);
    } catch (err) {
      console.error('Erro ao carregar dados:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [from, to, trendInterval, measurementSort]);

  const handleDateChange = (newFrom: string, newTo: string) => {
    setFrom(newFrom);
    setTo(newTo);
  };

  const handleMeasurementSaved = () => {
    fetchData();
    setShowForm(false);
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Excluir esta medição?')) return;
    try {
      await fetch(`${API_BASE}/measurements/${id}`, { method: 'DELETE' });
      fetchData();
    } catch (err) {
      alert('Erro ao excluir');
    }
  };

  const handleEdit = async (measurement: Measurement) => {
    const date = prompt('Data (AAAA-MM-DD)', measurement.date);
    if (!date) return;
    const time = prompt('Hora (HH:MM)', measurement.time.slice(0, 5));
    if (!time) return;
    const type = prompt('Tipo', measurement.type);
    if (!type) return;
    const glucoseText = prompt('Glicemia (mg/dL)', String(measurement.glucose));
    if (!glucoseText) return;
    const notes = prompt('Observações', measurement.notes || '') ?? '';
    const glucose = Number(glucoseText);
    if (!Number.isInteger(glucose) || glucose < 20 || glucose > 600) {
      alert('Glicemia inválida.');
      return;
    }
    try {
      const response = await fetch(`${API_BASE}/measurements/${measurement.id}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ date, time, type, glucose, notes }),
      });
      if (!response.ok) throw new Error('Erro ao atualizar');
      await fetchData();
    } catch (err) {
      alert('Erro ao editar medição');
    }
  };

  const runDatabaseAction = async (action: 'backup' | 'export' | 'import') => {
    const electronApi = (window as any).electronAPI;
    if (!electronApi) {
      alert('Importação, exportação e backup estão disponíveis na versão desktop Electron.');
      return;
    }
    try {
      if (action === 'backup') {
        await electronApi.databaseBackupNow();
        alert('Backup automático criado com sucesso.');
      } else if (action === 'export') {
        const result = await electronApi.databaseExport();
        if (!result.canceled) alert(`Banco exportado para:\n${result.path}`);
      } else {
        const result = await electronApi.databaseImport();
        if (!result.canceled) {
          await fetchData();
          alert('Banco importado com sucesso.');
        }
      }
    } catch (err) {
      alert(`Erro: ${err instanceof Error ? err.message : 'Operação indisponível'}`);
    }
  };

  const configureBackupDir = async () => {
    const electronApi = (window as any).electronAPI;
    if (!electronApi) return;
    const result = await electronApi.databaseSetBackupDir();
    if (!result.canceled) alert(`Pasta de backup:\n${result.dir}`);
  };

  const generatePdfReport = async (period: 'week' | 'month') => {
    const electronApi = (window as any).electronAPI;
    if (!electronApi) {
      alert('Relatório PDF disponível na versão desktop.');
      return;
    }
    try {
      const result = await electronApi.databaseReportPdf(period);
      if (!result.canceled) alert(`Relatório criado:\n${result.path}`);
    } catch (err) {
      alert(`Erro ao criar relatório: ${err instanceof Error ? err.message : 'Operação indisponível'}`);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-blue-600" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-50">
      {/* Header */}
      <header className="bg-white border-b border-gray-200 sticky top-0 z-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex items-center justify-between h-16">
            <h1 className="text-2xl font-bold text-gray-900">Sugar Control</h1>
            <div className="flex items-center gap-3">
              <DateRangePicker from={from} to={to} onChange={handleDateChange} />
              <div className="flex items-center gap-2">
                <button
                  onClick={() => runDatabaseAction('backup')}
                  className="px-3 py-2 border border-gray-300 bg-white text-gray-700 font-medium rounded-lg hover:bg-gray-50"
                  title="Criar backup agora"
                >
                  Backup
                </button>
                <button
                  onClick={() => runDatabaseAction('export')}
                  className="px-3 py-2 border border-gray-300 bg-white text-gray-700 font-medium rounded-lg hover:bg-gray-50"
                >
                  Exportar
                </button>
                <button
                  onClick={() => runDatabaseAction('import')}
                  className="px-3 py-2 border border-gray-300 bg-white text-gray-700 font-medium rounded-lg hover:bg-gray-50"
                >
                  Importar
                </button>
                <button
                  onClick={configureBackupDir}
                  className="px-3 py-2 border border-gray-300 bg-white text-gray-700 font-medium rounded-lg hover:bg-gray-50"
                  title="Escolher pasta de backups automáticos"
                >
                  Pasta
                </button>
                <button
                  onClick={() => generatePdfReport('week')}
                  className="px-3 py-2 border border-gray-300 bg-white text-gray-700 font-medium rounded-lg hover:bg-gray-50"
                >
                  PDF Semana
                </button>
                <button
                  onClick={() => generatePdfReport('month')}
                  className="px-3 py-2 border border-gray-300 bg-white text-gray-700 font-medium rounded-lg hover:bg-gray-50"
                >
                  PDF Mês
                </button>
              </div>
              <button
                onClick={() => setShowForm(!showForm)}
                className="px-4 py-2 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 transition-colors"
              >
                + Nova Medição
              </button>
            </div>
          </div>
        </div>
      </header>

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6">
        {/* Form */}
        {showForm && (
          <div className="mb-6 animate-slide-down">
            <MeasurementForm types={types} onSuccess={handleMeasurementSaved} />
          </div>
        )}

        {/* Summary Cards */}
        {summary && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <StatCard title="Total de Medições" value={summary.total} />
            <StatCard title="Média Glicemia" value={`${summary.avg_glucose} mg/dL`} />
            <StatCard
              title="HbA1c Estimada"
              value={summary.hba1c_estimated !== null ? `${summary.hba1c_estimated}%` : '—'}
              subtitle={summary.hba1c_estimated !== null ? getHbA1cLabel(summary.hba1c_estimated) : undefined}
            >
              <span className={cn('inline-block mt-1 px-2 py-0.5 text-xs font-medium rounded-full', getHbA1cColor(summary.hba1c_estimated))}>
                {getHbA1cLabel(summary.hba1c_estimated)}
              </span>
            </StatCard>
            <StatCard title="% no Alvo" value={`${summary.pct_in_target}%`} subtitle={`${summary.by_type.reduce((acc: number, b: { count: number }) => acc + b.count, 0)} medições`} />
          </div>
        )}

        {/* Tabs */}
        <div className="bg-white rounded-xl border border-gray-200 shadow-sm overflow-hidden">
          <nav className="border-b border-gray-200" aria-label="Tabs">
            <ul className="flex flex-wrap -mb-px text-sm font-medium text-center" role="tablist">
              {[
                { id: 'overview', label: 'Visão Geral' },
                { id: 'trends', label: 'Tendências' },
                { id: 'distribution', label: 'Distribuição' },
                { id: 'bytype', label: 'Por Tipo' },
                { id: 'weekly', label: 'Semanal' },
                { id: 'all', label: 'Todas as Medições' },
              ].map(tab => (
                <li key={tab.id} role="presentation">
                  <button
                    role="tab"
                    aria-selected={activeTab === tab.id}
                    aria-controls={`${tab.id}-panel`}
                    id={`${tab.id}-tab`}
                    onClick={() => setActiveTab(tab.id as any)}
                    className={cn(
                      'inline-flex items-center p-4 border-b-2 rounded-t-lg transition-colors',
                      activeTab === tab.id
                        ? 'border-blue-600 text-blue-600 bg-blue-50'
                        : 'border-transparent text-gray-500 hover:text-gray-700 hover:bg-gray-50'
                    )}
                  >
                    {tab.label}
                  </button>
                </li>
              ))}
            </ul>
          </nav>

          <div className="p-6">
            {/* Overview */}
            <div role="tabpanel" id="overview-panel" aria-labelledby="overview-tab" className={activeTab === 'overview' ? 'block' : 'hidden'}>
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div>
                  <h3 className="text-lg font-semibold text-gray-900 mb-4">Últimas Medições</h3>
                  <div className="space-y-3 max-h-96 overflow-y-auto">
                    {measurements.slice(0, 20).map(m => (
                      <MeasurementCard key={m.id} measurement={m} onDelete={handleDelete} />
                    ))}
                    {measurements.length === 0 && (
                      <p className="text-gray-500 text-center py-8">Nenhuma medição no período</p>
                    )}
                  </div>
                </div>
                <div>
                  <h3 className="text-lg font-semibold text-gray-900 mb-4">Por Tipo de Medição</h3>
                  <div className="space-y-3">
                    {summary?.by_type.map((t, i) => (
                      <div key={i} className="flex items-center justify-between p-3 bg-gray-50 rounded-lg">
                        <div className="flex items-center gap-3">
                          <span className="px-2 py-1 rounded-full text-xs font-medium bg-gray-200 text-gray-700">
                            {t.type}
                          </span>
                          <div>
                            <p className="font-medium text-gray-900">{t.count} medições</p>
                            <p className="text-sm text-gray-500">Média: {Math.round(t.avg_glucose * 10) / 10} mg/dL</p>
                          </div>
                        </div>
                        <div className="text-right">
                          <p className="text-sm text-gray-600">Min: {t.min_glucose} | Max: {t.max_glucose}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>

            {/* Trends */}
            <div role="tabpanel" id="trends-panel" aria-labelledby="trends-tab" className={activeTab === 'trends' ? 'block' : 'hidden'}>
              <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                <div className="flex items-center gap-2">
                  <label className="text-sm text-gray-600">Visualização</label>
                  <select
                    value={trendInterval}
                    onChange={event => setTrendInterval(event.target.value as any)}
                    className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                  >
                    <option value="hour">Por hora</option>
                    <option value="day">Diária</option>
                    <option value="week">Semanal</option>
                    <option value="month">Mensal</option>
                    <option value="year">Anual</option>
                  </select>
                </div>
                <div className="flex rounded-lg border border-gray-300 overflow-hidden">
                  <button
                    onClick={() => setTrendChartType('line')}
                    className={`px-3 py-2 text-sm ${trendChartType === 'line' ? 'bg-blue-600 text-white' : 'bg-white text-gray-700'}`}
                  >
                    Linha
                  </button>
                  <button
                    onClick={() => setTrendChartType('bar')}
                    className={`px-3 py-2 text-sm ${trendChartType === 'bar' ? 'bg-blue-600 text-white' : 'bg-white text-gray-700'}`}
                  >
                    Barras
                  </button>
                </div>
              </div>
              <TrendsChart data={trends} chartType={trendChartType} />
              <p className="mt-4 text-sm text-gray-500 text-center">Média diária de glicemia no período selecionado</p>
            </div>

            {/* Distribution */}
            <div role="tabpanel" id="distribution-panel" aria-labelledby="distribution-tab" className={activeTab === 'distribution' ? 'block' : 'hidden'}>
              <DistributionChart data={distribution} />
              <p className="mt-4 text-sm text-gray-500 text-center">Distribuição dos valores de glicemia por faixa</p>
            </div>

            {/* By Type */}
            <div role="tabpanel" id="bytype-panel" aria-labelledby="bytype-tab" className={activeTab === 'bytype' ? 'block' : 'hidden'}>
              <ByTypeChart data={byType} />
              <p className="mt-4 text-sm text-gray-500 text-center">Barras = média | Linhas = mínimo/máximo por tipo de medição</p>
            </div>

            {/* Weekly Heatmap */}
            <div role="tabpanel" id="weekly-panel" aria-labelledby="weekly-tab" className={activeTab === 'weekly' ? 'block' : 'hidden'}>
              <WeeklyHeatmap data={weekly} />
              <p className="mt-4 text-sm text-gray-500 text-center">Heatmap de média glicêmica por dia da semana e hora</p>
            </div>

            {/* All measurements */}
            <div role="tabpanel" id="all-panel" aria-labelledby="all-tab" className={activeTab === 'all' ? 'block' : 'hidden'}>
              <div className="flex items-center justify-between gap-3 mb-4">
                <h3 className="text-lg font-semibold text-gray-900">Todas as medicações</h3>
                <select
                  value={measurementSort}
                  onChange={event => setMeasurementSort(event.target.value as any)}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm"
                >
                  <option value="date-desc">Data mais recente</option>
                  <option value="date-asc">Data mais antiga</option>
                  <option value="type-asc">Tipo</option>
                  <option value="glucose-desc">Maior glicemia</option>
                  <option value="glucose-asc">Menor glicemia</option>
                </select>
              </div>
              <div className="space-y-3 max-h-[520px] overflow-y-auto">
                {measurements.map(m => (
                  <div key={m.id} className="p-4 border border-gray-200 rounded-lg bg-white">
                    <div className="flex items-start justify-between gap-4">
                      <div>
                        <p className="font-semibold text-gray-900">{m.date} às {m.time.slice(0, 5)} — {m.type}</p>
                        <p className="text-blue-700 font-bold">{m.glucose} mg/dL</p>
                        {m.notes && <p className="text-sm text-gray-600 mt-1">Observações: {m.notes}</p>}
                      </div>
                      <div className="flex gap-2">
                        <button
                          onClick={() => handleEdit(m)}
                          className="px-3 py-1.5 text-sm border border-gray-300 rounded-lg hover:bg-gray-50"
                        >
                          Editar
                        </button>
                        <button
                          onClick={() => handleDelete(m.id)}
                          className="px-3 py-1.5 text-sm border border-red-300 text-red-700 rounded-lg hover:bg-red-50"
                        >
                          Excluir
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
                {measurements.length === 0 && (
                  <p className="text-gray-500 text-center py-8">Nenhuma medição no período</p>
                )}
              </div>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
