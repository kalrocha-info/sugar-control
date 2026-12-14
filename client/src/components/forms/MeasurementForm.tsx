import { useState } from 'react';
import type { MeasurementType } from '../../lib/api';

interface MeasurementFormProps {
  types: MeasurementType[];
  onSuccess: () => void;
  initialDate?: string;
  initialTime?: string;
}

export function MeasurementForm({ types, onSuccess, initialDate, initialTime }: MeasurementFormProps) {
  const [formData, setFormData] = useState({
    date: initialDate || new Date().toISOString().split('T')[0],
    time: initialTime || new Date().toTimeString().slice(0, 5),
    type: types[0]?.name || '',
    glucose: '',
    notes: '',
  });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  const validate = () => {
    const newErrors: Record<string, string> = {};
    if (!formData.date) newErrors.date = 'Data é obrigatória';
    if (!formData.time) newErrors.time = 'Hora é obrigatória';
    if (!formData.type) newErrors.type = 'Tipo é obrigatório';
    if (!formData.glucose) newErrors.glucose = 'Glicemia é obrigatória';
    else {
      const val = Number(formData.glucose);
      if (val < 20 || val > 600) newErrors.glucose = 'Valor deve estar entre 20 e 600 mg/dL';
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const isElectron = typeof window !== 'undefined' && (window.navigator?.userAgent?.includes('Electron') || (window as any).process?.type === 'renderer');
  const API_BASE = isElectron ? 'http://localhost:3001/api' : '/api';

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    setLoading(true);
    try {
      const response = await fetch(`${API_BASE}/measurements`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          date: formData.date,
          time: formData.time,
          type: formData.type,
          glucose: Number(formData.glucose),
          notes: formData.notes || undefined,
        }),
      });
      if (!response.ok) throw new Error('Erro ao salvar');
      onSuccess();
      setFormData(prev => ({
        ...prev,
        glucose: '',
        notes: '',
        time: new Date().toTimeString().slice(0, 5),
      }));
    } catch (err) {
      setErrors({ submit: err instanceof Error ? err.message : 'Erro ao salvar' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-4">
      <h2 className="text-lg font-semibold text-gray-900">Nova Medição</h2>

      {errors.submit && (
        <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-3">{errors.submit}</div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Data</label>
          <input
            type="date"
            value={formData.date}
            onChange={e => setFormData(prev => ({ ...prev, date: e.target.value }))}
            className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${errors.date ? 'border-red-500' : ''}`}
          />
          {errors.date && <p className="mt-1 text-xs text-red-600">{errors.date}</p>}
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Hora</label>
          <input
            type="time"
            value={formData.time}
            onChange={e => setFormData(prev => ({ ...prev, time: e.target.value }))}
            className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${errors.time ? 'border-red-500' : ''}`}
          />
          {errors.time && <p className="mt-1 text-xs text-red-600">{errors.time}</p>}
        </div>
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">Tipo de Medição</label>
        <select
          value={formData.type}
          onChange={e => setFormData(prev => ({ ...prev, type: e.target.value }))}
          className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${errors.type ? 'border-red-500' : ''}`}
        >
          {types.map(t => (
            <option key={t.id} value={t.name}>{t.name}</option>
          ))}
        </select>
        {errors.type && <p className="mt-1 text-xs text-red-600">{errors.type}</p>}
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">Glicemia (mg/dL)</label>
        <input
          type="number"
          min="20"
          max="600"
          value={formData.glucose}
          onChange={e => setFormData(prev => ({ ...prev, glucose: e.target.value }))}
          placeholder="Ex: 120"
          className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${errors.glucose ? 'border-red-500' : ''}`}
        />
        {errors.glucose && <p className="mt-1 text-xs text-red-600">{errors.glucose}</p>}
      </div>

      <div>
        <label className="block text-sm font-medium text-gray-700 mb-1">Observações (opcional)</label>
        <textarea
          value={formData.notes}
          onChange={e => setFormData(prev => ({ ...prev, notes: e.target.value }))}
          rows={2}
          placeholder="Observações sobre a medição..."
          className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500"
        />
      </div>

      <button
        type="submit"
        disabled={loading}
        className="w-full py-2.5 bg-blue-600 text-white font-medium rounded-lg hover:bg-blue-700 focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
      >
        {loading ? 'Salvando...' : 'Salvar Medição'}
      </button>
    </form>
  );
}
