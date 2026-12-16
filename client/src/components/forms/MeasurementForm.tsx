import { useState } from 'react';
import type { Measurement, MeasurementType } from '../../lib/api';
import { fetchJson } from '../../lib/api';
import { toLocalDateString, toLocalTimeString } from '../../lib/utils';
import {
  applyDateMask,
  applyTimeMask,
  formatIsoToBrDate,
  getBrDateError,
  getTimeError,
  parseBrDateToIso,
} from '../../lib/dateTimeMask';

interface MeasurementFormProps {
  types: MeasurementType[];
  onSuccess: () => void;
  initialDate?: string;
  initialTime?: string;
  measurement?: Measurement | null;
  onCancel?: () => void;
}

export function MeasurementForm({
  types,
  onSuccess,
  initialDate,
  initialTime,
  measurement,
  onCancel,
}: MeasurementFormProps) {
  const isEditing = Boolean(measurement);
  const [formData, setFormData] = useState(() => ({
    date: formatIsoToBrDate(measurement?.date || initialDate || toLocalDateString()),
    time: measurement?.time ? measurement.time.slice(0, 5) : initialTime || toLocalTimeString(),
    type: measurement?.type || types[0]?.name || '',
    glucose: measurement ? String(measurement.glucose) : '',
    notes: measurement?.notes || '',
  }));
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  const handleDateChange = (raw: string) => {
    const res = applyDateMask(formData.date, raw);
    if (res.blocked) {
      setErrors(prev => ({ ...prev, date: res.error || 'Data fora do padrão dd/mm/aaaa.' }));
      return;
    }
    setFormData(prev => ({ ...prev, date: res.value }));
    setErrors(prev => {
      const next = { ...prev };
      delete next.date;
      return next;
    });
  };

  const handleTimeChange = (raw: string) => {
    const res = applyTimeMask(formData.time, raw);
    if (res.blocked) {
      setErrors(prev => ({ ...prev, time: res.error || 'Hora fora do padrão HH:mm.' }));
      return;
    }
    setFormData(prev => ({ ...prev, time: res.value }));
    setErrors(prev => {
      const next = { ...prev };
      delete next.time;
      return next;
    });
  };

  const validate = () => {
    const newErrors: Record<string, string> = {};
    const dateErr = getBrDateError(formData.date);
    if (dateErr) newErrors.date = dateErr;
    const timeErr = getTimeError(formData.time);
    if (timeErr) newErrors.time = timeErr;
    if (!formData.type) newErrors.type = 'Tipo é obrigatório';
    if (!formData.glucose) newErrors.glucose = 'Glicemia é obrigatória';
    else {
      const val = Number(formData.glucose);
      if (!Number.isInteger(val) || val < 20 || val > 600) {
        newErrors.glucose = 'Valor deve ser inteiro entre 20 e 600 mg/dL';
      }
    }
    setErrors(newErrors);
    return Object.keys(newErrors).length === 0;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!validate()) return;

    const isoDate = parseBrDateToIso(formData.date);
    if (!isoDate) return;

    setLoading(true);
    try {
      await fetchJson(isEditing && measurement ? `/measurements/${measurement.id}` : '/measurements', {
        method: isEditing ? 'PUT' : 'POST',
        body: JSON.stringify({
          date: isoDate,
          time: formData.time,
          type: formData.type,
          glucose: Number(formData.glucose),
          notes: formData.notes || undefined,
        }),
      });
      onSuccess();
      if (!isEditing) {
        setFormData(prev => ({
          ...prev,
          date: formatIsoToBrDate(toLocalDateString()),
          time: toLocalTimeString(),
          glucose: '',
          notes: '',
        }));
      }
    } catch (err) {
      setErrors({ submit: err instanceof Error ? err.message : 'Erro ao salvar' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="bg-white rounded-xl border border-gray-200 p-5 shadow-sm space-y-4">
      <div className="flex items-center justify-between">
        <h2 className="text-lg font-semibold text-gray-900">
          {isEditing ? 'Editar Medição' : 'Nova Medição'}
        </h2>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="text-sm text-gray-500 hover:text-gray-700"
          >
            Cancelar
          </button>
        )}
      </div>

      {errors.submit && (
        <div className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg p-3">{errors.submit}</div>
      )}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Data (dd/mm/aaaa)</label>
          <input
            type="text"
            inputMode="numeric"
            placeholder="dd/mm/aaaa"
            value={formData.date}
            onChange={e => handleDateChange(e.target.value)}
            onBlur={() => {
              const err = getBrDateError(formData.date);
              if (err) setErrors(prev => ({ ...prev, date: err }));
            }}
            className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${errors.date ? 'border-red-500 bg-red-50' : ''}`}
          />
          {errors.date && (
            <p role="alert" className="mt-1 text-xs text-red-600 font-medium">{errors.date}</p>
          )}
        </div>

        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Hora (HH:mm)</label>
          <input
            type="text"
            inputMode="numeric"
            placeholder="HH:mm"
            value={formData.time}
            onChange={e => handleTimeChange(e.target.value)}
            onBlur={() => {
              const err = getTimeError(formData.time);
              if (err) setErrors(prev => ({ ...prev, time: err }));
            }}
            className={`w-full px-3 py-2 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 ${errors.time ? 'border-red-500 bg-red-50' : ''}`}
          />
          {errors.time && (
            <p role="alert" className="mt-1 text-xs text-red-600 font-medium">{errors.time}</p>
          )}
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
