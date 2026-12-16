const MAX_DAYS_IN_MONTH: Record<number, number> = {
  1: 31,
  2: 29,
  3: 31,
  4: 30,
  5: 31,
  6: 30,
  7: 31,
  8: 31,
  9: 30,
  10: 31,
  11: 30,
  12: 31,
};

export interface MaskResult {
  value: string;
  error: string | null;
  blocked: boolean;
}

export function formatIsoToBrDate(isoDate: string): string {
  const s = (isoDate || '').trim();
  if (!s) return '';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.slice(0, 10));
  if (!match) return s;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function getBrDateError(brDate: string): string | null {
  const s = (brDate || '').trim();
  if (!s) return 'Data obrigatória. Informe no padrão dd/mm/aaaa.';
  if (!/^\d{2}\/\d{2}\/\d{4}$/.test(s)) {
    return 'Data fora do padrão dd/mm/aaaa (ex: 16/12/2026).';
  }
  const [dStr, mStr, yStr] = s.split('/');
  const day = Number(dStr);
  const month = Number(mStr);
  const year = Number(yStr);
  if (year < 1900 || year > 2100) {
    return 'Ano inválido: informe um ano entre 1900 e 2100 (dd/mm/aaaa).';
  }
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (
    dt.getUTCFullYear() !== year ||
    dt.getUTCMonth() !== month - 1 ||
    dt.getUTCDate() !== day
  ) {
    return `Data inexistente no calendário: ${s}. Verifique dia e mês (dd/mm/aaaa).`;
  }
  return null;
}

export function parseBrDateToIso(brDate: string): string | null {
  if (getBrDateError(brDate) !== null) return null;
  const [day, month, year] = brDate.trim().split('/');
  return `${year}-${month}-${day}`;
}

export function getTimeError(timeStr: string): string | null {
  const s = (timeStr || '').trim();
  if (!s) return 'Hora obrigatória. Informe no padrão HH:mm.';
  if (!/^\d{2}:\d{2}$/.test(s)) {
    return 'Hora fora do padrão HH:mm (ex: 08:30).';
  }
  const [hStr, mStr] = s.split(':');
  const hh = Number(hStr);
  const mm = Number(mStr);
  if (hh > 23) {
    return 'Hora inválida: o valor da hora deve estar entre 00 e 23 (HH:mm).';
  }
  if (mm > 59) {
    return 'Minuto inválido: os minutos devem estar entre 00 e 59 (HH:mm).';
  }
  return null;
}

function validateDateParts(dayS: string, monthS: string, yearS: string): string | null {
  if (dayS.length === 1 && Number(dayS) > 3) {
    return 'Dia inválido: o primeiro dígito do dia deve ser 0, 1, 2 ou 3 (dd/mm/aaaa).';
  }
  if (dayS.length === 2) {
    const dayVal = Number(dayS);
    if (dayVal < 1 || dayVal > 31) {
      return 'Dia inválido: o dia deve estar entre 01 e 31 (dd/mm/aaaa).';
    }
  }
  if (monthS.length === 1 && Number(monthS) > 1) {
    return 'Mês inválido: o primeiro dígito do mês deve ser 0 ou 1 (dd/mm/aaaa).';
  }
  if (monthS.length === 2) {
    const monthVal = Number(monthS);
    if (monthVal < 1 || monthVal > 12) {
      return 'Mês inválido: o mês deve estar entre 01 e 12 (dd/mm/aaaa).';
    }
  }
  if (dayS.length === 2 && monthS.length === 2) {
    const dayVal = Number(dayS);
    const monthVal = Number(monthS);
    if (dayVal > MAX_DAYS_IN_MONTH[monthVal]) {
      return `Dia ${dayS} inválido para o mês ${monthS} (dd/mm/aaaa).`;
    }
  }
  if (dayS.length === 2 && monthS.length === 2 && yearS.length === 4) {
    return getBrDateError(`${dayS}/${monthS}/${yearS}`);
  }
  return null;
}

export function applyDateMask(previous: string, raw: string): MaskResult {
  const prev = previous || '';
  const text = raw || '';
  if (text === prev) return { value: prev, error: null, blocked: false };

  if (text.length < prev.length) {
    const slashCount = (text.match(/\//g) || []).length;
    if (/^[0-9/]*$/.test(text) && slashCount <= 2) {
      return { value: text, error: null, blocked: false };
    }
    return {
      value: prev,
      error: 'Data fora do padrão dd/mm/aaaa: digite apenas números.',
      blocked: true,
    };
  }

  if (!/^[0-9/]*$/.test(text)) {
    return {
      value: prev,
      error: 'Data fora do padrão dd/mm/aaaa: apenas números são permitidos.',
      blocked: true,
    };
  }

  if ((text.match(/\//g) || []).length > 2) {
    return {
      value: prev,
      error: "Data fora do padrão dd/mm/aaaa: excesso de barras '/'.",
      blocked: true,
    };
  }

  if (!text.includes('/')) {
    if (text.length > 8) {
      return {
        value: prev,
        error: 'Data fora do padrão dd/mm/aaaa: máximo de 8 dígitos.',
        blocked: true,
      };
    }
    const dayS = text.slice(0, 2);
    const monthS = text.slice(2, 4);
    const yearS = text.slice(4, 8);
    const err = validateDateParts(dayS, monthS, yearS);
    if (err) return { value: prev, error: err, blocked: true };

    if (text.length === 1) return { value: text, error: null, blocked: false };
    if (text.length === 2) return { value: `${dayS}/`, error: null, blocked: false };
    if (text.length === 3) return { value: `${dayS}/${monthS}`, error: null, blocked: false };
    if (text.length === 4) return { value: `${dayS}/${monthS}/`, error: null, blocked: false };
    return { value: `${dayS}/${monthS}/${yearS}`, error: null, blocked: false };
  }

  let parts = text.split('/');
  if (
    parts.length === 2 &&
    parts[0].length === 2 &&
    parts[1].length === 3 &&
    prev === `${parts[0]}/${parts[1].slice(0, 2)}`
  ) {
    parts = [parts[0], parts[1].slice(0, 2), parts[1].slice(2)];
  }

  const dayS = parts[0] || '';
  const monthS = parts[1] || '';
  const yearS = parts[2] || '';

  if (dayS.length > 2 || monthS.length > 2 || yearS.length > 4) {
    return {
      value: prev,
      error: 'Data fora do padrão dd/mm/aaaa: quantidade de dígitos inválida.',
      blocked: true,
    };
  }

  const err = validateDateParts(dayS, monthS, yearS);
  if (err) return { value: prev, error: err, blocked: true };

  if (parts.length === 2 && dayS.length === 2 && monthS.length === 2) {
    return { value: `${dayS}/${monthS}/`, error: null, blocked: false };
  }
  if (parts.length === 2) {
    return { value: `${dayS}/${monthS}`, error: null, blocked: false };
  }
  return { value: `${dayS}/${monthS}/${yearS}`, error: null, blocked: false };
}

function validateTimeParts(hS: string, mS: string): string | null {
  if (hS.length === 1 && Number(hS) > 2) {
    return 'Hora inválida: o primeiro dígito da hora deve ser 0, 1 ou 2 (00–23).';
  }
  if (hS.length === 2 && Number(hS) > 23) {
    return 'Hora inválida: a hora deve estar entre 00 e 23 (HH:mm).';
  }
  if (mS.length >= 1 && Number(mS[0]) > 5) {
    return 'Minuto inválido: o primeiro dígito dos minutos deve ser de 0 a 5 (00–59).';
  }
  if (mS.length === 2 && Number(mS) > 59) {
    return 'Minuto inválido: os minutos devem estar entre 00 e 59 (HH:mm).';
  }
  return null;
}

export function applyTimeMask(previous: string, raw: string): MaskResult {
  const prev = previous || '';
  const text = raw || '';
  if (text === prev) return { value: prev, error: null, blocked: false };

  if (text.length < prev.length) {
    const colonCount = (text.match(/:/g) || []).length;
    if (/^[0-9:]*$/.test(text) && colonCount <= 1) {
      return { value: text, error: null, blocked: false };
    }
    return {
      value: prev,
      error: 'Hora fora do padrão HH:mm: digite apenas números.',
      blocked: true,
    };
  }

  if (!/^[0-9:]*$/.test(text)) {
    return {
      value: prev,
      error: 'Hora fora do padrão HH:mm: apenas números são permitidos.',
      blocked: true,
    };
  }

  if ((text.match(/:/g) || []).length > 1) {
    return {
      value: prev,
      error: "Hora fora do padrão HH:mm: excesso de ':'.",
      blocked: true,
    };
  }

  if (!text.includes(':')) {
    if (text.length > 4) {
      return {
        value: prev,
        error: 'Hora fora do padrão HH:mm: máximo de 4 dígitos.',
        blocked: true,
      };
    }
    const hS = text.slice(0, 2);
    const mS = text.slice(2, 4);
    const err = validateTimeParts(hS, mS);
    if (err) return { value: prev, error: err, blocked: true };

    if (text.length === 1) return { value: text, error: null, blocked: false };
    if (text.length === 2) return { value: `${hS}:`, error: null, blocked: false };
    return { value: `${hS}:${mS}`, error: null, blocked: false };
  }

  const [hS = '', mS = ''] = text.split(':');
  if (hS.length > 2 || mS.length > 2) {
    return {
      value: prev,
      error: 'Hora fora do padrão HH:mm: use 2 dígitos para hora e 2 para minuto.',
      blocked: true,
    };
  }

  const err = validateTimeParts(hS, mS);
  if (err) return { value: prev, error: err, blocked: true };
  return { value: `${hS}:${mS}`, error: null, blocked: false };
}
