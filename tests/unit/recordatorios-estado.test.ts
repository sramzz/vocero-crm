import type { SQL } from "drizzle-orm";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 070 R07 — Qué recordatorios y avisos tiene una cita: `filasDeEstado` (pura) y
 * lo que `enviosDeCita` y `recordatoriosEnviadosParaBot` leen de la base, que
 * aquí es de mentira.
 */

const base = vi.hoisted(() => ({
  /** Lo que devuelve la consulta de cada tabla. */
  filas: {} as Record<string, unknown[]>,
  consultas: [] as { tabla: string; where?: unknown }[],
}));

vi.mock("@/lib/db", async () => {
  const { getTableName } = await import("drizzle-orm");
  const schema = await import("@/lib/db/schema");
  type Tabla = Parameters<typeof getTableName>[0];
  const consulta = () => {
    const op: { tabla: string; where?: unknown } = { tabla: "" };
    const c = {
      from: (t: Tabla) => {
        op.tabla = getTableName(t);
        return c;
      },
      leftJoin: () => c,
      orderBy: () => c,
      where: (w: unknown) => {
        op.where = w;
        return c;
      },
      then: (bien: (filas: unknown[]) => unknown, mal: (e: unknown) => unknown) => {
        base.consultas.push(op);
        return Promise.resolve(base.filas[op.tabla] ?? []).then(bien, mal);
      },
    };
    return c;
  };
  return { schema, getDb: () => ({ select: () => consulta() }) };
});

const ajustes = vi.hoisted(() => ({ leer: vi.fn() }));
vi.mock("@/server/recordatorios/ajustes", () => ({ leerAjustesRecordatorios: ajustes.leer }));

import { enviosDeCita, filasDeEstado, recordatoriosEnviadosParaBot } from "@/server/recordatorios/estado";

const en = (iso: string) => new Date(iso);
/** La cita es el 20 a las 15:00 UTC: el de 1 semana toca el 13, el de 1 día el 19, el de 1 hora el 20 a las 14:00. */
const HORARIO = en("2026-12-20T15:00:00.000Z");
const FIJADO = en("2026-12-01T12:00:00.000Z");
const VIGENTES = en("2026-12-01T00:00:00.000Z");
const AHORA = en("2026-12-10T12:00:00.000Z");
const MINUTOS = [10080, 1440, 60];
const CITA = { scheduledAt: HORARIO, horarioFijadoAt: FIJADO };
const UNA_SEMANA_ANTES = en("2026-12-13T15:00:00.000Z");

type Envio = Parameters<typeof filasDeEstado>[2][number];
const registro = (cambios: Partial<Envio> = {}): Envio => ({
  tipo: "recordatorio",
  minutosAntes: 1440,
  horario: HORARIO,
  estado: "enviado",
  motivo: null,
  updatedAt: en("2026-12-19T15:03:00.000Z"),
  actorNombre: null,
  ...cambios,
});

/** «antelación o tipo : estado / motivo», para leer una lista de un vistazo. */
const enBreve = (filas: ReturnType<typeof filasDeEstado>) =>
  filas.map((f) => `${f.antes || f.tipo}:${f.estado}${f.motivo ? `/${f.motivo}` : ""}`);

describe("070 R07 filasDeEstado: los recordatorios de la lista vigente", () => {
  it("sin registro y aún por salir ⇒ pendiente, del más lejano al más cercano a la cita", () => {
    const filas = filasDeEstado([60, 10080, 1440], CITA, [], VIGENTES, AHORA);

    expect(enBreve(filas)).toEqual(["1 semana:pendiente", "1 día:pendiente", "1 hora:pendiente"]);
    expect(filas[0]).toEqual({
      tipo: "recordatorio",
      minutosAntes: 10080,
      antes: "1 semana",
      horario: "2026-12-20T15:00:00.000Z",
      estado: "pendiente",
      motivo: null,
      enviadoAt: null,
      actorNombre: null,
    });
  });

  it("con registro del horario actual ⇒ su estado, su motivo y cuándo salió", () => {
    const filas = filasDeEstado(
      MINUTOS,
      CITA,
      [
        registro({ minutosAntes: 10080, updatedAt: en("2026-12-13T15:02:00.000Z") }),
        registro({ minutosAntes: 1440, estado: "omitido", motivo: "contacto_sin_recordatorios" }),
      ],
      VIGENTES,
      AHORA
    );

    expect(enBreve(filas)).toEqual([
      "1 semana:enviado",
      "1 día:omitido/contacto_sin_recordatorios",
      "1 hora:pendiente",
    ]);
    expect(filas.map((f) => f.enviadoAt)).toEqual(["2026-12-13T15:02:00.000Z", null, null]);
  });

  it.each([
    ["fallido", "meta_error"],
    ["incierto", "sin_confirmacion"],
    ["enviando", null],
  ] as const)("un registro %s se muestra tal cual y sin hora de envío", (estado, motivo) => {
    const [, fila] = filasDeEstado(MINUTOS, CITA, [registro({ estado, motivo })], VIGENTES, AHORA);

    expect(fila).toMatchObject({ estado, motivo, enviadoAt: null });
  });

  it.each([
    ["ya había pasado", en("2026-12-14T09:00:00.000Z")],
    ["coincide con ese momento (estricto)", UNA_SEMANA_ANTES],
  ])("si al fijar el horario su hora de envío %s ⇒ ya_pasado", (_caso, horarioFijadoAt) => {
    const filas = filasDeEstado(MINUTOS, { scheduledAt: HORARIO, horarioFijadoAt }, [], VIGENTES, horarioFijadoAt);

    expect(enBreve(filas)).toEqual(["1 semana:ya_pasado/al_agendar", "1 día:pendiente", "1 hora:pendiente"]);
  });

  it.each([
    ["ya había pasado", en("2026-12-15T00:00:00.000Z")],
    ["coincide con ese momento (estricto)", UNA_SEMANA_ANTES],
  ])("si al empezar a regir la lista su hora de envío %s ⇒ ya_pasado", (_caso, vigentesDesde) => {
    const filas = filasDeEstado(MINUTOS, CITA, [], vigentesDesde, vigentesDesde);

    expect(enBreve(filas)).toEqual(["1 semana:ya_pasado/antes_de_activar", "1 día:pendiente", "1 hora:pendiente"]);
  });

  it("si pasó por las dos cosas, manda que ya había pasado al agendar", () => {
    const tarde = en("2026-12-15T00:00:00.000Z");
    const [fila] = filasDeEstado(MINUTOS, { scheduledAt: HORARIO, horarioFijadoAt: tarde }, [], tarde, tarde);

    expect(fila).toMatchObject({ estado: "ya_pasado", motivo: "al_agendar" });
  });

  it("vencido y sin registro sigue pendiente mientras la cita no empiece: lo toma el siguiente barrido", () => {
    const filas = filasDeEstado(MINUTOS, CITA, [], VIGENTES, en("2026-12-20T14:30:00.000Z"));

    expect(enBreve(filas)).toEqual(["1 semana:pendiente", "1 día:pendiente", "1 hora:pendiente"]);
  });

  it("con la cita ya empezada, lo que no quedó registrado ya no sale", () => {
    const filas = filasDeEstado(MINUTOS, CITA, [registro()], VIGENTES, HORARIO);

    expect(enBreve(filas)).toEqual([
      "1 semana:ya_pasado/cita_empezada",
      "1 día:enviado",
      "1 hora:ya_pasado/cita_empezada",
    ]);
  });

  it("un registro de un horario anterior (cita movida) no aparece", () => {
    const filas = filasDeEstado(
      MINUTOS,
      CITA,
      [
        registro({ horario: en("2026-12-18T15:00:00.000Z") }),
        registro({ minutosAntes: 30, horario: en("2026-12-18T15:00:00.000Z") }),
      ],
      VIGENTES,
      AHORA
    );

    expect(enBreve(filas)).toEqual(["1 semana:pendiente", "1 día:pendiente", "1 hora:pendiente"]);
  });

  it("lo registrado de una antelación que salió de la lista se sigue viendo, en su lugar", () => {
    const filas = filasDeEstado([60], CITA, [registro()], VIGENTES, AHORA);

    expect(enBreve(filas)).toEqual(["1 día:enviado", "1 hora:pendiente"]);
  });

  it("sin lista vigente (nunca se encendieron) solo queda lo registrado", () => {
    expect(filasDeEstado(MINUTOS, CITA, [], null, AHORA)).toEqual([]);
    expect(enBreve(filasDeEstado(MINUTOS, CITA, [registro()], null, AHORA))).toEqual(["1 día:enviado"]);
  });
});

describe("070 R07 filasDeEstado: un `reintentar` (WhatsApp desconectado)", () => {
  const enEspera = registro({ minutosAntes: 60, estado: "reintentar", motivo: "not_connected" });
  const elDeUnaHora = (filas: ReturnType<typeof filasDeEstado>) => filas.find((f) => f.minutosAntes === 60);

  it("con su antelación en la lista y la cita sin empezar, se va a reintentar", () => {
    const filas = filasDeEstado(MINUTOS, CITA, [enEspera], VIGENTES, en("2026-12-20T14:30:00.000Z"));

    expect(elDeUnaHora(filas)).toMatchObject({ estado: "reintentar", motivo: "not_connected" });
  });

  it.each([
    ["la cita ya empezó", MINUTOS, VIGENTES, HORARIO],
    ["su antelación salió de la lista", [10080, 1440], VIGENTES, AHORA],
    ["los ajustes volvieron a regir después de su hora", MINUTOS, en("2026-12-20T14:10:00.000Z"), en("2026-12-20T14:30:00.000Z")],
    ["ya no hay lista vigente", MINUTOS, null, AHORA],
  ])("si %s, ya no se reintenta", (_caso, minutos, vigentesDesde, ahora) => {
    const filas = filasDeEstado(minutos, CITA, [enEspera], vigentesDesde, ahora);

    expect(elDeUnaHora(filas)).toMatchObject({ estado: "reintentar", motivo: "sin_reintento", enviadoAt: null });
  });
});

describe("070 R07 filasDeEstado: los avisos", () => {
  it("van al final, del más viejo al más nuevo, con quien los disparó, también los de un horario anterior", () => {
    const filas = filasDeEstado(
      MINUTOS,
      CITA,
      [
        registro({
          tipo: "cancelacion", minutosAntes: 0, estado: "fallido", motivo: "not_connected",
          updatedAt: en("2026-12-09T10:00:00.000Z"), actorNombre: "Rita Operadora",
        }),
        registro({
          tipo: "reprogramacion", minutosAntes: 0, horario: en("2026-12-18T15:00:00.000Z"),
          updatedAt: en("2026-12-05T10:00:00.000Z"), actorNombre: "Olga Operadora",
        }),
        registro(),
      ],
      VIGENTES,
      AHORA
    );

    expect(enBreve(filas)).toEqual([
      "1 semana:pendiente",
      "1 día:enviado",
      "1 hora:pendiente",
      "reprogramacion:enviado",
      "cancelacion:fallido/not_connected",
    ]);
    expect(filas[3]).toEqual({
      tipo: "reprogramacion",
      minutosAntes: 0,
      antes: "",
      horario: "2026-12-18T15:00:00.000Z",
      estado: "enviado",
      motivo: null,
      enviadoAt: "2026-12-05T10:00:00.000Z",
      actorNombre: "Olga Operadora",
    });
    expect(filas[4]?.actorNombre).toBe("Rita Operadora");
  });
});

const params = (tabla: string) =>
  base.consultas
    .filter((c) => c.tabla === tabla)
    .map((c) => new PgDialect().sqlToQuery(c.where as SQL).params);

const citaGuardada = (cambios: Record<string, unknown> = {}) => ({
  kind: "session",
  status: "agendada",
  isTest: false,
  scheduledAt: HORARIO,
  horarioFijadoAt: FIJADO,
  ...cambios,
});

beforeEach(() => {
  base.filas = {};
  base.consultas = [];
  ajustes.leer.mockReset();
  ajustes.leer.mockResolvedValue({ activos: true, minutos: MINUTOS, vigentesDesde: VIGENTES });
});

describe("070 R07 enviosDeCita", () => {
  it("lee la cita y sus registros de su organización, con los ajustes vigentes", async () => {
    base.filas = { booking: [citaGuardada()], envio_cita: [registro()] };

    const filas = await enviosDeCita("org_a", "bk_1", AHORA);

    expect(enBreve(filas)).toEqual(["1 semana:pendiente", "1 día:enviado", "1 hora:pendiente"]);
    expect(ajustes.leer).toHaveBeenCalledWith("org_a");
    expect(params("booking")).toEqual([["org_a", "bk_1"]]);
    expect(params("envio_cita")).toEqual([["org_a", "bk_1"]]);
  });

  it.each([
    ["los recordatorios están apagados", {}, { activos: false }],
    ["la cita está cancelada", { status: "cancelada" }, {}],
    ["la cita ya se realizó", { status: "realizada" }, {}],
    ["es una cita del Laboratorio", { isTest: true }, {}],
    ["es un bloqueo", { kind: "block" }, {}],
  ])("si %s no hay nada por delante: solo lo registrado", async (_caso, cita, cambios) => {
    base.filas = { booking: [citaGuardada(cita)], envio_cita: [] };
    ajustes.leer.mockResolvedValue({ activos: true, minutos: MINUTOS, vigentesDesde: VIGENTES, ...cambios });

    expect(await enviosDeCita("org_a", "bk_1", AHORA)).toEqual([]);

    base.filas.envio_cita = [registro()];
    expect(enBreve(await enviosDeCita("org_a", "bk_1", AHORA))).toEqual(["1 día:enviado"]);
  });

  it("una cita que no es de la organización no tiene filas", async () => {
    base.filas = { booking: [], envio_cita: [registro()] };

    expect(await enviosDeCita("org_a", "bk_ajena", AHORA)).toEqual([]);
  });
});

describe("070 R07 recordatoriosEnviadosParaBot", () => {
  it("pide solo los recordatorios enviados de esa cita y dice cuál y cuándo", async () => {
    base.filas = {
      envio_cita: [
        { minutosAntes: 10080, updatedAt: en("2026-12-13T15:02:00.000Z") },
        { minutosAntes: 1440, updatedAt: en("2026-12-19T15:03:00.000Z") },
      ],
    };

    expect(await recordatoriosEnviadosParaBot("org_a", "bk_1")).toEqual([
      { antes: "1 semana", enviadoAt: "2026-12-13T15:02:00.000Z" },
      { antes: "1 día", enviadoAt: "2026-12-19T15:03:00.000Z" },
    ]);
    expect(params("envio_cita")).toEqual([["org_a", "bk_1", "recordatorio", "enviado"]]);
  });
});
