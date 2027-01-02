/** Zona del negocio: «hoy» y «mañana» son los de la Ciudad de México. */
export const BUSINESS_TIME_ZONE = 'America/Mexico_City';

const businessDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: BUSINESS_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Día (YYYY-MM-DD) en la Ciudad de México de un instante. */
export function businessDate(instant: Date | string): string {
  return businessDay.format(typeof instant === 'string' ? new Date(instant) : instant);
}

/** La fecha `days` días después, por aritmética de calendario: no depende de la hora ni la zona. */
export function addDays(date: string, days: number): string {
  const [year = 0, month = 1, day = 1] = date.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + days)).toISOString().slice(0, 10);
}

/** El mismo día del año siguiente; desde el 29 de febrero, el 28. */
export function yearAfter(date: string): string {
  const [year = '0', month = '01', day = '01'] = date.split('-');
  const next = String(Number(year) + 1).padStart(4, '0');
  return `${next}-${month}-${month === '02' && day === '29' ? '28' : day}`;
}
