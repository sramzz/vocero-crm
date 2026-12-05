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
/** `antes` por defecto: sin nada guardado, así que todo lo elegido es nuevo. */
const validar = (a: AjustesRecordatorios, plantillas = mapa(), antes = base) => validarAjustes(a, plantillas, antes);
const codigo = (...args: Parameters<typeof validar>) => validar(...args)?.code ?? null;

describe("validarAjustes", () => {
  it("apagado y sin plantilla se puede guardar", () => {
    expect(validar(base, new Map())).toBeNull();
  });

  it("encendido con la plantilla aprobada y todas sus variables se puede guardar", () => {
    expect(validar(encendido())).toBeNull();
  });

  it("encendido sin plantilla de recordatorio ⇒ plantilla_requerida, con su explicación", () => {
    const error = validar({ ...base, activos: true }, new Map());
    expect(error).toBeInstanceOf(AjustesRecordatoriosError);
    expect(error?.code).toBe("plantilla_requerida");
    expect(error?.message).toBe("Elige la plantilla en Ajustes → Agenda → Recordatorios");
  });

  it("encender con la plantilla de recordatorio pendiente ⇒ plantilla_no_aprobada", () => {
    const error = validar(encendido(), mapa(plantilla("pending")));
    expect(error?.code).toBe("plantilla_no_aprobada");
    expect(error?.message).toBe("La plantilla «recordatorio_cita» aún no está aprobada por Meta");
  });

  it("una plantilla que este guardado elige se revisa aunque los recordatorios estén apagados", () => {
    expect(codigo({ ...base, plantillaCancelacionId: "tpl_1", variablesCancelacion: MAPEO }, mapa(plantilla("rejected"))))
      .toBe("plantilla_no_aprobada");
  });

  it("una plantilla que no es de la organización ⇒ plantilla_no_aprobada", () => {
    expect(codigo(encendido({ plantillaRecordatorioId: "tpl_de_otra" }))).toBe("plantilla_no_aprobada");
  });

  it("cuerpo con {{1}}..{{4}} y 3 variables ⇒ variables_incompletas", () => {
    const error = validar(encendido({ variablesRecordatorio: ["nombre", "fecha", "hora"] }));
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
      validar(encendido({ plantillaReprogramacionId: "tpl_1", variablesReprogramacion: ["nombre", "fecha_anterior", "hora_anterior", "hora"] }))
    ).toBeNull();
  });

  it.each([[[10]], [[]], [[15, 30, 45, 60, 75, 90]], [[80_641]]])(
    "minutos %j ⇒ minutos_invalidos",
    (minutos) => {
      expect(codigo({ ...base, minutos })).toBe("minutos_invalidos");
    }
  );
});

describe("validarAjustes · solo revisa las plantillas que este guardado toca", () => {
  /** Las dos elegidas cuando estaban aprobadas; Meta las rechazó después. */
  const guardados = encendido({ plantillaCancelacionId: "tpl_2", variablesCancelacion: MAPEO });
  const rechazadas = new Map([
    ["tpl_1", plantilla("rejected")],
    ["tpl_2", plantilla("rejected")],
  ]);
  const alGuardar = (cambios: Partial<AjustesRecordatorios>, antes = guardados, plantillas = rechazadas) =>
    codigo({ ...antes, ...cambios }, plantillas, antes);

  it("apagar siempre se puede", () => {
    expect(alGuardar({ activos: false })).toBeNull();
  });

  it("apagar no deja colar una plantilla que no es de esta organización", () => {
    expect(alGuardar({ activos: false, plantillaCancelacionId: "tpl_de_otra" })).toBe("plantilla_no_aprobada");
  });

  it("apagar se puede aunque el mismo guardado deje una plantilla a medio asignar", () => {
    expect(alGuardar({ activos: false, variablesCancelacion: ["nombre"] })).toBeNull();
  });

  it("cambiar otra cosa no tropieza con una plantilla rechazada después", () => {
    expect(alGuardar({ nombreRespaldo: "vecino" })).toBeNull();
    expect(alGuardar({ minutos: [60] })).toBeNull();
  });

  it("tampoco si la plantilla se borró y la referencia quedó vacía", () => {
    expect(alGuardar({ nombreRespaldo: "vecino" }, { ...guardados, plantillaRecordatorioId: null })).toBeNull();
  });

  it.each(["rejected", "draft"])("cambiar a una plantilla en estado %s ⇒ plantilla_no_aprobada", (status) => {
    const conOtra = new Map([...rechazadas, ["tpl_3", plantilla(status)]]);
    expect(alGuardar({ plantillaRecordatorioId: "tpl_3" }, guardados, conOtra)).toBe("plantilla_no_aprobada");
    expect(alGuardar({ plantillaReprogramacionId: "tpl_3", variablesReprogramacion: MAPEO }, guardados, conOtra))
      .toBe("plantilla_no_aprobada");
  });

  it("cambiar solo el mapeo vuelve a revisar su plantilla, también si es solo el orden", () => {
    expect(alGuardar({ variablesCancelacion: ["negocio", "nombre", "fecha", "hora"] })).toBe("plantilla_no_aprobada");
    expect(alGuardar({ variablesRecordatorio: ["nombre"] }, guardados, mapa())).toBe("variables_incompletas");
  });

  it("encender revisa la de recordatorio aunque no cambie", () => {
    const apagados = { ...guardados, activos: false };
    expect(alGuardar({ activos: true }, apagados)).toBe("plantilla_no_aprobada");
  });

  it("encender no vuelve a revisar los avisos que no cambian", () => {
    const apagados = { ...guardados, activos: false };
    const soloElRecordatorioSirve = new Map([...rechazadas, ["tpl_1", plantilla()]]);
    expect(alGuardar({ activos: true }, apagados, soloElRecordatorioSirve)).toBeNull();
  });

  it("encendidos, quitar la plantilla de recordatorio ⇒ plantilla_requerida", () => {
    expect(alGuardar({ plantillaRecordatorioId: null, variablesRecordatorio: [] })).toBe("plantilla_requerida");
  });

  it("los minutos se revisan siempre, también al apagar", () => {
    expect(alGuardar({ activos: false, minutos: [10] })).toBe("minutos_invalidos");
  });
});

describe("validarAjustes · la plantilla que Meta aún revisa se puede dejar elegida", () => {
  const pendiente = mapa(plantilla("pending"));
  const elegida = { plantillaRecordatorioId: "tpl_1", variablesRecordatorio: MAPEO };

  it("apagados, las tres se guardan con su mapeo", () => {
    const las3 = {
      ...base,
      ...elegida,
      plantillaCancelacionId: "tpl_1",
      variablesCancelacion: MAPEO,
      plantillaReprogramacionId: "tpl_1",
      variablesReprogramacion: MAPEO,
    };
    expect(validar(las3, pendiente)).toBeNull();
  });

  it("encendidos, la de recordatorio no se cambia a una pendiente: dejaría de recordar sin avisar", () => {
    const antes = encendido({ plantillaRecordatorioId: "tpl_0" });
    expect(codigo(encendido(), pendiente, antes)).toBe("plantilla_no_aprobada");
  });

  it("encendidos, un aviso sí se puede cambiar a una pendiente", () => {
    const antes = encendido({ plantillaCancelacionId: "tpl_0", variablesCancelacion: ["nombre"] });
    const despues = encendido({ plantillaCancelacionId: "tpl_1", variablesCancelacion: ["nombre", "negocio", "fecha", "hora"] });
    expect(validar(despues, pendiente, antes)).toBeNull();
  });

  it("encender admite los avisos pendientes si la de recordatorio está aprobada", () => {
    const plantillas = new Map([["tpl_1", plantilla()], ["tpl_2", plantilla("pending")]]);
    expect(validar(encendido({ plantillaCancelacionId: "tpl_2", variablesCancelacion: MAPEO }), plantillas)).toBeNull();
  });

  it("encender con la pendiente que ya estaba guardada ⇒ plantilla_no_aprobada", () => {
    expect(codigo(encendido(), pendiente, { ...base, ...elegida })).toBe("plantilla_no_aprobada");
  });

  it("pendiente o no, tiene que tener todas sus variables y de las que su tipo admite", () => {
    expect(codigo({ ...base, ...elegida, variablesRecordatorio: ["nombre"] }, pendiente)).toBe("variables_incompletas");
    expect(
      codigo({ ...base, plantillaCancelacionId: "tpl_1", variablesCancelacion: ["nombre", "negocio", "fecha", "hora_anterior"] }, pendiente)
    ).toBe("variable_invalida");
  });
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
