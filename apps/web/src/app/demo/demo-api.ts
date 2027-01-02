// Modo demo: responde /api/* en el navegador con leads inventados, sin sesión ni Worker.
// Solo lo carga src/main.demo.ts (`npm run demo`). La compilación que se publica arranca con
// src/main.ts, que no lo importa; ESLint lo impide y scripts/no-demo.test.ts lo comprueba.

import {
  HttpErrorResponse,
  HttpResponse,
  type HttpEvent,
  type HttpInterceptorFn,
  type HttpRequest,
} from '@angular/common/http';
import {
  addDays,
  type AlertView,
  businessDate,
  canApply,
  type CurrentUser,
  isLeadAction,
  isLeadEditField,
  LEAD_EDIT_FIELDS,
  type LeadEdits,
  LEAD_ACTIONS,
  REOPEN_FALLBACK,
  type LeadEventView,
  type FormQuestionView,
  isLeadField,
  LEAD_FIELD_NAMES,
  REPROCESS_BATCH_SIZE,
  isLeadStatus,
  LEAD_STATUSES,
  type LeadDetail,
  type LeadListItem,
  type LeadListResponse,
  type LeadStatusId,
  type LeadSummary,
  type MessageTemplate,
  isTemplateId,
  type TemplateId,
  unknownVariables,
  type WorkModeResponse,
  LEADS_MAX_PAGE_SIZE,
  LEADS_PAGE_SIZE,
  normalizeSearch,
  matchesFilters,
  NO_DATE_GROUP,
  parseLeadFilters,
  type WaitingGroup,
  yearAfter,
} from '@oht/shared';
import { type FakeLead, fakeLeads } from '@oht/shared/fake-leads';
import { delay, type Observable, of, throwError } from 'rxjs';

/** Parecido a una red buena; con menos, la app no se ve como en el teléfono. */
export const DEMO_LATENCY_MS = 150;
export const DEMO_LEAD_COUNT = 1000;
/** Admin, para que «Campos» también se pueda probar en local (docs/decisiones.md). */
export const DEMO_USER: CurrentUser = { name: 'Andy Demo', role: 'admin' };

const PRIORITIES = ['alta', 'media', 'baja', null] as const;
/** App desde la fase 2, tarea 4: para probar las acciones (docs/decisiones.md). */
export const DEMO_WORK_MODE: WorkModeResponse = { mode: 'app' };
/** Cuántos de los Nuevo más recientes llegan sin abrir, para revisar cómo se ven. */
export const DEMO_UNREAD = 3;

/** Los leads del demo, del más reciente al más antiguo, como los ordena la API. */
export function demoLeads(count = DEMO_LEAD_COUNT): FakeLead[] {
  return fakeLeads(count).sort((a, b) =>
    a.createdAt === b.createdAt ? b.id.localeCompare(a.id) : b.createdAt.localeCompare(a.createdAt),
  );
}

/** Un lead inventado que sí cambia: cada pestaña tiene los suyos y se pierden al recargar. */
interface DemoLead extends Omit<
  FakeLead,
  'events' | 'phoneE164' | 'destination' | 'partySize' | 'budget' | 'channel'
> {
  destination: string | null;
  partySize: number | null;
  budget: string | null;
  channel: string | null;
  phoneE164: string | null;
  statusChangedAt: string;
  reservedOn: string | null;
  nextContactOn: string | null;
  priority: LeadDetail['priority'];
  version: number;
  /** Del más reciente al más antiguo. */
  events: LeadEventView[];
}

function demoLead(lead: FakeLead, index: number): DemoLead {
  return {
    ...lead,
    // El segundo evento del inventado es su cambio de estado, el mismo día que llegó.
    statusChangedAt: lead.createdAt,
    reservedOn: null,
    nextContactOn: null,
    priority: PRIORITIES[index % PRIORITIES.length] ?? null,
    version: 1,
    events: lead.events
      .map((e) => ({ ...e, userName: e.type === 'created' ? null : DEMO_USER.name }))
      .reverse(),
  };
}

/** Lo que Deshacer restaura, por id de evento. */
type Undoable = Pick<
  DemoLead,
  'status' | 'statusChangedAt' | 'reservedOn' | 'lostReason' | 'version'
>;

function listItem(lead: DemoLead, unread: ReadonlySet<string> = new Set()): LeadListItem {
  return {
    id: lead.id,
    name: lead.name,
    destination: lead.destination,
    startDate: lead.startDate,
    endDate: lead.endDate,
    partySize: lead.partySize,
    status: lead.status,
    statusChangedAt: lead.statusChangedAt,
    nextContactOn: lead.nextContactOn,
    createdAt: lead.createdAt,
    unread: unread.has(lead.id),
  };
}

function detail(
  lead: DemoLead,
  unread: ReadonlySet<string>,
  all: readonly DemoLead[],
  questions: readonly FormQuestionView[],
): LeadDetail {
  // Las respuestas del demo no traen llave: aquí la pregunta se reconoce por su texto inventado.
  const names = new Map(
    questions.map((q) => [q.label, q.field ? LEAD_FIELD_NAMES[q.field] : q.customName]),
  );
  return {
    ...listItem(lead, unread),
    phone: lead.phone,
    phoneE164: lead.phoneE164,
    email: lead.email,
    budget: lead.budget,
    channel: lead.channel,
    priority: lead.priority,
    notes: lead.notes,
    lostReason: lead.lostReason,
    reservedOn: lead.reservedOn,
    version: lead.version,
    missingFields: lead.missingFields,
    answers: lead.answers.map(({ label, value }) => ({
      label,
      name: names.get(label) ?? null,
      value,
    })),
    samePhone: samePhone(all, lead.phoneE164)
      .filter((other) => other !== lead)
      .map((other) => listItem(other, unread)),
    events: lead.events,
  };
}

function samePhone(all: readonly DemoLead[], phoneE164: string | null): DemoLead[] {
  return phoneE164 ? all.filter((l) => l.phoneE164 === phoneE164) : [];
}

/**
 * Cambios de estado como la API (apps/api/src/leads/actions.ts), con la misma tabla de acciones.
 * El demo tiene una sola persona: no hay conflictos que simular.
 */
function changeLead(
  lead: DemoLead,
  body: Record<string, unknown>,
  undoable: Map<string, Undoable>,
): boolean {
  const { requestId, action, reservedOn, lostReason } = body;
  if (typeof requestId !== 'string' || !isLeadAction(action) || !canApply(action, lead.status))
    return false;
  const before = lead.events.find((e) => e.toStatus === 'perdido')?.fromStatus;
  const to = LEAD_ACTIONS[action].to ?? before ?? REOPEN_FALLBACK;
  const { status: fromStatus, reservedOn: wasReservedOn, lostReason: wasLostReason } = lead;
  const wasStatusChangedAt = lead.statusChangedAt;
  lead.status = to;
  lead.statusChangedAt = new Date().toISOString();
  lead.lostReason = typeof lostReason === 'string' ? lostReason : null;
  if (typeof reservedOn === 'string') lead.reservedOn = reservedOn;
  lead.version += 1;
  addEvent(lead, requestId, 'status_changed', fromStatus);
  undoable.set(requestId, {
    status: fromStatus,
    statusChangedAt: wasStatusChangedAt,
    reservedOn: wasReservedOn,
    lostReason: wasLostReason,
    version: lead.version,
  });
  return true;
}

/** Textos cortos: los de verdad están en la base (migrations/0005_fase2_plantillas.sql). */
function demoTemplates(): MessageTemplate[] {
  const t = (id: TemplateId, name: string, body: string) => ({ id, name, body, version: 1 });
  return [
    t(
      'confirmar',
      'Confirmar datos',
      'Hola 👋🏻\n\nEstamos trabajando en tu cotización.\n\nSolo para confirmar:\n\nDestino: {destino}\nFechas: {fechas}\nCantidad de personas: {personas}\nPresupuesto: {presupuesto}\n\n¿Es correcto?',
    ),
    t('seguimiento', 'Dar seguimiento', 'Hola, {nombre}. ¿Pudiste revisar tu cotización?'),
    t('antes_viaje', 'Antes del viaje', 'Hola, {nombre}. Ya casi es tu viaje a {destino}.'),
    t('apertura', 'Ya abrieron las fechas', 'Hola, {nombre}. Ya abrieron las fechas.'),
  ];
}

/** Como apps/api/src/leads/contact.ts. Devuelve el error, o null si se guardó. */
function openChat(
  lead: DemoLead,
  body: Record<string, unknown>,
  templates: readonly MessageTemplate[],
  undoable: Map<string, Undoable>,
): string | null {
  const { requestId, template, edited } = body;
  const found = isTemplateId(template) ? templates.find((t) => t.id === template) : undefined;
  if (typeof requestId !== 'string' || !found || typeof edited !== 'boolean') {
    return 'invalid_request';
  }
  const whatsapp = { template: found.name, edited };
  const { status, statusChangedAt, reservedOn, lostReason } = lead;
  if (status === 'nuevo') {
    lead.status = 'contactado';
    lead.statusChangedAt = new Date().toISOString();
    lead.version += 1;
    undoable.set(requestId, {
      status,
      statusChangedAt,
      reservedOn,
      lostReason,
      version: lead.version,
    });
    addEvent(lead, requestId, 'status_changed', status);
  } else {
    addEvent(lead, requestId, 'whatsapp_opened', null);
  }
  lead.events = lead.events.map((e, i) => (i === 0 ? { ...e, whatsapp } : e));
  return null;
}

/** Solo México: la API acepta también otros países (apps/api/src/leads/phone.ts). */
function correctPhone(lead: DemoLead, body: Record<string, unknown>): string | null {
  const { requestId, phone } = body;
  if (typeof requestId !== 'string' || typeof phone !== 'string') return 'invalid_request';
  const digits = phone.replace(/\D/g, '');
  if (digits.length !== 10) return 'invalid_phone';
  Object.assign(lead, { phone, phoneE164: `+52${digits}`, version: lead.version + 1 });
  addEvent(lead, requestId, 'phone_corrected', null);
  return null;
}

/** Como apps/api/src/leads/edit.ts, sin revisar cada valor: la hoja ya lo hizo. */
function editLead(lead: DemoLead, body: Record<string, unknown>): string | null {
  const { requestId, changes } = body;
  if (typeof requestId !== 'string' || typeof changes !== 'object' || !changes) {
    return 'invalid_request';
  }
  const given = changes as Partial<LeadEdits>;
  if (!Object.keys(given).every(isLeadEditField)) return 'invalid_request';
  const digits = given.phone?.replace(/\D/g, '');
  if (digits !== undefined && digits.length !== 10) return 'invalid_phone';
  const names = {
    name: 'name',
    phone: 'phone',
    email: 'email',
    destination: 'destination',
    start_date: 'startDate',
    end_date: 'endDate',
    party_size: 'partySize',
    budget: 'budget',
    channel: 'channel',
    priority: 'priority',
    reserved_on: 'reservedOn',
    notes: 'notes',
    next_contact: 'nextContactOn',
  } as const satisfies Record<keyof LeadEdits, keyof DemoLead>;
  const fields = LEAD_EDIT_FIELDS.filter((field) => field in given);
  for (const field of fields) Object.assign(lead, { [names[field]]: given[field] });
  if (given.phone !== undefined) lead.phoneE164 = digits ? `+52${digits}` : null;
  lead.version += 1;
  addEvent(lead, requestId, 'lead_edited', null);
  const edited = { fields, nextContactOn: given.next_contact ?? null };
  lead.events = lead.events.map((e, i) => (i === 0 ? { ...e, edited } : e));
  return null;
}

function undoChange(
  lead: DemoLead,
  body: Record<string, unknown>,
  undoable: Map<string, Undoable>,
): boolean {
  const { requestId, eventId } = body;
  const previous = typeof eventId === 'string' ? undoable.get(eventId) : undefined;
  if (typeof requestId !== 'string' || previous?.version !== lead.version) return false;
  const from = lead.status;
  Object.assign(lead, previous, { version: lead.version + 1 });
  addEvent(lead, requestId, 'status_undone', from);
  return true;
}

function addEvent(lead: DemoLead, id: string, type: string, fromStatus: LeadStatusId | null): void {
  lead.events = [
    {
      id,
      type,
      fromStatus,
      toStatus: fromStatus === null ? null : lead.status,
      userName: DEMO_USER.name,
      createdAt: new Date().toISOString(),
    },
    ...lead.events,
  ];
}

/** Igual que la API (apps/api/src/leads/search.ts): cada palabra en nombre, destino o teléfono. */
function matches(lead: DemoLead, words: string[]): boolean {
  const text = normalizeSearch(`${lead.name} ${lead.destination ?? ''}`);
  const phone = `${lead.phoneE164 ?? ''} ${lead.phone}`.replace(/\D/g, '');
  return words.every((word) => {
    const digits = word.replace(/\D/g, '');
    const phoneWord = digits.length >= 3 && /^[\d\-().+]+$/.test(word);
    return text.includes(word) || (phoneWord && phone.includes(digits));
  });
}

/** El cursor del demo es la posición; la API usa fecha e id, pero la web no lo lee. */
function page(
  leads: DemoLead[],
  req: HttpRequest<unknown>,
  unread: ReadonlySet<string> = new Set(),
): LeadListResponse | null {
  const status = req.params.get('status');
  const cursor = req.params.get('cursor');
  const limitParam = req.params.get('limit');
  const limit = limitParam === null ? LEADS_PAGE_SIZE : Number(limitParam);
  const start = cursor === null ? 0 : Number(cursor);
  if (status !== null && !isLeadStatus(status)) return null;
  if (!Number.isInteger(limit) || limit < 1 || limit > LEADS_MAX_PAGE_SIZE) return null;
  if (!Number.isInteger(start) || start < 0) return null;

  const wanted = filtered(leads, req);
  if (!wanted) return null;
  const found = wanted.filter((lead) => status === null || lead.status === status);
  if (!req.params.has('order') && (status === 'nuevo' || status === 'cotizacion_enviada')) {
    found.sort((a, b) => a.statusChangedAt.localeCompare(b.statusChangedAt));
  }
  if (status === 'en_espera') {
    found.sort((a, b) => waitingOrder(a).localeCompare(waitingOrder(b)));
    return {
      items: found
        .slice(start, start + limit)
        .map((lead) => ({ ...listItem(lead, unread), group: groupKey(lead) })),
      nextCursor: start + limit < found.length ? String(start + limit) : null,
      groups: waitingGroups(found),
    };
  }
  if (req.params.get('followUp') === '1') {
    const due = found
      .filter(isDue)
      .sort((a, b) => (a.nextContactOn ?? '').localeCompare(b.nextContactOn ?? ''));
    found.splice(0, found.length, ...due);
  }
  const items = found.slice(start, start + limit);
  return {
    items: items.map((lead) => listItem(lead, unread)),
    nextCursor: start + limit < found.length ? String(start + limit) : null,
  };
}

/** La búsqueda y los filtros de la dirección; null si alguno no es válido. */
function filtered(leads: DemoLead[], req: HttpRequest<unknown>): DemoLead[] | null {
  const words = normalizeSearch(req.params.get('q') ?? '')
    .split(' ')
    .filter(Boolean)
    .slice(0, 5);
  const { filters, valid } = parseLeadFilters((key) => req.params.get(key));
  const today = businessDate(new Date());
  return valid
    ? leads.filter((lead) => matches(lead, words) && matchesFilters(lead, filters, today))
    : null;
}

const groupKey = (lead: DemoLead) =>
  lead.startDate === null
    ? NO_DATE_GROUP
    : `${lead.startDate.slice(0, 4)}|${lead.destination ?? ''}`;
const waitingOrder = (lead: DemoLead) =>
  `${lead.startDate === null ? '1' : '0'}|${groupKey(lead)}|${lead.startDate ?? ''}|${lead.id}`;

/** Recibe a los clientes ya ordenados. */
function waitingGroups(waiting: DemoLead[]): WaitingGroup[] {
  const limit = yearAfter(businessDate(new Date()));
  const groups = new Map<string, WaitingGroup>();
  for (const lead of waiting) {
    const key = groupKey(lead);
    const group = groups.get(key) ?? {
      key,
      destination: lead.startDate === null ? null : lead.destination,
      year: lead.startDate?.slice(0, 4) ?? null,
      count: 0,
      review: false,
    };
    group.count += 1;
    group.review ||= lead.startDate !== null && lead.startDate <= limit;
    groups.set(key, group);
  }
  return [...groups.values()];
}

/** Le toca volver a escribirle: hoy o antes, sin contar Perdido. */
function isDue(lead: DemoLead): boolean {
  const day = lead.nextContactOn;
  return day !== null && day <= businessDate(new Date()) && lead.status !== 'perdido';
}

function summary(leads: DemoLead[]): LeadSummary {
  const counts = Object.fromEntries(LEAD_STATUSES.map((s) => [s.id, 0])) as Record<
    LeadStatusId,
    number
  >;
  for (const lead of leads) counts[lead.status] += 1;
  return { total: leads.length, counts, followUps: leads.filter(isDue).length };
}

function reply<T>(body: T, status = 200): Observable<HttpEvent<T>> {
  return of(new HttpResponse({ status, body })).pipe(delay(DEMO_LATENCY_MS));
}

function fail(url: string, status: number, error: string, more: object = {}): Observable<never> {
  return throwError(() => new HttpErrorResponse({ url, status, error: { error, ...more } })).pipe(
    delay(DEMO_LATENCY_MS),
  );
}

// ---------- «Campos» (solo admin): preguntas y avisos inventados ----------

const DEMO_FORM = 'demo_form';
/** Cuántos envíos del demo «llegaron sin» cada campo al asignar una pregunta. */
const DEMO_PENDING = 37;

function demoQuestions(now: Date): FormQuestionView[] {
  const ago = (days: number) => new Date(now.getTime() - days * 86_400_000).toISOString();
  const q = (
    key: string,
    label: string,
    type: string,
    field: FormQuestionView['field'],
    days: number,
    customName: string | null = null,
  ): FormQuestionView => ({
    formId: DEMO_FORM,
    key: `question_${key}`,
    label,
    type,
    field,
    customName,
    firstSeenAt: ago(days + 90),
    lastSeenAt: ago(days),
  });
  return [
    q('telNuevo', 'Número de WhatsApp', 'INPUT_PHONE_NUMBER', null, 0),
    q('nombre', '¿Cómo te llamas?', 'INPUT_TEXT', 'name', 0),
    q('destino', '¿A dónde quieres viajar?', 'MULTIPLE_CHOICE', 'destination', 0),
    q('inicio', '¿Qué día empieza el viaje?', 'INPUT_DATE', 'start_date', 0),
    q('fin', '¿Qué día regresan?', 'INPUT_DATE', 'end_date', 0),
    q('personas', '¿Cuántas personas viajan?', 'INPUT_NUMBER', 'party_size', 0),
    q('correo', 'Correo electrónico', 'INPUT_EMAIL', 'email', 0),
    q('presupuesto', 'Presupuesto aproximado', 'DROPDOWN', 'budget', 0),
    q('canal', '¿Cómo te enteraste de nosotros?', 'MULTIPLE_CHOICE', 'channel', 0),
    q('visa', '¿Cuenta con visa y pasaporte vigentes?', 'MULTIPLE_CHOICE', null, 0),
    q('edades', 'Edades de los viajeros', 'TEXTAREA', null, 0, 'Edades'),
    q('servicios', 'Servicios adicionales', 'CHECKBOXES', null, 1),
    q('parques', '¿Qué parques quieres visitar?', 'CHECKBOXES', null, 1),
    q('comentarios', '¿Algo más que debamos saber?', 'TEXTAREA', null, 2),
    q('telViejo', 'Teléfono de contacto', 'INPUT_PHONE_NUMBER', 'phone', 41),
  ];
}

function demoAlerts(now: Date): AlertView[] {
  return [
    {
      id: 'demo_alerta_telefono',
      message: `El formulario ${DEMO_FORM} no tiene una pregunta asignada a «teléfono». Asígnala en Campos.`,
      createdAt: now.toISOString(),
    },
    {
      id: 'demo_alerta_destino',
      message:
        'Destino sin catálogo: «Destino Inventado». Agrégalo a destinos o corrige la opción en Tally.',
      createdAt: new Date(now.getTime() - 3 * 86_400_000).toISOString(),
    },
  ];
}

function bodyOf(req: HttpRequest<unknown>): Record<string, unknown> {
  return typeof req.body === 'object' && req.body !== null
    ? (req.body as Record<string, unknown>)
    : {};
}

/** Crea el interceptor con sus propios datos; cada pestaña tiene los suyos. */
export function demoApi(source: FakeLead[] = demoLeads()): HttpInterceptorFn {
  const leads = source.map(demoLead);
  const undoable = new Map<string, Undoable>();
  // Uno con un teléfono al que no se le puede escribir, para probar la corrección.
  const unreachable = leads.find((l) => l.status === 'contactado');
  if (unreachable) Object.assign(unreachable, { phone: '55-123 (casa)', phoneE164: null });
  // Volver a escribir: dos atrasados, uno de hoy y uno que todavía no toca.
  const today = businessDate(new Date());
  leads
    .filter((l) => l.status === 'cotizacion_enviada' || l.status === 'contactado')
    .slice(1, 5)
    .forEach((l, i) => (l.nextContactOn = addDays(today, [-9, -3, 0, 4][i] ?? 0)));
  // Dos viajes de la misma persona, para ver los otros registros.
  const [first, second] = leads.filter((l) => l.status === 'por_cotizar');
  if (first && second) {
    Object.assign(second, { phone: first.phone, phoneE164: first.phoneE164, name: first.name });
  }
  let templates = demoTemplates();
  const byId = new Map(leads.map((lead) => [lead.id, lead]));
  const unread = new Set(
    leads
      .filter((l) => l.status === 'nuevo')
      .slice(0, DEMO_UNREAD)
      .map((l) => l.id),
  );
  let questions = demoQuestions(new Date());
  let alerts = demoAlerts(new Date());
  return (req, next) => {
    const url = new URL(req.url, 'http://demo.local');
    if (!url.pathname.startsWith('/api/')) return next(req);
    const path = url.pathname.slice('/api'.length);

    if (req.method === 'GET' && path === '/auth/me') return reply(DEMO_USER);
    if (req.method === 'GET' && path === '/work-mode') return reply(DEMO_WORK_MODE);
    if (req.method === 'POST' && path === '/auth/logout') return reply(null, 204);
    if (req.method === 'GET' && path === '/leads') {
      const body = page(leads, req, unread);
      return body ? reply(body) : fail(req.url, 400, 'invalid_request');
    }
    if (req.method === 'GET' && path === '/leads/summary') {
      const wanted = filtered(leads, req);
      return wanted ? reply(summary(wanted)) : fail(req.url, 400, 'invalid_request');
    }
    if (req.method === 'POST' && path === '/leads') {
      const { requestId, lead: given, allowDuplicate } = bodyOf(req);
      if (typeof requestId !== 'string' || typeof given !== 'object' || !given) {
        return fail(req.url, 400, 'invalid_request');
      }
      const id = `manual_${requestId}`;
      const known = byId.get(id);
      if (known) return reply({ lead: detail(known, unread, leads, questions) });
      const now = new Date().toISOString();
      const added: DemoLead = {
        id,
        name: '',
        phone: '',
        phoneE164: null,
        email: null,
        destination: null,
        startDate: null,
        endDate: null,
        partySize: null,
        budget: null,
        channel: null,
        priority: null,
        status: 'nuevo',
        notes: '',
        lostReason: null,
        reservedOn: null,
        nextContactOn: null,
        createdAt: now,
        statusChangedAt: now,
        version: 0,
        missingFields: [],
        answers: [],
        events: [],
      };
      const error = editLead(added, { requestId, changes: given });
      if (error) return fail(req.url, error === 'invalid_phone' ? 422 : 400, error);
      const matches = samePhone(leads, added.phoneE164);
      if (matches.length && allowDuplicate !== true) {
        return fail(req.url, 409, 'duplicate_phone', {
          matches: matches.slice(0, 5).map((l) => listItem(l, unread)),
        });
      }
      added.events = [];
      addEvent(added, requestId, 'created', null);
      leads.unshift(added);
      byId.set(id, added);
      return reply({ lead: detail(added, unread, leads, questions) }, 201);
    }
    if (req.method === 'POST' && path === '/leads/waiting/opened') {
      const { requestId, groups, expected } = bodyOf(req);
      if (typeof requestId !== 'string' || !Array.isArray(groups)) {
        return fail(req.url, 400, 'invalid_request');
      }
      const waiting = leads.filter((l) => l.status === 'en_espera');
      const chosen = waiting.filter((l) => l.startDate !== null && groups.includes(groupKey(l)));
      if (chosen.length !== expected) {
        waiting.sort((a, b) => waitingOrder(a).localeCompare(waitingOrder(b)));
        return fail(req.url, 409, 'groups_changed', { groups: waitingGroups(waiting) });
      }
      for (const lead of chosen) {
        changeLead(lead, { requestId: `${requestId}:${lead.id}`, action: 'opened' }, undoable);
      }
      return reply({ moved: chosen.length });
    }
    if (req.method === 'POST' && path === '/leads/waiting/undo') {
      const { requestId, openedId } = bodyOf(req);
      if (typeof requestId !== 'string' || typeof openedId !== 'string') {
        return fail(req.url, 400, 'invalid_request');
      }
      const moved = leads.filter((l) => undoable.has(`${openedId}:${l.id}`));
      const restored = moved.filter((l) =>
        undoChange(
          l,
          { requestId: `${requestId}:${l.id}`, eventId: `${openedId}:${l.id}` },
          undoable,
        ),
      ).length;
      return reply({ restored, kept: moved.length - restored });
    }
    const one = /^\/leads\/([^/]+)$/.exec(path);
    if (req.method === 'GET' && one) {
      const found = byId.get(decodeURIComponent(one[1] ?? ''));
      return found
        ? reply(detail(found, unread, leads, questions))
        : fail(req.url, 404, 'not_found');
    }
    if (req.method === 'PATCH' && one) {
      const found = byId.get(decodeURIComponent(one[1] ?? ''));
      if (!found) return fail(req.url, 404, 'not_found');
      const error = editLead(found, bodyOf(req));
      return error
        ? fail(req.url, error === 'invalid_phone' ? 422 : 400, error)
        : reply({ lead: detail(found, unread, leads, questions) });
    }
    const change = /^\/leads\/([^/]+)\/(actions|undo)$/.exec(path);
    if (req.method === 'POST' && change) {
      const found = byId.get(decodeURIComponent(change[1] ?? ''));
      if (!found) return fail(req.url, 404, 'not_found');
      const apply = change[2] === 'undo' ? undoChange : changeLead;
      return apply(found, bodyOf(req), undoable)
        ? reply({ lead: detail(found, unread, leads, questions) })
        : fail(req.url, 422, 'not_allowed');
    }
    const contact = /^\/leads\/([^/]+)\/(whatsapp|phone)$/.exec(path);
    if (contact && req.method === (contact[2] === 'phone' ? 'PUT' : 'POST')) {
      const found = byId.get(decodeURIComponent(contact[1] ?? ''));
      if (!found) return fail(req.url, 404, 'not_found');
      const error =
        contact[2] === 'phone'
          ? correctPhone(found, bodyOf(req))
          : openChat(found, bodyOf(req), templates, undoable);
      return error
        ? fail(req.url, error === 'invalid_phone' ? 422 : 400, error)
        : reply({ lead: detail(found, unread, leads, questions) });
    }
    if (req.method === 'GET' && path === '/templates') return reply({ templates });
    const template = /^\/templates\/([^/]+)$/.exec(path);
    if (req.method === 'PUT' && template) {
      const found = templates.find((t) => t.id === template[1]);
      const { name, body } = bodyOf(req);
      if (!found) return fail(req.url, 404, 'not_found');
      if (typeof name !== 'string' || typeof body !== 'string' || unknownVariables(body).length) {
        return fail(req.url, 400, 'invalid_request');
      }
      const saved = { ...found, name, body, version: found.version + 1 };
      templates = templates.map((t) => (t === found ? saved : t));
      return reply({ template: saved });
    }
    const opened = /^\/leads\/([^/]+)\/read$/.exec(path);
    if (req.method === 'POST' && opened) {
      const id = decodeURIComponent(opened[1] ?? '');
      if (!byId.has(id)) return fail(req.url, 404, 'not_found');
      unread.delete(id);
      return reply(null, 204);
    }
    if (req.method === 'GET' && path === '/admin/questions') return reply({ questions });
    if (req.method === 'GET' && path === '/admin/alerts') return reply({ alerts });
    const question = /^\/admin\/questions\/([^/]+)\/([^/]+)$/.exec(path);
    if (req.method === 'PUT' && question) {
      const [formId, key] = [question[1], question[2]].map((v) => decodeURIComponent(v ?? ''));
      const { field, previous, customName = null, previousName = null } = bodyOf(req);
      const found = questions.find((q) => q.formId === formId && q.key === key);
      if (!found) return fail(req.url, 404, 'not_found');
      if (
        (field !== null && !isLeadField(field)) ||
        (previous !== null && !isLeadField(previous)) ||
        (customName !== null && typeof customName !== 'string')
      ) {
        return fail(req.url, 400, 'invalid_request');
      }
      if (found.field !== previous || found.customName !== previousName)
        return fail(req.url, 409, 'conflict');
      const saved = { ...found, field, customName };
      questions = questions.map((q) => (q === found ? saved : q));
      // Como la API: asignar el teléfono cierra el aviso de «campo sin pregunta».
      if (field === 'phone') alerts = alerts.filter((a) => a.id !== 'demo_alerta_telefono');
      return reply({ question: saved, pending: field ? DEMO_PENDING : 0 });
    }
    if (req.method === 'POST' && path === '/admin/reprocess') {
      const { cursor } = bodyOf(req);
      const start = typeof cursor === 'string' ? Number(cursor) : 0;
      const processed = Math.min(REPROCESS_BATCH_SIZE, DEMO_PENDING - start);
      const end = start + processed;
      return reply({
        processed,
        // Dos envíos del demo no traen la pregunta.
        filled: end === DEMO_PENDING ? processed - 2 : processed,
        created: 0,
        failed: 0,
        nextCursor: end < DEMO_PENDING ? String(end) : null,
      });
    }
    const resolve = /^\/admin\/alerts\/([^/]+)\/resolve$/.exec(path);
    if (req.method === 'POST' && resolve) {
      const id = decodeURIComponent(resolve[1] ?? '');
      if (!alerts.some((a) => a.id === id)) return fail(req.url, 404, 'not_found');
      alerts = alerts.filter((a) => a.id !== id);
      return reply(null, 204);
    }
    // Nada del demo sale a la red: el resto de /api no existe aquí.
    return fail(req.url, 404, 'not_found');
  };
}
