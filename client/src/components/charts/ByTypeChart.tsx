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

interface ByTypeChartProps {
  data: Array<{
    type: string;
    display_order: number;
    count: number;
    avg_glucose: number;
    min_glucose: number;
    max_glucose: number;
    values: number[];
  }>;
  className?: string;
}

const typeColors: Record<string, string> = {
  'Jejum': '#2563eb',
  '2 hr após café': '#4f46e5',
  'Almoço': '#16a34a',
  '2 hr após almoço': '#059669',
  'Almoço (2hr após)': '#059669',
  'Jantar': '#ca8a04',
  '2 hr após jantar': '#ea580c',
  'Ceia': '#9333ea',
  'Madrugada': '#6b7280',
  'Controlo': '#475569',
};

export function ByTypeChart({ data, className }: ByTypeChartProps) {
  if (!data.length) return <div className={`h-64 flex items-center justify-center text-gray-500 ${className || ''}`}>Sem dados</div>;

  const chartData = data.map(d => ({
    type: d.type,
    avg: Math.round(d.avg_glucose * 10) / 10,
    min: d.min_glucose,
    max: d.max_glucose,
    count: d.count,
    color: typeColors[d.type] || '#6b7280',
  }));

  return (
    <div className={`w-full h-64 ${className || ''}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={chartData} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" horizontal={true} vertical={false} />
          <XAxis
            dataKey="type"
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
            labelFormatter={(v: any) => v}
            formatter={(value: any, name: any) => {
              if (name === 'avg') return [value !== undefined ? `${value} mg/dL` : '', 'Média'];
              if (name === 'min') return [value !== undefined ? `${value} mg/dL` : '', 'Mínimo'];
              if (name === 'max') return [value !== undefined ? `${value} mg/dL` : '', 'Máximo'];
              return [value !== undefined ? `${value}` : '', name];
            }}
          />
          <Bar dataKey="avg" radius={[4, 4, 0, 0]} name="Média">
            {chartData.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={entry.color} />
            ))}
          </Bar>
          <Bar dataKey="min" name="Mínimo" stroke="#9ca3af" strokeWidth={1} fill="none" />
          <Bar dataKey="max" name="Máximo" stroke="#9ca3af" strokeWidth={1} fill="none" />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
