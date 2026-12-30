import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
// Solo tipo: se borra al compilar, así que drizzle-kit (fuera de Next) no la carga.
import type { VariableCita } from "../recordatorios";
import type { WeekdayKey } from "../time/slots";

/**
 * Tiempo: todas las columnas son `timestamp without time zone` y el marco es
 * UTC. Drizzle lo respeta en ambas direcciones; `now()` de los `defaultNow()`
 * solo lo respeta porque la conexión fija `TimeZone: "UTC"`
 * (ver src/lib/db/index.ts). No cambies una columna a `timestamptz` de forma
 * aislada: al leerla Drizzle seguiría añadiéndole "+0000" salvo que también
 * lleve `{ withTimezone: true }`.
 */

/* ============================================================
 * Auth (Better Auth + plugin organization)
 * ============================================================ */

export const user = pgTable("user", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const session = pgTable("session", {
  id: text("id").primaryKey(),
  expiresAt: timestamp("expires_at").notNull(),
  token: text("token").notNull().unique(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  ipAddress: text("ip_address"),
  userAgent: text("user_agent"),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  activeOrganizationId: text("active_organization_id"),
});

export const account = pgTable("account", {
  id: text("id").primaryKey(),
  accountId: text("account_id").notNull(),
  providerId: text("provider_id").notNull(),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  accessToken: text("access_token"),
  refreshToken: text("refresh_token"),
  idToken: text("id_token"),
  accessTokenExpiresAt: timestamp("access_token_expires_at"),
  refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
  scope: text("scope"),
  password: text("password"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const verification = pgTable("verification", {
  id: text("id").primaryKey(),
  identifier: text("identifier").notNull(),
  value: text("value").notNull(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
});

export const organization = pgTable("organization", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  slug: text("slug").unique(),
  logo: text("logo"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  metadata: text("metadata"),
});

export const member = pgTable("member", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  userId: text("user_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
  role: text("role").notNull().default("member"),
  nombre: text("nombre"),
  apellido: text("apellido"),
  activo: boolean("activo").notNull().default(true),
  accesoRevocadoAt: timestamp("acceso_revocado_at"),
  /**
   * 069 — baja definitiva del directorio. Distinta de `activo` (068): inactivo
   * es reversible; con `retiradoAt` la persona deja de listarse, de ser
   * candidata y de poder reactivarse. La fila y el `userId` se conservan
   * (autoría histórica). null ⇒ no retirado.
   */
  retiradoAt: timestamp("retirado_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("member_org_id_uq").on(t.organizationId, t.id),
]);

export const invitation = pgTable("invitation", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id")
    .notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  role: text("role"),
  status: text("status").notNull().default("pending"),
  expiresAt: timestamp("expires_at").notNull(),
  inviterId: text("inviter_id")
    .notNull()
    .references(() => user.id, { onDelete: "cascade" }),
});

/* ============================================================
 * Dominio (toda tabla lleva organization_id NOT NULL + índice org-first)
 * ============================================================ */

export const sede = pgTable("sede", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  nombre: text("nombre").notNull(),
  predeterminada: boolean("predeterminada").notNull().default(false),
  modoReparto: text("modo_reparto", { enum: ["shared", "individual"] }).notNull().default("shared"),
  cupo: integer("cupo").notNull().default(5),
  /**
   * 069 — baja de sede. La fila y su id se conservan (historial, tramos,
   * episodios). null ⇒ activa. Una sede retirada no puede ser predeterminada;
   * su nombre sigue reservado (la unicidad de nombre no la excluye).
   */
  retiradaAt: timestamp("retirada_at"),
  /** 075 — dirección para decirle al cliente dónde es. */
  direccion: text("direccion"),
  /** 075 — enlace de Google Maps. */
  mapsUrl: text("maps_url"),
}, (t) => [
  uniqueIndex("sede_org_id_uq").on(t.organizationId, t.id),
  uniqueIndex("sede_org_nombre_uq").on(t.organizationId, sql`lower(${t.nombre})`),
  uniqueIndex("sede_org_predeterminada_uq").on(t.organizationId)
    .where(sql`${t.predeterminada} and ${t.retiradaAt} is null`),
    check("sede_cupo_positivo_ck", sql`${t.cupo} > 0`),
]);

export const miembroSede = pgTable("miembro_sede", {
  organizationId: text("organization_id").notNull(),
  memberId: text("member_id").notNull(),
  sedeId: text("sede_id").notNull(),
}, (t) => [
  primaryKey({ columns: [t.organizationId, t.memberId, t.sedeId] }),
  index("miembro_sede_org_sede_idx").on(t.organizationId, t.sedeId),
  foreignKey({
    columns: [t.organizationId, t.memberId],
    foreignColumns: [member.organizationId, member.id],
    name: "miembro_sede_member_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [t.organizationId, t.sedeId],
    foreignColumns: [sede.organizationId, sede.id],
    name: "miembro_sede_sede_fk",
  }).onDelete("cascade"),
]);

export const turnoEquipo = pgTable("turno_equipo", {
  organizationId: text("organization_id").notNull(),
  memberId: text("member_id").notNull(),
  disponible: boolean("disponible").notNull().default(false),
  turnoIniciadoAt: timestamp("turno_iniciado_at"),
}, (t) => [
  primaryKey({ columns: [t.organizationId, t.memberId] }),
  foreignKey({
    columns: [t.organizationId, t.memberId],
    foreignColumns: [member.organizationId, member.id],
    name: "turno_equipo_member_fk",
  }).onDelete("cascade"),
]);

export const turnoSesion = pgTable("turno_sesion", {
  organizationId: text("organization_id").notNull(),
  memberId: text("member_id").notNull(),
  sessionId: text("session_id").notNull(),
  lastSignalAt: timestamp("last_signal_at").notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.organizationId, t.memberId, t.sessionId] }),
  index("turno_sesion_org_member_signal_idx").on(t.organizationId, t.memberId, t.lastSignalAt),
  foreignKey({
    columns: [t.organizationId, t.memberId],
    foreignColumns: [member.organizationId, member.id],
    name: "turno_sesion_member_fk",
  }).onDelete("cascade"),
]);

export const horarioSede = pgTable("horario_sede", {
  organizationId: text("organization_id").notNull(),
  sedeId: text("sede_id").notNull(),
  weeklyHours: jsonb("weekly_hours").notNull().$type<Partial<Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", { start: string; end: string }[]>>>(),
  timezone: text("timezone").notNull().default("America/Bogota"),
  umbralMinutos: integer("umbral_minutos").notNull().default(25),
  fechasCerradas: jsonb("fechas_cerradas").notNull().$type<string[]>().default(sql`'[]'::jsonb`),
}, (t) => [
  primaryKey({ columns: [t.organizationId, t.sedeId] }),
  foreignKey({
    columns: [t.organizationId, t.sedeId],
    foreignColumns: [sede.organizationId, sede.id],
    name: "horario_sede_sede_fk",
  }).onDelete("cascade"),
]);

export const contact = pgTable(
  "contact",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /**
     * Llave de resolución WhatsApp (003): teléfono normalizado (521→52) o
     * `bsuid:<id>` cuando Meta no manda wa_id. Estable de por vida.
     */
    /**
     * 014: canal por el que vive este contacto. Aditivo y con default: toda
     * fila existente sigue significando exactamente lo mismo.
     */
    channel: text("channel", { enum: ["whatsapp", "instagram", "messenger", "tiktok"] })
      .notNull()
      .default("whatsapp"),
    /**
     * Llave de resolucion. WhatsApp: telefono normalizado (521 a 52) o
     * `bsuid:<id>`. Instagram (014): `ig:<IGSID>`. Estable de por vida.
     * El nombre `wa_identity` se conserva porque es contrato publicado:
     * `/api/bot/context?waIdentity=...` lo recibe y lo devuelve, y hay
     * cerebros externos que dependen de el.
     */
    waIdentity: text("wa_identity").notNull(),
    /** Teléfono como ATRIBUTO opcional (003): falta en contactos BSUID. */
    phone: text("phone"),
    /** Business-Scoped User ID si se conoce (003). */
    waUserId: text("wa_user_id"),
    name: text("name").notNull(),
    /**
     * Quién puso este nombre.
     *
     * `perfil` = lo trajo WhatsApp y puede seguir actualizandose solo;
     * `manual` = lo escribio una persona en el CRM y NADIE lo pisa.
     *
     * Existe porque las dos cosas se necesitan a la vez: un contacto que
     * cambia su nombre de WhatsApp tiene que reflejarse (#51), y el operador
     * que renombro a alguien como "Juan - obra Polanco" no puede perder ese
     * trabajo con el siguiente mensaje.
     */
    nameSource: text("name_source", { enum: ["perfil", "manual"] })
      .notNull()
      .default("perfil"),
    notes: text("notes"),
    /**
     * Ficha de calificación que levanta un cerebro externo por
     * `PUT /api/bot/ficha`. Es un objeto libre a propósito: los datos que
     * importan de un lead los define cada negocio (una clínica querrá
     * "tratamiento", una constructora "metros"), y cablearlos como columnas
     * obligaría a migrar el CRM cada vez que alguien cambia su cuestionario.
     * Merge campo a campo; `null` explícito borra la clave.
     */
    ficha: jsonb("ficha").$type<Record<string, unknown>>(),
    /**
     * De dónde salió el prospecto. NULL = nadie la capturó, y entonces la API
     * la deduce. Así no hace falta backfill ni marcar en falso los contactos
     * que ya existían.
     */
    source: text("source", {
      enum: ["anuncio", "organico", "referido", "conocido", "otro"],
    }),
    /**
     * 027 — El agente no le responde a esta persona: clientes, miembros,
     * proveedores — gente a la que el dueño quiere atender él mismo.
     *
     * Vive en el CONTACTO y no solo en la conversación porque un contacto
     * importado todavía no tiene conversación (no se crean hilos vacíos), y
     * porque al eliminar una conversación (026) la siguiente nacería con el
     * agente encendido. La conversación lo hereda al crearse
     * (`getOrCreateConversation`); después manda el interruptor de la Bandeja.
     */
    aiPaused: boolean("ai_paused").notNull().default(false),
    /** 070 — «No enviar recordatorios»: ninguna cita de esta persona recibe uno. */
    sinRecordatorios: boolean("sin_recordatorios").notNull().default(false),
    archivedAt: timestamp("archived_at"),
    sedeId: text("sede_id"),
    /** 075 — quien lo atendió la última vez; se ofrece primero. */
    profesionalHabitualId: text("profesional_habitual_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    // 014: el canal entra en la llave. Sin el, un IGSID que coincidiera con
    // un telefono normalizado mezclaria dos personas en silencio.
    uniqueIndex("contact_org_channel_identity_uq").on(
      t.organizationId,
      t.channel,
      t.waIdentity
    ),
    index("contact_org_wa_user_id_idx").on(t.organizationId, t.waUserId),
    index("contact_org_name_idx").on(t.organizationId, t.name),
    index("contact_org_sede_idx").on(t.organizationId, t.sedeId),
    foreignKey({
      columns: [t.organizationId, t.sedeId],
      foreignColumns: [sede.organizationId, sede.id],
      name: "contact_sede_fk",
    }),
    foreignKey({
      columns: [t.organizationId, t.profesionalHabitualId],
      foreignColumns: [profesional.organizationId, profesional.id],
      name: "contact_profesional_habitual_fk",
    }),
  ]
);

export const pipelineStage = pgTable(
  "pipeline_stage",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    position: integer("position").notNull(),
    /** open = etapa normal · won / lost = anclas no borrables */
    kind: text("kind", { enum: ["open", "won", "lost"] })
      .notNull()
      .default("open"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("stage_org_pos_idx").on(t.organizationId, t.position)]
);

export const lead = pgTable(
  "lead",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    stageId: text("stage_id")
      .notNull()
      .references(() => pipelineStage.id),
    position: integer("position").notNull().default(0),
    /**
     * Monto de la negociación en CENTAVOS ENTEROS. NULL = nadie lo capturó, que
     * no es lo mismo que cero: un trato sin monto no vale $0, simplemente no se
     * sabe, y el tablero lo dice con palabras en vez de sumar un cero.
     */
    amountCents: integer("amount_cents"),
    /** Moneda del monto; la del negocio al capturarlo (Ajustes → Marca). */
    currency: text("currency"),
    /**
     * Prioridad de cierre. NULL = nadie la ha decidido, que NO es lo mismo que
     * "media": nada la escribe automáticamente, así que el dueño puede confiar
     * en que lo que ve es lo que él puso.
     */
    priority: text("priority", { enum: ["alta", "media", "baja"] }),
    priorityUpdatedAt: timestamp("priority_updated_at"),
    lastActivityAt: timestamp("last_activity_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("lead_contact_uq").on(t.contactId),
    uniqueIndex("lead_org_id_uq").on(t.organizationId, t.id),
    index("lead_org_stage_idx").on(t.organizationId, t.stageId, t.position),
  ]
);

/**
 * Bitácora de movimientos de etapa: append-only. Nada se actualiza ni se borra;
 * corregir un dato es agregar un movimiento nuevo.
 *
 * Es el cimiento de todo lo histórico: sin ella el CRM solo sabe dónde está
 * cada lead HOY, y "¿cuánto cerré en julio?" no tiene respuesta.
 *
 * Regla dura: la ÚNICA puerta que escribe aquí —y que escribe `lead.stage_id`—
 * es `src/server/leads/stage-history.ts`. Un unit test de vigilancia falla si
 * aparece otra escritura, porque un camino que mueva el lead sin registrar el
 * evento no truena: solo hace que las gráficas mientan meses después.
 */
export const leadStageEvent = pgTable(
  "lead_stage_event",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    leadId: text("lead_id")
      .notNull()
      .references(() => lead.id, { onDelete: "cascade" }),
    /** Denormalizado a propósito: casi toda agregación cruza con el contacto,
     *  y el join extra se pagaría en cada consulta. */
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    /** NULL = el lead nació en `toStage` (evento de creación). */
    fromStageId: text("from_stage_id").references(() => pipelineStage.id, {
      onDelete: "set null",
    }),
    fromStageName: text("from_stage_name"),
    toStageId: text("to_stage_id").references(() => pipelineStage.id, {
      onDelete: "set null",
    }),
    /** Snapshots: sobreviven al renombre y al borrado de la etapa, para que
     *  reorganizar el tablero de hoy no reescriba el embudo del pasado. */
    toStageName: text("to_stage_name").notNull(),
    toStageKind: text("to_stage_kind", { enum: ["open", "won", "lost"] })
      .notNull()
      .default("open"),
    /** Cuándo PASÓ (no cuándo se registró). */
    occurredAt: timestamp("occurred_at").notNull().defaultNow(),
    /** NULL = no lo movió una persona (bot, sistema, migración). */
    actorUserId: text("actor_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    source: text("source", {
      enum: ["dueno", "bot", "sistema", "migracion"],
    })
      .notNull()
      .default("dueno"),
    /** true = fecha SEMBRADA en la migración, no observada. Cuenta para los
     *  totales pero jamás para promedios de tiempo. */
    approximate: boolean("approximate").notNull().default(false),
    lossReason: text("loss_reason", {
      enum: [
        "precio",
        "no_es_perfil",
        "sin_presupuesto",
        "eligio_otro",
        "nunca_contesto",
        "otro",
      ],
    }),
    lossNote: text("loss_note"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("lse_org_occurred_idx").on(t.organizationId, t.occurredAt),
    index("lse_lead_occurred_idx").on(t.leadId, t.occurredAt),
    index("lse_org_kind_occurred_idx").on(
      t.organizationId,
      t.toStageKind,
      t.occurredAt
    ),
    // Perder un trato sin motivo es imposible a nivel de BASE, no por
    // disciplina de cada ruta. La excepción es la siembra de la migración: no
    // puede inventar un motivo que nadie capturó.
    check(
      "lse_loss_reason_ck",
      sql`${t.toStageKind} <> 'lost' OR ${t.approximate} = true OR ${t.lossReason} IS NOT NULL`
    ),
  ]
);

export const conversation = pgTable(
  "conversation",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    /** Conversación del Laboratorio: jamás toca la API de WhatsApp. */
    isTest: boolean("is_test").notNull().default(false),
    /**
     * 014: canal de la conversacion. Denormalizado del contacto a proposito:
     * el ruteo de salida y el filtro de la bandeja lo leen en cada mensaje.
     */
    channel: text("channel", { enum: ["whatsapp", "instagram", "messenger", "tiktok"] })
      .notNull()
      .default("whatsapp"),
    /**
     * 014: identificador del hilo en la plataforma de origen. Zernio entrega
     * un conversationId opaco ("no asumas su formato") que hace falta para
     * responder; WhatsApp no lo necesita y queda null.
     */
    channelThreadRef: text("channel_thread_ref"),
    aiEnabled: boolean("ai_enabled").notNull().default(true),
    handoffAt: timestamp("handoff_at"),
    handoffReason: text("handoff_reason", {
      // 008: manual_reply = el dueño respondió desde la app del teléfono.
      // hostilidad = el lead se puso agresivo y el agente se retiró.
      enum: [
        "cliente",
        "modelo",
        "error",
        "ventana",
        "hostilidad",
        "manual_reply",
      ],
    }),
    lastInboundAt: timestamp("last_inbound_at"),
    lastMessageAt: timestamp("last_message_at"),
    unreadCount: integer("unread_count").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    // Una conversación real por contacto; las de prueba no compiten.
    uniqueIndex("conversation_org_contact_real_uq")
      .on(t.organizationId, t.contactId)
      .where(sql`${t.isTest} = false`),
    index("conversation_org_last_idx").on(t.organizationId, t.lastMessageAt),
    uniqueIndex("conversation_org_id_uq").on(t.organizationId, t.id),
  ]
);

export const tramoConversacion = pgTable("tramo_conversacion", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  sedeId: text("sede_id"),
  // Identidad histórica. Cambiar la credencial no reescribe tramos de recepción.
  phoneNumberId: text("phone_number_id"),
  abiertoAt: timestamp("abierto_at").notNull().defaultNow(),
  cerradoAt: timestamp("cerrado_at"),
  ficha: jsonb("ficha").$type<Record<string, unknown>>(),
  notasContacto: text("notas_contacto"),
  notaTraspaso: text("nota_traspaso"),
  actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
}, (t) => [
  unique("tramo_org_conversacion_id_uq").on(t.organizationId, t.conversationId, t.id),
  uniqueIndex("tramo_org_conversacion_abierto_uq").on(t.organizationId, t.conversationId)
    .where(sql`${t.cerradoAt} is null`),
  index("tramo_org_sede_idx").on(t.organizationId, t.sedeId, t.conversationId),
  index("tramo_org_numero_idx").on(t.organizationId, t.phoneNumberId, t.conversationId),
  foreignKey({
    columns: [t.organizationId, t.conversationId],
    foreignColumns: [conversation.organizationId, conversation.id],
    name: "tramo_conversacion_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [t.organizationId, t.sedeId],
    foreignColumns: [sede.organizationId, sede.id],
    name: "tramo_sede_fk",
  }),
  check("tramo_ambito_ck", sql`(${t.sedeId} is null) <> (${t.phoneNumberId} is null)`),
]);

export const operacionRuteo = pgTable("operacion_ruteo", {
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  operationId: text("operation_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  huella: text("huella").notNull(),
  resultado: jsonb("resultado"),
}, (t) => [
  primaryKey({ columns: [t.organizationId, t.operationId] }),
  index("operacion_ruteo_org_conversacion_idx").on(t.organizationId, t.conversationId),
  foreignKey({
    columns: [t.organizationId, t.conversationId],
    foreignColumns: [conversation.organizationId, conversation.id],
    name: "operacion_ruteo_conversacion_fk",
  }).onDelete("cascade"),
]);

export const trabajoConversacion = pgTable("trabajo_conversacion", {
  organizationId: text("organization_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  estado: text("estado", { enum: ["cola", "atencion", "espera", "finalizado"] }).notNull(),
  memberId: text("member_id"),
  version: integer("version").notNull().default(1),
  enColaAt: timestamp("en_cola_at").notNull().defaultNow(),
  esperaHumanaAt: timestamp("espera_humana_at"),
}, (t) => [
  primaryKey({ columns: [t.organizationId, t.conversationId] }),
  index("trabajo_org_estado_cola_idx").on(t.organizationId, t.estado, t.enColaAt),
  index("trabajo_org_miembro_estado_idx").on(t.organizationId, t.memberId, t.estado),
  foreignKey({
    columns: [t.organizationId, t.conversationId],
    foreignColumns: [conversation.organizationId, conversation.id],
    name: "trabajo_conversacion_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [t.organizationId, t.memberId],
    foreignColumns: [member.organizationId, member.id],
    name: "trabajo_responsable_fk",
  }),
  check("trabajo_estado_responsable_ck",
    sql`${t.estado} = 'espera' OR
        (${t.estado} = 'atencion') = (${t.memberId} is not null)`),
]);

export const eventoTrabajo = pgTable("evento_trabajo", {
  organizationId: text("organization_id").notNull(),
  conversationId: text("conversation_id").notNull(),
  version: integer("version").notNull(),
  tipo: text("tipo").notNull(),
  responsableId: text("responsable_id"),
  actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
  motivo: text("motivo"),
  ocurridoAt: timestamp("ocurrido_at").notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.organizationId, t.conversationId, t.version] }),
  foreignKey({
    columns: [t.organizationId, t.conversationId],
    foreignColumns: [trabajoConversacion.organizationId, trabajoConversacion.conversationId],
    name: "evento_trabajo_conversacion_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [t.organizationId, t.responsableId],
    foreignColumns: [member.organizationId, member.id],
    name: "evento_trabajo_responsable_fk",
  }),
]);

/** Una oportunidad comercial dentro de un lead; la cobertura no cambia su crédito. */
export const episodioComercial = pgTable("episodio_comercial", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  leadId: text("lead_id").notNull(),
  sedeOrigenId: text("sede_origen_id").notNull(),
  preferidoMemberId: text("preferido_member_id"),
  creditoMemberId: text("credito_member_id"),
  creditoAsignadoAt: timestamp("credito_asignado_at"),
  abiertoAt: timestamp("abierto_at").notNull().defaultNow(),
  abiertoPorUserId: text("abierto_por_user_id").references(() => user.id, { onDelete: "set null" }),
  operationId: text("operation_id"),
  cerradoAt: timestamp("cerrado_at"),
  cierreTipo: text("cierre_tipo", { enum: ["won", "lost"] }),
  cerradoPorUserId: text("cerrado_por_user_id").references(() => user.id, { onDelete: "set null" }),
}, (t) => [
  uniqueIndex("episodio_comercial_abierto_uq").on(t.organizationId, t.leadId)
    .where(sql`${t.cerradoAt} is null`),
  uniqueIndex("episodio_comercial_operation_uq").on(t.organizationId, t.operationId)
    .where(sql`${t.operationId} is not null`),
  index("episodio_comercial_org_sede_abierto_idx").on(t.organizationId, t.sedeOrigenId, t.abiertoAt),
  index("episodio_comercial_org_lead_idx").on(t.organizationId, t.leadId, t.abiertoAt),
  foreignKey({
    columns: [t.organizationId, t.leadId],
    foreignColumns: [lead.organizationId, lead.id],
    name: "episodio_comercial_lead_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [t.organizationId, t.sedeOrigenId],
    foreignColumns: [sede.organizationId, sede.id],
    name: "episodio_comercial_sede_fk",
  }),
  foreignKey({
    columns: [t.organizationId, t.preferidoMemberId],
    foreignColumns: [member.organizationId, member.id],
    name: "episodio_comercial_preferido_fk",
  }),
  foreignKey({
    columns: [t.organizationId, t.creditoMemberId],
    foreignColumns: [member.organizationId, member.id],
    name: "episodio_comercial_credito_fk",
  }),
  check("episodio_comercial_credito_ck",
    sql`(${t.creditoMemberId} is null) = (${t.creditoAsignadoAt} is null)`),
  check("episodio_comercial_cierre_ck",
    sql`(${t.cerradoAt} is null) = (${t.cierreTipo} is null)`),
]);

/** Estado de justicia por sede y miembro, reiniciado al comenzar un turno nuevo. */
export const prioridadMiembroSede = pgTable("prioridad_miembro_sede", {
  organizationId: text("organization_id").notNull(),
  sedeId: text("sede_id").notNull(),
  memberId: text("member_id").notNull(),
  turnoIniciadoAt: timestamp("turno_iniciado_at"),
  saldoMicro: integer("saldo_micro").notNull().default(0),
  ultimaAsignacionAt: timestamp("ultima_asignacion_at"),
}, (t) => [
  primaryKey({ columns: [t.organizationId, t.sedeId, t.memberId] }),
  foreignKey({
    columns: [t.organizationId, t.memberId, t.sedeId],
    foreignColumns: [miembroSede.organizationId, miembroSede.memberId, miembroSede.sedeId],
    name: "prioridad_miembro_sede_membresia_fk",
  }).onDelete("cascade"),
]);

export const message = pgTable(
  "message",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    tramoId: text("tramo_id"),
    authorUserId: text("author_user_id").references(() => user.id, { onDelete: "set null" }),
    /** ID de WhatsApp — UNIQUE (idempotencia). Nullable en salientes de prueba. */
    waMessageId: text("wa_message_id").unique(),
    direction: text("direction", { enum: ["in", "out"] }).notNull(),
    type: text("type").notNull().default("text"),
    text: text("text"),
    status: text("status", {
      enum: ["pending", "sent", "delivered", "read", "failed"],
    })
      .notNull()
      .default("pending"),
    error: text("error"),
    aiGenerated: boolean("ai_generated").notNull().default(false),
    /**
     * 008 — Origen del saliente: IA (bot), operador del CRM, manual desde la
     * app de WhatsApp Business del teléfono (echo), o plantilla. En entrantes
     * queda el default y la UI lo ignora. 070 — `automatico`: plantilla que
     * envió el CRM sin que nadie la pulsara (recordatorios y avisos de cita).
     */
    origin: text("origin", {
      enum: ["ai", "operator", "manual", "template", "automatico"],
    })
      .notNull()
      .default("operator"),
    /** 008 — Adjunto del mensaje (imagen, doc, ubicación…), si lo hay. */
    mediaAssetId: text("media_asset_id").references(() => mediaAsset.id, {
      onDelete: "set null",
    }),
    /**
     * 039 — `wamid` del mensaje al que responde (cita). Sin FK: el citado
     * puede no estar en el CRM; se resuelve al leer (`inbox/quotes.ts`).
     */
    replyToWaMessageId: text("reply_to_wa_message_id"),
    waTimestamp: timestamp("wa_timestamp"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("message_org_conv_idx").on(
      t.organizationId,
      t.conversationId,
      t.createdAt
    ),
    index("message_org_tramo_idx").on(t.organizationId, t.tramoId, t.createdAt),
    foreignKey({
      columns: [t.organizationId, t.conversationId, t.tramoId],
      foreignColumns: [tramoConversacion.organizationId, tramoConversacion.conversationId, tramoConversacion.id],
      name: "message_tramo_fk",
    }),
  ]
);

/**
 * 008 — Adjuntos: archivo (imagen/video/audio/documento/sticker) copiado al
 * volumen local (`MEDIA_DIR`) o contenido estructurado (location/contacts) en
 * `payload`. Meta expira sus archivos (~30 días): el disco propio es la
 * fuente durable (constitución II: sin S3/R2).
 */
export const mediaAsset = pgTable(
  "media_asset",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: text("kind", {
      enum: [
        "image",
        "video",
        "audio",
        "document",
        "sticker",
        "location",
        "contacts",
      ],
    }).notNull(),
    /** media id de Graph (entrantes/salientes subidos); NULL en location/contacts. */
    waMediaId: text("wa_media_id"),
    mimeType: text("mime_type"),
    fileName: text("file_name"),
    fileSize: integer("file_size"),
    caption: text("caption"),
    /** location {latitude, longitude, name?, address?} o contacts (subset). */
    payload: jsonb("payload"),
    /** Ruta relativa dentro de MEDIA_DIR; NULL si aún no descargado o no aplica. */
    storagePath: text("storage_path"),
    fetchStatus: text("fetch_status", {
      enum: ["available", "pending", "failed"],
    })
      .notNull()
      .default("pending"),
    fetchError: text("fetch_error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("media_asset_org_idx").on(t.organizationId, t.createdAt),
    index("media_asset_wa_media_idx").on(t.waMediaId),
  ]
);

export const metaCredentials = pgTable(
  "meta_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    wabaId: text("waba_id").notNull(),
    /**
     * 065 — La Cuenta de mensajes del split de 2026: donde viven las
     * plantillas y el método de pago. `waba_id` sigue siendo la Cuenta de
     * WhatsApp (la del número). Nula = instancia de una sola ID, como antes.
     */
    messagingAccountId: text("messaging_account_id"),
    phoneNumberId: text("phone_number_id").notNull(),
    displayPhoneNumber: text("display_phone_number"),
    verifiedName: text("verified_name"),
    tokenCipher: text("token_cipher").notNull(),
    tokenIv: text("token_iv").notNull(),
    tokenTag: text("token_tag").notNull(),
    status: text("status", { enum: ["connected", "reconnect_required"] })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("meta_credentials_org_uq").on(t.organizationId),
    // El webhook enruta por phone_number_id: debe ser único en la instancia.
    uniqueIndex("meta_credentials_phone_uq").on(t.phoneNumberId),
    uniqueIndex("meta_credentials_org_phone_uq").on(t.organizationId, t.phoneNumberId),
  ]
);

/** Configuración territorial del número conectado (068, T10–T11). */
export const whatsappRouting = pgTable("whatsapp_routing", {
  organizationId: text("organization_id").notNull(),
  phoneNumberId: text("phone_number_id").notNull(),
  mode: text("mode", { enum: ["dedicated", "shared"] }).notNull(),
  sedeId: text("sede_id"),
  question: text("question"),
}, (t) => [
  primaryKey({ columns: [t.organizationId, t.phoneNumberId], name: "whatsapp_routing_pk" }),
  foreignKey({
    columns: [t.organizationId, t.phoneNumberId],
    foreignColumns: [metaCredentials.organizationId, metaCredentials.phoneNumberId],
    name: "whatsapp_routing_number_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [t.organizationId, t.sedeId],
    foreignColumns: [sede.organizationId, sede.id],
    name: "whatsapp_routing_sede_fk",
  }).onDelete("restrict"),
  check("whatsapp_routing_mode_ck", sql`
    (${t.mode} = 'dedicated' AND ${t.sedeId} IS NOT NULL AND ${t.question} IS NULL)
    OR (${t.mode} = 'shared' AND ${t.sedeId} IS NULL AND ${t.question} IS NOT NULL)
  `),
]);

export const whatsappRoutingRule = pgTable("whatsapp_routing_rule", {
  organizationId: text("organization_id").notNull(),
  phoneNumberId: text("phone_number_id").notNull(),
  normalizedResponse: text("normalized_response").notNull(),
  response: text("response").notNull(),
  sedeId: text("sede_id").notNull(),
}, (t) => [
  primaryKey({
    columns: [t.organizationId, t.phoneNumberId, t.normalizedResponse],
    name: "whatsapp_routing_rule_pk",
  }),
  index("whatsapp_routing_rule_org_sede_idx").on(t.organizationId, t.sedeId),
  foreignKey({
    columns: [t.organizationId, t.phoneNumberId],
    foreignColumns: [whatsappRouting.organizationId, whatsappRouting.phoneNumberId],
    name: "whatsapp_routing_rule_config_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [t.organizationId, t.sedeId],
    foreignColumns: [sede.organizationId, sede.id],
    name: "whatsapp_routing_rule_sede_fk",
  }).onDelete("restrict"),
]);

export const miembroRecepcion = pgTable("miembro_recepcion", {
  organizationId: text("organization_id").notNull(),
  memberId: text("member_id").notNull(),
  phoneNumberId: text("phone_number_id").notNull(),
}, (t) => [
  primaryKey({ columns: [t.organizationId, t.memberId, t.phoneNumberId] }),
  index("miembro_recepcion_org_phone_idx").on(t.organizationId, t.phoneNumberId),
  foreignKey({
    columns: [t.organizationId, t.memberId],
    foreignColumns: [member.organizationId, member.id],
    name: "miembro_recepcion_member_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [t.organizationId, t.phoneNumberId],
    foreignColumns: [metaCredentials.organizationId, metaCredentials.phoneNumberId],
    name: "miembro_recepcion_numero_fk",
  }).onDelete("cascade"),
]);

/**
 * 014 - Credenciales del canal de Instagram. Tabla explicita (no un jsonb
 * generico) porque unas credenciales tienen forma fija y conocida: asi
 * conservan tipado e indices. El token se cifra con los mismos helpers que el
 * de WhatsApp; un segundo mecanismo de cifrado seria un segundo mecanismo que
 * auditar.
 */
export const instagramCredentials = pgTable(
  "instagram_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** De donde vienen los mensajes: API unificada o app propia de Meta. */
    source: text("source", { enum: ["zernio", "meta"] }).notNull(),
    /** IG_ID del perfil profesional: por el enruta el webhook. */
    igUserId: text("ig_user_id").notNull(),
    /** Zernio: accountId de la cuenta conectada. Meta directo: null. */
    accountRef: text("account_ref"),
    username: text("username"),
    tokenCipher: text("token_cipher").notNull(),
    tokenIv: text("token_iv").notNull(),
    tokenTag: text("token_tag").notNull(),
    /**
     * 030 — Obsoleta: el secreto iba en claro. Nada la escribe; el arranque
     * la cifra en las columnas de abajo y la deja en nulo. Se quita en una
     * versión mayor (spec 030, D6).
     */
    webhookSecret: text("webhook_secret"),
    /** 030 — Secreto HMAC de las entregas de Zernio, cifrado como el token. */
    webhookSecretCipher: text("webhook_secret_cipher"),
    webhookSecretIv: text("webhook_secret_iv"),
    webhookSecretTag: text("webhook_secret_tag"),
    status: text("status", { enum: ["connected", "reconnect_required"] })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("instagram_credentials_org_uq").on(t.organizationId),
    uniqueIndex("instagram_credentials_ig_user_uq").on(t.igUserId),
    index("instagram_credentials_account_ref_idx").on(t.accountRef),
  ]
);

/**
 * 017 — Credenciales del canal de Messenger: la página de Facebook y su token
 * de acceso, cifrado con el mismo AES-256-GCM que los demás. Tabla propia y
 * explícita, como la de Instagram: unas credenciales tienen forma fija y
 * conocida, y esconderlas en un jsonb perdería el tipado y los índices.
 */
export const messengerCredentials = pgTable(
  "messenger_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** De donde vienen los mensajes: API unificada o app propia de Meta. */
    source: text("source", { enum: ["zernio", "meta"] })
      .notNull()
      .default("meta"),
    /**
     * ID de la página de Facebook: por él enruta el webhook de Meta
     * (`entry[].id`). En modo Zernio puede no conocerse — ahí enruta
     * `account_ref` — así que es opcional.
     */
    pageId: text("page_id"),
    pageName: text("page_name"),
    /** Zernio: accountId de la cuenta conectada. Meta directo: null. */
    accountRef: text("account_ref"),
    tokenCipher: text("token_cipher").notNull(),
    tokenIv: text("token_iv").notNull(),
    tokenTag: text("token_tag").notNull(),
    /**
     * 030 — Obsoleta: el secreto iba en claro. Nada la escribe; el arranque
     * la cifra en las columnas de abajo y la deja en nulo. Se quita en una
     * versión mayor (spec 030, D6).
     */
    webhookSecret: text("webhook_secret"),
    /** 030 — Secreto HMAC de las entregas de Zernio, cifrado como el token. */
    webhookSecretCipher: text("webhook_secret_cipher"),
    webhookSecretIv: text("webhook_secret_iv"),
    webhookSecretTag: text("webhook_secret_tag"),
    status: text("status", { enum: ["connected", "reconnect_required"] })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("messenger_credentials_org_uq").on(t.organizationId),
    uniqueIndex("messenger_credentials_page_uq").on(t.pageId),
    index("messenger_credentials_account_ref_idx").on(t.accountRef),
  ]
);

/**
 * 022 — Credenciales del canal de TikTok.
 *
 * TikTok no abre su API de mensajes a una app propia como hace Meta: llega por
 * la API unificada de Zernio. `source` existe, con un solo valor, para que una
 * fuente futura no pida otra migración (mismo patrón que
 * `messenger_credentials`).
 */
export const tiktokCredentials = pgTable(
  "tiktok_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    source: text("source", { enum: ["zernio"] }).notNull().default("zernio"),
    /** `accountId` de la cuenta en Zernio: por él enruta el webhook. */
    accountRef: text("account_ref").notNull(),
    /** Usuario de TikTok, solo para enseñarlo en Ajustes. */
    username: text("username"),
    tokenCipher: text("token_cipher").notNull(),
    tokenIv: text("token_iv").notNull(),
    tokenTag: text("token_tag").notNull(),
    /**
     * 030 — Obsoleta: el secreto iba en claro. Nada la escribe; el arranque
     * la cifra en las columnas de abajo y la deja en nulo. Se quita en una
     * versión mayor (spec 030, D6).
     */
    webhookSecret: text("webhook_secret"),
    /** 030 — Secreto HMAC de las entregas de Zernio, cifrado como el token. */
    webhookSecretCipher: text("webhook_secret_cipher"),
    webhookSecretIv: text("webhook_secret_iv"),
    webhookSecretTag: text("webhook_secret_tag"),
    status: text("status", { enum: ["connected", "reconnect_required"] })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("tiktok_credentials_org_uq").on(t.organizationId),
    uniqueIndex("tiktok_credentials_account_ref_uq").on(t.accountRef),
  ]
);

export const agentProfile = pgTable(
  "agent_profile",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    enabled: boolean("enabled").notNull().default(false),
    name: text("name").notNull().default("Asistente"),
    tone: text("tone"),
    instructions: text("instructions"),
    escalationRules: text("escalation_rules"),
    greeting: text("greeting"),
    /** 034 — El rol del agente (`src/lib/agent-roles.ts`). */
    role: text("role").notNull().default("calificador"),
    /**
     * 034 — Herramientas encendidas por clave del catálogo. `null` conserva
     * las predeterminadas. El enrutamiento y el reparto se activan en el perfil.
     */
    tools: jsonb("tools").$type<string[]>(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("agent_profile_org_uq").on(t.organizationId)]
);

export const kbEntry = pgTable(
  "kb_entry",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["qa", "block"] }).notNull(),
    question: text("question"),
    answer: text("answer"),
    content: text("content"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [index("kb_org_idx").on(t.organizationId)]
);

export const template = pgTable(
  "template",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    language: text("language").notNull(),
    category: text("category").notNull(),
    body: text("body").notNull(),
    status: text("status", {
      enum: ["draft", "pending", "approved", "rejected"],
    })
      .notNull()
      .default("draft"),
    rejectionReason: text("rejection_reason"),
    waTemplateId: text("wa_template_id"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("template_org_name_lang_uq").on(
      t.organizationId,
      t.name,
      t.language
    ),
  ]
);

export const agentTestRun = pgTable(
  "agent_test_run",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    status: text("status", { enum: ["running", "done", "failed"] })
      .notNull()
      .default("running"),
    score: integer("score"),
    error: text("error"),
    startedAt: timestamp("started_at").notNull().defaultNow(),
    finishedAt: timestamp("finished_at"),
  },
  (t) => [
    // Lock de concurrencia en BD: máximo 1 corrida activa por organización.
    uniqueIndex("test_run_org_running_uq")
      .on(t.organizationId)
      .where(sql`${t.status} = 'running'`),
    index("test_run_org_idx").on(t.organizationId, t.startedAt),
  ]
);

/* ============================================================
 * 015 — Motor de agenda (detrás de la bandera AGENDA)
 *
 * Las tablas se crean SIEMPRE, encendida o apagada la bandera: una tabla
 * vacía es inerte, y a cambio todas las instancias del mundo comparten la
 * misma estructura y la misma cadena de migraciones (ADR-001).
 * ============================================================ */

/* ============================================================
 * 075 — Agenda por profesional (tras las banderas AGENDA + PROFESIONALES)
 * Nombres neutros: en pantalla cada negocio elige sus palabras.
 * ============================================================ */

/** Lo que un profesional sabe hacer. Decide quién puede atender un servicio. */
export const especialidad = pgTable("especialidad", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  nombre: text("nombre").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("especialidad_org_id_uq").on(t.organizationId, t.id),
  uniqueIndex("especialidad_org_nombre_uq").on(t.organizationId, sql`lower(${t.nombre})`),
]);

/** Quien atiende. Existe sin cuenta de acceso: `memberId` es opcional. */
export const profesional = pgTable("profesional", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  /** Como se le dice al cliente: «Dra. Ruiz». */
  nombre: text("nombre").notNull(),
  /** Lugar en el orden del negocio: el menor se ofrece primero. */
  orden: integer("orden").notNull().default(0),
  activo: boolean("activo").notNull().default(true),
  /** Cuenta del equipo vinculada; null ⇒ sin cuenta. */
  memberId: text("member_id").references(() => member.id, { onDelete: "set null" }),
  /** Id en un sistema externo de gestión; hoy nadie lo escribe. */
  referenciaExterna: text("referencia_externa"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("profesional_org_id_uq").on(t.organizationId, t.id),
  uniqueIndex("profesional_org_nombre_uq").on(t.organizationId, sql`lower(${t.nombre})`),
  uniqueIndex("profesional_org_member_uq").on(t.organizationId, t.memberId)
    .where(sql`${t.memberId} is not null`),
  index("profesional_org_orden_idx").on(t.organizationId, t.orden),
]);

export const profesionalEspecialidad = pgTable("profesional_especialidad", {
  organizationId: text("organization_id").notNull(),
  profesionalId: text("profesional_id").notNull(),
  especialidadId: text("especialidad_id").notNull(),
  /** 079 — Lugar en ESTA especialidad: el menor se ofrece primero. */
  orden: integer("orden").notNull().default(0),
  /** 079 — Su parte en el reparto por porcentaje (0 = solo si nadie más puede). */
  peso: integer("peso").notNull().default(1),
}, (t) => [
  primaryKey({ columns: [t.organizationId, t.profesionalId, t.especialidadId] }),
  foreignKey({
    columns: [t.organizationId, t.profesionalId],
    foreignColumns: [profesional.organizationId, profesional.id],
    name: "profesional_especialidad_prof_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [t.organizationId, t.especialidadId],
    foreignColumns: [especialidad.organizationId, especialidad.id],
    name: "profesional_especialidad_esp_fk",
  }).onDelete("cascade"),
  check("profesional_especialidad_orden_ck", sql`${t.orden} >= 0`),
  check("profesional_especialidad_peso_ck", sql`${t.peso} between 0 and 100`),
]);

/** Donde se atiende. Pertenece a una sede. */
export const sala = pgTable("sala", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  sedeId: text("sede_id").notNull(),
  nombre: text("nombre").notNull(),
  /** A igualdad de condiciones se asigna la de menor orden. */
  orden: integer("orden").notNull().default(0),
  /** Etiquetas libres: «Rayos X panorámico». Se comparan normalizadas. */
  equipamiento: jsonb("equipamiento").notNull().$type<string[]>().default(sql`'[]'::jsonb`),
  /** Minutos de limpieza tras cada cita; null ⇒ el valor del negocio. */
  limpiezaMinutos: integer("limpieza_minutos"),
  activa: boolean("activa").notNull().default(true),
  referenciaExterna: text("referencia_externa"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("sala_org_id_uq").on(t.organizationId, t.id),
  uniqueIndex("sala_org_sede_nombre_uq").on(t.organizationId, t.sedeId, sql`lower(${t.nombre})`),
  foreignKey({
    columns: [t.organizationId, t.sedeId],
    foreignColumns: [sede.organizationId, sede.id],
    name: "sala_sede_fk",
  }),
  check("sala_limpieza_ck", sql`${t.limpiezaMinutos} is null or ${t.limpiezaMinutos} between 0 and 120`),
]);

/** Lo que se agenda: duración y qué exige de quien atiende y de la sala. */
export const servicio = pgTable("servicio", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  nombre: text("nombre").notNull(),
  /** Una línea para el cerebro: cuándo elegir este servicio. */
  descripcion: text("descripcion"),
  duracionMinutos: integer("duracion_minutos").notNull(),
  /** null ⇒ lo atiende cualquier profesional. */
  especialidadId: text("especialidad_id"),
  /** null ⇒ sirve cualquier sala. */
  equipamientoRequerido: text("equipamiento_requerido"),
  /** false ⇒ solo lo agenda el personal; el cerebro traspasa. */
  agendablePorAgente: boolean("agendable_por_agente").notNull().default(true),
  /** El que se agenda cuando no está claro qué necesita la persona. */
  predeterminado: boolean("predeterminado").notNull().default(false),
  /** 079 — Solo para el personal. Centavos enteros; null = sin precio. Nunca viaja al cerebro. */
  precioCentavos: bigint("precio_centavos", { mode: "number" }),
  /** 079 — Informativo: cuántas sesiones lleva. No agenda varias citas. */
  sesiones: integer("sesiones"),
  /** 079 — Salas donde se puede hacer. null ⇒ cualquiera (además del equipamiento). */
  salaIds: jsonb("sala_ids").$type<string[] | null>(),
  /** 079 — true ⇒ el cerebro no lo recibe ni lo puede agendar. */
  ocultoAlAgente: boolean("oculto_al_agente").notNull().default(false),
  activo: boolean("activo").notNull().default(true),
  orden: integer("orden").notNull().default(0),
  referenciaExterna: text("referencia_externa"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("servicio_org_id_uq").on(t.organizationId, t.id),
  uniqueIndex("servicio_org_nombre_uq").on(t.organizationId, sql`lower(${t.nombre})`),
  uniqueIndex("servicio_org_predeterminado_uq").on(t.organizationId)
    .where(sql`${t.predeterminado} and ${t.activo}`),
  foreignKey({
    columns: [t.organizationId, t.especialidadId],
    foreignColumns: [especialidad.organizationId, especialidad.id],
    name: "servicio_especialidad_fk",
  }),
  check("servicio_duracion_ck", sql`${t.duracionMinutos} between 5 and 480`),
  check("servicio_precio_ck", sql`${t.precioCentavos} is null or ${t.precioCentavos} between 0 and 100000000000`),
  check("servicio_sesiones_ck", sql`${t.sesiones} is null or ${t.sesiones} between 1 and 99`),
  check("servicio_oculto_ck", sql`not (${t.ocultoAlAgente} and (${t.agendablePorAgente} or ${t.predeterminado}))`),
]);

/** 079 — Lo que un profesional NO atiende, aunque su especialidad lo traiga. */
export const profesionalServicioExcluido = pgTable("profesional_servicio_excluido", {
  organizationId: text("organization_id").notNull(),
  profesionalId: text("profesional_id").notNull(),
  servicioId: text("servicio_id").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  primaryKey({ columns: [t.organizationId, t.profesionalId, t.servicioId] }),
  foreignKey({
    columns: [t.organizationId, t.profesionalId],
    foreignColumns: [profesional.organizationId, profesional.id],
    name: "profesional_servicio_excluido_prof_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [t.organizationId, t.servicioId],
    foreignColumns: [servicio.organizationId, servicio.id],
    name: "profesional_servicio_excluido_srv_fk",
  }).onDelete("cascade"),
  index("profesional_servicio_excluido_srv_idx").on(t.organizationId, t.servicioId),
]);

/**
 * Un bloque del horario semanal de un profesional, en una sede. Varias filas
 * por día = turno partido. Hora de PARED, como `calendar_settings.weekly_hours`.
 */
export const franjaProfesional = pgTable("franja_profesional", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  profesionalId: text("profesional_id").notNull(),
  sedeId: text("sede_id").notNull(),
  dia: text("dia", { enum: ["mon", "tue", "wed", "thu", "fri", "sat", "sun"] }).notNull(),
  /** «HH:mm». */
  inicio: text("inicio").notNull(),
  fin: text("fin").notNull(),
  /** null ⇒ todo lo que el profesional hace; si no, solo estos servicios. */
  servicioIds: jsonb("servicio_ids").$type<string[]>(),
}, (t) => [
  index("franja_profesional_org_prof_idx").on(t.organizationId, t.profesionalId),
  foreignKey({
    columns: [t.organizationId, t.profesionalId],
    foreignColumns: [profesional.organizationId, profesional.id],
    name: "franja_profesional_prof_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [t.organizationId, t.sedeId],
    foreignColumns: [sede.organizationId, sede.id],
    name: "franja_profesional_sede_fk",
  }),
]);

/**
 * 078 — La regla de una repetición semanal, o el grupo de varios días guardados
 * juntos. Sus días son filas de `franja_fecha` (clase `atiende`) o bloqueos de
 * `booking` (clase `no_atiende`). No se borra: una serie sin días por venir es
 * una fila sin uso.
 */
export const serieFecha = pgTable("serie_fecha", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  profesionalId: text("profesional_id").notNull(),
  clase: text("clase", { enum: ["atiende", "no_atiende"] }).notNull(),
  /** true = «Cada semana»; false = grupo de días sueltos guardados juntos. */
  repite: boolean("repite").notNull().default(false),
  /** Con `repite`: los días de la semana de la regla. Si no, []. */
  dias: jsonb("dias").$type<WeekdayKey[]>().notNull().default([]),
  /** «YYYY-MM-DD». Con `repite`, la regla; si no, el primer y el último día del grupo. */
  desde: text("desde").notNull(),
  hasta: text("hasta").notNull(),
  omitirFestivos: boolean("omitir_festivos").notNull().default(true),
  autorUserId: text("autor_user_id").references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("serie_fecha_org_id_uq").on(t.organizationId, t.id),
  index("serie_fecha_org_prof_idx").on(t.organizationId, t.profesionalId),
  foreignKey({
    columns: [t.organizationId, t.profesionalId],
    foreignColumns: [profesional.organizationId, profesional.id],
    name: "serie_fecha_prof_fk",
  }).onDelete("cascade"),
  check("serie_fecha_rango_ck", sql`${t.desde} ~ '^\\d{4}-\\d{2}-\\d{2}$' and ${t.hasta} ~ '^\\d{4}-\\d{2}-\\d{2}$' and ${t.hasta} >= ${t.desde}`),
]);

/**
 * 078 — Una franja de horas de un profesional en UN día concreto: se suma a su
 * horario semanal. Varias filas el mismo día = turno partido. Que dos no se
 * crucen lo valida el servidor dentro del turno de la agenda.
 */
export const franjaFecha = pgTable("franja_fecha", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  profesionalId: text("profesional_id").notNull(),
  sedeId: text("sede_id").notNull(),
  /** «YYYY-MM-DD», día de pared en la zona de la agenda. */
  fecha: text("fecha").notNull(),
  /** «HH:mm». */
  inicio: text("inicio").notNull(),
  fin: text("fin").notNull(),
  /** null ⇒ «Cualquier consultorio libre». Con valor: fijo y RESERVADO. */
  salaId: text("sala_id"),
  /** La serie o el grupo con que se guardó; null = día suelto o separado de su serie. */
  serieId: text("serie_id"),
  autorUserId: text("autor_user_id").references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("franja_fecha_org_id_uq").on(t.organizationId, t.id),
  /** El doble envío del mismo guardado no duplica. */
  uniqueIndex("franja_fecha_inicio_uq").on(t.organizationId, t.profesionalId, t.fecha, t.inicio),
  /** La carga del motor: todas las fechas de una ventana. */
  index("franja_fecha_org_fecha_idx").on(t.organizationId, t.fecha),
  index("franja_fecha_org_serie_idx").on(t.organizationId, t.serieId),
  foreignKey({
    columns: [t.organizationId, t.profesionalId],
    foreignColumns: [profesional.organizationId, profesional.id],
    name: "franja_fecha_prof_fk",
  }).onDelete("cascade"),
  foreignKey({
    columns: [t.organizationId, t.sedeId],
    foreignColumns: [sede.organizationId, sede.id],
    name: "franja_fecha_sede_fk",
  }),
  foreignKey({
    columns: [t.organizationId, t.salaId],
    foreignColumns: [sala.organizationId, sala.id],
    name: "franja_fecha_sala_fk",
  }),
  foreignKey({
    columns: [t.organizationId, t.serieId],
    foreignColumns: [serieFecha.organizationId, serieFecha.id],
    name: "franja_fecha_serie_fk",
  }),
  check("franja_fecha_formato_ck", sql`${t.fecha} ~ '^\\d{4}-\\d{2}-\\d{2}$' and ${t.inicio} ~ '^\\d{2}:\\d{2}$' and ${t.fin} ~ '^\\d{2}:\\d{2}$' and ${t.fin} > ${t.inicio}`),
]);

/** 078 — Los festivos del negocio. Avisan y sirven para «Omitir festivos»: no cierran la agenda. */
export const festivo = pgTable("festivo", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  /** «YYYY-MM-DD». */
  fecha: text("fecha").notNull(),
  nombre: text("nombre").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("festivo_org_fecha_uq").on(t.organizationId, t.fecha),
  check("festivo_fecha_ck", sql`${t.fecha} ~ '^\\d{4}-\\d{2}-\\d{2}$'`),
]);

/**
 * Un cambio de horario que deja citas fuera: espera al supervisor. Mientras
 * esté `pendiente`, las horas que suelta no se ofrecen.
 */
export const solicitudCambio = pgTable("solicitud_cambio", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  profesionalId: text("profesional_id").notNull(),
  /** 078: `fechas` es un cambio de fechas sueltas o de ausencias desde «Disponibilidad». */
  tipo: text("tipo", { enum: ["horario", "ausencia", "fechas"] }).notNull(),
  estado: text("estado", { enum: ["pendiente", "aprobada", "rechazada", "retirada"] })
    .notNull().default("pendiente"),
  /** Ver `PropuestaCambio` en `src/lib/agenda-profesionales.ts`. */
  propuesta: jsonb("propuesta").notNull(),
  autorUserId: text("autor_user_id").references(() => user.id, { onDelete: "set null" }),
  resueltaPorUserId: text("resuelta_por_user_id").references(() => user.id, { onDelete: "set null" }),
  resueltaAt: timestamp("resuelta_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("solicitud_cambio_org_id_uq").on(t.organizationId, t.id),
  /** Una sola abierta de horario semanal o de ausencia por profesional. Las de fechas, varias. */
  uniqueIndex("solicitud_cambio_abierta_uq").on(t.organizationId, t.profesionalId)
    .where(sql`${t.estado} = 'pendiente' and ${t.tipo} in ('horario', 'ausencia')`),
  foreignKey({
    columns: [t.organizationId, t.profesionalId],
    foreignColumns: [profesional.organizationId, profesional.id],
    name: "solicitud_cambio_prof_fk",
  }).onDelete("cascade"),
]);

/** Lo que el personal tiene por resolver en la agenda. */
export const pendienteAgenda = pgTable("pendiente_agenda", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  tipo: text("tipo", { enum: ["solicitud_cambio", "avisar_cliente", "cambio_aplicado"] }).notNull(),
  estado: text("estado", { enum: ["abierto", "resuelto"] }).notNull().default("abierto"),
  /** Sede a la que pertenece; null ⇒ lo ve quien alcance toda la organización. */
  sedeId: text("sede_id"),
  profesionalId: text("profesional_id"),
  bookingId: text("booking_id").references(() => booking.id, { onDelete: "cascade" }),
  solicitudId: text("solicitud_id"),
  /** Ver `DetallePendiente` en `src/lib/agenda-profesionales.ts`. */
  detalle: jsonb("detalle").notNull().default(sql`'{}'::jsonb`),
  resueltoPorUserId: text("resuelto_por_user_id").references(() => user.id, { onDelete: "set null" }),
  resueltoAt: timestamp("resuelto_at"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  index("pendiente_agenda_org_estado_idx").on(t.organizationId, t.estado, t.createdAt),
  index("pendiente_agenda_solicitud_idx").on(t.organizationId, t.solicitudId),
]);

/** Configuración de la agenda del negocio: una fila por organización. */
export const calendarSettings = pgTable(
  "calendar_settings",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** `{"mon":[{"start":"09:00","end":"18:00"}]}` — hora de PARED, no UTC. */
    weeklyHours: jsonb("weekly_hours").notNull(),
    slotMinutes: integer("slot_minutes").notNull().default(30),
    bufferMinutes: integer("buffer_minutes").notNull().default(0),
    minNoticeHours: integer("min_notice_hours").notNull().default(2),
    maxDaysAhead: integer("max_days_ahead").notNull().default(7),
    timezone: text("timezone").notNull().default("America/Mexico_City"),
    /**
     * Cómo se entrega la reunión. `enlace-fijo` no habla con nadie: es el
     * default y la razón de que encender la agenda no exija terceros.
     * Un fork agrega el suyo al catálogo del código sin tocar esta columna.
     */
    connector: text("connector").notNull().default("enlace-fijo"),
    /** Sala fija del conector `enlace-fijo`; null ⇒ citas sin link. */
    meetingLink: text("meeting_link"),
    /**
     * 069 — valor por defecto de «Con Meet» para las citas nuevas del conector
     * Google (personal y cerebro). Solo el propietario lo cambia. true por
     * compatibilidad: Google siempre pidió Meet.
     */
    googleMeetPorDefecto: boolean("google_meet_por_defecto").notNull().default(true),
    /** 075 — el motor agenda por profesional + sala + servicio. */
    agendarPorProfesional: boolean("agendar_por_profesional").notNull().default(false),
    /** 075 — a quién se ofrece cuando hay varios libres. */
    reglaProfesional: text("regla_profesional", { enum: ["orden", "menos_citas", "azar", "reparto"] })
      .notNull().default("orden"),
    /** 075 — los avisos de cambio salen sin preguntar. */
    avisosAutomaticos: boolean("avisos_automaticos").notNull().default(false),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("calendar_settings_org_uq").on(t.organizationId)]
);

/**
 * La cita. Una sola tabla para sesiones y bloqueos manuales: un bloqueo es
 * una cita sin contacto que ocupa agenda igual.
 */
export const booking = pgTable(
  "booking",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    kind: text("kind", { enum: ["session", "block"] })
      .notNull()
      .default("session"),
    status: text("status", {
      enum: ["agendada", "realizada", "no_show", "cancelada"],
    })
      .notNull()
      .default("agendada"),
    source: text("source", { enum: ["manual", "ai"] })
      .notNull()
      .default("manual"),
    contactId: text("contact_id").references(() => contact.id, {
      onDelete: "cascade",
    }),
    conversationId: text("conversation_id").references(() => conversation.id, {
      onDelete: "set null",
    }),
    leadId: text("lead_id").references(() => lead.id, { onDelete: "set null" }),
    /** Instante UTC. El horario semanal es de pared; esto ya está resuelto. */
    scheduledAt: timestamp("scheduled_at").notNull(),
    /**
     * 070 — cuándo recibió la cita su horario actual: se escribe al crear y al
     * reprogramar. Un recordatorio que debía salir antes de ese instante no sale.
     */
    horarioFijadoAt: timestamp("horario_fijado_at").notNull().defaultNow(),
    /** Capturada al crear: cambiar la configuración no reescribe el pasado. */
    durationMinutes: integer("duration_minutes").notNull(),
    /**
     * Con qué conector nació la ENTREGA. Reprogramar y cancelar hablan con
     * ESTE, no con el activo: si el negocio cambia de proveedor, las citas ya
     * confirmadas siguen viviendo donde se crearon.
     */
    connector: text("connector"),
    /** Id de la reunión/evento en el proveedor; null en `enlace-fijo`. */
    externalRef: text("external_ref"),
    /**
     * El link que se le dio al cliente. Se COPIA, no se lee de la
     * configuración: la cita es un hecho histórico, no una vista del presente.
     */
    meetingLink: text("meeting_link"),
    /**
     * El proveedor falló al crear la reunión. La cita existe igual —un tercero
     * caído no cuesta la conversión— y el operador reintenta desde "Citas".
     */
    linkPending: boolean("link_pending").notNull().default(false),
    linkNeedsDelivery: boolean("link_needs_delivery").notNull().default(false),
    linkMessageId: text("link_message_id").references(() => message.id, { onDelete: "set null" }),
    /**
     * 069 — modalidad EFECTIVA de la cita, resuelta al crear (opción explícita
     * o valor de la organización) y copiada: cambiar el ajuste no reescribe el
     * pasado. Solo significa algo con conector `google`: true ⇒ con Meet,
     * false ⇒ sin videollamada. null ⇒ no aplica (Zoom, enlace fijo, bloqueo).
     */
    incluyeGoogleMeet: boolean("incluye_google_meet"),
    /** 069 — resumen/título del evento; null ⇒ «Cita — nombre». */
    titulo: text("titulo"),
    /** 069 — ubicación del evento (p. ej. consultorio); null ⇒ sin ubicación. */
    ubicacion: text("ubicacion"),
    /** 070 — sede de la cita (no la del contacto, que puede cambiar). */
    sedeId: text("sede_id"),
    /** 070 — el paciente rechazó los recordatorios al agendar con el cerebro. */
    sinRecordatorios: boolean("sin_recordatorios").notNull().default(false),
    /** 075 — quién atiende; null en citas del modo de hoy y en bloqueos generales. */
    profesionalId: text("profesional_id"),
    /** 075 — dónde; null igual que arriba. En un bloqueo: sala fuera de servicio. */
    salaId: text("sala_id"),
    /** 075 — qué se agenda. */
    servicioId: text("servicio_id"),
    /** 078 — La serie o el grupo de «No atiende» con que se creó este bloqueo. */
    serieFechaId: text("serie_fecha_id"),
    /**
     * 075 — minutos que la sala queda ocupada después de la cita. Se COPIA al
     * crear: cambiar la limpieza de la sala no reescribe el pasado.
     */
    limpiezaMinutos: integer("limpieza_minutos").notNull().default(0),
    /** 075 — id en un sistema externo de gestión; hoy nadie lo escribe. */
    referenciaExterna: text("referencia_externa"),
    /**
     * 069 — el EVENTO de Calendar falta por crear/sincronizar (fallo del
     * proveedor al insertar). Independiente de `linkPending` (falta el enlace
     * Meet) y de `linkNeedsDelivery` (falta avisar al cliente). Una cita sin
     * Meet jamás tiene linkPending ni linkNeedsDelivery; sí puede tener esto.
     */
    calendarSyncPending: boolean("calendar_sync_pending").notNull().default(false),
    /**
     * 069 — identidad idempotente del evento en el proveedor, asignada y
     * persistida ANTES de llamarlo (derivada del id de la cita; para Google,
     * base32hex minúscula). Un reintento tras «evento creado, respuesta
     * perdida» reutiliza este id: el proveedor responde 409 y se recupera el
     * evento en vez de duplicarlo. `externalRef` sigue siendo la confirmación.
     */
    externalEventId: text("external_event_id"),
    /** Conversación del Laboratorio: jamás llama a un conector real. */
    isTest: boolean("is_test").notNull().default(false),
    notes: text("notes"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    index("booking_org_when_idx").on(t.organizationId, t.scheduledAt),
    index("booking_org_status_idx").on(t.organizationId, t.status),
    /**
     * Anti doble-booking ATÓMICO. La re-validación al confirmar deja una
     * ventana entre leer y escribir; esto la cierra en la BASE: dos
     * confirmaciones simultáneas del mismo instante no pueden ganar las dos, y
     * la perdedora recibe un 23505 que el servicio traduce a `slot_taken` con
     * alternativas frescas. Las citas de prueba quedan fuera: no consumen la
     * agenda real.
     */
    uniqueIndex("booking_org_external_event_uq")
      .on(t.organizationId, t.externalEventId)
      .where(sql`${t.externalEventId} is not null`),
    // 075 — la unicidad por instante solo rige para las citas SIN profesional
    // (el modo de hoy). Las que tienen profesional las protegen las dos
    // restricciones de exclusión de la migración.
    uniqueIndex("booking_org_active_slot_uq")
      .on(t.organizationId, t.scheduledAt)
      .where(
        sql`${t.status} in ('agendada','realizada') and ${t.isTest} = false and ${t.profesionalId} is null and ${t.salaId} is null`
      ),
    index("booking_org_prof_when_idx").on(t.organizationId, t.profesionalId, t.scheduledAt),
    index("booking_org_sala_when_idx").on(t.organizationId, t.salaId, t.scheduledAt),
    foreignKey({
      columns: [t.organizationId, t.sedeId],
      foreignColumns: [sede.organizationId, sede.id],
      name: "booking_sede_fk",
    }),
    foreignKey({
      columns: [t.organizationId, t.profesionalId],
      foreignColumns: [profesional.organizationId, profesional.id],
      name: "booking_profesional_fk",
    }),
    foreignKey({
      columns: [t.organizationId, t.salaId],
      foreignColumns: [sala.organizationId, sala.id],
      name: "booking_sala_fk",
    }),
    foreignKey({
      columns: [t.organizationId, t.servicioId],
      foreignColumns: [servicio.organizationId, servicio.id],
      name: "booking_servicio_fk",
    }),
    foreignKey({
      columns: [t.organizationId, t.serieFechaId],
      foreignColumns: [serieFecha.organizationId, serieFecha.id],
      name: "booking_serie_fecha_fk",
    }),
  ]
);

/**
 * La memoria de lo ofrecido. Es lo que hace verificable el requisito
 * innegociable: sin fila aquí, no hay reserva.
 *
 * Vive en el CRM y no en quien conduce la conversación porque Vocero promete
 * "conecta TU propio cerebro": con la garantía del lado del cliente, cualquier
 * cerebro podría reservar un instante que jamás se ofreció y el CRM lo
 * aceptaría.
 */
export const offeredSlot = pgTable(
  "offered_slot",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    startUtc: timestamp("start_utc").notNull(),
    /** La etiqueta EXACTA que se le mostró al cliente. */
    label: text("label").notNull(),
    offeredAt: timestamp("offered_at").notNull().defaultNow(),
    /** 075 — con quién se ofreció; null en el modo de hoy. */
    profesionalId: text("profesional_id"),
    /** 075 — para qué servicio se ofreció. */
    servicioId: text("servicio_id"),
    /** 075 — en qué sede. */
    sedeId: text("sede_id"),
  },
  (t) => [index("offered_slot_conv_idx").on(t.conversationId, t.startUtc)]
);

/**
 * Credenciales del conector Zoom (app Server-to-Server del propio negocio).
 * Tabla explícita como las de WhatsApp e Instagram: unas credenciales tienen
 * forma fija y conocida, y así conservan tipado e índices. El secreto se cifra
 * con los mismos helpers; un segundo mecanismo sería otro que auditar.
 */
export const zoomCredentials = pgTable(
  "zoom_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    accountId: text("account_id").notNull(),
    clientId: text("client_id").notNull(),
    secretCipher: text("secret_cipher").notNull(),
    secretIv: text("secret_iv").notNull(),
    secretTag: text("secret_tag").notNull(),
    /** `error` SE ESCRIBE cuando el proveedor rechaza la autenticación. */
    status: text("status", { enum: ["connected", "error"] })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("zoom_credentials_org_uq").on(t.organizationId)]
);

/**
 * Credenciales del conector Google (Calendar + Meet), de la app de Google
 * Cloud del propio negocio. DOS secretos cifrados: el client secret y el
 * refresh token pegado una sola vez.
 */
export const googleCredentials = pgTable(
  "google_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    clientId: text("client_id").notNull(),
    clientSecretCipher: text("client_secret_cipher").notNull(),
    clientSecretIv: text("client_secret_iv").notNull(),
    clientSecretTag: text("client_secret_tag").notNull(),
    refreshTokenCipher: text("refresh_token_cipher").notNull(),
    refreshTokenIv: text("refresh_token_iv").notNull(),
    refreshTokenTag: text("refresh_token_tag").notNull(),
    calendarId: text("calendar_id").notNull().default("primary"),
    status: text("status", { enum: ["connected", "error"] })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("google_credentials_org_uq").on(t.organizationId)]
);

export const agentTestCase = pgTable(
  "agent_test_case",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    runId: text("run_id")
      .notNull()
      .references(() => agentTestRun.id, { onDelete: "cascade" }),
    persona: text("persona").notNull(),
    conversationId: text("conversation_id").references(() => conversation.id, {
      onDelete: "set null",
    }),
    transcript: jsonb("transcript"),
    veredicto: text("veredicto", { enum: ["verde", "amarillo", "rojo"] }),
    hallazgos: jsonb("hallazgos"),
    status: text("status", {
      enum: ["pending", "running", "done", "judge_failed", "agent_failed"],
    })
      .notNull()
      .default("pending"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [index("test_case_run_idx").on(t.runId)]
);

/* ============================================================
 * 016 — Atribución de anuncios y Conversions API
 * (detrás de la bandera ATRIBUCION)
 * ============================================================ */

/**
 * De qué anuncio vino una conversación. El primer referral gana: el UNIQUE de
 * abajo es lo que vuelve idempotente la captura ante los reintentos de Meta,
 * en vez de un "consulta y luego inserta" que dos webhooks simultáneos
 * ganarían los dos.
 */
export const adAttribution = pgTable(
  "ad_attribution",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    contactId: text("contact_id")
      .notNull()
      .references(() => contact.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    /**
     * El identificador del clic en el anuncio. Es la llave de TODO: sin él no
     * hay nada que reportarle a Meta. Nullable porque hay referrals sin clid,
     * y porque sin la bandera ATRIBUCION no se guarda (018): el origen del
     * anuncio se ve siempre, el identificador de clic solo si se atribuye.
     */
    ctwaClid: text("ctwa_clid"),
    sourceId: text("source_id"),
    sourceType: text("source_type"),
    sourceUrl: text("source_url"),
    headline: text("headline"),
    body: text("body"),
    mediaType: text("media_type"),
    /**
     * 018 — La imagen del creativo, copiada del CDN de Meta (su URL caduca en
     * días). Compartida por todas las conversaciones del mismo `source_id`: se
     * descarga una vez por anuncio. Borrar el adjunto deja la fila sin imagen,
     * no apuntando a nada.
     */
    imageAssetId: text("image_asset_id").references(() => mediaAsset.id, {
      onDelete: "set null",
    }),
    /**
     * El referral recortado a sus claves conocidas (018: con cotas de tamaño,
     * y sin `ctwa_clid` si la bandera estaba apagada). Es la póliza contra
     * "Meta agregó un campo", y de aquí se vuelve a leer la URL de la imagen
     * cuando hay que reparar la copia.
     */
    raw: jsonb("raw").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("ad_attribution_org_conversation_uq").on(
      t.organizationId,
      t.conversationId
    ),
    index("ad_attribution_org_contact_idx").on(t.organizationId, t.contactId),
    // 018 — la imagen ya guardada de un anuncio, y a qué filas asignarla.
    index("ad_attribution_org_source_idx").on(t.organizationId, t.sourceId),
  ]
);

/**
 * Cada intento de reportarle un desenlace a Meta. Las filas `skipped` no son
 * basura: son la respuesta a "¿por qué este lead no aparece en Meta?", que sin
 * ellas se contesta adivinando.
 */
export const conversionEvent = pgTable(
  "conversion_event",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    attributionId: text("attribution_id").references(() => adAttribution.id, {
      onDelete: "set null",
    }),
    /** Nombre del catálogo de Meta tal cual (`QualifiedLead`, `Purchase`). */
    eventName: text("event_name").notNull(),
    status: text("status", { enum: ["pending", "sent", "failed", "skipped"] })
      .notNull()
      .default("pending"),
    /** Motivo legible: por qué se omitió, o qué contestó Meta. */
    error: text("error"),
    /**
     * Acuse del envío. Es la única referencia que Meta pide para rastrear un
     * evento de su lado; sin persistirla, un `sent` no se puede reclamar.
     */
    fbTraceId: text("fb_trace_id"),
    sentAt: timestamp("sent_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    // El dedup ES este índice: la fila se inserta ANTES de hablar con Meta y
    // con ON CONFLICT DO NOTHING. Dos movimientos simultáneos del mismo lead
    // no pueden mandar dos compras.
    uniqueIndex("conversion_event_org_conv_name_uq").on(
      t.organizationId,
      t.conversationId,
      t.eventName
    ),
    index("conversion_event_org_created_idx").on(
      t.organizationId,
      t.createdAt
    ),
  ]
);

/** Conexión del negocio con su dataset de Meta (token cifrado en reposo). */
export const capiSettings = pgTable(
  "capi_settings",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    datasetId: text("dataset_id").notNull(),
    tokenCipher: text("token_cipher").notNull(),
    tokenIv: text("token_iv").notNull(),
    tokenTag: text("token_tag").notNull(),
    /**
     * Qué etapa significa "lead calificado" PARA ESTE NEGOCIO. Las etapas
     * sembradas de Vocero no incluyen ninguna con ese nombre y cada quien
     * renombra las suyas, así que se elige en vez de adivinarse. NULL = ese
     * evento no se emite. `set null` a propósito: borrar la etapa apaga el
     * evento, no rompe la configuración.
     */
    qualifiedStageId: text("qualified_stage_id").references(
      () => pipelineStage.id,
      { onDelete: "set null" }
    ),
    status: text("status", { enum: ["connected", "error"] })
      .notNull()
      .default("connected"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("capi_settings_org_uq").on(t.organizationId)]
);

/* ============================================================
 * Proveedor de IA (Ajustes → IA)
 * ============================================================ */

/**
 * Credencial del proveedor de IA de la organización (puerto de `ai_credentials`
 * de Vocero Cloud, issue #85). Una fila por organización: proveedor (su
 * `base_url` OpenAI-compatible), modelo y token cifrado con los mismos helpers
 * que el de WhatsApp; hacia fuera solo `token_last4`.
 *
 * `status` lo escribe el adaptador según lo que respondió QUIEN COBRA: 401 →
 * `paused_invalid_token`, 402 → `paused_no_credit`. Un 429 o un 500 no pausan
 * (ver `server/ai/credentials.ts`). Guardar un token nuevo vuelve a `active`.
 *
 * Sin fila, el adaptador cae a las variables `OPENROUTER_*` del entorno
 * (respaldo para instalaciones automatizadas); con fila, la fila manda.
 */
export const aiCredentials = pgTable(
  "ai_credentials",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** Preset de la UI; `base_url` es lo que de verdad identifica al proveedor. */
    provider: text("provider", { enum: ["openrouter", "openai_compatible"] })
      .notNull()
      .default("openrouter"),
    baseUrl: text("base_url").notNull(),
    model: text("model").notNull(),
    tokenCipher: text("token_cipher").notNull(),
    tokenIv: text("token_iv").notNull(),
    tokenTag: text("token_tag").notNull(),
    /** Lo ÚNICO del token que puede salir hacia el cliente. */
    tokenLast4: text("token_last4").notNull(),
    status: text("status", {
      enum: ["active", "paused_invalid_token", "paused_no_credit"],
    })
      .notNull()
      .default("active"),
    statusReason: text("status_reason"),
    statusChangedAt: timestamp("status_changed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("ai_credentials_org_uq").on(t.organizationId)]
);

/* ============================================================
 * 021 — Despacho al cerebro
 * ============================================================ */

/**
 * El outbox del despachador (spec 021): los turnos que el CRM le empuja a un
 * cerebro externo. El mensaje ya está en `message` antes de que exista una
 * fila aquí: bandeja primero, cerebro después.
 *
 * Misma tabla, columnas y estados que `dispatch` de Vocero Cloud, sin lo que
 * allá es de la plataforma (`brain_generation`, `expires_at`, `brain_kind`,
 * `responded_message_id`).
 */
export const dispatch = pgTable(
  "dispatch",
  {
    /** Es el `dispatchId` que viaja al cerebro: la clave de idempotencia. */
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    status: text("status", {
      enum: [
        "pendiente",
        "en_vuelo",
        "entregado",
        "caducado_a_humano",
        "descartado",
      ],
    })
      .notNull()
      .default("pendiente"),
    /** Sube al tomar la fila: distingue a dos dueños de un mismo lease. */
    attempts: integer("attempts").notNull().default(0),
    /**
     * La ventana de agrupado: cada mensaje nuevo de la conversación la empuja
     * hacia adelante. El worker solo toma filas cuyo `not_before` ya venció,
     * así que una ráfaga se junta sola.
     */
    notBefore: timestamp("not_before").notNull().defaultNow(),
    firstMessageAt: timestamp("first_message_at").notNull(),
    lastMessageAt: timestamp("last_message_at").notNull(),
    leasedUntil: timestamp("leased_until"),
    /**
     * 025 — Los entrantes que este despacho le DEBE al cerebro: los que lo
     * encolaron o lo extendieron.
     *
     * La ráfaga se delimita por el último saliente, y eso confunde «sin
     * responder» con «sin entregar»: lo que el cliente escribe mientras el
     * cerebro piensa queda DETRÁS de su respuesta. Con los ids anotados, ese
     * mensaje viaja aunque ya haya una respuesta después de él. Nulo en filas
     * anteriores a esta columna, que se comportan como antes.
     */
    messageIds: jsonb("message_ids").$type<string[]>(),
    /** Motivo del último fallo. Nunca el cuerpo firmado ni la llave. */
    lastError: text("last_error"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    /**
     * La pieza central de esta tabla: como máximo UN despacho vivo por
     * conversación. De aquí salen el agrupado de ráfagas y el orden, y
     * sobreviven a que alguien reescriba el worker, porque la garantía la da
     * Postgres y no la lógica.
     */
    uniqueIndex("dispatch_conversation_vivo_uq")
      .on(t.conversationId)
      .where(sql`${t.status} in ('pendiente', 'en_vuelo')`),
    /**
     * La tarjeta «Quién responde» pregunta por el último entregado y el último
     * fallido. Con `updated_at` en el índice esa pregunta cuesta lo mismo con
     * cien filas que con un millón; sin él, cada refresco ordenaba todo el
     * histórico. (En Vocero Cloud es `dispatch_org_status_idx`, sin la tercera
     * columna: este es su superconjunto.)
     */
    index("dispatch_org_status_updated_idx").on(
      t.organizationId,
      t.status,
      t.updatedAt
    ),
    // La consulta del worker: pendientes cuya ventana ya venció.
    index("dispatch_status_notbefore_idx").on(t.status, t.notBefore),
  ]
);

/* ============================================================
 * 047 — Eventos de webhook guardados antes de procesarse
 * ============================================================ */

/**
 * El cuerpo de cada entrega de Meta o Zernio, tal como llegó, guardado ANTES
 * de acusar recibo. Si procesarlo falla, el barrido lo reintenta con espera
 * creciente (`src/server/webhooks/`); si no se pudo ni guardar, la ruta
 * responde 503 y reintenta quien lo mandó.
 *
 * Trae datos del cliente: se borra a los 7 días de procesado y a los 30 de
 * agotado, y nunca sale a la API ni a los logs.
 */
export const webhookEvent = pgTable(
  "webhook_event",
  {
    id: text("id").primaryKey(),
    /** Resuelto al recibir, con las mismas credenciales que usa la ingesta. */
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** Quién lo procesa: el adaptador del canal y la fuente. */
    fuente: text("fuente", {
      enum: ["whatsapp", "meta_instagram", "meta_messenger", "zernio"],
    }).notNull(),
    payload: jsonb("payload").notNull(),
    /** SHA-256 del cuerpo crudo: la misma entrega dos veces es una fila. */
    huella: text("huella").notNull(),
    status: text("status", {
      enum: ["pendiente", "en_proceso", "procesado", "agotado"],
    })
      .notNull()
      .default("pendiente"),
    /** Sube al reclamar: distingue a dos dueños de una misma reserva. */
    attempts: integer("attempts").notNull().default(0),
    notBefore: timestamp("not_before").notNull().defaultNow(),
    leasedUntil: timestamp("leased_until"),
    /** El mensaje de la excepción, recortado. Nunca el cuerpo. */
    lastError: text("last_error"),
    processedAt: timestamp("processed_at"),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("webhook_event_huella_uq").on(t.huella),
    // El barrido solo lee lo vivo: con el índice parcial, una tabla llena de
    // procesados no lo hace más lento.
    index("webhook_event_barrido_idx")
      .on(t.status, t.notBefore)
      .where(sql`${t.status} in ('pendiente', 'en_proceso')`),
    // Los conteos de Ajustes → WhatsApp.
    index("webhook_event_org_status_idx").on(t.organizationId, t.status),
  ]
);

/* ============================================================
 * 049 — Respuestas rápidas («/atajo» en el compositor)
 * ============================================================ */

/**
 * Textos que el equipo inserta con `/atajo` en vez de teclearlos otra vez
 * (horario, pago, envío…). Compartidas por la organización: las administra
 * quien configura y las usa cualquiera. No son plantillas de Meta: solo sirven
 * con la ventana abierta.
 */
export const quickReply = pgTable(
  "quick_reply",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** Normalizado: minúsculas, sin acentos, `[a-z0-9_-]{1,32}`. */
    atajo: text("atajo").notNull(),
    /** Hasta 4 096 caracteres (el tope de WhatsApp). Admite `{nombre}`. */
    texto: text("texto").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [uniqueIndex("quick_reply_org_atajo_uq").on(t.organizationId, t.atajo)]
);

/* ============================================================
 * 050 — Notas internas en el hilo
 * ============================================================ */

/**
 * Lo que el equipo se anota dentro de una conversación y el cliente nunca ve.
 *
 * Tabla propia A PROPÓSITO, no un tipo de `message`: el envío a Meta, el
 * despacho al cerebro, «sin responder», la ventana y las métricas leen
 * `message`, y así ninguno puede tocar una nota por descuido. Una prueba
 * vigila que esas rutas no la mencionen.
 */
export const conversationNote = pgTable(
  "conversation_note",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    conversationId: text("conversation_id")
      .notNull()
      .references(() => conversation.id, { onDelete: "cascade" }),
    tramoId: text("tramo_id"),
    /** Si se borra la cuenta, la nota queda («Alguien del equipo»). */
    authorUserId: text("author_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    texto: text("texto").notNull(),
    createdAt: timestamp("created_at").notNull().defaultNow(),
  },
  (t) => [
    index("conversation_note_conv_idx").on(t.organizationId, t.conversationId, t.createdAt),
    index("conversation_note_org_tramo_idx").on(t.organizationId, t.tramoId, t.createdAt),
    foreignKey({
      columns: [t.organizationId, t.conversationId, t.tramoId],
      foreignColumns: [tramoConversacion.organizationId, tramoConversacion.conversationId, tramoConversacion.id],
      name: "conversation_note_tramo_fk",
    }),
  ]
);

// 067 — La programación del negocio y el estado escrito por el operador.
export const copiaProgramacion = pgTable("copia_programacion", {
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  instanciaId: text("instancia_id").notNull(),
  habilitada: boolean("habilitada").notNull().default(false),
  frecuencia: text("frecuencia", { enum: ["8h", "12h", "diaria", "semanal"] }).notNull().default("8h"),
  horaUtc: text("hora_utc").notNull().default("08:00"),
  dia: integer("dia"),
  desde: timestamp("desde").notNull().defaultNow(),
}, (t) => [uniqueIndex("copia_programacion_org_instancia_idx").on(t.organizationId, t.instanciaId)]);

export const copiaEstado = pgTable("copia_estado", {
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  instanciaId: text("instancia_id").notNull(),
  contacto: timestamp("contacto").notNull(),
  turno: timestamp("turno"),
  ultimaCaptura: timestamp("ultima_captura"),
  ultimaVerificada: timestamp("ultima_verificada"),
  resultado: text("resultado", { enum: ["en_curso", "completa", "fallida", "omitida"] }),
  avisoDesde: timestamp("aviso_desde"),
}, (t) => [uniqueIndex("copia_estado_org_instancia_idx").on(t.organizationId, t.instanciaId)]);

export const horarioRecepcion = pgTable("horario_recepcion", {
  organizationId: text("organization_id").notNull(),
  phoneNumberId: text("phone_number_id").notNull(),
  weeklyHours: jsonb("weekly_hours").notNull().$type<Partial<Record<"mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun", { start: string; end: string }[]>>>(),
  timezone: text("timezone").notNull().default("America/Bogota"),
  umbralMinutos: integer("umbral_minutos").notNull().default(25),
  fechasCerradas: jsonb("fechas_cerradas").notNull().$type<string[]>().default(sql`'[]'::jsonb`),
}, (t) => [
  primaryKey({ columns: [t.organizationId, t.phoneNumberId] }),
  foreignKey({
    columns: [t.organizationId, t.phoneNumberId],
    foreignColumns: [metaCredentials.organizationId, metaCredentials.phoneNumberId],
    name: "horario_recepcion_numero_fk",
  }).onDelete("cascade"),
]);

/* ============================================================
 * 070 — Recordatorios de cita y avisos (ADR-003)
 *
 * Los recordatorios no se agendan en una cola: un barrido calcula cuáles
 * tocan. Lo único que se guarda es el ajuste y el registro de cada intento.
 * Las tablas se crean con o sin la bandera AGENDA (ADR-001).
 * ============================================================ */

/** Una fila por organización. Sin fila ⇒ valores por defecto. */
export const ajustesRecordatorios = pgTable(
  "ajustes_recordatorios",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    /** Interruptor «Enviar recordatorios». */
    activos: boolean("activos").notNull().default(false),
    /** Antelaciones en minutos, sin repetidos, en orden descendente. */
    minutos: jsonb("minutos").notNull().$type<number[]>().default(sql`'[10080,1440,60]'::jsonb`),
    /**
     * Se pone en «ahora» al encender, o al cambiar `minutos` estando
     * encendidos: solo son elegibles los envíos posteriores.
     */
    vigentesDesde: timestamp("vigentes_desde"),
    /** Plantilla de cada tipo (FKs con nombre corto, abajo). */
    plantillaRecordatorioId: text("plantilla_recordatorio_id"),
    plantillaCancelacionId: text("plantilla_cancelacion_id"),
    plantillaReprogramacionId: text("plantilla_reprogramacion_id"),
    /** El elemento `i` de cada lista llena la variable `{{i+1}}`. */
    variablesRecordatorio: jsonb("variables_recordatorio")
      .notNull()
      .$type<VariableCita[]>()
      .default(sql`'[]'::jsonb`),
    variablesCancelacion: jsonb("variables_cancelacion")
      .notNull()
      .$type<VariableCita[]>()
      .default(sql`'[]'::jsonb`),
    variablesReprogramacion: jsonb("variables_reprogramacion")
      .notNull()
      .$type<VariableCita[]>()
      .default(sql`'[]'::jsonb`),
    /** Si el nombre del contacto no sirve para saludar. */
    nombreRespaldo: text("nombre_respaldo").notNull().default("paciente"),
    /** Si la cita no trae `ubicacion`. */
    ubicacionPorDefecto: text("ubicacion_por_defecto"),
    /** 075 — aviso de cambio de profesional. */
    plantillaCambioProfesionalId: text("plantilla_cambio_profesional_id"),
    variablesCambioProfesional: jsonb("variables_cambio_profesional")
      .notNull()
      .$type<VariableCita[]>()
      .default(sql`'[]'::jsonb`),
  },
  (t) => [
    uniqueIndex("ajustes_recordatorios_org_uq").on(t.organizationId),
    // Nombres a mano: el automático de la tercera pasa los 63 de Postgres.
    foreignKey({
      columns: [t.plantillaRecordatorioId],
      foreignColumns: [template.id],
      name: "ajustes_recordatorios_tpl_recordatorio_fk",
    }).onDelete("set null"),
    foreignKey({
      columns: [t.plantillaCancelacionId],
      foreignColumns: [template.id],
      name: "ajustes_recordatorios_tpl_cancelacion_fk",
    }).onDelete("set null"),
    foreignKey({
      columns: [t.plantillaReprogramacionId],
      foreignColumns: [template.id],
      name: "ajustes_recordatorios_tpl_reprogramacion_fk",
    }).onDelete("set null"),
    foreignKey({
      columns: [t.plantillaCambioProfesionalId],
      foreignColumns: [template.id],
      name: "ajustes_recordatorios_tpl_cambio_prof_fk",
    }).onDelete("set null"),
  ]
);

/** Registro de cada intento de recordatorio o aviso. */
export const envioCita = pgTable(
  "envio_cita",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organization.id, { onDelete: "cascade" }),
    bookingId: text("booking_id")
      .notNull()
      .references(() => booking.id, { onDelete: "cascade" }),
    tipo: text("tipo", {
      enum: ["recordatorio", "cancelacion", "reprogramacion", "cambio_profesional"],
    }).notNull(),
    /** Antelación en minutos; 0 en los avisos. */
    minutosAntes: integer("minutos_antes").notNull(),
    /** `booking.scheduled_at` al que corresponde: mover la cita cambia la clave. */
    horario: timestamp("horario").notNull(),
    estado: text("estado", {
      enum: ["enviando", "enviado", "omitido", "fallido", "reintentar", "incierto"],
    }).notNull(),
    /** Motivo de la omisión o código del error. */
    motivo: text("motivo"),
    messageId: text("message_id").references(() => message.id, { onDelete: "set null" }),
    /** Quién disparó un aviso; null en los recordatorios. */
    actorUserId: text("actor_user_id").references(() => user.id, { onDelete: "set null" }),
    intentos: integer("intentos").notNull().default(0),
    createdAt: timestamp("created_at").notNull().defaultNow(),
    /** También es el lease de las filas en `enviando`. */
    updatedAt: timestamp("updated_at").notNull().defaultNow(),
  },
  (t) => [
    /** La garantía «una vez como máximo». */
    uniqueIndex("envio_cita_clave_uq").on(
      t.organizationId,
      t.bookingId,
      t.tipo,
      t.minutosAntes,
      t.horario
    ),
    index("envio_cita_estado_idx").on(t.organizationId, t.estado),
  ]
);

/* ============================================================
 * 076 — Banco de imágenes
 * ============================================================ */

/** 076 — Un grupo de imágenes que el agente puede enviar (por servicio o tema). */
export const albumImagenes = pgTable("album_imagenes", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  nombre: text("nombre").notNull(),
  /** «Cuándo enviarlas»: texto para el agente. */
  cuando: text("cuando"),
  activo: boolean("activo").notNull().default(true),
  orden: integer("orden").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("album_imagenes_org_id_uq").on(t.organizationId, t.id),
  uniqueIndex("album_imagenes_org_nombre_uq").on(t.organizationId, sql`lower(${t.nombre})`),
]);

/**
 * 076 — Una imagen del banco. Su `id` es también la llave del archivo en el
 * almacén de adjuntos (`saveMediaFile(organizationId, id, …)`).
 */
export const imagenBanco = pgTable("imagen_banco", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  albumId: text("album_id").notNull(),
  /** El texto que el cliente lee bajo la imagen. */
  pie: text("pie"),
  mimeType: text("mime_type", { enum: ["image/jpeg", "image/png", "image/webp"] }).notNull(),
  fileSize: integer("file_size").notNull(),
  orden: integer("orden").notNull().default(0),
  /** Quién marcó «tengo permiso para compartirlas» al subirla. */
  autorizadaPorUserId: text("autorizada_por_user_id")
    .references(() => user.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  uniqueIndex("imagen_banco_org_id_uq").on(t.organizationId, t.id),
  index("imagen_banco_org_album_idx").on(t.organizationId, t.albumId, t.orden),
  foreignKey({
    columns: [t.organizationId, t.albumId],
    foreignColumns: [albumImagenes.organizationId, albumImagenes.id],
    name: "imagen_banco_album_fk",
  }).onDelete("cascade"),
]);

/** 076 — Qué imagen se envió a qué conversación (para no repetir y para el tope). */
export const imagenEnvio = pgTable("imagen_envio", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull()
    .references(() => organization.id, { onDelete: "cascade" }),
  conversationId: text("conversation_id").notNull()
    .references(() => conversation.id, { onDelete: "cascade" }),
  imagenId: text("imagen_id").notNull(),
  /** El mensaje del hilo (o la línea de texto, en una conversación de prueba). */
  messageId: text("message_id"),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => [
  index("imagen_envio_org_conv_idx").on(t.organizationId, t.conversationId, t.createdAt),
  foreignKey({
    columns: [t.organizationId, t.imagenId],
    foreignColumns: [imagenBanco.organizationId, imagenBanco.id],
    name: "imagen_envio_imagen_fk",
  }).onDelete("cascade"),
]);
