import { cn, formatDateTime, getTypeColor } from '../../lib/utils';
import type { ActiveScaleSummary, ClinicalBand } from '../../lib/api';
import { classifyWithScale } from '../../lib/clinical';

interface StatCardProps {
  title: string;
  value: string | number;
  subtitle?: string;
  trend?: 'up' | 'down' | 'neutral';
  className?: string;
  children?: React.ReactNode;
}

export function StatCard({ title, value, subtitle, trend, className, children }: StatCardProps) {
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
    classification?: ClinicalBand;
  };
  scale?: ActiveScaleSummary | null;
  onDelete?: (id: number) => void;
}

export function MeasurementCard({ measurement, scale, onDelete }: MeasurementCardProps) {
  // Rótulo/cor da escala ativa (iguais na padrão e nas personalizáveis).
  const band = scale
    ? classifyWithScale(measurement.glucose, scale)
    : measurement.classification;
  const typeColor = getTypeColor(measurement.type);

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
          <p className="text-2xl font-bold" style={{ color: band?.color }}>{measurement.glucose} mg/dL</p>
          {band && (
            <p className="text-xs font-medium" style={{ color: band.color }}>
              {band.label} ({band.severity})
            </p>
          )}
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
