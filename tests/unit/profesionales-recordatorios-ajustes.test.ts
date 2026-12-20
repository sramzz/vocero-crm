import { beforeEach, describe, expect, it, vi } from "vitest";
import { politicaDelRol } from "@/lib/auth/capacidades";
import type { VariableCita } from "@/lib/recordatorios";
import type { AjustesRecordatorios } from "@/server/recordatorios/ajustes";

/**
 * 075 T40c — Los ajustes de recordatorios con la cuarta plantilla: se leen y se
 * guardan SOLO con la bandera `PROFESIONALES`. Apagada, `GET` responde con las
 * mismas once llaves de siempre, `PUT` ignora los campos nuevos y rechaza la
 * variable «profesional» como rechazaba cualquier valor desconocido.
 *
 * La base y las banderas son de mentira (reglas 4 y 5).
 */

const h = vi.hoisted(() => ({
  bandera: false,
  /** Filas por tabla (nombre SQL). */
  filas: {} as Record<string, unknown[]>,
  /** Lo que se escribió en `ajustes_recordatorios`. */
  upserts: [] as { valores: Record<string, unknown>; set: Record<string, unknown> }[],
}));

vi.mock("@/lib/auth/session", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/auth/session")>()),
  requireSession: async () => ({
    userId: "usr_1", memberId: "mem_1", organizationId: "org_a", role: "owner",
    politica: politicaDelRol("owner"),
  }),
}));
vi.mock("@/server/agenda/flag", () => ({
  agendaEnabled: () => true,
  agendaDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.bandera,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));
vi.mock("@/server/agenda/sede", () => ({ sedesActivas: async () => [{ id: "sd_1", nombre: "Norte" }] }));
vi.mock("@/lib/db", async () => {
  const { getTableName } = await import("drizzle-orm");
  const schema = await import("@/lib/db/schema");
  type Tabla = Parameters<typeof getTableName>[0];
  const select = () => {
    let tabla = "";
    const c: Record<string, unknown> = {
      from: (t: Tabla) => {
        tabla = getTableName(t);
        return c;
      },
      where: () => c,
      limit: () => c,
      orderBy: () => c,
      then: (bien: (f: unknown[]) => unknown, mal: (e: unknown) => unknown) =>
        Promise.resolve(h.filas[tabla] ?? []).then(bien, mal),
    };
    return c;
  };
  const insert = () => {
    let valores: Record<string, unknown> = {};
    const c: Record<string, unknown> = {
      values: (v: Record<string, unknown>) => {
        valores = v;
        return c;
      },
      onConflictDoUpdate: ({ set }: { set: Record<string, unknown> }) => {
        h.upserts.push({ valores, set });
        return Promise.resolve([]);
      },
    };
    return c;
  };
  return { schema, getDb: () => ({ select, insert }) };
});

const { GET, PUT } = await import("@/app/api/calendar/recordatorios/route");
const { validarAjustes, guardarAjustesRecordatorios, AjustesRecordatoriosError } = await import("@/server/recordatorios/ajustes");

const LLAVES_DE_HOY = [
  "activos", "minutos", "nombreRespaldo", "plantillaCancelacionId", "plantillaRecordatorioId",
  "plantillaReprogramacionId", "ubicacionPorDefecto", "variablesCancelacion", "variablesRecordatorio",
  "variablesReprogramacion", "vigentesDesde",
];

const CUATRO = "Hola {{1}}, tu cita sigue a las {{2}} del {{3}}. Ahora te atiende {{4}}. Si no te sirve, respóndenos por aquí.";
const MAPEO: VariableCita[] = ["nombre", "hora", "fecha", "profesional"];

const FILA = {
  activos: true,
  minutos: [10080, 1440, 60],
  vigentesDesde: new Date("2026-12-01T00:00:00Z"),
  plantillaRecordatorioId: "tpl_r",
  variablesRecordatorio: ["nombre"],
  plantillaCancelacionId: null,
  variablesCancelacion: [],
  plantillaReprogramacionId: null,
  variablesReprogramacion: [],
  nombreRespaldo: "paciente",
  ubicacionPorDefecto: null,
  plantillaCambioProfesionalId: "tpl_cp",
  variablesCambioProfesional: MAPEO,
};

const get = async () => {
  const res = await GET();
  return { status: res.status, body: await res.json() };
};
const put = async (cuerpo: unknown) => {
  const res = await PUT(
    new Request("http://localhost/api/calendar/recordatorios", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(cuerpo),
    })
  );
  return { status: res.status, body: await res.json() };
};

beforeEach(() => {
  h.bandera = false;
  h.upserts = [];
  h.filas = {
    ajustes_recordatorios: [FILA],
    template: [{ id: "tpl_cp", name: "cita_cambio_profesional", status: "approved", body: CUATRO, language: "es" }],
    organization: [{ name: "Oral 10" }],
  };
});

describe("075 T40c — GET con la bandera apagada es el de siempre, llave por llave", () => {
  it("con una fila que ya trae la plantilla nueva (la bandera se apagó después), no sale", async () => {
    const { status, body } = await get();
    expect(status).toBe(200);
    expect(Object.keys(body.ajustes).sort()).toEqual(LLAVES_DE_HOY);
    expect(Object.keys(body).sort()).toEqual(["ajustes", "negocio", "plantillas", "sedesMultiples"]);
  });

  it("sin ninguna fila, los valores por defecto de siempre", async () => {
    h.filas.ajustes_recordatorios = [];
    const { body } = await get();
    expect(Object.keys(body.ajustes).sort()).toEqual(LLAVES_DE_HOY);
    expect(body.ajustes).toEqual({
      activos: false,
      minutos: [10080, 1440, 60],
      vigentesDesde: null,
      plantillaRecordatorioId: null,
      variablesRecordatorio: [],
      plantillaCancelacionId: null,
      variablesCancelacion: [],
      plantillaReprogramacionId: null,
      variablesReprogramacion: [],
      nombreRespaldo: "paciente",
      ubicacionPorDefecto: null,
    });
  });
});

describe("075 T40c — GET con la bandera encendida trae la cuarta plantilla", () => {
  beforeEach(() => {
    h.bandera = true;
  });

  it("lo guardado", async () => {
    const { body } = await get();
    expect(Object.keys(body.ajustes).sort()).toEqual(
      [...LLAVES_DE_HOY, "plantillaCambioProfesionalId", "variablesCambioProfesional"].sort()
    );
    expect(body.ajustes).toMatchObject({ plantillaCambioProfesionalId: "tpl_cp", variablesCambioProfesional: MAPEO });
  });

  it("sin fila, null y lista vacía", async () => {
    h.filas.ajustes_recordatorios = [];
    const { body } = await get();
    expect(body.ajustes).toMatchObject({ plantillaCambioProfesionalId: null, variablesCambioProfesional: [] });
  });
});

describe("075 T40c — PUT con la bandera apagada ignora lo nuevo", () => {
  it("la plantilla de cambio de profesional no se guarda ni se devuelve", async () => {
    const { status, body } = await put({ nombreRespaldo: "vecina", plantillaCambioProfesionalId: "tpl_x", variablesCambioProfesional: MAPEO });
    expect(status).toBe(200);
    expect(h.upserts).toHaveLength(1);
    expect(h.upserts[0]!.set).not.toHaveProperty("plantillaCambioProfesionalId");
    expect(h.upserts[0]!.set).not.toHaveProperty("variablesCambioProfesional");
    expect(h.upserts[0]!.valores).not.toHaveProperty("plantillaCambioProfesionalId");
    expect(h.upserts[0]!.set).toMatchObject({ nombreRespaldo: "vecina" });
    expect(Object.keys(body.ajustes).sort()).toEqual(LLAVES_DE_HOY);
  });

  it("la variable «profesional» en otra plantilla se rechaza como cualquier valor desconocido", async () => {
    const { status, body } = await put({ variablesRecordatorio: ["nombre", "profesional"] });
    expect(status).toBe(422);
    expect(body.error.code).toBe("invalid_body");
    expect(h.upserts).toHaveLength(0);
  });

  it("el servicio también la rechaza (no solo la ruta): «Quién atiende» sin la bandera no se guarda", async () => {
    await expect(
      guardarAjustesRecordatorios("org_a", { variablesCancelacion: ["profesional"] })
    ).rejects.toBeInstanceOf(AjustesRecordatoriosError);
    expect(h.upserts).toHaveLength(0);
  });

  it("guardar otra cosa no toca lo que la fila tenga de la plantilla nueva", async () => {
    await put({ nombreRespaldo: "vecina" });
    expect(Object.keys(h.upserts[0]!.set)).not.toContain("plantillaCambioProfesionalId");
  });
});

describe("075 T40c — PUT con la bandera encendida", () => {
  beforeEach(() => {
    h.bandera = true;
    h.filas.ajustes_recordatorios = [{ ...FILA, plantillaCambioProfesionalId: null, variablesCambioProfesional: [] }];
  });

  it("acepta plantillaCambioProfesionalId con su mapeo, y la devuelve", async () => {
    const { status, body } = await put({ plantillaCambioProfesionalId: "tpl_cp", variablesCambioProfesional: MAPEO });
    expect(status).toBe(200);
    expect(h.upserts[0]!.set).toMatchObject({ plantillaCambioProfesionalId: "tpl_cp", variablesCambioProfesional: MAPEO });
    expect(body.ajustes).toMatchObject({ plantillaCambioProfesionalId: "tpl_cp", variablesCambioProfesional: MAPEO });
  });

  it("una plantilla que Meta aún revisa se puede dejar elegida (como los demás avisos)", async () => {
    h.filas.template = [{ id: "tpl_cp", name: "cita_cambio_profesional", status: "pending", body: CUATRO, language: "es" }];
    const { status } = await put({ plantillaCambioProfesionalId: "tpl_cp", variablesCambioProfesional: MAPEO });
    expect(status).toBe(200);
  });

  it("una rechazada no se puede elegir: plantilla_no_aprobada", async () => {
    h.filas.template = [{ id: "tpl_cp", name: "cita_cambio_profesional", status: "rejected", body: CUATRO, language: "es" }];
    const { status, body } = await put({ plantillaCambioProfesionalId: "tpl_cp", variablesCambioProfesional: MAPEO });
    expect(status).toBe(422);
    expect(body.error.code).toBe("plantilla_no_aprobada");
    expect(h.upserts).toHaveLength(0);
  });

  it("una plantilla que no es de esta organización (no aparece en sus plantillas) se rechaza", async () => {
    h.filas.template = [];
    const { status, body } = await put({ plantillaCambioProfesionalId: "tpl_ajena", variablesCambioProfesional: MAPEO });
    expect(status).toBe(422);
    expect(body.error.code).toBe("plantilla_no_aprobada");
  });

  it("faltan variables por asignar: variables_incompletas", async () => {
    const { status, body } = await put({ plantillaCambioProfesionalId: "tpl_cp", variablesCambioProfesional: ["nombre", "hora"] });
    expect(status).toBe(422);
    expect(body.error.code).toBe("variables_incompletas");
  });

  it("la fecha anterior no sirve en este aviso: variable_invalida", async () => {
    const { status, body } = await put({
      plantillaCambioProfesionalId: "tpl_cp",
      variablesCambioProfesional: ["nombre", "hora", "fecha_anterior", "profesional"],
    });
    expect(status).toBe(422);
    expect(body.error.code).toBe("variable_invalida");
  });

  it("una variable que no existe sigue siendo invalid_body", async () => {
    const { status, body } = await put({ variablesCambioProfesional: ["nombre", "quien_sea"] });
    expect(status).toBe(422);
    expect(body.error.code).toBe("invalid_body");
  });

  it("«profesional» ya se acepta en las otras plantillas", async () => {
    h.filas.template = [
      { id: "tpl_r", name: "recordatorio_cita", status: "approved", body: "Hola {{1}}, te atiende {{2}}.", language: "es" },
    ];
    const { status } = await put({ variablesRecordatorio: ["nombre", "profesional"] });
    expect(status).toBe(200);
  });

  it("guardar otra cosa conserva la plantilla de cambio ya elegida", async () => {
    h.filas.ajustes_recordatorios = [FILA];
    const { status, body } = await put({ nombreRespaldo: "vecina" });
    expect(status).toBe(200);
    expect(body.ajustes).toMatchObject({ plantillaCambioProfesionalId: "tpl_cp", variablesCambioProfesional: MAPEO });
    expect(h.upserts[0]!.set).toMatchObject({ plantillaCambioProfesionalId: "tpl_cp", variablesCambioProfesional: MAPEO });
  });

  it("se puede quitar la plantilla (null) con su mapeo vacío", async () => {
    h.filas.ajustes_recordatorios = [FILA];
    const { status, body } = await put({ plantillaCambioProfesionalId: null, variablesCambioProfesional: [] });
    expect(status).toBe(200);
    expect(body.ajustes).toMatchObject({ plantillaCambioProfesionalId: null, variablesCambioProfesional: [] });
  });
});

describe("075 T40c — validarAjustes con la cuarta plantilla (pura)", () => {
  const base: AjustesRecordatorios = {
    activos: false, minutos: [1440], vigentesDesde: null,
    plantillaRecordatorioId: null, variablesRecordatorio: [],
    plantillaCancelacionId: null, variablesCancelacion: [],
    plantillaReprogramacionId: null, variablesReprogramacion: [],
    nombreRespaldo: "paciente", ubicacionPorDefecto: null,
  };
  const plantillas = new Map([["tpl_cp", { name: "cita_cambio_profesional", status: "approved", body: CUATRO }]]);

  it("sin los campos nuevos (la forma de antes) solo mira los tres tipos de siempre", () => {
    expect(validarAjustes(base, new Map(), base)).toBeNull();
  });

  it("con ellos, los revisa: plantilla elegida con su mapeo completo", () => {
    const a = { ...base, plantillaCambioProfesionalId: "tpl_cp", variablesCambioProfesional: MAPEO };
    expect(validarAjustes(a, plantillas, { ...base, plantillaCambioProfesionalId: null, variablesCambioProfesional: [] })).toBeNull();
    const incompleto = { ...a, variablesCambioProfesional: ["nombre"] as VariableCita[] };
    expect(validarAjustes(incompleto, plantillas, base)?.code).toBe("variables_incompletas");
  });

  it("apagar los recordatorios no revisa una plantilla de cambio ya elegida", () => {
    const antes = { ...base, activos: true, plantillaCambioProfesionalId: "tpl_cp", variablesCambioProfesional: MAPEO };
    expect(validarAjustes({ ...antes, activos: false }, new Map(), antes)).toBeNull();
  });
});
