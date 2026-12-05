import type { SQL } from "drizzle-orm";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 070 R09 — Conciliar envíos inciertos con el webhook de estado (ADR-003): el
 * id del registro viaja en `biz_opaque_callback_data`, y un estado que prueba
 * que Meta aceptó el mensaje pasa la fila de `incierto` (o `enviando`) a
 * `enviado`. Nunca al revés, y solo en la organización del webhook.
 *
 * La base es de memoria: aplica cada `where` sobre sus filas, así que lo que se
 * comprueba es cómo quedan. Solo entiende igualdades e `in` unidos por `and`;
 * ante cualquier otra condición falla, para no dar por buena una que no mira.
 */

type Fila = Record<string, unknown>;

const base = vi.hoisted(() => ({
  tablas: {} as Record<string, Record<string, unknown>[]>,
  inserciones: [] as string[],
}));

vi.mock("@/lib/db", async () => {
  const { getTableName } = await import("drizzle-orm");
  const { PgDialect } = await import("drizzle-orm/pg-core");
  const schema = await import("@/lib/db/schema");
  type Tabla = Parameters<typeof getTableName>[0];
  const dialecto = new PgDialect();
  const propiedad = (columna: string) => columna.replace(/_(\w)/g, (_, l: string) => l.toUpperCase());
  function cumple(fila: Record<string, unknown>, where: unknown): boolean {
    const { sql, params } = dialecto.sqlToQuery(where as SQL);
    const valor = (marca: string) => params[Number(marca.slice(1)) - 1];
    return sql.replace(/^\((.*)\)$/s, "$1").split(" and ").every((condicion) => {
      const igual = condicion.match(/^"\w+"\."(\w+)" = (\$\d+)$/);
      if (igual) return fila[propiedad(igual[1]!)] === valor(igual[2]!);
      const enLista = condicion.match(/^"\w+"\."(\w+)" in \(([$\d, ]+)\)$/);
      if (enLista) return enLista[2]!.split(", ").map(valor).includes(fila[propiedad(enLista[1]!)]);
      throw new Error(`el doble no entiende la condición: ${condicion}`);
    });
  }
  /** Los valores de un `set`: literales, o `coalesce(columna, valor)`. */
  function resolver(fila: Record<string, unknown>, nuevo: unknown): unknown {
    if (!nuevo || typeof nuevo !== "object" || !("queryChunks" in nuevo)) return nuevo;
    const { sql, params } = dialecto.sqlToQuery(nuevo as SQL);
    const coalesce = sql.match(/^coalesce\("\w+"\."(\w+)", \$1\)$/);
    if (!coalesce) throw new Error(`el doble no entiende la expresión: ${sql}`);
    return fila[propiedad(coalesce[1]!)] ?? params[0];
  }
  function consulta(accion: "select" | "update", tabla?: string) {
    let nombre = tabla;
    let where: unknown;
    let set: Record<string, unknown> = {};
    let devuelve = accion === "select";
    const c: Record<string, unknown> = {
      from: (t: Tabla) => ((nombre = getTableName(t)), c),
      innerJoin: () => c,
      leftJoin: () => c,
      limit: () => c,
      for: () => c,
      where: (w: unknown) => ((where = w), c),
      set: (v: Record<string, unknown>) => ((set = v), c),
      returning: () => ((devuelve = true), c),
      then: (bien: (filas: unknown[]) => unknown, mal: (e: unknown) => unknown) =>
        Promise.resolve()
          .then(() => {
            const filas = (base.tablas[nombre!] ?? []).filter((f) => cumple(f, where));
            if (accion === "update") {
              for (const f of filas) {
                const cambios = Object.entries(set).map(([k, v]) => [k, resolver(f, v)] as const);
                Object.assign(f, Object.fromEntries(cambios));
              }
            }
            return devuelve ? filas.map((f) => ({ ...f })) : [];
          })
          .then(bien, mal),
    };
    return c;
  }
  const db = {
    select: () => consulta("select"),
    update: (t: Tabla) => consulta("update", getTableName(t)),
    insert: (t: Tabla) => {
      base.inserciones.push(getTableName(t));
      throw new Error("conciliar no inserta nada");
    },
  };
  return { schema, getDb: () => db };
});

const bus = vi.hoisted(() => ({ publish: vi.fn() }));
vi.mock("@/server/events/bus", () => bus);

const hilo = vi.hoisted(() => ({ escribir: vi.fn() }));
vi.mock("@/server/inbox/escritura-hilo", async (original) => ({
  ...(await original<typeof import("@/server/inbox/escritura-hilo")>()),
  escribirEnHilo: hilo.escribir,
}));

vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({ timezone: "America/Bogota" }),
}));

import { SendError } from "@/server/inbox/send";
import { applyStatusUpdate } from "@/server/inbox/status";
import type { WebhookStatus } from "@/server/inbox/webhook";
import { enviarEnvio } from "@/server/recordatorios/envio";

const HORA_DEL_INTENTO = new Date("2026-12-10T15:00:00Z");
const WAMID = "wamid.070.conciliar";

function envio(cambios: Fila = {}): Fila {
  return {
    id: "env_1",
    organizationId: "org_1",
    bookingId: "bk_1",
    estado: "incierto",
    motivo: "meta_unavailable",
    messageId: null,
    updatedAt: HORA_DEL_INTENTO,
    ...cambios,
  };
}

const mensaje = (cambios: Fila = {}): Fila => ({
  id: "msg_1",
  organizationId: "org_1",
  conversationId: "cv_1",
  waMessageId: WAMID,
  status: "pending",
  ...cambios,
});

const estadoDeMeta = (cambios: Partial<WebhookStatus> = {}): WebhookStatus => ({
  id: WAMID,
  status: "delivered",
  timestamp: "1796914800",
  biz_opaque_callback_data: "env_1",
  ...cambios,
});

const filas = () => base.tablas.envio_cita!;

beforeEach(() => {
  vi.clearAllMocks();
  vi.spyOn(console, "warn").mockImplementation(() => {});
  base.inserciones = [];
  base.tablas = { envio_cita: [envio()], message: [], booking: [], organization: [] };
});

describe("070 R09 conciliar envíos con el estado de Meta", () => {
  it.each(["sent", "delivered", "read"])("una fila `incierto` con un estado `%s` de su id pasa a `enviado`", async (status) => {
    await applyStatusUpdate("org_1", estadoDeMeta({ status }));

    expect(filas()[0]).toMatchObject({ estado: "enviado", motivo: null });
  });

  it("también una que sigue `enviando`", async () => {
    base.tablas.envio_cita = [envio({ estado: "enviando", motivo: null })];

    await applyStatusUpdate("org_1", estadoDeMeta({ status: "sent" }));

    expect(filas()[0]).toMatchObject({ estado: "enviado", motivo: null });
  });

  it("no mueve la hora del intento: es la que el detalle cuenta como hora de envío", async () => {
    await applyStatusUpdate("org_1", estadoDeMeta());

    expect(filas()[0]!.updatedAt).toBe(HORA_DEL_INTENTO);
  });

  it("sin mensaje en el hilo concilia igual, sin crear uno ni avisar al hilo", async () => {
    await applyStatusUpdate("org_1", estadoDeMeta());

    expect(filas()[0]).toMatchObject({ estado: "enviado", messageId: null });
    expect(base.inserciones).toEqual([]);
    expect(bus.publish).not.toHaveBeenCalled();
  });

  it("si el hilo tiene el mensaje de ese wamid, la fila queda apuntándolo y el mensaje avanza", async () => {
    base.tablas.message = [mensaje()];

    await applyStatusUpdate("org_1", estadoDeMeta());

    expect(filas()[0]).toMatchObject({ estado: "enviado", messageId: "msg_1" });
    expect(base.tablas.message![0]).toMatchObject({ status: "delivered" });
  });

  it("concilia aunque el mensaje ya no avance (un estado atrasado)", async () => {
    base.tablas.message = [mensaje({ status: "read" })];

    await applyStatusUpdate("org_1", estadoDeMeta({ status: "sent" }));

    expect(filas()[0]).toMatchObject({ estado: "enviado", messageId: "msg_1" });
    expect(base.tablas.message![0]).toMatchObject({ status: "read" });
  });

  it("una fila ya `enviado` no cambia, ni su mensaje", async () => {
    const enviada = envio({ estado: "enviado", motivo: null, messageId: "msg_antes" });
    base.tablas.envio_cita = [{ ...enviada }];
    base.tablas.message = [mensaje()];

    await applyStatusUpdate("org_1", estadoDeMeta({ status: "read" }));

    expect(filas()[0]).toEqual(enviada);
  });

  it.each(["omitido", "fallido", "reintentar"])("una fila `%s` no se toca", async (estado) => {
    const antes = envio({ estado });
    base.tablas.envio_cita = [{ ...antes }];

    await applyStatusUpdate("org_1", estadoDeMeta());

    expect(filas()[0]).toEqual(antes);
  });

  it.each(["incierto", "enviando"])("un `failed` de su id cierra una fila `%s` como fallida", async (estado) => {
    base.tablas.envio_cita = [envio({ estado })];

    await applyStatusUpdate("org_1", estadoDeMeta({ status: "failed" }));

    expect(filas()[0]).toMatchObject({ estado: "fallido", motivo: "meta_error", messageId: null });
    expect(filas()[0]!.updatedAt).toBe(HORA_DEL_INTENTO);
  });

  it("si el hilo tiene el mensaje del `failed`, la fila queda apuntándolo y el mensaje falla", async () => {
    base.tablas.message = [mensaje()];

    await applyStatusUpdate("org_1", estadoDeMeta({ status: "failed" }));

    expect(filas()[0]).toMatchObject({ estado: "fallido", messageId: "msg_1" });
    expect(base.tablas.message![0]).toMatchObject({ status: "failed" });
  });

  it.each(["enviado", "fallido", "omitido", "reintentar"])("un `failed` no toca una fila `%s`", async (estado) => {
    const antes = envio({ estado });
    base.tablas.envio_cita = [{ ...antes }];

    await applyStatusUpdate("org_1", estadoDeMeta({ status: "failed" }));

    expect(filas()[0]).toEqual(antes);
  });

  it("un `failed` con un id de otra organización no toca nada", async () => {
    const ajena = envio({ organizationId: "org_2" });
    base.tablas.envio_cita = [{ ...ajena }];

    await applyStatusUpdate("org_1", estadoDeMeta({ status: "failed" }));

    expect(filas()[0]).toEqual(ajena);
  });

  it("si el `failed` llega antes de que el envío anote su fallo, queda el rechazo", async () => {
    base.tablas.envio_cita = [envio({ estado: "enviando", motivo: null })];
    base.tablas.booking = [{ id: "bk_1", organizationId: "org_1", conversationId: "cv_1", canal: "whatsapp" }];
    base.tablas.organization = [{ id: "org_1", name: "Clínica Sonrisa" }];
    hilo.escribir.mockImplementation(async () => {
      await applyStatusUpdate("org_1", estadoDeMeta({ status: "failed" }));
      throw new SendError("meta_unavailable", "se perdió la respuesta");
    });

    const resultado = await enviarEnvio({
      organizationId: "org_1",
      envioId: "env_1",
      clave: { bookingId: "bk_1", tipo: "recordatorio", minutosAntes: 1440, horario: new Date("2026-12-11T15:00:00Z") },
      plantillaId: "tpl_1",
      variables: [],
      anteriorAt: null,
      ajustes: {} as never,
    });

    expect(resultado).toMatchObject({ estado: "fallido", envioId: "env_1", motivo: "meta_error" });
  });

  it("un `biz_opaque_callback_data` que no es texto no tumba el estado: el mensaje avanza igual", async () => {
    base.tablas.message = [mensaje()];

    await applyStatusUpdate("org_1", estadoDeMeta({ biz_opaque_callback_data: 7 as unknown as string }));

    expect(filas()[0]).toEqual(envio());
    expect(base.tablas.message![0]).toMatchObject({ status: "delivered" });
  });

  it.each(["pending", "deleted"])("un estado `%s` no dice qué pasó con el envío: no cambia nada", async (status) => {
    await applyStatusUpdate("org_1", estadoDeMeta({ status }));

    expect(filas()[0]).toEqual(envio());
  });

  it("un id de otra organización no toca nada", async () => {
    const ajena = envio({ organizationId: "org_2" });
    base.tablas.envio_cita = [{ ...ajena }];

    await applyStatusUpdate("org_1", estadoDeMeta());

    expect(filas()[0]).toEqual(ajena);
  });

  it("solo toca la fila de ese id", async () => {
    base.tablas.envio_cita = [envio(), envio({ id: "env_2" })];

    await applyStatusUpdate("org_1", estadoDeMeta({ biz_opaque_callback_data: "env_2" }));

    expect(filas().map((f) => f.estado)).toEqual(["incierto", "enviado"]);
  });

  it.each([
    ["sin `biz_opaque_callback_data`", undefined],
    ["con un texto que no es de un envío", "otro_env_1"],
  ])("un estado %s no concilia nada", async (_caso, dato) => {
    // La fila lleva ese mismo texto por id: si no se mirara el prefijo, la movería.
    base.tablas.envio_cita = [envio({ id: dato ?? "env_1" })];

    await applyStatusUpdate("org_1", estadoDeMeta({ biz_opaque_callback_data: dato }));

    expect(filas()[0]!.estado).toBe("incierto");
  });

  it("si el estado llega antes de que el envío anote su fallo, ese fallo ya no la degrada", async () => {
    base.tablas.envio_cita = [envio({ estado: "enviando", motivo: null })];
    base.tablas.booking = [{ id: "bk_1", organizationId: "org_1", conversationId: "cv_1", canal: "whatsapp" }];
    // Meta aceptó, su webhook llegó primero y la respuesta del envío se perdió.
    hilo.escribir.mockImplementation(async () => {
      await applyStatusUpdate("org_1", estadoDeMeta({ status: "sent" }));
      throw new SendError("meta_unavailable", "se perdió la respuesta");
    });
    base.tablas.organization = [{ id: "org_1", name: "Clínica Sonrisa" }];

    const resultado = await enviarEnvio({
      organizationId: "org_1",
      envioId: "env_1",
      clave: { bookingId: "bk_1", tipo: "recordatorio", minutosAntes: 1440, horario: new Date("2026-12-11T15:00:00Z") },
      plantillaId: "tpl_1",
      variables: [],
      anteriorAt: null,
      ajustes: {} as never,
    });

    expect(resultado).toMatchObject({ estado: "enviado", envioId: "env_1" });
    expect(filas()[0]).toMatchObject({ estado: "enviado", motivo: null });
  });
});
