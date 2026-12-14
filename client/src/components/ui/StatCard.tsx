interface StatCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  trend?: 'up' | 'down' | 'neutral';
  className?: string;
  children?: React.ReactNode;
}

export function StatCard({ title, value, subtitle, trend, className, children }: StatCardProps) {
  const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');
  return (
    <div className={cn('bg-white rounded-xl border border-gray-200 p-5 shadow-sm', className)}>
      <div className="flex items-start justify-between">
        <div>
          <p className="text-sm font-medium text-gray-600">{title}</p>
          <p className="mt-1 text-3xl font-bold text-gray-900">{value}</p>
          {subtitle && <p className="mt-1 text-sm text-gray-500">{subtitle}</p>}
          {children}
        </div>
        {trend && (
          <div className={cn('flex items-center gap-1 text-sm font-medium', trend === 'up' ? 'text-red-600' : trend === 'down' ? 'text-green-600' : 'text-gray-500')}>
            {trend === 'up' && '↑'}
            {trend === 'down' && '↓'}
            {trend === 'neutral' && '→'}
          </div>
        )}
      </div>
    </div>
  );
}

interface MeasurementCardProps {
  measurement: {
    id: number;
    date: string;
    time: string;
    glucose: number;
    notes: string;
    hba1c_estimated: number;
    type: string;
    display_order: number;
  };
  onDelete?: (id: number) => void;
}

function getGlucoseColor(glucose: number): string {
  if (glucose < 70) return 'text-red-600 bg-red-50 border-red-200';
  if (glucose <= 100) return 'text-green-700 bg-green-50 border-green-200';
  if (glucose <= 140) return 'text-yellow-700 bg-yellow-50 border-yellow-200';
  if (glucose <= 180) return 'text-orange-700 bg-orange-50 border-orange-200';
  if (glucose <= 250) return 'text-red-700 bg-red-50 border-red-200';
  return 'text-red-900 bg-red-100 border-red-300';
}

function getGlucoseLabel(glucose: number): string {
  if (glucose < 70) return 'Hipoglicemia';
  if (glucose <= 100) return 'Normal';
  if (glucose <= 140) return 'Pré-diabetes / Pós-prandial OK';
  if (glucose <= 180) return 'Elevado';
  if (glucose <= 250) return 'Muito elevado';
  return 'Crítico';
}

function getTypeColor(type: string): string {
  const typeColors: Record<string, string> = {
    'Jejum': 'bg-blue-100 text-blue-800',
    '2 hr após café': 'bg-indigo-100 text-indigo-800',
    'Almoço': 'bg-green-100 text-green-800',
    '2 hr após almoço': 'bg-emerald-100 text-emerald-800',
    'Almoço (2hr após)': 'bg-emerald-100 text-emerald-800',
    'Jantar': 'bg-amber-100 text-amber-800',
    '2 hr após jantar': 'bg-orange-100 text-orange-800',
    'Ceia': 'bg-purple-100 text-purple-800',
    'Madrugada': 'bg-gray-100 text-gray-800',
    'Controlo': 'bg-slate-100 text-slate-800',
  };
  return typeColors[type] || 'bg-gray-100 text-gray-800';
}

function formatDateTime(dateStr: string, timeStr: string): string {
  return new Date(`${dateStr}T${timeStr}`).toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function MeasurementCard({ measurement, onDelete }: MeasurementCardProps) {
  const glucoseColor = getGlucoseColor(measurement.glucose);
  const glucoseLabel = getGlucoseLabel(measurement.glucose);
  const typeColor = getTypeColor(measurement.type);
  const cn = (...classes: (string | undefined | null | false)[]) => classes.filter(Boolean).join(' ');

  return (
    <div className="bg-white rounded-xl border border-gray-200 p-4 shadow-sm hover:shadow-md transition-shadow">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-3">
          <span className={cn('px-2 py-1 rounded-full text-xs font-medium', typeColor)}>
            {measurement.type}
          </span>
          <div>
            <p className="font-medium text-gray-900">{formatDateTime(measurement.date, measurement.time)}</p>
            <p className="text-sm text-gray-500">HbA1c estimada: {measurement.hba1c_estimated.toFixed(1)}%</p>
          </div>
        </div>
        <div className="text-right">
          <p className={cn('text-2xl font-bold', glucoseColor)}>{measurement.glucose} mg/dL</p>
          <p className={cn('text-xs font-medium capitalize', glucoseColor)}>{glucoseLabel}</p>
        </div>
      </div>
      {measurement.notes && (
        <p className="mt-2 text-sm text-gray-600 italic">"{measurement.notes}"</p>
      )}
      {onDelete && (
        <button
          onClick={() => onDelete(measurement.id)}
          className="mt-3 text-xs text-red-600 hover:text-red-700 font-medium"
        >
          Excluir
        </button>
      )}
    </div>
  );
}
