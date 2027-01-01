// Lo mínimo que la recepción necesita del envío de Tally. El resto lo interpreta la tarea 5.

export interface TallyEnvelope {
  eventId: string | null;
  eventType: string;
  submissionId: string;
  formId: string | null;
  createdAt: string;
  /** El JSON completo, ya leído: el webhook lo interpreta sin volver a leerlo de D1. */
  body: unknown;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const optionalString = (value: unknown): string | null =>
  typeof value === 'string' && value.length > 0 ? value : null;

/** Devuelve null si el cuerpo no es JSON o le falta algo indispensable. */
export function parseTallyEnvelope(text: string): TallyEnvelope | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(parsed) || !isRecord(parsed['data'])) return null;
  const data = parsed['data'];

  const eventType = optionalString(parsed['eventType']);
  const submissionId = optionalString(data['submissionId']);
  const createdAt = optionalString(data['createdAt']);
  if (!eventType || !submissionId || !createdAt) return null;

  return {
    eventId: optionalString(parsed['eventId']),
    eventType,
    submissionId,
    formId: optionalString(data['formId']),
    createdAt,
    body: parsed,
  };
}

/** Solo para el log: el eventId si el JSON lo trae, aunque esté incompleto. */
export function peekEventId(text: string): string | null {
  try {
    const parsed: unknown = JSON.parse(text);
    return isRecord(parsed) ? optionalString(parsed['eventId']) : null;
  } catch {
    return null;
  }
}
