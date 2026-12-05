import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * 070 R01 — Los ajustes de recordatorios: qué combinación se puede guardar y
 * desde cuándo rige (puras), y el motivo por el que una plantilla no está
 * lista. El guardado contra la base lo prueba el guion E2E.
 */

/** Lo que devuelve la consulta de la plantilla (la base es de mentira). */
const estado = vi.hoisted(() => ({ filas: [] as unknown[] }));
vi.mock("@/lib/db", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/db")>()),
  getDb: () => ({ select: () => ({ from: () => ({ where: () => ({ limit: async () => estado.filas }) }) }) }),
}));

import type { VariableCita } from "@/lib/recordatorios";
import {
  AjustesRecordatoriosError,
  nuevoVigentesDesde,
  plantillaLista,
  validarAjustes,
  type AjustesRecordatorios,
} from "@/server/recordatorios/ajustes";

const CUATRO = "Hola {{1}}, te recordamos tu cita en {{2}} el {{3}} a las {{4}}. Respóndenos por aquí.";
const MAPEO: VariableCita[] = ["nombre", "negocio", "fecha", "hora"];

const base: AjustesRecordatorios = {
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
};

const plantilla = (status = "approved", body = CUATRO) => ({ name: "recordatorio_cita", status, body });
const mapa = (p = plantilla()) => new Map([["tpl_1", p]]);
const encendido = (cambios: Partial<AjustesRecordatorios> = {}): AjustesRecordatorios => ({
  ...base,
  activos: true,
  plantillaRecordatorioId: "tpl_1",
  variablesRecordatorio: MAPEO,
  ...cambios,
});
const codigo = (a: AjustesRecordatorios, plantillas = mapa()) => validarAjustes(a, plantillas)?.code ?? null;

describe("validarAjustes", () => {
  it("apagado y sin plantilla se puede guardar", () => {
    expect(validarAjustes(base, new Map())).toBeNull();
  });

  it("encendido con la plantilla aprobada y todas sus variables se puede guardar", () => {
    expect(validarAjustes(encendido(), mapa())).toBeNull();
  });

  it("encendido sin plantilla de recordatorio ⇒ plantilla_requerida, con su explicación", () => {
    const error = validarAjustes({ ...base, activos: true }, new Map());
    expect(error).toBeInstanceOf(AjustesRecordatoriosError);
    expect(error?.code).toBe("plantilla_requerida");
    expect(error?.message).toBe("Elige la plantilla en Ajustes → Agenda → Recordatorios");
  });

  it("una plantilla pendiente ⇒ plantilla_no_aprobada", () => {
    const error = validarAjustes(encendido(), mapa(plantilla("pending")));
    expect(error?.code).toBe("plantilla_no_aprobada");
    expect(error?.message).toBe("La plantilla «recordatorio_cita» aún no está aprobada por Meta");
  });

  it("una plantilla elegida se revisa aunque los recordatorios estén apagados", () => {
    expect(codigo({ ...base, plantillaCancelacionId: "tpl_1", variablesCancelacion: MAPEO }, mapa(plantilla("rejected"))))
      .toBe("plantilla_no_aprobada");
  });

  it("una plantilla que no es de la organización ⇒ plantilla_no_aprobada", () => {
    expect(codigo(encendido({ plantillaRecordatorioId: "tpl_de_otra" }))).toBe("plantilla_no_aprobada");
  });

  it("cuerpo con {{1}}..{{4}} y 3 variables ⇒ variables_incompletas", () => {
    const error = validarAjustes(encendido({ variablesRecordatorio: ["nombre", "fecha", "hora"] }), mapa());
    expect(error?.code).toBe("variables_incompletas");
    expect(error?.message).toBe("Faltan variables por asignar en la plantilla «recordatorio_cita»");
  });

  it("también cuenta las variables de las plantillas de aviso", () => {
    expect(codigo(encendido({ plantillaReprogramacionId: "tpl_1", variablesReprogramacion: ["nombre"] })))
      .toBe("variables_incompletas");
  });

  it("fecha_anterior en el recordatorio ⇒ variable_invalida", () => {
    expect(codigo(encendido({ variablesRecordatorio: ["nombre", "fecha_anterior", "fecha", "hora"] })))
      .toBe("variable_invalida");
  });

  it("hora_anterior en la cancelación ⇒ variable_invalida", () => {
    expect(codigo(encendido({ plantillaCancelacionId: "tpl_1", variablesCancelacion: ["nombre", "fecha", "hora", "hora_anterior"] })))
      .toBe("variable_invalida");
  });

  it("fecha_anterior y hora_anterior en la reprogramación sirven", () => {
    expect(
      validarAjustes(
        encendido({ plantillaReprogramacionId: "tpl_1", variablesReprogramacion: ["nombre", "fecha_anterior", "hora_anterior", "hora"] }),
        mapa()
      )
    ).toBeNull();
  });

  it.each([[[10]], [[]], [[15, 30, 45, 60, 75, 90]], [[80_641]]])(
    "minutos %j ⇒ minutos_invalidos",
    (minutos) => {
      expect(codigo({ ...base, minutos })).toBe("minutos_invalidos");
    }
  );
});

describe("nuevoVigentesDesde", () => {
  const ahora = new Date("2026-12-05T15:00:00.000Z");
  const antes = new Date("2026-12-01T09:00:00.000Z");
  const apagado = { ...base, vigentesDesde: antes };
  const prendido = encendido({ vigentesDesde: antes });

  it("de apagado a encendido rige desde ahora", () => {
    expect(nuevoVigentesDesde(base, encendido(), ahora)).toEqual(ahora);
  });

  it("encendido y cambia la lista ⇒ ahora", () => {
    expect(nuevoVigentesDesde(prendido, encendido({ minutos: [1440, 60] }), ahora)).toEqual(ahora);
  });

  it("encendido y los mismos minutos en otro orden ⇒ conserva", () => {
    expect(nuevoVigentesDesde(prendido, encendido({ minutos: [60, 10080, 1440, 60] }), ahora)).toEqual(antes);
  });

  it("de encendido a apagado ⇒ conserva", () => {
    expect(nuevoVigentesDesde(prendido, apagado, ahora)).toEqual(antes);
  });

  it("apagado, cambiar la lista no mueve la fecha", () => {
    expect(nuevoVigentesDesde(apagado, { ...apagado, minutos: [60] }, ahora)).toEqual(antes);
  });
});

describe("plantillaLista", () => {
  const fila = (status = "approved") => ({ id: "tpl_1", ...plantilla(status) });
  beforeEach(() => {
    estado.filas = [fila()];
  });
  const lista = (variables: VariableCita[] = MAPEO, id: string | null = "tpl_1") =>
    plantillaLista("org_1", id, variables, "recordatorio");

  it("aprobada y con todas sus variables ⇒ la plantilla", async () => {
    expect(await lista()).toEqual({ ok: true, template: fila() });
  });

  it("sin plantilla elegida, o si ya no existe, pide elegirla", async () => {
    const elige = { ok: false, motivo: "Elige la plantilla en Ajustes → Agenda → Recordatorios" };
    expect(await lista(MAPEO, null)).toEqual(elige);
    estado.filas = [];
    expect(await lista()).toEqual(elige);
  });

  it("sin aprobar ⇒ dice cuál falta por aprobar", async () => {
    estado.filas = [fila("pending")];
    expect(await lista()).toEqual({
      ok: false,
      motivo: "La plantilla «recordatorio_cita» aún no está aprobada por Meta",
    });
  });

  it("con variables sin asignar ⇒ lo dice", async () => {
    expect(await lista(["nombre"])).toEqual({
      ok: false,
      motivo: "Faltan variables por asignar en la plantilla «recordatorio_cita»",
    });
  });

  it("con una variable que ese tipo de envío no admite ⇒ no está lista", async () => {
    const res = await lista(["nombre", "negocio", "fecha", "hora_anterior"]);
    expect(res.ok).toBe(false);
  });
});
