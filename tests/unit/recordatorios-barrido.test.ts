import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 070 R04 — El barrido: cierra los envíos sin confirmar de todas las
 * organizaciones, y en las que tienen los recordatorios encendidos y la
 * plantilla lista decide con el planificador (de verdad) y manda uno por uno.
 *
 * La base, los ajustes y el envío son de mentira: se prueba qué se pide, en qué
 * orden y qué pasa cuando algo falla.
 */

type Operacion = {
  accion: "select" | "update";
  tabla: string;
  campos?: Record<string, unknown>;
  set?: Record<string, unknown>;
  where?: unknown;
  union?: unknown;
  orden?: unknown;
};

const base = vi.hoisted(() => ({
  bitacora: [] as string[],
  operaciones: [] as unknown[],
  organizaciones: [] as string[],
  /** Lo que devuelve cada consulta de una organización, por `accion:tabla`. */
  filas: {} as Record<string, (organizationId: string) => unknown[]>,
  /** La organización cuya consulta `accion:tabla` revienta. */
  fallos: {} as Record<string, { organizationId: string; error: Error }>,
}));

vi.mock("@/lib/db", async () => {
  const { getTableName } = await import("drizzle-orm");
  const { PgDialect } = await import("drizzle-orm/pg-core");
  const schema = await import("@/lib/db/schema");
  type Tabla = Parameters<typeof getTableName>[0];
  const consulta = (op: Record<string, unknown>) => {
    const anotar = (clave: string, valor: unknown) => {
      op[clave] = valor;
      return c;
    };
    const c: Record<string, unknown> = {
      from: (t: Tabla) => anotar("tabla", getTableName(t)),
      innerJoin: (_t: Tabla, en: unknown) => anotar("union", en),
      where: (w: unknown) => anotar("where", w),
      orderBy: (o: unknown) => anotar("orden", o),
      set: (v: unknown) => anotar("set", v),
      returning: () => c,
      then: (bien: (filas: unknown[]) => unknown, mal: (e: unknown) => unknown) => {
        base.operaciones.push(op);
        // Toda consulta de dominio empieza filtrando por su organización.
        const org = op.where ? String(new PgDialect().sqlToQuery(op.where as SQL).params[0]) : "";
        base.bitacora.push([`${op.accion} ${op.tabla}`, org].filter(Boolean).join(" "));
        const llave = `${op.accion}:${op.tabla}`;
        const fallo = base.fallos[llave];
        if (fallo?.organizationId === org) return Promise.reject(fallo.error).then(bien, mal);
        const filas =
          op.tabla === "organization"
            ? base.organizaciones.map((id) => ({ id }))
            : (base.filas[llave]?.(org) ?? []);
        return Promise.resolve(filas).then(bien, mal);
      },
    };
    return c;
  };
  const db = {
    select: (campos: unknown) => consulta({ accion: "select", campos }),
    update: (t: Tabla) => consulta({ accion: "update", tabla: getTableName(t) }),
  };
  return { schema, getDb: () => db };
});

const ajustes = vi.hoisted(() => ({ leer: vi.fn(), lista: vi.fn() }));
vi.mock("@/server/recordatorios/ajustes", () => ({
  leerAjustesRecordatorios: ajustes.leer,
  plantillaLista: ajustes.lista,
}));

const envio = vi.hoisted(() => ({ omitir: vi.fn(), enviar: vi.fn() }));
vi.mock("@/server/recordatorios/envio", () => ({
  registrarOmision: envio.omitir,
  enviarRecordatorio: envio.enviar,
}));

import { schema } from "@/lib/db";
import { META_TIEMPO_LIMITE_MS } from "@/lib/meta/client";
import type { AjustesRecordatorios } from "@/server/recordatorios/ajustes";
import {
  barrerRecordatorios,
  LEASE_ENVIO_MS,
  MAX_ENVIOS_POR_BARRIDO,
} from "@/server/recordatorios/barrido";

const AHORA = new Date("2026-12-10T15:00:00.000Z");
const hace = (minutos: number) => new Date(AHORA.getTime() - minutos * 60_000);
const en = (minutos: number) => new Date(AHORA.getTime() + minutos * 60_000);

const AJUSTES: AjustesRecordatorios = {
  activos: true,
  minutos: [10080, 1440, 60],
  vigentesDesde: new Date("2026-12-01T00:00:00.000Z"),
  plantillaRecordatorioId: "tpl_recordatorio",
  variablesRecordatorio: ["nombre", "negocio", "fecha", "hora"],
  plantillaCancelacionId: null,
  variablesCancelacion: [],
  plantillaReprogramacionId: null,
  variablesReprogramacion: [],
  nombreRespaldo: "paciente",
  ubicacionPorDefecto: null,
};

/** Como la devuelve la consulta. A 24 h, con el horario fijado hace una hora: solo toca el de 1 día. */
const cita = (id: string, cambios: Record<string, unknown> = {}) => ({
  id,
  scheduledAt: en(1440),
  horarioFijadoAt: hace(60),
  sinRecordatorios: false,
  contactoSinRecordatorios: false,
  canal: "whatsapp",
  conversationId: `cv_${id}`,
  ...cambios,
});

const citasDe = (porOrganizacion: Record<string, unknown[]>) => {
  base.filas["select:booking"] = (org) => porOrganizacion[org] ?? [];
};

const operaciones = () => base.operaciones as Operacion[];
const la = (accion: Operacion["accion"], tabla: string) =>
  operaciones().filter((o) => o.accion === accion && o.tabla === tabla);
const sqlDe = (clausula: unknown) => new PgDialect().sqlToQuery(clausula as SQL);
const enviadas = () => envio.enviar.mock.calls.map(([input]) => input.bookingId as string);

let errores: string[];

beforeEach(() => {
  vi.clearAllMocks();
  errores = [];
  vi.spyOn(console, "error").mockImplementation((...partes) => void errores.push(partes.join(" ")));
  base.bitacora = [];
  base.operaciones = [];
  base.organizaciones = ["org_1"];
  base.filas = {};
  base.fallos = {};
  ajustes.leer.mockImplementation(async (org: string) => {
    base.bitacora.push(`ajustes ${org}`);
    return AJUSTES;
  });
  ajustes.lista.mockResolvedValue({ ok: true, template: {} });
  envio.omitir.mockResolvedValue(undefined);
  envio.enviar.mockResolvedValue({ estado: "enviado", envioId: "env_1", messageId: "msg_1" });
});
afterEach(() => vi.restoreAllMocks());

const NADA = { organizaciones: 0, enviados: 0, omitidos: 0, fallidos: 0, inciertos: 0, reintentar: 0 };

describe("070 R04 el lease de `enviando`", () => {
  const APAGADOS = { ...AJUSTES, activos: false };

  it("corre en todas las organizaciones y antes que nada, aunque ninguna tenga recordatorios", async () => {
    base.organizaciones = ["org_1", "org_2"];
    ajustes.leer.mockImplementation(async (org: string) => {
      base.bitacora.push(`ajustes ${org}`);
      return APAGADOS;
    });
    base.filas["update:envio_cita"] = (org) => (org === "org_2" ? [{ id: "env_a" }, { id: "env_b" }] : []);

    await expect(barrerRecordatorios(AHORA)).resolves.toEqual({ ...NADA, inciertos: 2 });

    expect(base.bitacora).toEqual([
      "select organization",
      "update envio_cita org_1",
      "update envio_cita org_2",
      "ajustes org_1",
      "ajustes org_2",
    ]);
  });

  it("solo cierra como `incierto/sin_confirmacion` lo que lleva en `enviando` más que el lease", async () => {
    await barrerRecordatorios(AHORA);

    const [cierre] = la("update", "envio_cita");
    expect(cierre!.set).toMatchObject({ estado: "incierto", motivo: "sin_confirmacion" });
    expect(cierre!.set!.updatedAt).toBeInstanceOf(Date);
    const donde = sqlDe(cierre!.where);
    expect(donde.sql).toContain('"envio_cita"."organization_id" = $1');
    expect(donde.sql).toContain('"envio_cita"."estado" = $2');
    expect(donde.sql).toContain('"envio_cita"."updated_at" < $3');
    expect(LEASE_ENVIO_MS).toBe(600_000);
    expect(donde.params).toEqual(["org_1", "enviando", hace(10).toISOString()]);
  });

  it("072 el lease es al menos 10 veces el límite de Meta", () => {
    expect(LEASE_ENVIO_MS).toBeGreaterThanOrEqual(10 * META_TIEMPO_LIMITE_MS);
  });

  it("si falla en una organización, sigue con las demás y con el resto del barrido", async () => {
    base.organizaciones = ["org_1", "org_2"];
    base.fallos["update:envio_cita"] = { organizationId: "org_1", error: new TypeError("detalle privado") };

    await expect(barrerRecordatorios(AHORA)).resolves.toMatchObject({ organizaciones: 2 });

    expect(base.bitacora).toContain("update envio_cita org_2");
    expect(errores).toHaveLength(1);
    expect(errores[0]).toContain("org_1");
    expect(errores[0]).toContain("TypeError");
    expect(errores[0]).not.toContain("detalle privado");
  });
});

describe("070 R04 qué organizaciones barre", () => {
  it.each([
    ["con los recordatorios apagados", { activos: false }],
    // Encender siempre pone la fecha: sin ella no se sabe qué envío es atrasado.
    ["encendida pero sin fecha de vigencia", { vigentesDesde: null }],
  ])("una %s no se mira", async (_caso, cambio) => {
    ajustes.leer.mockResolvedValue({ ...AJUSTES, ...cambio });
    citasDe({ org_1: [cita("bk_1")] });

    await expect(barrerRecordatorios(AHORA)).resolves.toEqual(NADA);

    expect(la("select", "booking")).toHaveLength(0);
    expect(envio.enviar).not.toHaveBeenCalled();
    expect(envio.omitir).not.toHaveBeenCalled();
  });

  it("una sin plantilla lista se salta entera: ni envía ni gasta claves omitiendo", async () => {
    base.organizaciones = ["org_1", "org_2"];
    ajustes.lista.mockImplementation(async (org: string) =>
      org === "org_1" ? { ok: false, motivo: "La plantilla «x» aún no está aprobada por Meta" } : { ok: true, template: {} }
    );
    citasDe({ org_1: [cita("bk_1", { canal: "instagram" })], org_2: [cita("bk_2")] });

    await expect(barrerRecordatorios(AHORA)).resolves.toEqual({ ...NADA, organizaciones: 1, enviados: 1 });

    expect(ajustes.lista).toHaveBeenCalledWith("org_1", "tpl_recordatorio", AJUSTES.variablesRecordatorio, "recordatorio");
    expect(base.bitacora).not.toContain("select booking org_1");
    expect(enviadas()).toEqual(["bk_2"]);
    expect(envio.omitir).not.toHaveBeenCalled();
  });

  it("si una organización revienta, las demás se barren", async () => {
    base.organizaciones = ["org_1", "org_2"];
    ajustes.leer.mockImplementation(async (org: string) => {
      if (org === "org_1") throw new RangeError("detalle privado");
      return AJUSTES;
    });
    citasDe({ org_2: [cita("bk_2")] });

    await expect(barrerRecordatorios(AHORA)).resolves.toEqual({ ...NADA, organizaciones: 1, enviados: 1 });

    expect(errores).toHaveLength(1);
    expect(errores[0]).toContain("org_1");
    expect(errores[0]).toContain("RangeError");
    expect(errores[0]).not.toContain("detalle privado");
  });
});

describe("070 R04 qué citas mira", () => {
  it("solo sesiones agendadas reales que aún no empiezan, dentro de la antelación más larga y las próximas primero", async () => {
    citasDe({ org_1: [cita("bk_1")] });

    await barrerRecordatorios(AHORA);

    const [lectura] = la("select", "booking");
    const donde = sqlDe(lectura!.where);
    expect(donde.sql).toContain('"booking"."organization_id" = $1');
    expect(donde.sql).toContain('"booking"."kind" = $2');
    expect(donde.sql).toContain('"booking"."status" = $3');
    expect(donde.sql).toContain('"booking"."is_test" = $4');
    // El rango va sobre la columna del índice `booking_org_when_idx`.
    expect(donde.sql).toContain('"booking"."scheduled_at" > $5');
    expect(donde.sql).toContain('"booking"."scheduled_at" <= $6');
    expect(donde.params).toEqual(["org_1", "session", "agendada", false, AHORA.toISOString(), en(10080).toISOString()]);
    expect(sqlDe(lectura!.orden).sql).toBe('"booking"."scheduled_at" asc');
    const union = sqlDe(lectura!.union);
    expect(union.sql).toContain('"contact"."organization_id" = $1');
    expect(union.sql).toContain('"contact"."id" = "booking"."contact_id"');
  });

  it("pide lo que el planificador necesita, cada dato de su columna", async () => {
    await barrerRecordatorios(AHORA);

    const { booking, contact } = schema;
    expect(la("select", "booking")[0]!.campos).toEqual({
      id: booking.id,
      scheduledAt: booking.scheduledAt,
      horarioFijadoAt: booking.horarioFijadoAt,
      sinRecordatorios: booking.sinRecordatorios,
      contactoSinRecordatorios: contact.sinRecordatorios,
      canal: contact.channel,
      conversationId: booking.conversationId,
    });
  });

  it("de los envíos previos, solo los recordatorios de esas citas", async () => {
    citasDe({ org_1: [cita("bk_1"), cita("bk_2")] });

    await barrerRecordatorios(AHORA);

    const [lectura] = la("select", "envio_cita");
    const donde = sqlDe(lectura!.where);
    expect(donde.sql).toContain('"envio_cita"."organization_id" = $1');
    expect(donde.sql).toContain('"envio_cita"."tipo" = $2');
    expect(donde.sql).toContain('"envio_cita"."booking_id" in ($3, $4)');
    expect(donde.params).toEqual(["org_1", "recordatorio", "bk_1", "bk_2"]);
  });

  it("sin citas no consulta envíos", async () => {
    await expect(barrerRecordatorios(AHORA)).resolves.toEqual({ ...NADA, organizaciones: 1 });
    expect(la("select", "envio_cita")).toHaveLength(0);
  });
});

describe("070 R04 qué hace con cada decisión", () => {
  it("manda el que toca con su clave y los ajustes vigentes", async () => {
    citasDe({ org_1: [cita("bk_1")] });

    await expect(barrerRecordatorios(AHORA)).resolves.toEqual({ ...NADA, organizaciones: 1, enviados: 1 });

    expect(envio.enviar).toHaveBeenCalledTimes(1);
    expect(envio.enviar).toHaveBeenCalledWith({
      organizationId: "org_1",
      bookingId: "bk_1",
      minutosAntes: 1440,
      horario: en(1440),
      accion: "enviar",
      ajustes: AJUSTES,
    });
    expect(envio.omitir).not.toHaveBeenCalled();
  });

  it("anota los superados y manda solo el más cercano", async () => {
    citasDe({ org_1: [cita("bk_1", { horarioFijadoAt: new Date("2026-12-02T00:00:00.000Z") })] });

    await expect(barrerRecordatorios(AHORA)).resolves.toEqual({ ...NADA, organizaciones: 1, enviados: 1, omitidos: 1 });

    expect(envio.omitir).toHaveBeenCalledWith(
      "org_1",
      { bookingId: "bk_1", tipo: "recordatorio", minutosAntes: 10080, horario: en(1440) },
      "superado"
    );
    expect(envio.enviar.mock.calls[0]![0]).toMatchObject({ minutosAntes: 1440 });
  });

  it.each([
    ["la cita no los quiere", { sinRecordatorios: true }, "cita_sin_recordatorios"],
    ["el contacto no los quiere", { contactoSinRecordatorios: true }, "contacto_sin_recordatorios"],
    ["no tiene conversación", { conversationId: null }, "sin_conversacion"],
    ["el paciente es de Instagram", { canal: "instagram" }, "sin_whatsapp"],
  ])("si %s, queda anotado el motivo y no sale", async (_caso, cambio, motivo) => {
    citasDe({ org_1: [cita("bk_1", cambio)] });

    await expect(barrerRecordatorios(AHORA)).resolves.toEqual({ ...NADA, organizaciones: 1, omitidos: 1 });

    expect(envio.omitir).toHaveBeenCalledWith("org_1", expect.objectContaining({ minutosAntes: 1440 }), motivo);
    expect(envio.enviar).not.toHaveBeenCalled();
  });

  it.each([
    ["ya había pasado al fijar su horario", { horarioFijadoAt: AHORA }, AJUSTES],
    ["quedó antes de que rigiera la lista", {}, { ...AJUSTES, vigentesDesde: AHORA }],
  ])("lo que %s no se envía ni se anota", async (_caso, cambio, vigentes) => {
    ajustes.leer.mockResolvedValue(vigentes);
    citasDe({ org_1: [cita("bk_1", cambio)] });

    await expect(barrerRecordatorios(AHORA)).resolves.toEqual({ ...NADA, organizaciones: 1 });

    expect(envio.enviar).not.toHaveBeenCalled();
    expect(envio.omitir).not.toHaveBeenCalled();
  });

  it("usa la lista de los ajustes, también para el alcance de la consulta", async () => {
    ajustes.leer.mockResolvedValue({ ...AJUSTES, minutos: [2880] });
    citasDe({ org_1: [cita("bk_1", { scheduledAt: en(2880) })] });

    await barrerRecordatorios(AHORA);

    expect(sqlDe(la("select", "booking")[0]!.where).params.at(-1)).toBe(en(2880).toISOString());
    expect(envio.enviar.mock.calls[0]![0]).toMatchObject({ minutosAntes: 2880 });
  });

  it("un envío anterior no se repite; uno por reintentar se retoma", async () => {
    citasDe({ org_1: [cita("bk_hecho"), cita("bk_pendiente")] });
    const previo = (bookingId: string, estado: string) => ({ bookingId, minutosAntes: 1440, horario: en(1440), estado });
    base.filas["select:envio_cita"] = () => [previo("bk_hecho", "enviado"), previo("bk_pendiente", "reintentar")];

    await barrerRecordatorios(AHORA);

    expect(envio.enviar).toHaveBeenCalledTimes(1);
    expect(envio.enviar.mock.calls[0]![0]).toMatchObject({ bookingId: "bk_pendiente", accion: "reintentar" });
  });

  it("cuenta cada desenlace; lo que otro ya reclamó no cuenta", async () => {
    // `reintentar` al final: tras él, esa organización ya no manda más en este barrido.
    const desenlaces = ["enviado", "omitido", "fallido", "incierto", "ya_reclamado", "reintentar"];
    citasDe({ org_1: desenlaces.map((estado) => cita(`bk_${estado}`)) });
    envio.enviar.mockImplementation(async ({ bookingId }: { bookingId: string }) => ({
      estado: bookingId.slice(3),
      envioId: null,
    }));

    await expect(barrerRecordatorios(AHORA)).resolves.toEqual({
      organizaciones: 1,
      enviados: 1,
      omitidos: 1,
      fallidos: 1,
      inciertos: 1,
      reintentar: 1,
    });
    expect(envio.enviar).toHaveBeenCalledTimes(6);
  });

  it("manda uno por uno: no empieza el siguiente hasta que termina el anterior", async () => {
    base.organizaciones = ["org_1", "org_2"];
    citasDe({ org_1: [cita("bk_1"), cita("bk_2")], org_2: [cita("bk_3")] });
    const pasos: string[] = [];
    envio.enviar.mockImplementation(async ({ bookingId }: { bookingId: string }) => {
      pasos.push(`empieza ${bookingId}`);
      await new Promise((listo) => setTimeout(listo, 5));
      pasos.push(`termina ${bookingId}`);
      return { estado: "enviado", envioId: null };
    });

    await barrerRecordatorios(AHORA);

    expect(pasos).toEqual([
      "empieza bk_1", "termina bk_1",
      "empieza bk_2", "termina bk_2",
      "empieza bk_3", "termina bk_3",
    ]);
  });

  it("no pasa del tope de envíos por barrido entre todas las organizaciones, pero sigue anotando", async () => {
    base.organizaciones = ["org_1", "org_2"];
    const varias = (prefijo: string, n: number) => Array.from({ length: n }, (_, i) => cita(`${prefijo}_${i}`));
    citasDe({
      org_1: varias("bk_a", 40),
      org_2: [...varias("bk_b", 20), cita("bk_insta", { canal: "instagram" })],
    });

    await expect(barrerRecordatorios(AHORA)).resolves.toEqual({
      ...NADA,
      organizaciones: 2,
      enviados: 50,
      omitidos: 1,
    });

    expect(MAX_ENVIOS_POR_BARRIDO).toBe(50);
    expect(envio.enviar).toHaveBeenCalledTimes(50);
    // En el orden en que vienen: las 40 de A y las 10 primeras de B.
    expect(enviadas().at(-1)).toBe("bk_b_9");
    expect(envio.omitir).toHaveBeenCalledTimes(1);
  });

  it("una cita que empezó mientras el barrido esperaba a Meta ya no se manda ni se reclama", async () => {
    const reloj = vi.spyOn(Date, "now").mockReturnValue(AHORA.getTime());
    // Solo toca el de 1 hora: los otros dos vencieron antes de fijar el horario.
    citasDe({ org_1: [cita("bk_1", { scheduledAt: en(20) }), cita("bk_2", { scheduledAt: en(40) })] });
    envio.enviar.mockImplementation(async () => {
      reloj.mockReturnValue(AHORA.getTime() + 45 * 60_000);
      return { estado: "enviado", envioId: "env_1" };
    });

    await expect(barrerRecordatorios(AHORA)).resolves.toEqual({ ...NADA, organizaciones: 1, enviados: 1 });
    expect(enviadas()).toEqual(["bk_1"]);
  });

  it("tras un `reintentar` deja de mandar en esa organización, pero anota y sigue con las demás", async () => {
    base.organizaciones = ["org_1", "org_2"];
    citasDe({
      org_1: [cita("bk_1"), cita("bk_2"), cita("bk_insta", { canal: "instagram" })],
      org_2: [cita("bk_3")],
    });
    envio.enviar.mockImplementation(async ({ bookingId }: { bookingId: string }) =>
      bookingId === "bk_1" ? { estado: "reintentar", envioId: "env_1" } : { estado: "enviado", envioId: "env_2" }
    );

    await expect(barrerRecordatorios(AHORA)).resolves.toEqual({
      ...NADA,
      organizaciones: 2,
      enviados: 1,
      reintentar: 1,
      omitidos: 1,
    });
    expect(enviadas()).toEqual(["bk_1", "bk_3"]);
  });

  it("072 tras un `incierto` por meta_unavailable deja de mandar en esa organización, pero anota y sigue con las demás", async () => {
    base.organizaciones = ["org_1", "org_2"];
    citasDe({
      org_1: [cita("bk_1"), cita("bk_2"), cita("bk_insta", { canal: "instagram" })],
      org_2: [cita("bk_3")],
    });
    envio.enviar.mockImplementation(async ({ bookingId }: { bookingId: string }) =>
      bookingId === "bk_1"
        ? { estado: "incierto", envioId: "env_1", motivo: "meta_unavailable" }
        : { estado: "enviado", envioId: "env_2" }
    );

    await expect(barrerRecordatorios(AHORA)).resolves.toEqual({
      ...NADA,
      organizaciones: 2,
      enviados: 1,
      inciertos: 1,
      omitidos: 1,
    });
    expect(enviadas()).toEqual(["bk_1", "bk_3"]);
  });

  it("072 un `incierto` por otro motivo no corta", async () => {
    base.organizaciones = ["org_1", "org_2"];
    citasDe({
      org_1: [cita("bk_1"), cita("bk_2"), cita("bk_insta", { canal: "instagram" })],
      org_2: [cita("bk_3")],
    });
    envio.enviar.mockImplementation(async ({ bookingId }: { bookingId: string }) =>
      bookingId === "bk_1"
        ? { estado: "incierto", envioId: "env_1", motivo: "error_desconocido" }
        : { estado: "enviado", envioId: "env_2" }
    );

    await expect(barrerRecordatorios(AHORA)).resolves.toEqual({
      ...NADA,
      organizaciones: 2,
      enviados: 2,
      inciertos: 1,
      omitidos: 1,
    });
    expect(enviadas()).toEqual(["bk_1", "bk_2", "bk_3"]);
  });

  it("si un envío o una anotación revienta, sigue con los demás y no filtra el mensaje del error", async () => {
    citasDe({ org_1: [cita("bk_roto"), cita("bk_insta", { canal: "instagram" }), cita("bk_sano")] });
    envio.enviar.mockImplementation(async ({ bookingId }: { bookingId: string }) => {
      if (bookingId === "bk_roto") throw new TypeError("Ana Pérez 573000000001");
      return { estado: "enviado", envioId: null };
    });
    envio.omitir.mockRejectedValue(new SyntaxError("Ana Pérez 573000000001"));

    await expect(barrerRecordatorios(AHORA)).resolves.toEqual({ ...NADA, organizaciones: 1, enviados: 1 });

    expect(enviadas()).toEqual(["bk_roto", "bk_sano"]);
    expect(errores).toHaveLength(2);
    expect(errores[0]).toContain("bk_roto");
    expect(errores[0]).toContain("TypeError");
    expect(errores[1]).toContain("bk_insta");
    expect(errores[1]).toContain("SyntaxError");
    expect(errores.join(" ")).not.toContain("Ana");
  });
});
