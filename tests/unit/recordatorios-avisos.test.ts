import type { SQL } from "drizzle-orm";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 070 A01 — Avisos de cancelación y reprogramación: si se le puede avisar al
 * paciente y, hecha la acción, un solo mensaje por cita y horario.
 *
 * La base es de mentira, pero `envio_cita` se comporta como la de verdad en lo
 * que aquí importa: la clave única (cita, tipo, minutos, horario) deja insertar
 * una sola vez. El reclamo y el envío son los reales.
 */
type Fila = Record<string, unknown>;

const base = vi.hoisted(() => ({
  /** Las filas de `envio_cita`. */
  envios: [] as Record<string, unknown>[],
  /** Lo demás que hay en la base, por nombre de tabla. */
  tablas: {} as Record<string, Record<string, unknown>[]>,
  /** Las consultas que revientan, por `accion:tabla`. */
  fallos: {} as Record<string, Error>,
  /** Cada unión pedida: desde qué tabla y con qué parámetros. */
  uniones: [] as { desde: string; params: unknown[] }[],
  db: null as unknown,
}));

vi.mock("@/lib/db", async () => {
  const { getTableName } = await import("drizzle-orm");
  const { PgDialect } = await import("drizzle-orm/pg-core");
  const schema = await import("@/lib/db/schema");
  type Tabla = Parameters<typeof getTableName>[0];
  const instante = (f: Fila) => (f.horario as Date).toISOString();
  const mismaClave = (a: Fila, b: Fila) =>
    a.bookingId === b.bookingId && a.tipo === b.tipo && a.minutosAntes === b.minutosAntes && instante(a) === instante(b);

  function resolver(op: { accion: string; tabla: string; valores?: Fila; set?: Fila; donde?: SQL }): Fila[] {
    const fallo = base.fallos[`${op.accion}:${op.tabla}`];
    if (fallo) throw fallo;
    const pedidos = op.donde ? new PgDialect().sqlToQuery(op.donde).params : [];
    if (op.tabla !== "envio_cita") {
      const filas = base.tablas[op.tabla] ?? [];
      return op.tabla === "template" ? filas.filter((f) => pedidos.includes(f.id)) : filas;
    }
    if (op.accion === "insert") {
      if (base.envios.some((f) => mismaClave(f, op.valores!))) return [];
      base.envios.push({ ...op.valores });
      return [{ id: op.valores!.id }];
    }
    // Por id, o por las columnas de la clave.
    const halladas = base.envios.filter(
      (f) => pedidos.includes(f.id) || [f.bookingId, f.tipo, instante(f)].every((v) => pedidos.includes(v))
    );
    if (op.accion === "update") halladas.forEach((f) => Object.assign(f, op.set));
    return halladas.map((f) => ({ ...f }));
  }

  function consulta(accion: string, tabla = "") {
    const op: Parameters<typeof resolver>[0] = { accion, tabla };
    const anotar = (cambio: Partial<typeof op>) => {
      Object.assign(op, cambio);
      return c;
    };
    const c: Record<string, unknown> = {
      from: (t: Tabla) => anotar({ tabla: getTableName(t) }),
      leftJoin: (_t: unknown, on: SQL) => {
        base.uniones.push({ desde: op.tabla, params: new PgDialect().sqlToQuery(on).params });
        return c;
      },
      limit: () => c,
      for: () => c,
      returning: () => c,
      onConflictDoNothing: () => c,
      values: (valores: Fila) => anotar({ valores }),
      set: (set: Fila) => anotar({ set }),
      where: (donde: SQL) => anotar({ donde }),
      then: (bien: (filas: Fila[]) => unknown, mal: (e: unknown) => unknown) =>
        new Promise<Fila[]>((listo) => listo(resolver(op))).then(bien, mal),
    };
    return c;
  }

  base.db = {
    select: () => consulta("select"),
    insert: (t: Tabla) => consulta("insert", getTableName(t)),
    update: (t: Tabla) => consulta("update", getTableName(t)),
  };
  return { schema, getDb: () => base.db };
});

vi.mock("@/server/inbox/escritura-hilo", async (original) => ({
  ...(await original<typeof import("@/server/inbox/escritura-hilo")>()),
  escribirEnHilo: async (_input: unknown, ejecutar: () => Promise<unknown>) => ejecutar(),
  dbDelHilo: () => base.db,
}));

const meta = vi.hoisted(() => ({ sendTemplate: vi.fn() }));
vi.mock("@/server/whatsapp/templates", async (original) => ({
  ...(await original<typeof import("@/server/whatsapp/templates")>()),
  sendTemplate: meta.sendTemplate,
}));

// 075 — la bandera y el interruptor «Agendar por profesional» se simulan por
// prueba; por defecto apagados, así lo de 070 se comprueba igual aunque el
// entorno traiga PROFESIONALES=on.
const bandera = vi.hoisted(() => ({ profesionales: false, modo: false }));
vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({ timezone: "America/Bogota", agendarPorProfesional: bandera.modo }),
}));
vi.mock("@/server/agenda/profesionales/flag", async (original) => ({
  ...(await original<typeof import("@/server/agenda/profesionales/flag")>()),
  profesionalesEnabled: () => bandera.profesionales,
}));

import { MOTIVO_DE_ENVIO } from "@/components/bookings/recordatorios-de-cita";
import { avisarCambioDeCita, disponibilidad, disponibilidadDeAvisos } from "@/server/recordatorios/avisos";
import { TemplateError } from "@/server/whatsapp/templates";

const HORARIO = new Date("2026-12-11T15:00:00Z"); // viernes, 10:00 a. m. en Bogotá
const ANTERIOR = new Date("2026-12-10T20:30:00Z"); // jueves, 3:30 p. m. en Bogotá

const CITA = {
  id: "bk_1",
  status: "cancelada",
  isTest: false,
  scheduledAt: HORARIO,
  conversationId: "cv_1",
  canal: "whatsapp",
  contactId: "ct_1",
  sedeId: null,
  ubicacion: null,
  sinRecordatorios: false,
};

const AJUSTES = {
  activos: false,
  minutos: [1440],
  vigentesDesde: null,
  plantillaRecordatorioId: null,
  variablesRecordatorio: [],
  plantillaCancelacionId: "tpl_cancelacion",
  variablesCancelacion: ["nombre", "hora", "fecha"],
  plantillaReprogramacionId: "tpl_reprogramacion",
  variablesReprogramacion: ["nombre", "hora", "fecha", "hora_anterior", "fecha_anterior"],
  nombreRespaldo: "paciente",
  ubicacionPorDefecto: null,
};

const PLANTILLAS = [
  { id: "tpl_cancelacion", name: "cita_cancelada", status: "approved", body: "{{1}} {{2}} {{3}}" },
  { id: "tpl_reprogramacion", name: "cita_reprogramada", status: "approved", body: "{{1}} {{2}} {{3}} {{4}} {{5}}" },
];

const CANCELAR = {
  organizationId: "org_1",
  bookingId: "bk_1",
  tipo: "cancelacion" as const,
  anteriorAt: null,
  actorUserId: "us_duena",
};

const MOVER = { ...CANCELAR, tipo: "reprogramacion" as const, anteriorAt: ANTERIOR };

const ponerCita = (cambios: Partial<Record<keyof typeof CITA, unknown>>) => {
  base.tablas.booking = [{ ...CITA, ...cambios }];
};
const ponerAjustes = (
  cambios: Partial<Record<keyof typeof AJUSTES | "plantillaCambioProfesionalId" | "variablesCambioProfesional", unknown>>
) => {
  base.tablas.ajustes_recordatorios = [{ ...AJUSTES, ...cambios }];
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  bandera.profesionales = false;
  bandera.modo = false;
  base.envios = [];
  base.fallos = {};
  base.uniones = [];
  base.tablas = {
    contact: [{ name: "Ana Pérez", phone: "573001112233", waUserId: null, sinRecordatorios: false }],
    organization: [{ name: "Clínica Sonrisa" }],
    template: PLANTILLAS,
  };
  ponerCita({});
  ponerAjustes({});
  meta.sendTemplate.mockResolvedValue({ messageId: "msg_1" });
});
afterEach(() => vi.restoreAllMocks());

describe("070 A01 disponibilidad", () => {
  const todoBien = { plantilla: { ok: true as const }, canal: "whatsapp", conversationId: "cv_1", isTest: false };
  const sinAprobar = { ok: false as const, motivo: "La plantilla «cita_cancelada» aún no está aprobada por Meta" };
  const DEL_LABORATORIO = "Cita del Laboratorio: no se avisa por WhatsApp";

  it("con plantilla lista, conversación de WhatsApp y cita real ⇒ disponible, sin motivo", () => {
    expect(disponibilidad(todoBien)).toEqual({ disponible: true, motivo: null });
  });

  it.each([
    ["del Laboratorio", { isTest: true }, DEL_LABORATORIO],
    ["con la plantilla sin aprobar", { plantilla: sinAprobar }, sinAprobar.motivo],
    ["sin conversación", { conversationId: null }, "La cita no tiene conversación"],
    ["de Instagram", { canal: "instagram" }, "El paciente no está en WhatsApp"],
  ])("una cita %s ⇒ no disponible, con su motivo", (_caso, cambio, motivo) => {
    expect(disponibilidad({ ...todoBien, ...cambio })).toEqual({ disponible: false, motivo });
  });

  it("el motivo es el primero que aplica: Laboratorio, plantilla, conversación, canal", () => {
    const todoMal = { plantilla: sinAprobar, canal: "instagram", conversationId: null, isTest: true };
    expect(disponibilidad(todoMal).motivo).toBe(DEL_LABORATORIO);
    expect(disponibilidad({ ...todoMal, isTest: false }).motivo).toBe(sinAprobar.motivo);
    expect(disponibilidad({ ...todoMal, isTest: false, plantilla: { ok: true } }).motivo).toBe(
      "La cita no tiene conversación"
    );
  });
});

describe("070 A01 disponibilidadDeAvisos", () => {
  it("cada aviso mira su propia plantilla", async () => {
    ponerAjustes({ plantillaReprogramacionId: null });

    await expect(disponibilidadDeAvisos("org_1", "bk_1")).resolves.toEqual({
      cancelacion: { disponible: true, motivo: null },
      reprogramacion: { disponible: false, motivo: "Elige la plantilla en Ajustes → Agenda → Recordatorios" },
    });
  });

  it("una plantilla que Meta aún revisa no deja avisar", async () => {
    base.tablas.template = PLANTILLAS.map((p) => ({ ...p, status: "pending" }));

    const avisos = await disponibilidadDeAvisos("org_1", "bk_1");

    expect(avisos.cancelacion).toEqual({
      disponible: false,
      motivo: "La plantilla «cita_cancelada» aún no está aprobada por Meta",
    });
  });

  it("una cita del Laboratorio o de Instagram no se avisa", async () => {
    ponerCita({ isTest: true });
    expect((await disponibilidadDeAvisos("org_1", "bk_1")).reprogramacion.motivo).toBe(
      "Cita del Laboratorio: no se avisa por WhatsApp"
    );
    ponerCita({ canal: "instagram" });
    expect((await disponibilidadDeAvisos("org_1", "bk_1")).cancelacion.motivo).toBe(
      "El paciente no está en WhatsApp"
    );
  });
});

describe("070 A01 avisarCambioDeCita", () => {
  it("cancelada: sale su plantilla como automática y queda quién la disparó", async () => {
    const resultado = await avisarCambioDeCita(CANCELAR);

    expect(resultado).toMatchObject({ estado: "enviado", messageId: "msg_1" });
    expect(meta.sendTemplate).toHaveBeenCalledOnce();
    expect(meta.sendTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: "cv_1",
        templateId: "tpl_cancelacion",
        variables: ["Ana Pérez", "10:00 a. m.", "viernes 11 de diciembre"],
        origin: "automatico",
      })
    );
    expect(base.envios).toEqual([
      expect.objectContaining({
        id: resultado.envioId,
        tipo: "cancelacion",
        minutosAntes: 0,
        horario: HORARIO,
        actorUserId: "us_duena",
        estado: "enviado",
      }),
    ]);
  });

  it("movida: sale la de reprogramación con la hora nueva y la anterior", async () => {
    ponerCita({ status: "agendada" });

    await expect(avisarCambioDeCita(MOVER)).resolves.toMatchObject({ estado: "enviado" });

    expect(meta.sendTemplate).toHaveBeenCalledOnce();
    expect(meta.sendTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        templateId: "tpl_reprogramacion",
        variables: ["Ana Pérez", "10:00 a. m.", "viernes 11 de diciembre", "3:30 p. m.", "jueves 10 de diciembre"],
      })
    );
  });

  it("un doble clic manda un solo aviso: el segundo dice que ya se le avisó", async () => {
    const primero = await avisarCambioDeCita(CANCELAR);
    const segundo = await avisarCambioDeCita(CANCELAR);

    expect(segundo).toEqual({ estado: "ya_reclamado", envioId: primero.envioId, motivo: "ya_avisado" });
    expect(meta.sendTemplate).toHaveBeenCalledOnce();
    expect(base.envios).toHaveLength(1);
  });

  it("si Meta rechazó después el que constaba enviado, repetirlo no dice que se le avisó", async () => {
    const primero = await avisarCambioDeCita(CANCELAR);
    // Lo que la unión con el mensaje del hilo traería de su fila.
    base.envios[0]!.estadoDelMensaje = "failed";

    await expect(avisarCambioDeCita(CANCELAR)).resolves.toEqual({
      estado: "ya_reclamado",
      envioId: primero.envioId,
      motivo: "aviso_ya_intentado",
    });
    expect(meta.sendTemplate).toHaveBeenCalledOnce();
    // El mensaje se mira dentro de la organización.
    expect(base.uniones.filter((u) => u.desde === "envio_cita")).toEqual([{ desde: "envio_cita", params: ["org_1"] }]);
  });

  it("dos a la vez tampoco mandan dos, y el que pierde no afirma que ya llegó", async () => {
    const resultados = await Promise.all([avisarCambioDeCita(CANCELAR), avisarCambioDeCita(CANCELAR)]);

    expect(meta.sendTemplate).toHaveBeenCalledOnce();
    expect(resultados.map((r) => r.estado).sort()).toEqual(["enviado", "ya_reclamado"]);
    expect(resultados.find((r) => r.estado === "ya_reclamado")?.motivo).toBe("aviso_ya_intentado");
  });

  it("si el aviso de ese horario no salió, repetirlo no dice que se le avisó ni reintenta", async () => {
    meta.sendTemplate.mockRejectedValueOnce(new TemplateError("not_connected", "Sin número conectado"));

    await expect(avisarCambioDeCita(CANCELAR)).resolves.toMatchObject({ estado: "fallido", motivo: "not_connected" });
    await expect(avisarCambioDeCita(CANCELAR)).resolves.toMatchObject({
      estado: "ya_reclamado",
      motivo: "aviso_ya_intentado",
    });
    expect(meta.sendTemplate).toHaveBeenCalledOnce();
  });

  it.each([
    ["sin elegir", () => ponerAjustes({ plantillaCancelacionId: null })],
    ["pendiente de Meta", () => (base.tablas.template = PLANTILLAS.map((p) => ({ ...p, status: "pending" })))],
  ])("con la plantilla %s no sale nada y queda anotado", async (_caso, preparar) => {
    preparar();

    const resultado = await avisarCambioDeCita(CANCELAR);

    expect(resultado).toMatchObject({ estado: "omitido", motivo: "plantilla_no_lista" });
    expect(meta.sendTemplate).not.toHaveBeenCalled();
    expect(base.envios).toEqual([
      expect.objectContaining({ estado: "omitido", motivo: "plantilla_no_lista", actorUserId: "us_duena" }),
    ]);
  });

  it("una cita del Laboratorio ni reclama ni envía", async () => {
    ponerCita({ isTest: true });

    await expect(avisarCambioDeCita(CANCELAR)).resolves.toEqual({
      estado: "omitido",
      envioId: null,
      motivo: "cita_de_prueba",
    });
    expect(base.envios).toEqual([]);
    expect(meta.sendTemplate).not.toHaveBeenCalled();
  });

  it("un tropiezo de la base antes de reclamar no lanza: no salió", async () => {
    base.fallos["insert:envio_cita"] = new Error("conexión perdida");

    await expect(avisarCambioDeCita(CANCELAR)).resolves.toEqual({
      estado: "fallido",
      envioId: null,
      motivo: "error_desconocido",
    });
    expect(meta.sendTemplate).not.toHaveBeenCalled();
  });

  it("si ni el desenlace se puede anotar, tampoco lanza: queda incierto", async () => {
    meta.sendTemplate.mockRejectedValue(new Error("se cayó la red"));
    base.fallos["update:envio_cita"] = new Error("conexión perdida");

    await expect(avisarCambioDeCita(CANCELAR)).resolves.toMatchObject({
      estado: "incierto",
      envioId: expect.any(String),
      motivo: "error_desconocido",
    });
  });
});

describe("070 A01 cómo se le explica al personal", () => {
  it.each([
    // Lo que `avisos.ts` escribe o contesta.
    "cita_de_prueba",
    "plantilla_no_lista",
    "ya_avisado",
    "aviso_ya_intentado",
    "error_desconocido",
    // Lo que le puede devolver el envío de un aviso.
    "cita_cambio",
    "sin_conversacion",
    "sin_whatsapp",
    "sin_identidad",
    "not_connected",
    "reconnect_required",
    "meta_error",
    "meta_unavailable",
    "invalid",
    "not_found",
    "sandbox_violation",
    "sin_confirmacion",
  ])("el motivo %s tiene su texto", (motivo) => {
    expect(MOTIVO_DE_ENVIO[motivo]).toMatch(/\S/);
  });
});

describe("075 S6 aviso de cambio de profesional", () => {
  const CAMBIAR = { ...CANCELAR, tipo: "cambio_profesional" as const };
  const PLANTILLA_CAMBIO = { id: "tpl_cambio", name: "cita_cambio_profesional", status: "approved", body: "{{1}} {{2}} {{3}}" };
  const ELIGE = "Elige la plantilla en Ajustes → Agenda → Recordatorios";
  /** El modo por profesional: la bandera de despliegue y el interruptor de la organización. */
  const encenderModo = () => {
    bandera.profesionales = true;
    bandera.modo = true;
  };

  const conPlantillaDeCambio = () => {
    ponerAjustes({ plantillaCambioProfesionalId: "tpl_cambio", variablesCambioProfesional: ["nombre", "hora", "fecha"] });
    base.tablas.template = [...PLANTILLAS, PLANTILLA_CAMBIO];
  };

  it("con la bandera apagada, la disponibilidad trae las dos llaves de hoy y nada más, tenga lo que tenga la fila", async () => {
    conPlantillaDeCambio();

    const avisos = await disponibilidadDeAvisos("org_1", "bk_1");

    expect(Object.keys(avisos).sort()).toEqual(["cancelacion", "reprogramacion"]);
    expect(avisos).toEqual({
      cancelacion: { disponible: true, motivo: null },
      reprogramacion: { disponible: true, motivo: null },
    });
  });

  it("075 S6 sin plantilla el aviso de cambio de profesional no está disponible", async () => {
    encenderModo();

    const avisos = await disponibilidadDeAvisos("org_1", "bk_1");

    expect(avisos.cambio_profesional).toEqual({ disponible: false, motivo: ELIGE });
    // Los otros dos no cambian.
    expect(avisos.cancelacion).toEqual({ disponible: true, motivo: null });
    expect(avisos.reprogramacion).toEqual({ disponible: true, motivo: null });
  });

  it("075 R3 con el interruptor apagado el detalle no trae el aviso de cambio de profesional", async () => {
    // La bandera encendida y la plantilla elegida, pero el modo apagado: el detalle es el de hoy.
    bandera.profesionales = true;
    conPlantillaDeCambio();

    const avisos = await disponibilidadDeAvisos("org_1", "bk_1");

    expect(Object.keys(avisos).sort()).toEqual(["cancelacion", "reprogramacion"]);
    expect(avisos).toEqual({
      cancelacion: { disponible: true, motivo: null },
      reprogramacion: { disponible: true, motivo: null },
    });
  });

  it("con la bandera encendida y la plantilla lista, el aviso está disponible", async () => {
    encenderModo();
    conPlantillaDeCambio();

    expect((await disponibilidadDeAvisos("org_1", "bk_1")).cambio_profesional).toEqual({
      disponible: true,
      motivo: null,
    });
  });

  it.each([
    ["pendiente de Meta", () => (base.tablas.template = [...PLANTILLAS, { ...PLANTILLA_CAMBIO, status: "pending" }]),
      "La plantilla «cita_cambio_profesional» aún no está aprobada por Meta"],
    ["de una cita del Laboratorio", () => ponerCita({ isTest: true }), "Cita del Laboratorio: no se avisa por WhatsApp"],
    ["sin conversación", () => ponerCita({ conversationId: null }), "La cita no tiene conversación"],
    ["de Instagram", () => ponerCita({ canal: "instagram" }), "El paciente no está en WhatsApp"],
  ])("con la plantilla lista pero la cita %s, no está disponible", async (_caso, preparar, motivo) => {
    encenderModo();
    conPlantillaDeCambio();
    preparar();

    expect((await disponibilidadDeAvisos("org_1", "bk_1")).cambio_profesional).toEqual({ disponible: false, motivo });
  });

  it("encendida y con plantilla, el aviso sale como automático, una sola vez por horario", async () => {
    encenderModo();
    conPlantillaDeCambio();
    ponerCita({ status: "agendada" });

    const primero = await avisarCambioDeCita(CAMBIAR);
    const segundo = await avisarCambioDeCita(CAMBIAR);

    expect(primero).toMatchObject({ estado: "enviado", messageId: "msg_1" });
    expect(segundo).toMatchObject({ estado: "ya_reclamado", motivo: "ya_avisado" });
    expect(meta.sendTemplate).toHaveBeenCalledOnce();
    expect(meta.sendTemplate).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: "cv_1",
        templateId: "tpl_cambio",
        variables: ["Ana Pérez", "10:00 a. m.", "viernes 11 de diciembre"],
        origin: "automatico",
      })
    );
    expect(base.envios).toEqual([
      expect.objectContaining({ tipo: "cambio_profesional", minutosAntes: 0, horario: HORARIO, estado: "enviado" }),
    ]);
  });

  it("con la bandera apagada no sale: la plantilla ni existe, queda anotado y no llega a Meta", async () => {
    conPlantillaDeCambio();

    await expect(avisarCambioDeCita(CAMBIAR)).resolves.toMatchObject({
      estado: "omitido",
      motivo: "plantilla_no_lista",
    });
    expect(meta.sendTemplate).not.toHaveBeenCalled();
  });

  it("de una cita del Laboratorio ni se reclama, encendida o no", async () => {
    encenderModo();
    conPlantillaDeCambio();
    ponerCita({ isTest: true });

    await expect(avisarCambioDeCita(CAMBIAR)).resolves.toMatchObject({ estado: "omitido", motivo: "cita_de_prueba" });
    expect(base.envios).toEqual([]);
    expect(meta.sendTemplate).not.toHaveBeenCalled();
  });
});
