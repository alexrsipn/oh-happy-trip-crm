// Normalización de teléfonos a E.164. El original siempre se conserva en phone_raw.
//
// - 10 dígitos: México, se antepone +52.
// - 52 + 10 dígitos: México.
// - 521 + 10 dígitos: formato antiguo de celular en México; pasa a +52 + 10 dígitos.
// - + y de 8 a 15 dígitos: otro país, se conserva.
// - Cualquier otra cosa, incluido +52 con otra longitud: null.

const SEPARATORS = /[\s\-().]/g;

export function normalizePhone(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const compact = raw.trim().replace(SEPARATORS, '');
  const hasPlus = compact.startsWith('+');
  const digits = hasPlus ? compact.slice(1) : compact;
  if (!/^\d+$/.test(digits)) return null;

  if (!hasPlus && digits.length === 10) return `+52${digits}`;
  if (digits.length === 12 && digits.startsWith('52')) return `+${digits}`;
  if (digits.length === 13 && digits.startsWith('521')) return `+52${digits.slice(3)}`;
  // Prefijo de México con una longitud que no corresponde.
  if (digits.startsWith('52')) return null;
  if (hasPlus && digits.length >= 8 && digits.length <= 15 && !digits.startsWith('0')) {
    return `+${digits}`;
  }
  return null;
}
