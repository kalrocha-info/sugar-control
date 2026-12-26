import { cn } from '../../lib/utils';
import type { ActiveScaleSummary, ClinicalBand } from '../../lib/api';

interface WeeklyHeatmapProps {
  data: Array<{
    dow: number;
    hour: number;
    avg_glucose: number;
    count: number;
    classification: ClinicalBand;
  }>;
  /** Escala ativa: a legenda e as cores vêm das suas faixas. */
  scale?: ActiveScaleSummary | null;
  className?: string;
}

const dayLabels = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

export function WeeklyHeatmap({ data, scale, className }: WeeklyHeatmapProps) {
  if (!data.length) return <div className={cn('h-64 flex items-center justify-center text-gray-500', className)}>Sem dados</div>;

  const dataMap = new Map<string, WeeklyHeatmapProps['data'][number]>();
  data.forEach((d) => {
    dataMap.set(`${d.dow}-${d.hour}`, d);
  });

  const hours = Array.from({ length: 24 }, (_, i) => i);
  const bands = scale?.bands ?? [];

  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className="w-full min-w-[900px] border-collapse">
        <thead>
          <tr>
            <th className="w-16 text-left text-xs font-medium text-gray-500 px-2 py-1">Hora</th>
            {dayLabels.map((day) => (
              <th key={day} className="w-24 text-center text-xs font-medium text-gray-500 px-1 py-1">{day}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {hours.map((hour) => (
            <tr key={hour}>
              <td className="w-16 text-xs text-gray-600 px-2 py-1 font-mono">{String(hour).padStart(2, '0')}:00</td>
              {dayLabels.map((_, dow) => {
                const key = `${dow}-${hour}`;
                const cell = dataMap.get(key);
                if (!cell) {
                  return (
                    <td key={key} className="w-24 h-8 border border-gray-100 bg-gray-50" />
                  );
                }
                const band = cell.classification;
                return (
                  <td
                    key={key}
                    className="w-24 h-8 border border-gray-200 text-xs font-medium text-center px-1 py-0.5 text-white"
                    style={{ backgroundColor: band.color }}
                    title={`${dayLabels[dow]} ${String(hour).padStart(2, '0')}:00 - Média: ${Math.round(cell.avg_glucose * 10) / 10} mg/dL (${cell.count} medições) - ${band.label} (${band.severity})`}
                  >
                    {Math.round(cell.avg_glucose)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {bands.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mt-3 text-xs text-gray-600">
          <span>Legenda{scale ? ` (${scale.name})` : ''}:</span>
          {bands.map((band) => (
            <div key={band.index} className="flex items-center gap-2">
              <span
                className="inline-block w-6 h-4 rounded"
                style={{ backgroundColor: band.color }}
              />
              <span>{band.label} ({band.range})</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
