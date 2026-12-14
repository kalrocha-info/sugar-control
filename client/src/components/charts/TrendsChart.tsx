import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  Legend,
  BarChart,
  Bar,
  LabelList,
} from 'recharts';

interface TrendsChartProps {
  data: Array<{ period: string; avg_glucose: number; count: number }>;
  className?: string;
  chartType?: 'line' | 'bar';
}

export function TrendsChart({ data, className, chartType = 'line' }: TrendsChartProps) {
  if (!data.length) return <div className={`h-64 flex items-center justify-center text-gray-500 ${className || ''}`}>Sem dados</div>;

  return (
    <div className={`w-full h-64 ${className || ''}`}>
      <ResponsiveContainer width="100%" height="100%">
        {chartType === 'bar' ? (
          <BarChart data={data} margin={{ top: 20, right: 30, left: 0, bottom: 0 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
            <XAxis dataKey="period" tick={{ fontSize: 11, fill: '#6b7280' }} />
            <YAxis tick={{ fontSize: 11, fill: '#6b7280' }} />
            <Tooltip />
            <Legend />
            <Bar dataKey="avg_glucose" name="Média glicemia (mg/dL)" fill="#2563eb" radius={[4, 4, 0, 0]}>
              <LabelList dataKey="avg_glucose" position="top" formatter={(value: unknown) => String(value)} />
            </Bar>
          </BarChart>
        ) : (
        <LineChart data={data} margin={{ top: 20, right: 30, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
          <XAxis
            dataKey="period"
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
            labelFormatter={(v: any) => `Período: ${v}`}
            formatter={(value: any, name: any) => [value !== undefined ? `${value} mg/dL` : '', name]}
          />
          <Legend />
          <Line
            type="monotone"
            dataKey="avg_glucose"
            name="Média glicemia (mg/dL)"
            stroke="#2563eb"
            strokeWidth={2}
            dot={{ r: 4, strokeWidth: 2, fill: '#fff' }}
            activeDot={{ r: 6, strokeWidth: 2 }}
          >
            <LabelList dataKey="avg_glucose" position="top" formatter={(value: unknown) => String(value)} />
          </Line>
        </LineChart>
        )}
      </ResponsiveContainer>
    </div>
  );
}
