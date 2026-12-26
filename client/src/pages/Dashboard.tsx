import { useCallback, useEffect, useState } from 'react';
import { StatCard, MeasurementCard } from '../components/ui/StatCard';
import { TrendsChart } from '../components/charts/TrendsChart';
import { DistributionChart } from '../components/charts/DistributionChart';
import { ByTypeChart } from '../components/charts/ByTypeChart';
import { WeeklyHeatmap } from '../components/charts/WeeklyHeatmap';
import { MeasurementForm } from '../components/forms/MeasurementForm';
import { DateRangePicker } from '../components/forms/DateRangePicker';
import { SettingsPanel } from '../components/settings/SettingsPanel';
import {
  fetchJson,
  type ByTypeResponse,
  type DashboardSummary,
  type DistributionResponse,
  type Measurement,
  type MeasurementType,
  type TrendsResponse,
  type WeeklyResponse,
} from '../lib/api';
import {
  cn,
  formatDate,
  getHbA1cColor,
  getHbA1cLabel,
  MEDICAL_DISCLAIMER,
  toLocalDateString,
} from '../lib/utils';

export function Dashboard() {
  const [summary, setSummary] = useState<DashboardSummary | null>(null);
  const [measurements, setMeasurements] = useState<Measurement[]>([]);
  const [types, setTypes] = useState<MeasurementType[]>([]);
  const [trends, setTrends] = useState<TrendsResponse['data']>([]);
  const [distribution, setDistribution] = useState<DistributionResponse['data']>([]);
  const [byType, setByType] = useState<ByTypeResponse['data']>([]);
  const [weekly, setWeekly] = useState<WeeklyResponse['data']>([]);
  const [from, setFrom] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() - 30);
    return toLocalDateString(d);
  });
  const [to, setTo] = useState(() => toLocalDateString());
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);
  const [editingMeasurement, setEditingMeasurement] = useState<Measurement | null>(null);
  const [activeTab, setActiveTab] = useState<'overview' | 'trends' | 'distribution' | 'bytype' | 'weekly' | 'all' | 'settings'>('overview');
  const [trendInterval, setTrendInterval] = useState<'hour' | 'day' | 'week' | 'month' | 'year'>('day');
  const [trendChartType, setTrendChartType] = useState<'line' | 'bar'>('line');
  const [measurementSort, setMeasurementSort] = useState<'date-desc' | 'date-asc' | 'type-asc' | 'glucose-desc' | 'glucose-asc'>('date-desc');

  const fetchData = useCallback(async () => {
    try {
      const [sortBy, sortDirection] = measurementSort.split('-');
      const sortByParam = sortBy === 'glucose' ? 'glucose' : sortBy === 'type' ? 'type' : 'date';
      const sortParam = sortDirection;
      const rangeParams = new URLSearchParams();
      if (from) rangeParams.set('from', from);
      if (to) rangeParams.set('to', to);
      const rangeQuery = rangeParams.toString();
      const rangeSuffix = rangeQuery ? `?${rangeQuery}` : '';
      const listParams = new URLSearchParams(rangeParams);
      listParams.set('limit', '1000');
      listParams.set('sort_by', sortByParam);
      listParams.set('sort', sortParam);
      const trendParams = new URLSearchParams(rangeParams);
      trendParams.set('interval', trendInterval);

      const [s, m, t, tr, d, bt, w] = await Promise.all([
        fetchJson<DashboardSummary>(`/dashboard/summary${rangeSuffix}`),
        fetchJson<{ data: Measurement[] }>(`/measurements?${listParams.toString()}`),
        fetchJson<MeasurementType[]>(`/types`),
        fetchJson<TrendsResponse>(`/dashboard/trends?${trendParams.toString()}`),
        fetchJson<DistributionResponse>(`/dashboard/distribution${rangeSuffix}`),
        fetchJson<ByTypeResponse>(`/dashboard/by-type${rangeSuffix}`),
        fetchJson<WeeklyResponse>(`/dashboard/weekly${rangeSuffix}`),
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
  }, [from, to, trendInterval, measurementSort]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const handleDateChange = (newFrom: string, newTo: string) => {
    setFrom(newFrom);
    setTo(newTo);
  };

  const handleMeasurementSaved = () => {
    void fetchData();
    setShowForm(false);
  };

  const handleDelete = async (id: number) => {
    if (!confirm('Excluir esta medição?')) return;
    try {
      await fetchJson<{ ok: boolean }>(`/measurements/${id}`, { method: 'DELETE' });
      await fetchData();
    } catch (err) {
      alert(`Erro ao excluir: ${err instanceof Error ? err.message : 'Erro desconhecido'}`);
    }
  };

  const handleEdit = (measurement: Measurement) => {
    setShowForm(false);
    setEditingMeasurement(measurement);
  };

  const handleEditSaved = () => {
    setEditingMeasurement(null);
    void fetchData();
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
          <div className="flex flex-wrap items-center justify-between gap-3 py-2 min-h-16">
            <h1 className="text-2xl font-bold text-gray-900">Sugar Control</h1>
            <div className="flex flex-wrap items-center gap-3">
              <DateRangePicker from={from} to={to} onChange={handleDateChange} />
              <button
                onClick={() => {
                  setEditingMeasurement(null);
                  setShowForm(!showForm);
                }}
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

        {editingMeasurement && (
          <div className="mb-6 animate-slide-down">
            <MeasurementForm
              key={editingMeasurement.id}
              types={types}
              measurement={editingMeasurement}
              onSuccess={handleEditSaved}
              onCancel={() => setEditingMeasurement(null)}
            />
          </div>
        )}

        {/* Summary Cards */}
        {summary && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <StatCard title="Total de Medições" value={summary.total} />
            <StatCard title="Média Glicemia" value={`${summary.avg_glucose} mg/dL`} />
            <StatCard title="Dias com Medições" value={summary.days_with_measurements} />
            <StatCard title="Média Medições/Dia" value={summary.avg_measurements_per_day} />
            <StatCard
              title="Média Glicemia/Dia"
              value={`${summary.avg_daily_glucose} mg/dL`}
              subtitle="Média das médias diárias"
            />
            <StatCard
              title="HbA1c Estimada"
              value={summary.hba1c_estimated !== null ? `${summary.hba1c_estimated}%` : '—'}
              subtitle={summary.hba1c_estimated !== null ? getHbA1cLabel(summary.hba1c_estimated) : undefined}
            >
              <span className={cn('inline-block mt-1 px-2 py-0.5 text-xs font-medium rounded-full', getHbA1cColor(summary.hba1c_estimated))}>
                {getHbA1cLabel(summary.hba1c_estimated)}
              </span>
            </StatCard>
            <StatCard
              title="% no Alvo"
              value={`${summary.pct_in_target}%`}
              subtitle={`Escala ativa: ${summary.active_scale.name} · ${summary.in_target_count} de ${summary.total} medições`}
            />
            <StatCard
              title="Alertas"
              value={summary.alerts.hypoglycemia.total + summary.alerts.hyperglycemia.total}
              subtitle={`Hipoglicemia: ${summary.alerts.hypoglycemia.total} · Hiperglicemia: ${summary.alerts.hyperglycemia.total}`}
            />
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
                { id: 'settings', label: 'Configurações' },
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
                      <MeasurementCard key={m.id} measurement={m} scale={summary?.active_scale} onDelete={handleDelete} />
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
              <WeeklyHeatmap data={weekly} scale={summary?.active_scale} />
              <p className="mt-4 text-sm text-gray-500 text-center">Heatmap de média glicêmica por dia da semana e hora</p>
            </div>

            {/* All measurements */}
            <div role="tabpanel" id="all-panel" aria-labelledby="all-tab" className={activeTab === 'all' ? 'block' : 'hidden'}>
              <div className="flex items-center justify-between gap-3 mb-4">
                <h3 className="text-lg font-semibold text-gray-900">Todas as medições</h3>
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
                        <p className="font-semibold text-gray-900">{formatDate(m.date)} às {m.time.slice(0, 5)} — {m.type}</p>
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
            {/* Settings */}
            <div role="tabpanel" id="settings-panel" aria-labelledby="settings-tab" className={activeTab === 'settings' ? 'block' : 'hidden'}>
              <SettingsPanel onDataChanged={() => void fetchData()} />
            </div>
          </div>
        </div>
        <footer className="mt-6 text-center text-xs text-gray-500">
          {MEDICAL_DISCLAIMER}
        </footer>
      </main>
    </div>
  );
}
