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
  consultas: [] as { tabla: string; where?: unknown; uniones: unknown[] }[],
}));

vi.mock("@/lib/db", async () => {
  const { getTableName } = await import("drizzle-orm");
  const schema = await import("@/lib/db/schema");
  type Tabla = Parameters<typeof getTableName>[0];
  const consulta = () => {
    const op: { tabla: string; where?: unknown; uniones: unknown[] } = { tabla: "", uniones: [] };
    const c = {
      from: (t: Tabla) => {
        op.tabla = getTableName(t);
        return c;
      },
      leftJoin: (_t: unknown, on: unknown) => {
        op.uniones.push(on);
        return c;
      },
      innerJoin: (_t: unknown, on: unknown) => {
        op.uniones.push(on);
        return c;
      },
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

const ajustes = vi.hoisted(() => ({ leer: vi.fn(), plantilla: vi.fn() }));
vi.mock("@/server/recordatorios/ajustes", () => ({
  leerAjustesRecordatorios: ajustes.leer,
  plantillaLista: ajustes.plantilla,
}));

import { enviosDeCita, filasDeEstado, recordatoriosEnviadosParaBot } from "@/server/recordatorios/estado";
import { planificarRecordatorios } from "@/server/recordatorios/planificar";

const en = (iso: string) => new Date(iso);
/** La cita es el 20 a las 15:00 UTC: el de 1 semana toca el 13, el de 1 día el 19, el de 1 hora el 20 a las 14:00. */
const HORARIO = en("2026-12-20T15:00:00.000Z");
const FIJADO = en("2026-12-01T12:00:00.000Z");
const VIGENTES = en("2026-12-01T00:00:00.000Z");
const AHORA = en("2026-12-10T12:00:00.000Z");
const MINUTOS = [10080, 1440, 60];
/** Una cita a la que nada le impide recibirlos. */
const CITA: Parameters<typeof filasDeEstado>[1] = {
  scheduledAt: HORARIO,
  horarioFijadoAt: FIJADO,
  sinRecordatorios: false,
  contactoSinRecordatorios: false,
  canal: "whatsapp",
  conversationId: "cv_1",
};
/** Recordatorios encendidos y con plantilla que sirve: el barrido hace su trabajo. */
const LISTO = { activos: true, plantillaPendiente: null };
const APAGADOS = { activos: false, plantillaPendiente: null };
const SIN_APROBAR = "La plantilla «recordatorio_cita» aún no está aprobada por Meta";
const PLANTILLA_PENDIENTE = { activos: true, plantillaPendiente: SIN_APROBAR };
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
    const filas = filasDeEstado([60, 10080, 1440], CITA, [], VIGENTES, AHORA, LISTO);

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
      AHORA,
      LISTO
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
    const [, fila] = filasDeEstado(MINUTOS, CITA, [registro({ estado, motivo })], VIGENTES, AHORA, LISTO);

    expect(fila).toMatchObject({ estado, motivo, enviadoAt: null });
  });

  it.each([
    ["ya había pasado", en("2026-12-14T09:00:00.000Z")],
    ["coincide con ese momento (estricto)", UNA_SEMANA_ANTES],
  ])("si al fijar el horario su hora de envío %s ⇒ ya_pasado", (_caso, horarioFijadoAt) => {
    const filas = filasDeEstado(MINUTOS, { ...CITA, horarioFijadoAt }, [], VIGENTES, horarioFijadoAt, LISTO);

    expect(enBreve(filas)).toEqual(["1 semana:ya_pasado/al_agendar", "1 día:pendiente", "1 hora:pendiente"]);
  });

  it.each([
    ["ya había pasado", en("2026-12-15T00:00:00.000Z")],
    ["coincide con ese momento (estricto)", UNA_SEMANA_ANTES],
  ])("si al empezar a regir la lista su hora de envío %s ⇒ ya_pasado", (_caso, vigentesDesde) => {
    const filas = filasDeEstado(MINUTOS, CITA, [], vigentesDesde, vigentesDesde, LISTO);

    expect(enBreve(filas)).toEqual(["1 semana:ya_pasado/antes_de_activar", "1 día:pendiente", "1 hora:pendiente"]);
  });

  it("si pasó por las dos cosas, manda que ya había pasado al agendar", () => {
    const tarde = en("2026-12-15T00:00:00.000Z");
    const [fila] = filasDeEstado(MINUTOS, { ...CITA, horarioFijadoAt: tarde }, [], tarde, tarde, LISTO);

    expect(fila).toMatchObject({ estado: "ya_pasado", motivo: "al_agendar" });
  });

  it("vencido y sin registro sigue pendiente mientras la cita no empiece: lo toma el siguiente barrido", () => {
    const filas = filasDeEstado(MINUTOS, CITA, [], VIGENTES, en("2026-12-20T14:30:00.000Z"), LISTO);

    expect(enBreve(filas)).toEqual(["1 semana:pendiente", "1 día:pendiente", "1 hora:pendiente"]);
  });

  it("con la cita ya empezada, lo que no quedó registrado ya no sale", () => {
    const filas = filasDeEstado(MINUTOS, CITA, [registro()], VIGENTES, HORARIO, LISTO);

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
      AHORA,
      LISTO
    );

    expect(enBreve(filas)).toEqual(["1 semana:pendiente", "1 día:pendiente", "1 hora:pendiente"]);
  });

  it("lo registrado de una antelación que salió de la lista se sigue viendo, en su lugar", () => {
    const filas = filasDeEstado([60], CITA, [registro()], VIGENTES, AHORA, LISTO);

    expect(enBreve(filas)).toEqual(["1 día:enviado", "1 hora:pendiente"]);
  });

  it("sin lista (la cita no espera ninguno) solo queda lo registrado", () => {
    expect(filasDeEstado([], CITA, [], VIGENTES, AHORA, LISTO)).toEqual([]);
    expect(enBreve(filasDeEstado([], CITA, [registro()], null, AHORA, APAGADOS))).toEqual(["1 día:enviado"]);
  });
});

describe("070 R07 filasDeEstado: un `reintentar` (WhatsApp desconectado)", () => {
  const enEspera = registro({ minutosAntes: 60, estado: "reintentar", motivo: "not_connected" });
  const elDeUnaHora = (filas: ReturnType<typeof filasDeEstado>) => filas.find((f) => f.minutosAntes === 60);

  it("con su antelación en la lista y la cita sin empezar, se va a reintentar", () => {
    const filas = filasDeEstado(MINUTOS, CITA, [enEspera], VIGENTES, en("2026-12-20T14:30:00.000Z"), LISTO);

    expect(elDeUnaHora(filas)).toMatchObject({ estado: "reintentar", motivo: "not_connected" });
  });

  it.each([
    ["la cita ya empezó", MINUTOS, VIGENTES, HORARIO, LISTO],
    ["su antelación salió de la lista", [10080, 1440], VIGENTES, AHORA, LISTO],
    ["los ajustes volvieron a regir después de su hora", MINUTOS, en("2026-12-20T14:10:00.000Z"), en("2026-12-20T14:30:00.000Z"), LISTO],
    ["ya no hay lista vigente", MINUTOS, null, AHORA, LISTO],
    // Al volver a encenderlos la lista rige desde ese momento: este envío queda atrás.
    ["los recordatorios se apagaron", MINUTOS, VIGENTES, en("2026-12-20T14:30:00.000Z"), APAGADOS],
  ])("si %s, ya no se reintenta", (_caso, minutos, vigentesDesde, ahora, barrido) => {
    const filas = filasDeEstado(minutos, CITA, [enEspera], vigentesDesde, ahora, barrido);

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
      AHORA,
      LISTO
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

describe("070 R07 filasDeEstado: lo que el barrido haría con lo que está por salir", () => {
  const IMPEDIMENTOS = [
    ["la cita se agendó sin recordatorios", { sinRecordatorios: true }, "cita_sin_recordatorios"],
    ["el contacto no los quiere", { contactoSinRecordatorios: true }, "contacto_sin_recordatorios"],
    ["la cita no tiene conversación", { conversationId: null }, "sin_conversacion"],
    ["el contacto no está en WhatsApp", { canal: "instagram" }, "sin_whatsapp"],
    ["la baja es de la cita y del contacto, manda la de la cita", { sinRecordatorios: true, contactoSinRecordatorios: true }, "cita_sin_recordatorios"],
  ] as const;

  it.each(IMPEDIMENTOS)("si %s ⇒ no_se_enviara, con el motivo que anotará el barrido", (_caso, cambios, motivo) => {
    const cita = { ...CITA, ...cambios };

    const filas = filasDeEstado(MINUTOS, cita, [], VIGENTES, AHORA, LISTO);

    expect(enBreve(filas)).toEqual(["1 semana", "1 día", "1 hora"].map((antes) => `${antes}:no_se_enviara/${motivo}`));
    for (const { minutosAntes } of filas) {
      const decisiones = planificarRecordatorios({
        ahora: new Date(HORARIO.getTime() - minutosAntes * 60_000),
        minutos: MINUTOS,
        vigentesDesde: VIGENTES,
        citas: [{ id: "bk_1", ...cita }],
        envios: [],
      });
      expect(decisiones.find((d) => d.minutosAntes === minutosAntes)).toMatchObject({ accion: "omitir", motivo });
    }
  });

  it("no reescribe lo registrado ni lo que ya había pasado", () => {
    const cita = { ...CITA, contactoSinRecordatorios: true, horarioFijadoAt: en("2026-12-14T09:00:00.000Z") };

    const filas = filasDeEstado(MINUTOS, cita, [registro()], VIGENTES, en("2026-12-19T16:00:00.000Z"), LISTO);

    expect(enBreve(filas)).toEqual([
      "1 semana:ya_pasado/al_agendar",
      "1 día:enviado",
      "1 hora:no_se_enviara/contacto_sin_recordatorios",
    ]);
  });

  it("sin plantilla que sirva ⇒ en_pausa con su motivo, también lo vencido: saldrá al arreglarla", () => {
    const cita = { ...CITA, horarioFijadoAt: en("2026-12-14T09:00:00.000Z") };

    const filas = filasDeEstado(MINUTOS, cita, [], VIGENTES, en("2026-12-19T16:00:00.000Z"), PLANTILLA_PENDIENTE);

    expect(enBreve(filas)).toEqual([
      "1 semana:ya_pasado/al_agendar",
      `1 día:en_pausa/${SIN_APROBAR}`,
      `1 hora:en_pausa/${SIN_APROBAR}`,
    ]);
  });

  it("la baja pesa más que la plantilla sin aprobar: arreglarla no lo mandaría", () => {
    const filas = filasDeEstado(
      MINUTOS, { ...CITA, contactoSinRecordatorios: true }, [], VIGENTES, AHORA, PLANTILLA_PENDIENTE
    );

    expect(enBreve(filas)).toEqual(
      ["1 semana", "1 día", "1 hora"].map((antes) => `${antes}:no_se_enviara/contacto_sin_recordatorios`)
    );
  });

  it.each([
    ["el contacto ya no los quiere", { contactoSinRecordatorios: true }, LISTO, "no_se_enviara/contacto_sin_recordatorios"],
    ["la plantilla dejó de servir", {}, PLANTILLA_PENDIENTE, `en_pausa/${SIN_APROBAR}`],
  ])("un reintento vivo tampoco se anuncia si %s", (_caso, cambios, barrido, esperado) => {
    const enEspera = registro({ minutosAntes: 60, estado: "reintentar", motivo: "not_connected" });

    const filas = filasDeEstado(MINUTOS, { ...CITA, ...cambios }, [enEspera], VIGENTES, en("2026-12-20T14:30:00.000Z"), barrido);

    expect(enBreve(filas)[2]).toBe(`1 hora:${esperado}`);
  });
});

describe("070 R07 filasDeEstado: con los recordatorios apagados no se deduce nada", () => {
  it.each([
    ["se apagaron, con parte de la lista ya vencida", {}, VIGENTES, en("2026-12-14T09:00:00.000Z")],
    ["nunca se encendieron", {}, null, AHORA],
    ["la cita ya pasó", {}, VIGENTES, en("2026-12-21T09:00:00.000Z")],
    ["hay una baja que anticipar", { contactoSinRecordatorios: true }, VIGENTES, AHORA],
    ["no habría alcanzado a salir", { horarioFijadoAt: en("2026-12-14T09:00:00.000Z") }, VIGENTES, en("2026-12-14T10:00:00.000Z")],
  ])("ninguna línea por antelación: %s", (_caso, cambios, vigentesDesde, ahora) => {
    expect(filasDeEstado(MINUTOS, { ...CITA, ...cambios }, [], vigentesDesde, ahora, APAGADOS)).toEqual([]);
  });

  it("queda el historial: lo registrado del horario actual y los avisos", () => {
    const filas = filasDeEstado(
      MINUTOS,
      CITA,
      [
        registro({ minutosAntes: 1440, estado: "omitido", motivo: "superado" }),
        registro({ minutosAntes: 10080, updatedAt: en("2026-12-13T15:02:00.000Z") }),
        registro({ minutosAntes: 30, horario: en("2026-12-18T15:00:00.000Z") }),
        registro({ tipo: "cancelacion", minutosAntes: 0, actorNombre: "Rita Operadora" }),
      ],
      VIGENTES,
      AHORA,
      APAGADOS
    );

    expect(enBreve(filas)).toEqual(["1 semana:enviado", "1 día:omitido/superado", "cancelacion:enviado"]);
  });
});

const aConsulta = (condicion: unknown) => new PgDialect().sqlToQuery(condicion as SQL);
const texto = (condicion: unknown) => aConsulta(condicion).sql;
const params = (tabla: string) =>
  base.consultas.filter((c) => c.tabla === tabla).map((c) => aConsulta(c.where).params);
/** Los parámetros de cada unión de las consultas que parten de esa tabla. */
const uniones = (tabla: string) =>
  base.consultas.filter((c) => c.tabla === tabla).flatMap((c) => c.uniones.map((on) => aConsulta(on).params));

const citaGuardada = (cambios: Record<string, unknown> = {}) => ({
  kind: "session",
  status: "agendada",
  isTest: false,
  scheduledAt: HORARIO,
  horarioFijadoAt: FIJADO,
  sinRecordatorios: false,
  contactoSinRecordatorios: false,
  canal: "whatsapp",
  conversationId: "cv_1",
  ...cambios,
});

const AJUSTES = {
  activos: true,
  minutos: MINUTOS,
  vigentesDesde: VIGENTES,
  plantillaRecordatorioId: "tpl_1",
  variablesRecordatorio: ["nombre"],
};

beforeEach(() => {
  base.filas = {};
  base.consultas = [];
  ajustes.leer.mockReset();
  ajustes.leer.mockResolvedValue(AJUSTES);
  ajustes.plantilla.mockReset();
  ajustes.plantilla.mockResolvedValue({ ok: true, template: {} });
});

describe("070 R07 enviosDeCita", () => {
  it("lee la cita y sus registros de su organización, con los ajustes vigentes", async () => {
    base.filas = { booking: [citaGuardada()], envio_cita: [registro()] };

    const { envios, recordatoriosActivos } = await enviosDeCita("org_a", "bk_1", AHORA);

    expect(enBreve(envios)).toEqual(["1 semana:pendiente", "1 día:enviado", "1 hora:pendiente"]);
    expect(recordatoriosActivos).toBe(true);
    expect(ajustes.leer).toHaveBeenCalledWith("org_a");
    expect(ajustes.plantilla).toHaveBeenCalledWith("org_a", "tpl_1", ["nombre"], "recordatorio");
    expect(params("booking")).toEqual([["org_a", "bk_1"]]);
    expect(uniones("booking")).toEqual([["org_a"]]);
    expect(params("envio_cita")).toEqual([["org_a", "bk_1"]]);
  });

  it.each([
    ["la cita se agendó sin recordatorios", { sinRecordatorios: true }, "cita_sin_recordatorios"],
    ["el contacto no los quiere", { contactoSinRecordatorios: true }, "contacto_sin_recordatorios"],
    ["la cita no tiene conversación", { conversationId: null }, "sin_conversacion"],
    ["el contacto no está en WhatsApp", { canal: "messenger" }, "sin_whatsapp"],
  ])("si %s lo anticipa sin esperar al barrido", async (_caso, cambios, motivo) => {
    base.filas = { booking: [citaGuardada(cambios)], envio_cita: [] };

    const { envios } = await enviosDeCita("org_a", "bk_1", AHORA);

    expect(enBreve(envios)).toEqual(["1 semana", "1 día", "1 hora"].map((antes) => `${antes}:no_se_enviara/${motivo}`));
  });

  it("si la plantilla no está lista, lo que viene queda en pausa con el motivo de plantillaLista", async () => {
    base.filas = { booking: [citaGuardada()], envio_cita: [] };
    ajustes.plantilla.mockResolvedValue({ ok: false, motivo: SIN_APROBAR });

    const { envios } = await enviosDeCita("org_a", "bk_1", AHORA);

    expect(enBreve(envios)).toEqual(["1 semana", "1 día", "1 hora"].map((antes) => `${antes}:en_pausa/${SIN_APROBAR}`));
  });

  it("con los recordatorios apagados lo dice y solo trae lo registrado, sin mirar la plantilla", async () => {
    base.filas = { booking: [citaGuardada()], envio_cita: [] };
    ajustes.leer.mockResolvedValue({ ...AJUSTES, activos: false });

    expect(await enviosDeCita("org_a", "bk_1", AHORA)).toEqual({ recordatoriosActivos: false, envios: [] });

    base.filas.envio_cita = [registro()];
    expect(enBreve((await enviosDeCita("org_a", "bk_1", AHORA)).envios)).toEqual(["1 día:enviado"]);
    expect(ajustes.plantilla).not.toHaveBeenCalled();
  });

  it.each([
    ["la cita está cancelada", { status: "cancelada" }],
    ["la cita ya se realizó", { status: "realizada" }],
    ["es una cita del Laboratorio", { isTest: true }],
    ["es un bloqueo", { kind: "block" }],
  ])("si %s no hay nada por delante: solo lo registrado", async (_caso, cita) => {
    base.filas = { booking: [citaGuardada(cita)], envio_cita: [] };

    expect((await enviosDeCita("org_a", "bk_1", AHORA)).envios).toEqual([]);

    base.filas.envio_cita = [registro()];
    expect(enBreve((await enviosDeCita("org_a", "bk_1", AHORA)).envios)).toEqual(["1 día:enviado"]);
    expect(ajustes.plantilla).not.toHaveBeenCalled();
  });

  it("lo que Meta rechazó después de aceptarlo se ve fallido y sin hora de envío", async () => {
    base.filas = {
      booking: [citaGuardada()],
      envio_cita: [
        { ...registro(), estadoDelMensaje: "failed" },
        { ...registro({ tipo: "cancelacion", minutosAntes: 0, actorNombre: "Rita Operadora" }), estadoDelMensaje: "failed" },
      ],
    };

    const { envios } = await enviosDeCita("org_a", "bk_1", AHORA);

    expect(enBreve(envios)).toEqual([
      "1 semana:pendiente", "1 día:fallido/meta_error", "1 hora:pendiente", "cancelacion:fallido/meta_error",
    ]);
    expect(envios.map((f) => f.enviadoAt)).toEqual([null, null, null, null]);
    expect(envios[3]?.actorNombre).toBe("Rita Operadora");
    // El mensaje se mira dentro de la organización.
    expect(uniones("envio_cita")).toContainEqual(["org_a"]);
  });

  it.each([null, "pending", "sent", "delivered", "read"])(
    "con el mensaje del hilo en %s (o sin mensaje) sigue enviado",
    async (estadoDelMensaje) => {
      base.filas = { booking: [citaGuardada()], envio_cita: [{ ...registro(), estadoDelMensaje }] };

      const { envios } = await enviosDeCita("org_a", "bk_1", AHORA);

      expect(envios[1]).toMatchObject({ estado: "enviado", motivo: null, enviadoAt: "2026-12-19T15:03:00.000Z" });
    }
  );

  it("075 el aviso de cambio de profesional se lista como los demás avisos, en el orden en que pasó", async () => {
    base.filas = {
      booking: [citaGuardada()],
      envio_cita: [
        { ...registro({ tipo: "cambio_profesional", minutosAntes: 0, actorNombre: "Rita Operadora" }), estadoDelMensaje: null },
        { ...registro({ tipo: "cancelacion", minutosAntes: 0, updatedAt: en("2026-12-19T15:09:00.000Z") }), estadoDelMensaje: null },
      ],
    };

    const { envios } = await enviosDeCita("org_a", "bk_1", AHORA);

    expect(enBreve(envios)).toEqual([
      "1 semana:pendiente", "1 día:pendiente", "1 hora:pendiente", "cambio_profesional:enviado", "cancelacion:enviado",
    ]);
    expect(envios[3]).toMatchObject({ tipo: "cambio_profesional", antes: "", estado: "enviado", actorNombre: "Rita Operadora" });
  });

  it("una cita que no es de la organización no tiene filas", async () => {
    base.filas = { booking: [], envio_cita: [registro()] };

    expect((await enviosDeCita("org_a", "bk_ajena", AHORA)).envios).toEqual([]);
  });
});

describe("070 R07 recordatoriosEnviadosParaBot", () => {
  it("pide solo los recordatorios enviados para el horario actual de esa cita y dice cuál y cuándo", async () => {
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
    // Los de un horario anterior (cita movida) no cuentan: el paciente ya no responde a esos.
    const [consulta] = base.consultas;
    expect(texto(consulta?.where)).toContain('"envio_cita"."horario" = "booking"."scheduled_at"');
    expect(consulta?.uniones.map(texto)).toEqual([
      '("booking"."organization_id" = $1 and "booking"."id" = "envio_cita"."booking_id")',
      '("message"."organization_id" = $1 and "message"."id" = "envio_cita"."message_id")',
    ]);
    expect(uniones("envio_cita")).toEqual([["org_a"], ["org_a"]]);
  });

  it("no cuenta como enviado el que Meta rechazó después", async () => {
    const fila = (minutosAntes: number, estadoDelMensaje: string | null, motivo: string | null = null) => ({
      minutosAntes, estadoDelMensaje, motivo, updatedAt: en("2026-12-19T15:03:00.000Z"),
    });
    base.filas = {
      envio_cita: [
        fila(10080, "failed"),
        fila(1440, "delivered"),
        fila(60, null),
        // El `failed` llegó antes de que el envío anotara `enviado`: quedó el motivo.
        fila(120, null, "meta_error"),
        // El lease la cerró mientras el envío terminaba: sí salió.
        fila(30, null, "sin_confirmacion"),
      ],
    };

    expect((await recordatoriosEnviadosParaBot("org_a", "bk_1")).map((f) => f.antes)).toEqual([
      "1 día", "1 hora", "30 minutos",
    ]);
  });
});
