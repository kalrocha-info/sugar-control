import { clsx, type ClassValue } from 'clsx';

export const MEDICAL_DISCLAIMER =
  'Uso exclusivo para monitoramento pessoal. Não substitui aconselhamento médico profissional.';

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs);
}

export function toLocalDateString(d: Date = new Date()): string {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function toLocalTimeString(d: Date = new Date()): string {
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${hours}:${minutes}`;
}

export function formatDate(dateStr: string): string {
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return parsed.toLocaleDateString('pt-BR');
}

export function formatDateTime(dateStr: string, timeStr: string): string {
  const normalizedTime = timeStr.length === 5 ? `${timeStr}:00` : timeStr;
  const parsed = new Date(`${dateStr}T${normalizedTime}`);
  if (Number.isNaN(parsed.getTime())) return `${dateStr} ${timeStr.slice(0, 5)}`;
  return parsed.toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function getHbA1cColor(hba1c: number | null): string {
  if (hba1c === null) return 'text-gray-500';
  if (hba1c < 5.7) return 'text-green-700';
  if (hba1c < 6.5) return 'text-yellow-700';
  return 'text-red-700';
}

export function getHbA1cLabel(hba1c: number | null): string {
  if (hba1c === null) return '—';
  if (hba1c < 5.7) return 'Normal';
  if (hba1c < 6.5) return 'Pré-diabetes';
  return 'Diabetes';
}

export const typeColors: Record<string, string> = {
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

export function getTypeColor(type: string): string {
  return typeColors[type] || 'bg-gray-100 text-gray-800';
}