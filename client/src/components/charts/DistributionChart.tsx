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

interface DistributionChartProps {
  data: Array<{ range: string; count: number }>;
  className?: string;
}

const rangeColors: Record<string, string> = {
  '<70': '#dc2626',
  '70-100': '#16a34a',
  '101-140': '#ca8a04',
  '141-180': '#ea580c',
  '181-250': '#dc2626',
  '>250': '#991b1b',
};

const rangeLabels: Record<string, string> = {
  '<70': '< 70',
  '70-100': '70-100',
  '101-140': '101-140',
  '141-180': '141-180',
  '181-250': '181-250',
  '>250': '> 250',
};

export function DistributionChart({ data, className }: DistributionChartProps) {
  if (!data.length) return <div className={`h-64 flex items-center justify-center text-gray-500 ${className || ''}`}>Sem dados</div>;

  return (
    <div className={`w-full h-64 ${className || ''}`}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" horizontal={true} vertical={false} />
          <XAxis
            dataKey="range"
            tick={{ fontSize: 11, fill: '#6b7280' }}
            axisLine={{ stroke: '#e5e7eb' }}
            tickLine={false}
            tickFormatter={(v: any) => rangeLabels[v] || v}
          />
          <YAxis
            tick={{ fontSize: 11, fill: '#6b7280' }}
            axisLine={false}
            tickLine={false}
            domain={['auto', 'auto']}
          />
          <Tooltip
            contentStyle={{ backgroundColor: '#fff', border: '1px solid #e5e7eb', borderRadius: '8px', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
            labelFormatter={(v: any) => `Faixa: ${rangeLabels[v] || v}`}
            formatter={(value: any, name: any) => [value !== undefined ? `${value} medições` : '', name]}
          />
          <Bar dataKey="count" radius={[4, 4, 0, 0]}>
            {data.map((entry, index) => (
              <Cell key={`cell-${index}`} fill={rangeColors[entry.range] || '#6b7280'} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
