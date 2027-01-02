// Esquema de Drizzle para migrations/0001_fase1.sql, 0002_fase2_modo.sql, 0003_fase2_avisos.sql,
// 0004_fase2_estados.sql y 0005_fase2_plantillas.sql.
//
// La migración SQL es la fuente de verdad: este archivo la describe para tener consultas
// tipadas, pero no crea ni altera tablas. test/schema.test.ts comprueba que ambos coinciden.
// Única diferencia aceptada: users.email tiene COLLATE NOCASE en la migración y Drizzle no
// puede declararlo.
//
// Instantes (ISO 8601 UTC) y fechas de viaje (YYYY-MM-DD) se guardan como texto, sin Date.

import { LEAD_FIELDS, WORK_MODES, type TemplateId } from '@oht/shared';
import { sql } from 'drizzle-orm';
import {
  customType,
  index,
  integer,
  primaryKey,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

/** BLOB como Uint8Array, sin depender de Buffer de Node. */
const bytes = customType<{ data: Uint8Array; driverData: ArrayBuffer | Uint8Array | number[] }>({
  dataType: () => 'blob',
  toDriver: (value) => value,
  fromDriver: (value) => (value instanceof Uint8Array ? value : new Uint8Array(value)),
});

// ---------- Valores permitidos (CHECK ... IN) ----------

export const userRoles = ['owner', 'admin'] as const;
export const challengePurposes = ['register', 'login'] as const;
export const accessCodeKinds = ['invite', 'recovery'] as const;
export const destinationCategories = ['parques', 'playas', 'crucero'] as const;
/** Definidos en @oht/shared: la pantalla «Campos» los muestra con su nombre. */
export const leadFields = LEAD_FIELDS;
export const leadOrigins = ['form', 'manual', 'import'] as const;
export const leadPriorities = ['alta', 'media', 'baja'] as const;
export const submissionSources = ['tally', 'sheet'] as const;
/** Definidos en @oht/shared: la web también los usa. */
export const workModes = WORK_MODES;
export const settingsIds = ['settings'] as const;
export const pushDeliveryStatuses = ['pending', 'sent', 'failed'] as const;

export type LeadField = (typeof leadFields)[number];

/** Una respuesta guardada en leads.answers (docs/modelo-de-datos.md). */
export interface LeadAnswer {
  /** Id de la pregunta en Tally; null en leads importados de la hoja. */
  key: string | null;
  label: string;
  type: string;
  value: string | number | boolean | string[] | null;
}

// ---------- Usuarios y acceso ----------

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  email: text('email').notNull().unique(),
  role: text('role', { enum: userRoles }).notNull(),
  createdAt: text('created_at').notNull(),
  disabledAt: text('disabled_at'),
});

export const passkeys = sqliteTable(
  'passkeys',
  {
    credentialId: text('credential_id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    publicKey: bytes('public_key').notNull(),
    counter: integer('counter').notNull().default(0),
    transports: text('transports', { mode: 'json' }).$type<string[]>(),
    deviceName: text('device_name'),
    createdAt: text('created_at').notNull(),
    lastUsedAt: text('last_used_at'),
  },
  (t) => [index('passkeys_user').on(t.userId)],
);

/** Retos de un solo uso para registrar o usar una llave. */
export const authChallenges = sqliteTable('auth_challenges', {
  id: text('id').primaryKey(),
  userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }),
  purpose: text('purpose', { enum: challengePurposes }).notNull(),
  challenge: text('challenge').notNull(),
  expiresAt: text('expires_at').notNull(),
});

/** Invitaciones y códigos de recuperación: solo se guarda el hash. */
export const accessCodes = sqliteTable('access_codes', {
  codeHash: text('code_hash').primaryKey(),
  userId: text('user_id')
    .notNull()
    .references(() => users.id, { onDelete: 'cascade' }),
  kind: text('kind', { enum: accessCodeKinds }).notNull(),
  expiresAt: text('expires_at'),
  usedAt: text('used_at'),
});

/** El navegador guarda el token; aquí solo vive su hash. */
export const sessions = sqliteTable(
  'sessions',
  {
    tokenHash: text('token_hash').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull(),
    expiresAt: text('expires_at').notNull(),
  },
  (t) => [index('sessions_expiry').on(t.expiresAt)],
);

// ---------- Catálogos ----------

export const leadStatuses = sqliteTable('lead_statuses', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  color: text('color').notNull(),
  position: integer('position').notNull(),
});

export const destinations = sqliteTable('destinations', {
  id: text('id').primaryKey(),
  /** Texto exacto de la opción en Tally. */
  formText: text('form_text').notNull().unique(),
  category: text('category', { enum: destinationCategories }).notNull(),
});

// ---------- Formulario ----------

/** Una fila por pregunta vista. Varias preguntas pueden alimentar el mismo campo. */
export const formQuestions = sqliteTable(
  'form_questions',
  {
    formId: text('form_id').notNull(),
    questionKey: text('question_key').notNull(),
    label: text('label').notNull(),
    type: text('type').notNull(),
    field: text('field', { enum: leadFields }),
    firstSeenAt: text('first_seen_at').notNull(),
    lastSeenAt: text('last_seen_at').notNull(),
    /** Nombre propio (fase 2, tarea 9). Si la fila también tiene `field`, manda `field`. */
    customName: text('custom_name'),
  },
  (t) => [primaryKey({ columns: [t.formId, t.questionKey] })],
);

export const leads = sqliteTable(
  'leads',
  {
    id: text('id').primaryKey(),
    origin: text('origin', { enum: leadOrigins }).notNull(),
    name: text('name'),
    phoneRaw: text('phone_raw'),
    phoneE164: text('phone_e164'),
    email: text('email'),
    destinationRaw: text('destination_raw'),
    destinationId: text('destination_id').references(() => destinations.id),
    startDate: text('start_date'),
    endDate: text('end_date'),
    partySize: integer('party_size'),
    budgetRaw: text('budget_raw'),
    channel: text('channel'),
    status: text('status')
      .notNull()
      .default('nuevo')
      .references(() => leadStatuses.id),
    statusChangedAt: text('status_changed_at').notNull(),
    nextContactOn: text('next_contact_on'),
    priority: text('priority', { enum: leadPriorities }),
    notes: text('notes').notNull().default(''),
    lostReason: text('lost_reason'),
    /** Copia legible de todo lo que contestó. */
    answers: text('answers', { mode: 'json' }).$type<LeadAnswer[]>().notNull().default([]),
    /** Campos clave que no llegaron, por ejemplo ["phone"]. */
    missingFields: text('missing_fields', { mode: 'json' })
      .$type<LeadField[]>()
      .notNull()
      .default([]),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    version: integer('version').notNull().default(1),
    /** Migración 0002: true en los leads que llegan de Tally; los demás cuentan como abiertos. */
    trackUnread: integer('track_unread', { mode: 'boolean' }).notNull().default(false),
    /** Migración 0004: fecha de reservación, YYYY-MM-DD. */
    reservedOn: text('reserved_on'),
  },
  (t) => [
    index('leads_status_created').on(t.status, sql`${t.createdAt} desc`),
    index('leads_created').on(sql`${t.createdAt} desc`),
    index('leads_phone').on(t.phoneE164),
  ],
);

/** El envío original, intacto. La llave primaria evita duplicados por reintentos. */
export const submissions = sqliteTable(
  'submissions',
  {
    id: text('id').primaryKey(),
    source: text('source', { enum: submissionSources }).notNull(),
    formId: text('form_id'),
    submittedAt: text('submitted_at').notNull(),
    receivedAt: text('received_at').notNull(),
    payload: text('payload', { mode: 'json' }).$type<unknown>().notNull(),
    leadId: text('lead_id')
      .unique()
      .references(() => leads.id, { onDelete: 'set null' }),
    error: text('error'),
  },
  (t) => [
    index('submissions_pending')
      .on(t.receivedAt)
      .where(sql`${t.leadId} is null`),
  ],
);

/** Quién abrió cada lead y cuándo (migración 0002). */
export const leadReads = sqliteTable(
  'lead_reads',
  {
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    leadId: text('lead_id')
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    readAt: text('read_at').notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.leadId] })],
);

// ---------- Historial y avisos ----------

export const leadEvents = sqliteTable(
  'lead_events',
  {
    id: text('id').primaryKey(),
    leadId: text('lead_id')
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    userId: text('user_id').references(() => users.id),
    type: text('type').notNull(),
    fromStatus: text('from_status').references(() => leadStatuses.id),
    toStatus: text('to_status').references(() => leadStatuses.id),
    data: text('data', { mode: 'json' }).$type<unknown>(),
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('lead_events_lead').on(t.leadId, t.createdAt)],
);

export const systemAlerts = sqliteTable(
  'system_alerts',
  {
    id: text('id').primaryKey(),
    dedupeKey: text('dedupe_key').notNull(),
    message: text('message').notNull(),
    createdAt: text('created_at').notNull(),
    resolvedAt: text('resolved_at'),
  },
  /** Un solo aviso abierto por problema. */
  (t) => [
    uniqueIndex('system_alerts_open')
      .on(t.dedupeKey)
      .where(sql`${t.resolvedAt} is null`),
  ],
);

// ---------- Ajustes del ambiente (migración 0002) ----------

/** Una sola fila (`id = 'settings'`); cada ajuste nuevo es una columna nueva. */
export const appSettings = sqliteTable('app_settings', {
  id: text('id', { enum: settingsIds }).primaryKey(),
  workMode: text('work_mode', { enum: workModes }).notNull(),
  workModeChangedAt: text('work_mode_changed_at').notNull(),
});

// ---------- Avisos de cliente nuevo (migración 0003) ----------

/** Un dispositivo que recibe avisos, ligado a la sesión con la que se activó. */
export const pushSubscriptions = sqliteTable(
  'push_subscriptions',
  {
    id: text('id').primaryKey(),
    sessionHash: text('session_hash')
      .notNull()
      .references(() => sessions.tokenHash, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    endpoint: text('endpoint').notNull().unique(),
    p256dh: text('p256dh').notNull(),
    auth: text('auth').notNull(),
    appOrigin: text('app_origin').notNull(),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    index('push_subscriptions_session').on(t.sessionHash),
    index('push_subscriptions_user').on(t.userId),
  ],
);

/** Un aviso por cliente y dispositivo; se crea en el mismo batch() que el lead. */
export const pushDeliveries = sqliteTable(
  'push_deliveries',
  {
    subscriptionId: text('subscription_id')
      .notNull()
      .references(() => pushSubscriptions.id, { onDelete: 'cascade' }),
    leadId: text('lead_id')
      .notNull()
      .references(() => leads.id, { onDelete: 'cascade' }),
    status: text('status', { enum: pushDeliveryStatuses }).notNull().default('pending'),
    attempts: integer('attempts').notNull().default(0),
    lastStatus: integer('last_status'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
  },
  (t) => [
    primaryKey({ columns: [t.subscriptionId, t.leadId] }),
    index('push_deliveries_pending')
      .on(t.createdAt)
      .where(sql`${t.status} = 'pending'`),
    index('push_deliveries_lead').on(t.leadId),
  ],
);

// ---------- Plantillas de WhatsApp (migración 0005) ----------

/** Cuatro filas fijas, con los textos que Andy edita desde su cuenta. */
export const messageTemplates = sqliteTable('message_templates', {
  id: text('id').$type<TemplateId>().primaryKey(),
  name: text('name').notNull(),
  body: text('body').notNull(),
  sort: integer('sort').notNull(),
  version: integer('version').notNull().default(1),
  updatedAt: text('updated_at').notNull(),
  updatedBy: text('updated_by').references(() => users.id, { onDelete: 'set null' }),
});
