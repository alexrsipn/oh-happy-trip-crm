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
  type CurrentUser,
  isLeadStatus,
  LEAD_STATUSES,
  type LeadDetail,
  type LeadListItem,
  type LeadListResponse,
  type LeadStatusId,
  type LeadSummary,
  LEADS_MAX_PAGE_SIZE,
  LEADS_PAGE_SIZE,
  normalizeSearch,
} from '@oht/shared';
import { type FakeLead, fakeLeads } from '@oht/shared/fake-leads';
import { delay, type Observable, of, throwError } from 'rxjs';

/** Parecido a una red buena; con menos, la app no se ve como en el teléfono. */
export const DEMO_LATENCY_MS = 150;
export const DEMO_LEAD_COUNT = 1000;
export const DEMO_USER: CurrentUser = { name: 'Andy Demo', role: 'owner' };

const PRIORITIES = ['alta', 'media', 'baja', null] as const;

/** Los leads del demo, del más reciente al más antiguo, como los ordena la API. */
export function demoLeads(count = DEMO_LEAD_COUNT): FakeLead[] {
  return fakeLeads(count).sort((a, b) =>
    a.createdAt === b.createdAt ? b.id.localeCompare(a.id) : b.createdAt.localeCompare(a.createdAt),
  );
}

function listItem(lead: FakeLead): LeadListItem {
  return {
    id: lead.id,
    name: lead.name,
    destination: lead.destination,
    startDate: lead.startDate,
    endDate: lead.endDate,
    partySize: lead.partySize,
    status: lead.status,
    createdAt: lead.createdAt,
  };
}

function detail(lead: FakeLead, index: number): LeadDetail {
  return {
    ...listItem(lead),
    phone: lead.phone,
    email: lead.email,
    budget: lead.budget,
    channel: lead.channel,
    priority: PRIORITIES[index % PRIORITIES.length] ?? null,
    notes: lead.notes,
    lostReason: lead.lostReason,
    missingFields: lead.missingFields,
    answers: lead.answers.map(({ label, value }) => ({ label, value })),
    events: lead.events
      .map((e) => ({ ...e, userName: e.type === 'created' ? null : DEMO_USER.name }))
      .reverse(),
  };
}

/** Igual que la API (apps/api/src/leads/search.ts): cada palabra en nombre, destino o teléfono. */
function matches(lead: FakeLead, words: string[]): boolean {
  const text = normalizeSearch(`${lead.name} ${lead.destination}`);
  const phone = `${lead.phoneE164} ${lead.phone}`.replace(/\D/g, '');
  return words.every((word) => {
    const digits = word.replace(/\D/g, '');
    const phoneWord = digits.length >= 3 && /^[\d\-().+]+$/.test(word);
    return text.includes(word) || (phoneWord && phone.includes(digits));
  });
}

/** El cursor del demo es la posición; la API usa fecha e id, pero la web no lo lee. */
function page(leads: FakeLead[], req: HttpRequest<unknown>): LeadListResponse | null {
  const status = req.params.get('status');
  const query = req.params.get('q') ?? '';
  const cursor = req.params.get('cursor');
  const limitParam = req.params.get('limit');
  const limit = limitParam === null ? LEADS_PAGE_SIZE : Number(limitParam);
  const start = cursor === null ? 0 : Number(cursor);
  if (status !== null && !isLeadStatus(status)) return null;
  if (!Number.isInteger(limit) || limit < 1 || limit > LEADS_MAX_PAGE_SIZE) return null;
  if (!Number.isInteger(start) || start < 0) return null;

  const words = normalizeSearch(query).split(' ').filter(Boolean).slice(0, 5);
  const found = leads.filter(
    (lead) => (status === null || lead.status === status) && matches(lead, words),
  );
  const items = found.slice(start, start + limit);
  return {
    items: items.map(listItem),
    nextCursor: start + limit < found.length ? String(start + limit) : null,
  };
}

function summary(leads: FakeLead[]): LeadSummary {
  const counts = Object.fromEntries(LEAD_STATUSES.map((s) => [s.id, 0])) as Record<
    LeadStatusId,
    number
  >;
  for (const lead of leads) counts[lead.status] += 1;
  return { total: leads.length, counts };
}

function reply<T>(body: T, status = 200): Observable<HttpEvent<T>> {
  return of(new HttpResponse({ status, body })).pipe(delay(DEMO_LATENCY_MS));
}

function fail(url: string, status: number, error: string): Observable<never> {
  return throwError(() => new HttpErrorResponse({ url, status, error: { error } })).pipe(
    delay(DEMO_LATENCY_MS),
  );
}

/** Crea el interceptor con sus propios datos; cada pestaña tiene los suyos. */
export function demoApi(leads: FakeLead[] = demoLeads()): HttpInterceptorFn {
  const byId = new Map(leads.map((lead, index) => [lead.id, { lead, index }]));
  return (req, next) => {
    const url = new URL(req.url, 'http://demo.local');
    if (!url.pathname.startsWith('/api/')) return next(req);
    const path = url.pathname.slice('/api'.length);

    if (req.method === 'GET' && path === '/auth/me') return reply(DEMO_USER);
    if (req.method === 'POST' && path === '/auth/logout') return reply(null, 204);
    if (req.method === 'GET' && path === '/leads') {
      const body = page(leads, req);
      return body ? reply(body) : fail(req.url, 400, 'invalid_request');
    }
    if (req.method === 'GET' && path === '/leads/summary') {
      const words = normalizeSearch(req.params.get('q') ?? '')
        .split(' ')
        .filter(Boolean)
        .slice(0, 5);
      return reply(summary(leads.filter((lead) => matches(lead, words))));
    }
    const one = /^\/leads\/([^/]+)$/.exec(path);
    if (req.method === 'GET' && one) {
      const found = byId.get(decodeURIComponent(one[1] ?? ''));
      return found ? reply(detail(found.lead, found.index)) : fail(req.url, 404, 'not_found');
    }
    // Nada del demo sale a la red: el resto de /api no existe aquí.
    return fail(req.url, 404, 'not_found');
  };
}
