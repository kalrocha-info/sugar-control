import { useState } from 'react';
import { toLocalDateString } from '../../lib/utils';

interface DateRangePickerProps {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}

export function DateRangePicker({ from, to, onChange }: DateRangePickerProps) {
  const [todayMax] = useState(() => toLocalDateString());
  const defaultPresets = [
    { label: 'Últimos 7 dias', days: 7 },
    { label: 'Últimos 30 dias', days: 30 },
    { label: 'Últimos 90 dias', days: 90 },
    { label: 'Este mês', days: 0, isMonth: true },
    { label: 'Mês passado', days: 0, isLastMonth: true },
  ];

  const handlePreset = (days: number, isMonth = false, isLastMonth = false) => {
    const today = new Date();
    let newFrom: Date;
    let newTo: Date = today;

    if (isMonth) {
      newFrom = new Date(today.getFullYear(), today.getMonth(), 1);
    } else if (isLastMonth) {
      newFrom = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      newTo = new Date(today.getFullYear(), today.getMonth(), 0);
    } else {
      newFrom = new Date(today);
      newFrom.setDate(today.getDate() - days);
    }

    onChange(
      toLocalDateString(newFrom),
      toLocalDateString(newTo)
    );
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm space-y-3">
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">De</label>
          <input
            type="date"
            value={from}
            onChange={e => onChange(e.target.value, to)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm"
            max={to || undefined}
          />
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Até</label>
          <input
            type="date"
            value={to}
            onChange={e => onChange(from, e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm"
            min={from || undefined}
            max={todayMax}
          />
        </div>
      </div>

      <div className="flex flex-wrap gap-2 pt-1">
        {defaultPresets.map((preset, i) => (
          <button
            key={i}
            type="button"
            onClick={() => handlePreset(preset.days, preset.isMonth, preset.isLastMonth)}
            className="px-3 py-1.5 text-xs font-medium text-gray-700 bg-gray-100 border border-gray-200 rounded-lg hover:bg-gray-200 transition-colors"
          >
            {preset.label}
          </button>
        ))}
      </div>
    </div>
  );
}
