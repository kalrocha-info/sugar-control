import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Cell,
} from 'recharts';
import type { ClinicalBand } from '../../lib/api';

interface DistributionChartProps {
  /** As 9 faixas da escala ativa, com contagem (rótulos/cores da API). */
  data: Array<ClinicalBand & { count: number }>;
  className?: string;
}

export function DistributionChart({ data, className }: DistributionChartProps) {
  if (!data.length) return <div className={`h-64 flex items-center justify-center text-gray-500 ${className || ''}`}>Sem dados</div>;

  return (
    <div className={`w-full ${className || ''}`}>
      <div className="h-64">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" horizontal={true} vertical={false} />
            <XAxis
              dataKey="range"
              tick={{ fontSize: 11, fill: '#6b7280' }}
              axisLine={{ stroke: '#e5e7eb' }}
              tickLine={false}
            />
            <YAxis
              tick={{ fontSize: 11, fill: '#6b7280' }}
              axisLine={false}
              tickLine={false}
              domain={['auto', 'auto']}
            />
            <Tooltip
              contentStyle={{ backgroundColor: '#fff', border: '1px solid #e5e7eb', borderRadius: '8px', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
              labelFormatter={(_label, payload) => {
                const band = payload?.[0]?.payload as (ClinicalBand & { count: number }) | undefined;
                return band ? `${band.label} (${band.severity}) · ${band.range} mg/dL` : '';
              }}
              formatter={(value) => [`${value ?? 0} medições`, 'Contagem']}
            />
            <Bar dataKey="count" radius={[4, 4, 0, 0]}>
              {data.map((entry) => (
                <Cell key={`cell-${entry.index}`} fill={entry.color} />
              ))}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <ul className="mt-3 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1 text-xs text-gray-600">
        {data.map((band) => (
          <li key={band.index} className="flex items-center gap-2">
            <span className="inline-block w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: band.color }} />
            <span>{band.label} ({band.range}): {band.count}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
