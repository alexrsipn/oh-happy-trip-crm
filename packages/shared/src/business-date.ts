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
