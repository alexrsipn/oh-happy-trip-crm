// Leads inventados con semilla: los mismos cada vez. Solo para desarrollo y pruebas.
//
// Lo usan `apps/api/scripts/fake-leads.ts` (escribe SQL) y el modo demo de la web
// (`apps/web/src/app/demo`). No se exporta desde `index.ts`: se importa como
// `@oht/shared/fake-leads` y ESLint impide hacerlo fuera de esos dos lugares, para que nunca
// llegue a la compilación que se publica. Sin importaciones: Node lo corre tal cual.

/** Mismo orden que `lead_statuses`. */
type FakeStatus =
  | 'nuevo'
  | 'contactado'
  | 'por_cotizar'
  | 'cotizacion_enviada'
  | 'reservado'
  | 'en_espera'
  | 'perdido';

export interface FakeAnswer {
  key: null;
  label: string;
  type: 'SHEET';
  value: string | string[];
}

export interface FakeEvent {
  id: string;
  type: 'created' | 'status_changed';
  fromStatus: FakeStatus | null;
  toStatus: FakeStatus;
  createdAt: string;
}

export interface FakeLead {
  /** `fake_000001`: se reconocen y se borran fácil. */
  id: string;
  name: string;
  /** `55 5555 xxxx`: no es de nadie. */
  phone: string;
  phoneE164: string;
  /** `@example.com`, dominio reservado. */
  email: string | null;
  destination: string;
  startDate: string | null;
  endDate: string | null;
  partySize: number;
  budget: string;
  channel: string;
  status: FakeStatus;
  notes: string;
  lostReason: string | null;
  answers: FakeAnswer[];
  missingFields: string[];
  createdAt: string;
  /** Del más antiguo al más reciente. */
  events: FakeEvent[];
}

// Nombres comunes combinados al azar: no corresponden a ninguna clienta real.
const FIRST = [
  'Mariana',
  'Jorge',
  'Paola',
  'Luis',
  'Fernanda',
  'Daniela',
  'Ricardo',
  'Sofía',
  'Andrea',
  'Valeria',
  'Carlos',
  'Ximena',
  'Diego',
  'Natalia',
  'Omar',
  'Camila',
  'Héctor',
  'Renata',
  'José',
  'María',
  'Ángel',
  'Lucía',
  'Iván',
  'Regina',
  'Emilio',
  'Abril',
];
const LAST = [
  'Torres',
  'Salas',
  'Ríos',
  'Medina',
  'Cruz',
  'Peña',
  'Núñez',
  'Herrera',
  'Gómez',
  'Ortiz',
  'Vega',
  'Lara',
  'Aguilar',
  'Campos',
  'Fuentes',
  'Duarte',
  'Lozano',
  'Silva',
  'Ibáñez',
  'Muñoz',
];
const DESTINATIONS = [
  'Disneyland, CA',
  'Universal Studios Hollywood',
  'Disney World, FL',
  'Universal Studios Florida',
  'Disneyland y Universal Studios Hollywood',
  'Disney World y Universal Studios Florida',
  'Disney Cruise',
  'Hoteles Xcaret',
  'Hotel Nickelodeon Riviera Maya',
];
const BUDGETS = [
  'De 3,000 a 5,000 USD',
  'De 5,000 a 7,000 USD',
  'Más de 7,000 USD',
  'Por confirmar',
];
const CHANNELS = ['TikTok', 'Instagram', 'Facebook', 'Algún conocido'];
// Peso aproximado de cada estado en la operación real.
const STATUSES: FakeStatus[] = [
  ...Array<FakeStatus>(30).fill('nuevo'),
  ...Array<FakeStatus>(20).fill('contactado'),
  ...Array<FakeStatus>(12).fill('por_cotizar'),
  ...Array<FakeStatus>(14).fill('cotizacion_enviada'),
  ...Array<FakeStatus>(8).fill('reservado'),
  ...Array<FakeStatus>(6).fill('en_espera'),
  ...Array<FakeStatus>(10).fill('perdido'),
];

/** Instante de referencia: «hoy» para los leads inventados. */
export const FAKE_NOW = Date.UTC(2026, 11, 29, 18, 0, 0);

const DAY_MS = 86_400_000;
const day = (d: Date) => d.toISOString().slice(0, 10);

/**
 * `count` leads inventados. Cada llamada con la misma semilla da exactamente los mismos.
 * El orden de las llamadas a `random()` no se cambia: cambiaría todos los datos.
 */
export function fakeLeads(count: number, seed = 8): FakeLead[] {
  let state = seed >>> 0 || 1;
  const random = (): number => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4_294_967_296;
  };
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)] as T;

  const leads: FakeLead[] = [];
  for (let i = 0; i < count; i++) {
    const id = `fake_${String(i + 1).padStart(6, '0')}`;
    const created = new Date(FAKE_NOW - Math.floor(random() * 400 * DAY_MS));
    const start = new Date(created.getTime() + (30 + Math.floor(random() * 500)) * DAY_MS);
    const end = new Date(start.getTime() + (3 + Math.floor(random() * 6)) * DAY_MS);
    const name = `${pick(FIRST)} ${pick(LAST)} ${pick(LAST)}`;
    const phone = `55 5555 ${String(1000 + i).slice(-4)}`;
    const status = pick(STATUSES);
    const datesKnown = random() > 0.1;
    const answers: FakeAnswer[] = [
      {
        key: null,
        label: '¿Cuenta con visa y pasaporte vigentes?',
        type: 'SHEET',
        value: pick(['Sí', 'En trámite', 'No']),
      },
      { key: null, label: 'Edades de los viajeros', type: 'SHEET', value: '38, 36, 10 y 7 años' },
      {
        key: null,
        label: 'Servicios adicionales',
        type: 'SHEET',
        value: ['Entradas a parques', 'Plan de alimentos'],
      },
    ];
    const createdAt = created.toISOString();
    const email = random() > 0.2 ? `cliente${String(i + 1)}@example.com` : null;
    const destination = pick(DESTINATIONS);
    const partySize = 2 + Math.floor(random() * 5);
    const budget = pick(BUDGETS);
    const channel = pick(CHANNELS);
    const notes = random() > 0.7 ? 'Nota inventada para la prueba.' : '';
    const lostReason =
      status === 'perdido' ? pick(['No respondió', 'Presupuesto', 'Eligió otra agencia']) : null;
    const missingFields = random() > 0.8 ? ['email'] : [];

    const events: FakeEvent[] = [
      { id: `${id}_e1`, type: 'created', fromStatus: null, toStatus: 'nuevo', createdAt },
    ];
    if (status !== 'nuevo') {
      events.push({
        id: `${id}_e2`,
        type: 'status_changed',
        fromStatus: 'nuevo',
        toStatus: status,
        createdAt,
      });
    }

    leads.push({
      id,
      name,
      phone,
      phoneE164: `+52${phone.replace(/\D/g, '')}`,
      email,
      destination,
      startDate: datesKnown ? day(start) : null,
      endDate: datesKnown ? day(end) : null,
      partySize,
      budget,
      channel,
      status,
      notes,
      lostReason,
      answers,
      missingFields,
      createdAt,
      events,
    });
  }
  return leads;
}
