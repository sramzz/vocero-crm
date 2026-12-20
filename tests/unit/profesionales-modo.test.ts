import { beforeEach, describe, expect, it, vi } from "vitest";
import { schema } from "@/lib/db";
import { falsa } from "./helpers/db-falsa-075";

/**
 * 075 T26 — El modo «Agendar por doctor»: cuándo corre el motor nuevo, qué
 * falta para poder encenderlo y qué hace `upsertSettings` con el interruptor.
 * La base es de mentira (regla 4); las dos banderas se simulan (regla 5).
 * Al final, `GET` y `PUT /api/calendar/settings` (contrato § 3.6).
 */

const h = vi.hoisted(() => ({
  flag: true,
  /** Lo que devuelve `select count(*) … from pg_constraint`. */
  restricciones: [{ n: 2 }] as unknown[],
  consultasRestricciones: 0,
  sesion: true,
  rol: "owner",
}));

vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.flag,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/lib/auth/session", async () => {
  class UnauthorizedError extends Error {}
  const { politicaDelRol } = await import("@/lib/auth/capacidades");
  return {
    UnauthorizedError,
    requireSession: async () => {
      if (!h.sesion) throw new UnauthorizedError("No autenticado");
      return {
        userId: "u_1", memberId: "mem_1", organizationId: "org_1",
        role: h.rol, politica: politicaDelRol(h.rol),
      };
    },
  };
});
vi.mock("@/lib/db", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/lib/db")>();
  const { dbFalsa } = await import("./helpers/db-falsa-075");
  return {
    ...original,
    getDb: () => {
      const db = dbFalsa();
      const insertar = db.insert as (tabla: unknown) => { values: (v: unknown) => Record<string, unknown> };
      return {
        ...db,
        // `upsertSettings` termina en `onConflictDoUpdate`, que la base falsa no trae.
        insert: (tabla: unknown) => ({
          values: (v: unknown) => {
            const c = insertar(tabla).values(v);
            c.onConflictDoUpdate = () => c;
            return c;
          },
        }),
        execute: async () => {
          h.consultasRestricciones += 1;
          return h.restricciones;
        },
      };
    },
  };
});

import { modoProfesional, requisitosDelModo, restriccionesListas } from "@/server/agenda/profesionales/modo";
import { CalendarSettingsError, DEFAULT_CALENDAR_SETTINGS, upsertSettings } from "@/server/agenda/settings";
import { GET, PUT } from "@/app/api/calendar/settings/route";

const FRASES = {
  restricciones: "La base de datos no tiene las restricciones de la agenda por profesional. Revisa el arranque de la app.",
  profesional: "Falta un profesional activo con horario.",
  sala: "Falta una sala activa.",
  servicio: "Falta marcar el servicio que se agenda por defecto.",
} as const;

/** Lo mínimo para que todo esté listo: un doctor con horario, una sala y el servicio por defecto. */
function todoListo() {
  falsa.con(schema.profesional, [{ id: "pr_1" }]);
  falsa.con(schema.franjaProfesional, [{ id: "fr_1" }]);
  falsa.con(schema.sala, [{ id: "sa_1" }]);
  falsa.con(schema.servicio, [{ id: "sv_1" }]);
}

function filaDeAjustes(extra: Record<string, unknown> = {}) {
  return {
    weeklyHours: { mon: [{ start: "08:00", end: "18:00" }] },
    slotMinutes: 30, bufferMinutes: 10, minNoticeHours: 0, maxDaysAhead: 14,
    timezone: "America/Bogota", connector: "enlace-fijo", meetingLink: null, googleMeetPorDefecto: true,
    agendarPorProfesional: false, reglaProfesional: "orden", avisosAutomaticos: false,
    ...extra,
  };
}
const guardado = () => (falsa.de(schema.calendarSettings, "insert")[0]?.valores ?? null) as Record<string, unknown> | null;

beforeEach(() => {
  falsa.reset();
  h.flag = true;
  h.restricciones = [{ n: 2 }];
  h.consultasRestricciones = 0;
  h.sesion = true;
  h.rol = "owner";
});

describe("modoProfesional", () => {
  it("075 AO6 con la bandera apagada el modo nunca está encendido", async () => {
    h.flag = false;
    // Aunque el ajuste diga «sí» (se pasó el ajuste, o se leyó de la base).
    expect(await modoProfesional("org_1", { ...DEFAULT_CALENDAR_SETTINGS, agendarPorProfesional: true })).toBe(false);
    falsa.con(schema.calendarSettings, [filaDeAjustes({ agendarPorProfesional: true })]);
    expect(await modoProfesional("org_1")).toBe(false);
  });

  it("con la bandera encendida, manda el ajuste que se le pasa", async () => {
    expect(await modoProfesional("org_1", { ...DEFAULT_CALENDAR_SETTINGS, agendarPorProfesional: true })).toBe(true);
    expect(await modoProfesional("org_1", { ...DEFAULT_CALENDAR_SETTINGS, agendarPorProfesional: false })).toBe(false);
  });

  it("sin ajuste a mano lo lee de la base de la organización", async () => {
    falsa.con(schema.calendarSettings, [filaDeAjustes({ agendarPorProfesional: true })]);
    expect(await modoProfesional("org_1")).toBe(true);
    falsa.con(schema.calendarSettings, [filaDeAjustes({ agendarPorProfesional: false })]);
    expect(await modoProfesional("org_1")).toBe(false);
  });

  it("una organización sin ajustes guardados está en el modo de hoy", async () => {
    expect(await modoProfesional("org_1")).toBe(false);
  });
});

describe("restriccionesListas", () => {
  it("las dos restricciones de la migración 0047 → true", async () => {
    h.restricciones = [{ n: 2 }];
    expect(await restriccionesListas()).toBe(true);
  });

  it("si el controlador devuelve el conteo como texto, también se entiende", async () => {
    h.restricciones = [{ n: "2" }];
    expect(await restriccionesListas()).toBe(true);
  });

  it("falta una (1) o ninguna (0) → false", async () => {
    h.restricciones = [{ n: 1 }];
    expect(await restriccionesListas()).toBe(false);
    h.restricciones = [{ n: 0 }];
    expect(await restriccionesListas()).toBe(false);
  });

  it("una respuesta vacía no se toma por buena", async () => {
    h.restricciones = [];
    expect(await restriccionesListas()).toBe(false);
  });
});

describe("requisitosDelModo", () => {
  it("075 R4 requisitosDelModo lista lo que falta en orden", async () => {
    h.restricciones = [{ n: 0 }];
    expect(await requisitosDelModo("org_1")).toEqual([
      FRASES.restricciones, FRASES.profesional, FRASES.sala, FRASES.servicio,
    ]);
  });

  it("con todo listo la lista está vacía (se puede encender)", async () => {
    todoListo();
    expect(await requisitosDelModo("org_1")).toEqual([]);
  });

  it("cada requisito se avisa por su cuenta y conserva su lugar en el orden", async () => {
    todoListo();
    h.restricciones = [{ n: 1 }];
    expect(await requisitosDelModo("org_1")).toEqual([FRASES.restricciones]);

    todoListo();
    h.restricciones = [{ n: 2 }];
    falsa.con(schema.franjaProfesional, []);
    expect(await requisitosDelModo("org_1")).toEqual([FRASES.profesional]);

    todoListo();
    falsa.con(schema.sala, []);
    expect(await requisitosDelModo("org_1")).toEqual([FRASES.sala]);

    todoListo();
    falsa.con(schema.servicio, []);
    expect(await requisitosDelModo("org_1")).toEqual([FRASES.servicio]);

    todoListo();
    falsa.con(schema.sala, []);
    falsa.con(schema.servicio, []);
    expect(await requisitosDelModo("org_1")).toEqual([FRASES.sala, FRASES.servicio]);
  });

  it("un doctor activo sin ninguna franja no cuenta como «con horario»", async () => {
    todoListo();
    falsa.con(schema.franjaProfesional, []);
    expect(await requisitosDelModo("org_1")).toContain(FRASES.profesional);
  });

  it("sin ningún doctor activo falta el profesional (y ni siquiera se buscan franjas)", async () => {
    todoListo();
    falsa.con(schema.profesional, []);
    expect(await requisitosDelModo("org_1")).toEqual([FRASES.profesional]);
  });
});

describe("upsertSettings con el interruptor «Agendar por doctor»", () => {
  it("encender con requisitos sin cumplir → error con las frases juntas, y no se guarda nada", async () => {
    falsa.con(schema.calendarSettings, [filaDeAjustes()]);
    h.restricciones = [{ n: 0 }];
    const error = await upsertSettings("org_1", { agendarPorProfesional: true }).catch((e) => e);
    expect(error).toBeInstanceOf(CalendarSettingsError);
    expect((error as Error).message).toBe(
      [FRASES.restricciones, FRASES.profesional, FRASES.sala, FRASES.servicio].join(" ")
    );
    expect(falsa.de(schema.calendarSettings, "insert")).toHaveLength(0);
  });

  it("encender con todo listo → se guarda encendido", async () => {
    falsa.con(schema.calendarSettings, [filaDeAjustes()]);
    todoListo();
    const ajustes = await upsertSettings("org_1", { agendarPorProfesional: true });
    expect(ajustes.agendarPorProfesional).toBe(true);
    expect(guardado()).toMatchObject({ agendarPorProfesional: true });
  });

  it("apagar siempre se puede, aunque no se cumpla ningún requisito", async () => {
    falsa.con(schema.calendarSettings, [filaDeAjustes({ agendarPorProfesional: true })]);
    h.restricciones = [{ n: 0 }];
    const ajustes = await upsertSettings("org_1", { agendarPorProfesional: false });
    expect(ajustes.agendarPorProfesional).toBe(false);
    expect(guardado()).toMatchObject({ agendarPorProfesional: false });
    expect(h.consultasRestricciones).toBe(0);
  });

  it("guardar otros ajustes con el modo ya encendido no vuelve a exigir los requisitos", async () => {
    falsa.con(schema.calendarSettings, [filaDeAjustes({ agendarPorProfesional: true })]);
    h.restricciones = [{ n: 0 }];
    const ajustes = await upsertSettings("org_1", { slotMinutes: 15, agendarPorProfesional: true });
    expect(ajustes.agendarPorProfesional).toBe(true);
    expect(ajustes.slotMinutes).toBe(15);
    expect(h.consultasRestricciones).toBe(0);
  });

  it("guardar otros ajustes con el modo apagado no consulta los requisitos", async () => {
    falsa.con(schema.calendarSettings, [filaDeAjustes()]);
    await upsertSettings("org_1", { reglaProfesional: "menos_citas" });
    expect(h.consultasRestricciones).toBe(0);
    expect(guardado()).toMatchObject({ agendarPorProfesional: false, reglaProfesional: "menos_citas" });
  });

  it("con la bandera apagada, pedir encender no enciende ni da error: se guarda apagado", async () => {
    h.flag = false;
    falsa.con(schema.calendarSettings, [filaDeAjustes()]);
    h.restricciones = [{ n: 0 }];
    const ajustes = await upsertSettings("org_1", { agendarPorProfesional: true });
    expect(ajustes.agendarPorProfesional).toBe(false);
    expect(guardado()).toMatchObject({ agendarPorProfesional: false });
    expect(h.consultasRestricciones).toBe(0);
  });

  it("con la bandera apagada, guardar otros ajustes no borra un interruptor que ya estaba encendido", async () => {
    h.flag = false;
    falsa.con(schema.calendarSettings, [filaDeAjustes({ agendarPorProfesional: true })]);
    await upsertSettings("org_1", { maxDaysAhead: 20 });
    expect(guardado()).toMatchObject({ agendarPorProfesional: true, maxDaysAhead: 20 });
  });
});

/** Lo que estas pruebas leen de la respuesta de la ruta. */
type Respuesta = {
  settings: { agendarPorProfesional: boolean; reglaProfesional: string; avisosAutomaticos: boolean; slotMinutes: number };
  profesionales?: { disponible: boolean; requisitos: string[] };
  error: { code: string; message: string };
};

describe("GET /api/calendar/settings", () => {
  const pedirGet = async () => {
    const res = await GET();
    return { status: res.status, json: (await res.json().catch(() => null)) as Respuesta | null };
  };

  it("con la bandera encendida trae profesionales.requisitos con lo que falta, en orden", async () => {
    falsa.con(schema.calendarSettings, [filaDeAjustes()]);
    h.restricciones = [{ n: 0 }];
    const { status, json } = await pedirGet();
    expect(status).toBe(200);
    expect(json!.profesionales).toEqual({
      disponible: true,
      requisitos: [FRASES.restricciones, FRASES.profesional, FRASES.sala, FRASES.servicio],
    });
    expect(json!.settings).toMatchObject({ agendarPorProfesional: false, reglaProfesional: "orden", avisosAutomaticos: false });
  });

  it("con todo listo, requisitos vacío (se puede encender)", async () => {
    falsa.con(schema.calendarSettings, [filaDeAjustes()]);
    todoListo();
    const { json } = await pedirGet();
    expect(json!.profesionales).toEqual({ disponible: true, requisitos: [] });
  });

  it("con la bandera apagada el GET no trae la llave «profesionales» ni consulta los requisitos", async () => {
    h.flag = false;
    falsa.con(schema.calendarSettings, [filaDeAjustes()]);
    const { status, json } = await pedirGet();
    expect(status).toBe(200);
    expect(Object.keys(json!)).toEqual(["settings"]);
    expect("profesionales" in json!).toBe(false);
    expect(h.consultasRestricciones).toBe(0);
  });

  it("sin sesión, 401", async () => {
    h.sesion = false;
    const res = await GET();
    expect(res.status).toBe(401);
  });
});

describe("PUT /api/calendar/settings", () => {
  const pedirPut = async (cuerpo: unknown) => {
    const res = await PUT(new Request("http://localhost/api/calendar/settings", { method: "PUT", body: JSON.stringify(cuerpo) }));
    return { status: res.status, json: (await res.json().catch(() => null)) as Respuesta | null };
  };

  it("PUT { agendarPorProfesional: true } con requisitos sin cumplir → 422 invalid_body con el mensaje que los lista", async () => {
    falsa.con(schema.calendarSettings, [filaDeAjustes()]);
    h.restricciones = [{ n: 0 }];
    const { status, json } = await pedirPut({ agendarPorProfesional: true });
    expect(status).toBe(422);
    expect(json!.error.code).toBe("invalid_body");
    expect(json!.error.message).toBe([FRASES.restricciones, FRASES.profesional, FRASES.sala, FRASES.servicio].join(" "));
    expect(falsa.de(schema.calendarSettings, "insert")).toHaveLength(0);
  });

  it("PUT { agendarPorProfesional: true } con todo listo → 200 y el modo queda encendido", async () => {
    falsa.con(schema.calendarSettings, [filaDeAjustes()]);
    todoListo();
    const { status, json } = await pedirPut({ agendarPorProfesional: true });
    expect(status).toBe(200);
    expect(json!.settings.agendarPorProfesional).toBe(true);
  });

  it("acepta la regla y los avisos automáticos", async () => {
    falsa.con(schema.calendarSettings, [filaDeAjustes()]);
    const { status, json } = await pedirPut({ reglaProfesional: "menos_citas", avisosAutomaticos: true });
    expect(status).toBe(200);
    expect(json!.settings).toMatchObject({ reglaProfesional: "menos_citas", avisosAutomaticos: true, agendarPorProfesional: false });
  });

  it("una regla que no existe → 422 invalid_body", async () => {
    falsa.con(schema.calendarSettings, [filaDeAjustes()]);
    const { status, json } = await pedirPut({ reglaProfesional: "al_azar" });
    expect(status).toBe(422);
    expect(json!.error.code).toBe("invalid_body");
  });

  it("un valor que no es booleano en el interruptor → 422 invalid_body", async () => {
    falsa.con(schema.calendarSettings, [filaDeAjustes()]);
    const { status } = await pedirPut({ agendarPorProfesional: "sí" });
    expect(status).toBe(422);
  });

  it("slotMinutes: 5 se guarda como 5 y 4 se recorta a 5", async () => {
    falsa.con(schema.calendarSettings, [filaDeAjustes()]);
    expect((await pedirPut({ slotMinutes: 5 })).json!.settings.slotMinutes).toBe(5);
    expect((await pedirPut({ slotMinutes: 4 })).json!.settings.slotMinutes).toBe(5);
  });

  it("con la bandera apagada, pedir encender responde 200 pero queda apagado", async () => {
    h.flag = false;
    falsa.con(schema.calendarSettings, [filaDeAjustes()]);
    const { status, json } = await pedirPut({ agendarPorProfesional: true });
    expect(status).toBe(200);
    expect(json!.settings.agendarPorProfesional).toBe(false);
  });

  it("quien no administra el negocio recibe 403 y no cambia nada", async () => {
    h.rol = "member";
    falsa.con(schema.calendarSettings, [filaDeAjustes()]);
    const { status } = await pedirPut({ agendarPorProfesional: false });
    expect(status).toBe(403);
    expect(falsa.de(schema.calendarSettings, "insert")).toHaveLength(0);
  });
});
