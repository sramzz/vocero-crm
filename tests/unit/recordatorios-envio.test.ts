import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 070 R03 — Reclamar y enviar, como máximo una vez (ADR-003):
 *   T1 la fila `envio_cita` se reclama y se confirma antes de llamar a Meta;
 *   T2 con el hilo y la cita bloqueados se vuelve a comprobar la cita, sale la
 *      plantilla y se anota;
 *   T3 si algo falla, se anota qué pasó y nada se repite.
 *
 * La base es de mentira: lo que se prueba es qué se pide, en qué orden y con
 * qué candado. `bitacora` guarda esa secuencia.
 */

type Operacion = {
  db: "base" | "hilo";
  accion: "select" | "insert" | "update";
  tabla: string;
  valores?: Record<string, unknown>;
  set?: Record<string, unknown>;
  where?: unknown;
  candado?: string;
  devuelve?: boolean;
  /** La condición del `leftJoin`. */
  union?: unknown;
  conflicto?: {
    tipo: "nada" | "actualizar";
    target?: unknown;
    set?: Record<string, unknown>;
    setWhere?: unknown;
  };
};

const base = vi.hoisted(() => ({
  bitacora: [] as string[],
  operaciones: [] as unknown[],
  /** Lo que devuelve cada consulta, por `db:accion:tabla`. */
  filas: {} as Record<string, unknown[]>,
  /** Las consultas que revientan, con la misma llave. */
  fallos: {} as Record<string, Error>,
  enHilo: false,
  crear: (_db: "base" | "hilo"): unknown => null,
}));

vi.mock("@/lib/db", async () => {
  const { getTableName } = await import("drizzle-orm");
  const schema = await import("@/lib/db/schema");
  type Tabla = Parameters<typeof getTableName>[0];
  base.crear = (db) => {
    const consulta = (op: Record<string, unknown>) => {
      const anotar = (clave: string, valor: unknown) => {
        op[clave] = valor;
        return c;
      };
      const c: Record<string, unknown> = {
        from: (t: Tabla) => anotar("tabla", getTableName(t)),
        leftJoin: (_t: Tabla, en: unknown) => anotar("union", en),
        limit: () => c,
        returning: () => anotar("devuelve", true),
        values: (v: unknown) => anotar("valores", v),
        set: (v: unknown) => anotar("set", v),
        where: (w: unknown) => anotar("where", w),
        for: (modo: string) => anotar("candado", modo),
        onConflictDoNothing: (cfg: object) => anotar("conflicto", { tipo: "nada", ...cfg }),
        onConflictDoUpdate: (cfg: object) => anotar("conflicto", { tipo: "actualizar", ...cfg }),
        then: (bien: (filas: unknown[]) => unknown, mal: (e: unknown) => unknown) => {
          const estado = (op.set as { estado?: string } | undefined)?.estado;
          base.operaciones.push(op);
          base.bitacora.push(
            [`${db}:${op.accion} ${op.tabla}`, estado, op.candado && `for ${op.candado}`]
              .filter(Boolean)
              .join(" ")
          );
          const llave = `${db}:${op.accion}:${op.tabla}`;
          const fallo = base.fallos[llave];
          if (fallo) return Promise.reject(fallo).then(bien, mal);
          // Como la de verdad: una escritura sin `returning()` no devuelve filas.
          const devuelve = op.accion === "select" || op.devuelve;
          return Promise.resolve(devuelve ? (base.filas[llave] ?? []) : []).then(bien, mal);
        },
      };
      return c;
    };
    return {
      select: () => consulta({ db, accion: "select" }),
      insert: (t: Tabla) => consulta({ db, accion: "insert", tabla: getTableName(t) }),
      update: (t: Tabla) => consulta({ db, accion: "update", tabla: getTableName(t) }),
    };
  };
  return { schema, getDb: () => base.crear("base") };
});

const hilo = vi.hoisted(() => ({ escribir: vi.fn() }));
vi.mock("@/server/inbox/escritura-hilo", async (original) => ({
  ...(await original<typeof import("@/server/inbox/escritura-hilo")>()),
  escribirEnHilo: hilo.escribir,
  dbDelHilo: () => base.crear(base.enHilo ? "hilo" : "base"),
}));

const meta = vi.hoisted(() => ({ sendTemplate: vi.fn() }));
vi.mock("@/server/whatsapp/templates", async (original) => ({
  ...(await original<typeof import("@/server/whatsapp/templates")>()),
  sendTemplate: meta.sendTemplate,
}));

vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({ timezone: "America/Bogota" }),
}));

import { schema } from "@/lib/db";
import { EscrituraHiloError } from "@/server/inbox/escritura-hilo";
import { SendError } from "@/server/inbox/send";
import type { AjustesRecordatorios } from "@/server/recordatorios/ajustes";
import {
  enviarEnvio,
  enviarRecordatorio,
  reclamarEnvio,
  registrarOmision,
  verificarCitaParaEnvio,
} from "@/server/recordatorios/envio";
import type { ClaveEnvio } from "@/server/recordatorios/tipos";
import { TemplateError } from "@/server/whatsapp/templates";

const HORARIO = new Date("2026-12-11T15:00:00Z"); // viernes, 10:00 a. m. en Bogotá

const CLAVE: ClaveEnvio = { bookingId: "bk_1", tipo: "recordatorio", minutosAntes: 1440, horario: HORARIO };

const AJUSTES: AjustesRecordatorios = {
  activos: true,
  minutos: [10080, 1440, 60],
  vigentesDesde: new Date("2026-12-01T00:00:00Z"),
  plantillaRecordatorioId: "tpl_recordatorio",
  variablesRecordatorio: ["nombre", "negocio", "fecha", "hora"],
  plantillaCancelacionId: null,
  variablesCancelacion: [],
  plantillaReprogramacionId: null,
  variablesReprogramacion: [],
  nombreRespaldo: "paciente",
  ubicacionPorDefecto: null,
};

const CITA = {
  id: "bk_1",
  organizationId: "org_1",
  status: "agendada",
  isTest: false,
  scheduledAt: HORARIO,
  conversationId: "cv_1",
  contactId: "ct_1",
  sedeId: "sede_norte",
  ubicacion: null,
  sinRecordatorios: false,
};

const PACIENTE = { name: "Ana Pérez", phone: "573001112233", waUserId: null, sinRecordatorios: false };

const RECORDATORIO = {
  organizationId: "org_1",
  bookingId: "bk_1",
  minutosAntes: 1440,
  horario: HORARIO,
  accion: "enviar" as const,
  ajustes: AJUSTES,
};

const AVISO = {
  organizationId: "org_1",
  envioId: "env_aviso",
  plantillaId: "tpl_aviso",
  ajustes: AJUSTES,
};

const operaciones = () => base.operaciones as Operacion[];
const enEnvios = (accion: Operacion["accion"]) =>
  operaciones().filter((o) => o.accion === accion && o.tabla === "envio_cita");
const sqlDe = (clausula: unknown) => new PgDialect().sqlToQuery(clausula as SQL);
const columnasDeLaClave = () => {
  const { organizationId, bookingId, tipo, minutosAntes, horario } = schema.envioCita;
  return [organizationId, bookingId, tipo, minutosAntes, horario];
};

/** `escribirEnHilo` de mentira: corre dentro de la «transacción» y confirma o deshace. */
function transaccionDelHilo(alConfirmar?: () => void) {
  return async (_input: unknown, ejecutar: () => Promise<unknown>) => {
    base.bitacora.push("hilo:abre");
    base.enHilo = true;
    try {
      const resultado = await ejecutar();
      alConfirmar?.();
      base.bitacora.push("hilo:confirma");
      return resultado;
    } catch (err) {
      base.bitacora.push("hilo:revierte");
      throw err;
    } finally {
      base.enHilo = false;
    }
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  base.bitacora = [];
  base.operaciones = [];
  base.enHilo = false;
  base.fallos = {};
  base.filas = {
    "base:insert:envio_cita": [{ id: "env_1" }],
    "base:update:envio_cita": [{ id: "env_1" }],
    "base:select:booking": [{ conversationId: "cv_1", canal: "whatsapp" }],
    "base:select:organization": [{ name: "Clínica Sonrisa" }],
    "hilo:select:booking": [CITA],
    "hilo:select:contact": [PACIENTE],
    "hilo:select:sede": [{ nombre: "Norte" }],
  };
  hilo.escribir.mockImplementation(transaccionDelHilo());
  meta.sendTemplate.mockImplementation(async () => {
    base.bitacora.push("meta:envia");
    return { messageId: "msg_1" };
  });
});
afterEach(() => vi.restoreAllMocks());

describe("070 R03 verificarCitaParaEnvio", () => {
  const cita = { status: "agendada", isTest: false, scheduledAt: HORARIO };
  const cancelacion: ClaveEnvio = { ...CLAVE, tipo: "cancelacion", minutosAntes: 0 };
  const reprogramacion: ClaveEnvio = { ...CLAVE, tipo: "reprogramacion", minutosAntes: 0 };

  it("recordatorio con la cita agendada y el mismo horario ⇒ puede salir", () => {
    expect(verificarCitaParaEnvio(cita, CLAVE)).toBeNull();
    expect(verificarCitaParaEnvio({ ...cita, scheduledAt: new Date(HORARIO.getTime()) }, CLAVE)).toBeNull();
  });

  it.each([
    ["cancelada", { status: "cancelada" }],
    ["ya realizada", { status: "realizada" }],
    ["movida de horario", { scheduledAt: new Date("2026-12-11T16:00:00Z") }],
    ["del Laboratorio", { isTest: true }],
  ])("recordatorio de una cita %s ⇒ cita_cambio", (_caso, cambio) => {
    expect(verificarCitaParaEnvio({ ...cita, ...cambio }, CLAVE)).toBe("cita_cambio");
  });

  it("el aviso de cancelación exige la cita cancelada", () => {
    expect(verificarCitaParaEnvio({ ...cita, status: "cancelada" }, cancelacion)).toBeNull();
    expect(verificarCitaParaEnvio(cita, cancelacion)).toBe("cita_cambio");
  });

  it("el aviso de reprogramación exige la cita agendada en el horario nuevo", () => {
    expect(verificarCitaParaEnvio(cita, reprogramacion)).toBeNull();
    expect(verificarCitaParaEnvio({ ...cita, status: "cancelada" }, reprogramacion)).toBe("cita_cambio");
  });
});

describe("070 R03 reclamarEnvio", () => {
  it("«enviar» inserta la fila en `enviando` y la clave única decide quién la tiene", async () => {
    await expect(reclamarEnvio("org_1", CLAVE, "enviar")).resolves.toBe("env_1");

    const [reclamo] = enEnvios("insert");
    expect(reclamo!.db).toBe("base");
    expect(reclamo!.valores).toMatchObject({
      organizationId: "org_1",
      bookingId: "bk_1",
      tipo: "recordatorio",
      minutosAntes: 1440,
      horario: HORARIO,
      estado: "enviando",
      intentos: 1,
      actorUserId: null,
    });
    expect(reclamo!.valores!.id).toMatch(/^env_/);
    expect(reclamo!.conflicto).toEqual({ tipo: "nada", target: columnasDeLaClave() });
  });

  it("guarda quién disparó el aviso", async () => {
    await reclamarEnvio("org_1", { ...CLAVE, tipo: "cancelacion", minutosAntes: 0 }, "enviar", "usr_1");
    expect(enEnvios("insert")[0]!.valores).toMatchObject({ tipo: "cancelacion", actorUserId: "usr_1" });
  });

  it("si la clave ya existe, no es de quien llega después", async () => {
    base.filas["base:insert:envio_cita"] = [];
    await expect(reclamarEnvio("org_1", CLAVE, "enviar")).resolves.toBeNull();
  });

  it("«reintentar» solo retoma una fila que sigue en `reintentar`", async () => {
    await expect(reclamarEnvio("org_1", CLAVE, "reintentar")).resolves.toBe("env_1");

    expect(enEnvios("insert")).toHaveLength(0);
    const [retoma] = enEnvios("update");
    expect(retoma!.set).toMatchObject({ estado: "enviando", motivo: null });
    expect(retoma!.set!.updatedAt).toBeInstanceOf(Date);
    expect(sqlDe(retoma!.set!.intentos).sql).toBe('"envio_cita"."intentos" + 1');
    const donde = sqlDe(retoma!.where);
    for (const columna of ["organization_id", "booking_id", "tipo", "minutos_antes", "horario", "estado"]) {
      expect(donde.sql).toContain(`"envio_cita"."${columna}" = $`);
    }
    expect(donde.params).toEqual(["org_1", "bk_1", "recordatorio", 1440, HORARIO.toISOString(), "reintentar"]);
  });

  it("si otro ya la retomó, «reintentar» devuelve null", async () => {
    base.filas["base:update:envio_cita"] = [];
    await expect(reclamarEnvio("org_1", CLAVE, "reintentar")).resolves.toBeNull();
  });
});

describe("070 R03 registrarOmision", () => {
  it("anota la omisión y solo pisa una fila que estaba en `reintentar`", async () => {
    await registrarOmision("org_1", CLAVE, "superado");

    const [omision] = enEnvios("insert");
    expect(omision!.valores).toMatchObject({
      organizationId: "org_1",
      bookingId: "bk_1",
      minutosAntes: 1440,
      estado: "omitido",
      motivo: "superado",
    });
    expect(omision!.conflicto).toMatchObject({
      tipo: "actualizar",
      target: columnasDeLaClave(),
      set: { estado: "omitido", motivo: "superado" },
    });
    const soloSi = sqlDe(omision!.conflicto!.setWhere);
    expect(soloSi.sql).toBe('"envio_cita"."estado" = $1');
    expect(soloSi.params).toEqual(["reintentar"]);
    expect(meta.sendTemplate).not.toHaveBeenCalled();
  });
});

describe("070 R03 enviarRecordatorio", () => {
  it("sale una vez: reclama y confirma, bloquea el hilo y la cita, envía y anota", async () => {
    await expect(enviarRecordatorio(RECORDATORIO)).resolves.toEqual({
      estado: "enviado",
      envioId: "env_1",
      messageId: "msg_1",
    });

    expect(base.bitacora.filter((paso) => !/select (organization|contact|sede)/.test(paso))).toEqual([
      // T1: fuera de toda transacción del hilo, así que queda confirmada sola.
      "base:insert envio_cita",
      "base:select booking",
      // T2
      "hilo:abre",
      "hilo:select booking for update",
      "meta:envia",
      "hilo:update envio_cita enviado",
      "hilo:confirma",
    ]);
    // Camino de sistema: sin actor y sin `bot` (la IA pausada no lo frena).
    expect(hilo.escribir.mock.calls[0]![0]).toStrictEqual({ organizationId: "org_1", conversationId: "cv_1" });
    expect(meta.sendTemplate).toHaveBeenCalledTimes(1);
    expect(meta.sendTemplate).toHaveBeenCalledWith({
      organizationId: "org_1",
      conversationId: "cv_1",
      templateId: "tpl_recordatorio",
      variables: ["Ana Pérez", "Clínica Sonrisa", "viernes 11 de diciembre", "10:00 a. m."],
      origin: "automatico",
      bizOpaqueCallbackData: "env_1",
    });
    expect(enEnvios("update")[0]!.set).toMatchObject({ estado: "enviado", messageId: "msg_1" });
  });

  it("todas las consultas van filtradas por la organización", async () => {
    await enviarRecordatorio(RECORDATORIO);
    const filtradas = operaciones().filter((o) => o.accion !== "insert");
    expect(filtradas.length).toBeGreaterThanOrEqual(6);
    for (const operacion of filtradas) {
      expect(sqlDe(operacion.where).params).toContain("org_1");
    }
    // El hilo que se une a la cita para saber el canal, también.
    const [unida, ...otras] = operaciones().filter((o) => o.union);
    expect(otras).toHaveLength(0);
    const union = sqlDe(unida!.union);
    expect(union.sql).toContain('"conversation"."organization_id" = $1');
    expect(union.sql).toContain('"conversation"."id" = "booking"."conversation_id"');
    expect(union.params).toEqual(["org_1"]);
  });

  it("si otro ya reclamó la clave, no se envía nada", async () => {
    base.filas["base:insert:envio_cita"] = [];

    await expect(enviarRecordatorio(RECORDATORIO)).resolves.toEqual({
      estado: "ya_reclamado",
      envioId: null,
    });
    expect(hilo.escribir).not.toHaveBeenCalled();
    expect(meta.sendTemplate).not.toHaveBeenCalled();
    expect(base.bitacora).toEqual(["base:insert envio_cita"]);
  });

  it("al reintentar retoma la fila y envía con su mismo id", async () => {
    base.filas["base:update:envio_cita"] = [{ id: "env_viejo" }];

    await expect(enviarRecordatorio({ ...RECORDATORIO, accion: "reintentar" })).resolves.toMatchObject({
      estado: "enviado",
      envioId: "env_viejo",
    });
    expect(base.bitacora[0]).toBe("base:update envio_cita enviando");
    expect(meta.sendTemplate.mock.calls[0]![0]).toMatchObject({ bizOpaqueCallbackData: "env_viejo" });
  });

  it("sin plantilla elegida no gasta la clave", async () => {
    await expect(
      enviarRecordatorio({ ...RECORDATORIO, ajustes: { ...AJUSTES, plantillaRecordatorioId: null } })
    ).rejects.toThrow(/plantilla/);
    expect(base.bitacora).toEqual([]);
  });

  it.each([
    ["la cancelaron", [{ ...CITA, status: "cancelada" }]],
    ["la movieron", [{ ...CITA, scheduledAt: new Date("2026-12-12T15:00:00Z") }]],
    ["quedó en otro hilo", [{ ...CITA, conversationId: "cv_otra" }]],
    ["la borraron", []],
  ])("si entre el reclamo y el candado %s, queda omitido sin enviar", async (_caso, filas) => {
    base.filas["hilo:select:booking"] = filas;

    await expect(enviarRecordatorio(RECORDATORIO)).resolves.toEqual({
      estado: "omitido",
      envioId: "env_1",
      motivo: "cita_cambio",
    });
    expect(meta.sendTemplate).not.toHaveBeenCalled();
    const [cierre] = enEnvios("update");
    expect(cierre!.db).toBe("hilo");
    expect(cierre!.set).toMatchObject({ estado: "omitido", motivo: "cita_cambio" });
  });

  // El barrido ya las miró al planear, pero pudieron marcarse después.
  it.each([
    ["la cita quedó sin recordatorios", { sinRecordatorios: true }, {}, "cita_sin_recordatorios"],
    ["el contacto pidió no recibirlos", {}, { sinRecordatorios: true }, "contacto_sin_recordatorios"],
    ["pasan las dos cosas", { sinRecordatorios: true }, { sinRecordatorios: true }, "cita_sin_recordatorios"],
    ["el contacto no tiene teléfono ni BSUID", {}, { phone: null }, "sin_identidad"],
  ])("si bajo el candado %s, queda omitido sin enviar", async (_caso, enCita, enContacto, motivo) => {
    base.filas["hilo:select:booking"] = [{ ...CITA, ...enCita }];
    base.filas["hilo:select:contact"] = [{ ...PACIENTE, ...enContacto }];

    await expect(enviarRecordatorio(RECORDATORIO)).resolves.toEqual({
      estado: "omitido",
      envioId: "env_1",
      motivo,
    });
    expect(meta.sendTemplate).not.toHaveBeenCalled();
    expect(base.bitacora).toContain("hilo:select booking for update");
    const [cierre] = enEnvios("update");
    expect(cierre!.db).toBe("hilo");
    expect(cierre!.set).toMatchObject({ estado: "omitido", motivo });
  });

  it("a quien solo tiene BSUID sí le sale", async () => {
    base.filas["hilo:select:contact"] = [{ ...PACIENTE, phone: null, waUserId: "CO.123" }];

    await expect(enviarRecordatorio(RECORDATORIO)).resolves.toMatchObject({ estado: "enviado" });
    expect(meta.sendTemplate).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["la cita no tiene conversación", { conversationId: null, canal: null }, "sin_conversacion"],
    ["el hilo es de Instagram", { conversationId: "cv_1", canal: "instagram" }, "sin_whatsapp"],
  ])("si %s, queda omitido sin tocar el hilo ni Meta", async (_caso, fila, motivo) => {
    base.filas["base:select:booking"] = [fila];

    await expect(enviarRecordatorio(RECORDATORIO)).resolves.toEqual({
      estado: "omitido",
      envioId: "env_1",
      motivo,
    });
    expect(hilo.escribir).not.toHaveBeenCalled();
    expect(meta.sendTemplate).not.toHaveBeenCalled();
    expect(enEnvios("update")[0]!.set).toMatchObject({ estado: "omitido", motivo });
  });

  it.each([
    ["WhatsApp sin conectar", new TemplateError("not_connected", "x"), "reintentar", "not_connected"],
    ["credencial vencida", new SendError("reconnect_required", "x"), "reintentar", "reconnect_required"],
    ["Meta lo rechaza", new SendError("meta_error", "x"), "fallido", "meta_error"],
    ["plantilla ya no aprobada", new TemplateError("invalid", "x"), "fallido", "invalid"],
    ["se pierde la respuesta", new SendError("meta_unavailable", "x"), "incierto", "meta_unavailable"],
    ["revienta otra cosa", new Error("ECONNRESET"), "incierto", "error_desconocido"],
  ])("si %s ⇒ anota el desenlace y no repite el envío", async (_caso, error, estado, motivo) => {
    meta.sendTemplate.mockRejectedValue(error);

    await expect(enviarRecordatorio(RECORDATORIO)).resolves.toEqual({ estado, envioId: "env_1", motivo });

    expect(meta.sendTemplate).toHaveBeenCalledTimes(1);
    // T3: después de deshacer T2, en su propia transacción.
    expect(base.bitacora.slice(-2)).toEqual(["hilo:revierte", `base:update envio_cita ${estado}`]);
    const [cierre] = enEnvios("update");
    expect(cierre!.set).toMatchObject({ estado, motivo });
    // Nunca pisa una fila que ya se cerró.
    expect(sqlDe(cierre!.where).params).toEqual(["org_1", "env_1", "enviando"]);
  });

  it("si el candado del hilo lo frena, queda fallido sin llamar a Meta", async () => {
    hilo.escribir.mockRejectedValue(new EscrituraHiloError(404, "not_found", "Conversación no encontrada"));

    await expect(enviarRecordatorio(RECORDATORIO)).resolves.toEqual({
      estado: "fallido",
      envioId: "env_1",
      motivo: "not_found",
    });
    expect(meta.sendTemplate).not.toHaveBeenCalled();
  });

  it("si la confirmación de T2 sí entró aunque dio error, devuelve lo que quedó escrito", async () => {
    hilo.escribir.mockImplementation(
      transaccionDelHilo(() => {
        throw new Error("se perdió la respuesta del COMMIT");
      })
    );
    // La fila ya no está `enviando`: el guardado de T3 no toca nada.
    base.filas["base:update:envio_cita"] = [];
    base.filas["base:select:envio_cita"] = [{ estado: "enviado", motivo: null, messageId: "msg_1" }];

    await expect(enviarRecordatorio(RECORDATORIO)).resolves.toEqual({
      estado: "enviado",
      envioId: "env_1",
      messageId: "msg_1",
    });
    expect(meta.sendTemplate).toHaveBeenCalledTimes(1);
    const lectura = operaciones().find((o) => o.accion === "select" && o.tabla === "envio_cita");
    expect(sqlDe(lectura!.where).params).toEqual(["org_1", "env_1"]);
  });

  it("si otro cerró la fila mientras tanto, devuelve su estado y su motivo", async () => {
    meta.sendTemplate.mockRejectedValue(new SendError("meta_error", "x"));
    base.filas["base:update:envio_cita"] = [];
    base.filas["base:select:envio_cita"] = [{ estado: "incierto", motivo: "sin_confirmacion", messageId: null }];

    await expect(enviarRecordatorio(RECORDATORIO)).resolves.toEqual({
      estado: "incierto",
      envioId: "env_1",
      motivo: "sin_confirmacion",
    });
    expect(meta.sendTemplate).toHaveBeenCalledTimes(1);
  });

  it("si la fila ya no existe, devuelve el desenlace del fallo", async () => {
    meta.sendTemplate.mockRejectedValue(new SendError("meta_error", "x"));
    base.filas["base:update:envio_cita"] = [];

    await expect(enviarRecordatorio(RECORDATORIO)).resolves.toEqual({
      estado: "fallido",
      envioId: "env_1",
      motivo: "meta_error",
    });
  });

  it.each([
    ["la lectura de la cita y su hilo", "base:select:booking"],
    ["la lectura del negocio", "base:select:organization"],
  ])("si antes de abrir el hilo falla %s, anota el desenlace y no envía", async (_caso, consulta) => {
    base.fallos[consulta] = new Error("se cayó la base");

    await expect(enviarRecordatorio(RECORDATORIO)).resolves.toEqual({
      estado: "incierto",
      envioId: "env_1",
      motivo: "error_desconocido",
    });
    expect(hilo.escribir).not.toHaveBeenCalled();
    expect(meta.sendTemplate).not.toHaveBeenCalled();
    const [cierre] = enEnvios("update");
    expect(cierre!.set).toMatchObject({ estado: "incierto", motivo: "error_desconocido" });
    expect(sqlDe(cierre!.where).params).toEqual(["org_1", "env_1", "enviando"]);
  });

  it("si ni el desenlace se puede escribir, lanza y la fila queda en `enviando`", async () => {
    meta.sendTemplate.mockRejectedValue(new SendError("meta_unavailable", "x"));
    base.fallos["base:update:envio_cita"] = new Error("sin base");

    await expect(enviarRecordatorio(RECORDATORIO)).rejects.toThrow("sin base");

    expect(meta.sendTemplate).toHaveBeenCalledTimes(1);
    // El guardado que falló es lo último: nada más toca la fila reclamada.
    expect(base.bitacora.slice(-2)).toEqual(["hilo:revierte", "base:update envio_cita incierto"]);
    expect(enEnvios("update")).toHaveLength(1);
  });

  it("si Meta aceptó y luego no se pudo anotar, queda incierto y no se repite", async () => {
    hilo.escribir.mockImplementation(
      transaccionDelHilo(() => {
        throw new Error("se cayó la base al confirmar");
      })
    );

    await expect(enviarRecordatorio(RECORDATORIO)).resolves.toMatchObject({ estado: "incierto" });
    expect(meta.sendTemplate).toHaveBeenCalledTimes(1);
    expect(base.bitacora.slice(-3)).toEqual([
      "hilo:update envio_cita enviado",
      "hilo:revierte",
      "base:update envio_cita incierto",
    ]);
  });
});

describe("070 R03 enviarEnvio con un aviso", () => {
  it("la cancelación sale de una cita cancelada", async () => {
    base.filas["hilo:select:booking"] = [{ ...CITA, status: "cancelada" }];

    await expect(
      enviarEnvio({
        ...AVISO,
        clave: { ...CLAVE, tipo: "cancelacion", minutosAntes: 0 },
        variables: ["nombre", "sede", "ubicacion"],
        anteriorAt: null,
      })
    ).resolves.toEqual({ estado: "enviado", envioId: "env_aviso", messageId: "msg_1" });

    expect(meta.sendTemplate.mock.calls[0]![0]).toMatchObject({
      templateId: "tpl_aviso",
      variables: ["Ana Pérez", "Norte", "Clínica Sonrisa"],
      bizOpaqueCallbackData: "env_aviso",
    });
  });

  const AVISOS = [
    ["cancelación", "cancelacion", "cancelada"],
    ["reprogramación", "reprogramacion", "agendada"],
  ] as const;

  it.each(AVISOS)("las bajas de recordatorios no frenan el aviso de %s", async (_caso, tipo, status) => {
    base.filas["hilo:select:booking"] = [{ ...CITA, status, sinRecordatorios: true }];
    base.filas["hilo:select:contact"] = [{ ...PACIENTE, sinRecordatorios: true }];

    await expect(
      enviarEnvio({ ...AVISO, clave: { ...CLAVE, tipo, minutosAntes: 0 }, variables: ["nombre"], anteriorAt: null })
    ).resolves.toMatchObject({ estado: "enviado" });
    expect(meta.sendTemplate).toHaveBeenCalledTimes(1);
  });

  it.each(AVISOS)("el aviso de %s sin identidad utilizable queda omitido", async (_caso, tipo, status) => {
    base.filas["hilo:select:booking"] = [{ ...CITA, status }];
    base.filas["hilo:select:contact"] = [{ ...PACIENTE, phone: null }];

    await expect(
      enviarEnvio({ ...AVISO, clave: { ...CLAVE, tipo, minutosAntes: 0 }, variables: ["nombre"], anteriorAt: null })
    ).resolves.toEqual({ estado: "omitido", envioId: "env_aviso", motivo: "sin_identidad" });
    expect(meta.sendTemplate).not.toHaveBeenCalled();
    expect(enEnvios("update")[0]!.set).toMatchObject({ estado: "omitido", motivo: "sin_identidad" });
  });

  // El barrido no relee avisos: uno «por reintentar» se quedaría así para siempre.
  it.each(
    AVISOS.flatMap(([caso, tipo, status]) => [
      [caso, "WhatsApp sin conectar", tipo, status, new TemplateError("not_connected", "x"), "fallido", "not_connected"],
      [caso, "la credencial vencida", tipo, status, new SendError("reconnect_required", "x"), "fallido", "reconnect_required"],
      [caso, "la respuesta perdida", tipo, status, new SendError("meta_unavailable", "x"), "incierto", "meta_unavailable"],
    ] as const)
  )("el aviso de %s con %s se cierra y no queda por reintentar", async (_c, _f, tipo, status, error, estado, motivo) => {
    base.filas["hilo:select:booking"] = [{ ...CITA, status }];
    meta.sendTemplate.mockRejectedValue(error);

    await expect(
      enviarEnvio({ ...AVISO, clave: { ...CLAVE, tipo, minutosAntes: 0 }, variables: ["nombre"], anteriorAt: null })
    ).resolves.toEqual({ estado, envioId: "env_aviso", motivo });

    expect(meta.sendTemplate).toHaveBeenCalledTimes(1);
    expect(enEnvios("update")[0]!.set).toMatchObject({ estado, motivo });
  });

  it("la reprogramación dice el horario nuevo y el anterior", async () => {
    await enviarEnvio({
      ...AVISO,
      clave: { ...CLAVE, tipo: "reprogramacion", minutosAntes: 0 },
      variables: ["hora", "fecha_anterior", "hora_anterior"],
      anteriorAt: new Date("2026-12-10T20:00:00Z"),
    });

    expect(meta.sendTemplate.mock.calls[0]![0]).toMatchObject({
      variables: ["10:00 a. m.", "jueves 10 de diciembre", "3:00 p. m."],
    });
  });
});
