'use client';

import { cn } from '../../lib/utils';

interface WeeklyHeatmapProps {
  data: Array<{ dow: number; hour: number; avg_glucose: number; count: number }>;
  className?: string;
}

const dayLabels = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

function getHeatColor(glucose: number): string {
  if (glucose < 70) return 'bg-red-600';
  if (glucose <= 100) return 'bg-green-500';
  if (glucose <= 140) return 'bg-yellow-400';
  if (glucose <= 180) return 'bg-orange-500';
  if (glucose <= 250) return 'bg-red-500';
  return 'bg-red-700';
}

function getHeatColorText(glucose: number): string {
  if (glucose < 70) return 'text-white';
  if (glucose <= 100) return 'text-white';
  if (glucose <= 140) return 'text-gray-900';
  if (glucose <= 180) return 'text-white';
  if (glucose <= 250) return 'text-white';
  return 'text-white';
}

export function WeeklyHeatmap({ data, className }: WeeklyHeatmapProps) {
  if (!data.length) return <div className={cn('h-64 flex items-center justify-center text-gray-500', className)}>Sem dados</div>;

  // Create a map for quick lookup
  const dataMap = new Map<string, { avg: number; count: number }>();
  data.forEach(d => {
    dataMap.set(`${d.dow}-${d.hour}`, { avg: d.avg_glucose, count: d.count });
  });

  const hours = Array.from({ length: 24 }, (_, i) => i);

  return (
    <div className={cn('overflow-x-auto', className)}>
      <table className="w-full min-w-[900px] border-collapse">
        <thead>
          <tr>
            <th className="w-16 text-left text-xs font-medium text-gray-500 px-2 py-1">Hora</th>
            {dayLabels.map(day => (
              <th key={day} className="w-24 text-center text-xs font-medium text-gray-500 px-1 py-1">{day}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {hours.map(hour => (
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
                return (
                  <td
                    key={key}
                    className={`w-24 h-8 border border-gray-200 text-xs font-medium text-center px-1 py-0.5 ${getHeatColor(cell.avg)} ${getHeatColorText(cell.avg)}`}
                    title={`${dayLabels[dow]} ${String(hour).padStart(2, '0')}:00 - Média: ${Math.round(cell.avg * 10) / 10} mg/dL (${cell.count} medições)`}
                  >
                    {Math.round(cell.avg)}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-4 mt-3 text-xs text-gray-600">
        <span>Legenda:</span>
        <div className="flex items-center gap-2">
          <span className="inline-block w-6 h-4 bg-red-600 rounded" />
          <span>Hipoglicemia (&lt;70)</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-block w-6 h-4 bg-green-500 rounded" />
          <span>Normal (70-100)</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-block w-6 h-4 bg-yellow-400 rounded" />
          <span>Elevado (101-140)</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-block w-6 h-4 bg-orange-500 rounded" />
          <span>Muito elevado (141-180)</span>
        </div>
        <div className="flex items-center gap-2">
          <span className="inline-block w-6 h-4 bg-red-500 rounded" />
          <span>Crítico (&gt;180)</span>
        </div>
      </div>
    </div>
  );
}