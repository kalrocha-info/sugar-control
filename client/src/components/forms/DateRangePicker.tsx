import { useState } from 'react';
import { toLocalDateString } from '../../lib/utils';
import {
  applyDateMask,
  formatIsoToBrDate,
  getBrDateError,
  parseBrDateToIso,
} from '../../lib/dateTimeMask';

interface DateRangePickerProps {
  from: string;
  to: string;
  onChange: (from: string, to: string) => void;
}

export function DateRangePicker({ from, to, onChange }: DateRangePickerProps) {
  const [singleDayInput, setSingleDayInput] = useState(() =>
    from && to && from === to ? formatIsoToBrDate(from) : ''
  );
  const [fromInput, setFromInput] = useState(() => formatIsoToBrDate(from));
  const [toInput, setToInput] = useState(() => formatIsoToBrDate(to));
  const [fieldErrors, setFieldErrors] = useState<{
    single?: string;
    from?: string;
    to?: string;
  }>({});

  const defaultPresets = [
    { label: 'Hoje', isToday: true },
    { label: 'Últimos 7 dias', days: 7 },
    { label: 'Últimos 30 dias', days: 30 },
    { label: 'Últimos 90 dias', days: 90 },
    { label: 'Este mês', isMonth: true },
    { label: 'Mês passado', isLastMonth: true },
  ];

  const handleSingleDayChange = (raw: string) => {
    const res = applyDateMask(singleDayInput, raw);
    if (res.blocked) {
      setFieldErrors(prev => ({
        ...prev,
        single: res.error || 'Data fora do padrão dd/mm/aaaa.',
      }));
      return;
    }
    setSingleDayInput(res.value);
    setFieldErrors(prev => ({ ...prev, single: undefined }));

    if (!res.value) {
      const fromIso = parseBrDateToIso(fromInput) || '';
      const toIso = parseBrDateToIso(toInput) || '';
      onChange(fromIso, toIso);
      return;
    }

    if (res.value.length === 10) {
      const iso = parseBrDateToIso(res.value);
      if (iso) {
        setFromInput('');
        setToInput('');
        setFieldErrors({});
        onChange(iso, iso);
      } else {
        setFieldErrors(prev => ({
          ...prev,
          single: getBrDateError(res.value) || 'Data inválida.',
        }));
      }
    }
  };

  const handleRangeChange = (target: 'from' | 'to', raw: string) => {
    const prevValue = target === 'from' ? fromInput : toInput;
    const res = applyDateMask(prevValue, raw);
    if (res.blocked) {
      setFieldErrors(prev => ({
        ...prev,
        [target]: res.error || 'Data fora do padrão dd/mm/aaaa.',
      }));
      return;
    }

    const nextFromInput = target === 'from' ? res.value : fromInput;
    const nextToInput = target === 'to' ? res.value : toInput;
    if (target === 'from') setFromInput(res.value);
    else setToInput(res.value);

    setFieldErrors(prev => ({ ...prev, [target]: undefined }));

    if ((nextFromInput && nextFromInput.length < 10) || (nextToInput && nextToInput.length < 10)) {
      return;
    }

    const nextFromIso = nextFromInput ? parseBrDateToIso(nextFromInput) : '';
    const nextToIso = nextToInput ? parseBrDateToIso(nextToInput) : '';
    if ((nextFromInput && !nextFromIso) || (nextToInput && !nextToIso)) {
      return;
    }
    if (nextFromIso && nextToIso && nextFromIso > nextToIso) {
      setFieldErrors(prev => ({
        ...prev,
        from: "A data inicial ('De') não pode ser posterior à final ('Até').",
      }));
      return;
    }

    setSingleDayInput('');
    onChange(nextFromIso || '', nextToIso || '');
  };

  const handlePreset = (opts: {
    days?: number;
    isToday?: boolean;
    isMonth?: boolean;
    isLastMonth?: boolean;
  }) => {
    const today = new Date();
    let newFrom: Date;
    let newTo: Date = today;

    if (opts.isToday) {
      const todayIso = toLocalDateString(today);
      const todayBr = formatIsoToBrDate(todayIso);
      setSingleDayInput(todayBr);
      setFromInput('');
      setToInput('');
      setFieldErrors({});
      onChange(todayIso, todayIso);
      return;
    }

    if (opts.isMonth) {
      newFrom = new Date(today.getFullYear(), today.getMonth(), 1);
    } else if (opts.isLastMonth) {
      newFrom = new Date(today.getFullYear(), today.getMonth() - 1, 1);
      newTo = new Date(today.getFullYear(), today.getMonth(), 0);
    } else {
      newFrom = new Date(today);
      newFrom.setDate(today.getDate() - (opts.days || 0));
    }

    const fromIso = toLocalDateString(newFrom);
    const toIso = toLocalDateString(newTo);
    setSingleDayInput('');
    setFromInput(formatIsoToBrDate(fromIso));
    setToInput(formatIsoToBrDate(toIso));
    setFieldErrors({});
    onChange(fromIso, toIso);
  };

  const handleClear = () => {
    setSingleDayInput('');
    setFromInput('');
    setToInput('');
    setFieldErrors({});
    onChange('', '');
  };

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-3 shadow-sm space-y-2">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Dia (1 dia)</label>
          <input
            type="text"
            inputMode="numeric"
            placeholder="dd/mm/aaaa"
            value={singleDayInput}
            onChange={e => handleSingleDayChange(e.target.value)}
            onBlur={() => {
              if (singleDayInput) {
                const err = getBrDateError(singleDayInput);
                if (err) setFieldErrors(prev => ({ ...prev, single: err }));
              }
            }}
            className={`w-full px-2.5 py-1.5 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm ${
              fieldErrors.single ? 'border-red-500 bg-red-50' : 'border-gray-300'
            }`}
          />
          {fieldErrors.single && (
            <p role="alert" className="mt-1 text-xs text-red-600 font-medium">{fieldErrors.single}</p>
          )}
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">De</label>
          <input
            type="text"
            inputMode="numeric"
            placeholder="dd/mm/aaaa"
            value={fromInput}
            onChange={e => handleRangeChange('from', e.target.value)}
            onBlur={() => {
              if (fromInput) {
                const err = getBrDateError(fromInput);
                if (err) setFieldErrors(prev => ({ ...prev, from: err }));
              }
            }}
            className={`w-full px-2.5 py-1.5 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm ${
              fieldErrors.from ? 'border-red-500 bg-red-50' : 'border-gray-300'
            }`}
          />
          {fieldErrors.from && (
            <p role="alert" className="mt-1 text-xs text-red-600 font-medium">{fieldErrors.from}</p>
          )}
        </div>
        <div>
          <label className="block text-xs font-medium text-gray-500 mb-1">Até</label>
          <input
            type="text"
            inputMode="numeric"
            placeholder="dd/mm/aaaa"
            value={toInput}
            onChange={e => handleRangeChange('to', e.target.value)}
            onBlur={() => {
              if (toInput) {
                const err = getBrDateError(toInput);
                if (err) setFieldErrors(prev => ({ ...prev, to: err }));
              }
            }}
            className={`w-full px-2.5 py-1.5 border rounded-lg focus:ring-2 focus:ring-blue-500 focus:border-blue-500 text-sm ${
              fieldErrors.to ? 'border-red-500 bg-red-50' : 'border-gray-300'
            }`}
          />
          {fieldErrors.to && (
            <p role="alert" className="mt-1 text-xs text-red-600 font-medium">{fieldErrors.to}</p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap gap-1.5 pt-0.5">
        {defaultPresets.map((preset, i) => (
          <button
            key={i}
            type="button"
            onClick={() => handlePreset(preset)}
            className="px-2.5 py-1 text-xs font-medium text-gray-700 bg-gray-100 border border-gray-200 rounded-lg hover:bg-gray-200 transition-colors"
          >
            {preset.label}
          </button>
        ))}
        <button
          type="button"
          onClick={handleClear}
          className="px-2.5 py-1 text-xs font-medium text-gray-600 bg-white border border-gray-200 rounded-lg hover:bg-gray-100 transition-colors"
        >
          Limpar
        </button>
      </div>
    </div>
  );
}
