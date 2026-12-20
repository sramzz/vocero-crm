import { describe, expect, it } from "vitest";
import {
  ETIQUETA_VARIABLE,
  etiquetaDeVariable,
  nombreUnidad,
  revisarVariables,
  type TipoEnvio,
  type VariableCita,
} from "@/lib/recordatorios";
import {
  asignacionPara,
  avisoDePendiente,
  conCuartaPlantilla,
  cuerpoDeGuardado,
  errorDeFila,
  errorDeLista,
  estadoDelInterruptor,
  filaDeMinutos,
  filaNueva,
  formularioDe,
  formularioTrasGuardar,
  minutosDeFila,
  motivoDeBloque,
  PLANTILLAS_SUGERIDAS,
  sugeridaExistente,
  textoDeAvisosAutomaticos,
  textosDeBloque,
  tiposDelFormulario,
  valoresDeEjemplo,
  variablesDe,
  vistaPrevia,
  type AjustesGuardados,
  type Formulario,
} from "@/lib/recordatorios-formulario";
import { countVariables } from "@/lib/templates";
import { VOCABULARIOS } from "@/lib/vocabulario";
import type { TemplateDto } from "@/lib/types";

/**
 * 070 R08 — Lo puro de Ajustes → Agenda → Recordatorios: la lista editable, el
 * mapeo y la vista previa de cada plantilla, y qué se manda al guardar. La
 * pantalla la prueba el guion E2E (`seccionPantallaRecordatorios`).
 */

const SIN_NADA: AjustesGuardados = {
  activos: false,
  minutos: [10080, 1440, 60],
  plantillaRecordatorioId: null,
  variablesRecordatorio: [],
  plantillaCancelacionId: null,
  variablesCancelacion: [],
  plantillaReprogramacionId: null,
  variablesReprogramacion: [],
  nombreRespaldo: "paciente",
  ubicacionPorDefecto: null,
};

const plantilla = (id: string, tipo: TipoEnvio, status: TemplateDto["status"] = "approved"): TemplateDto => ({
  id,
  name: PLANTILLAS_SUGERIDAS[tipo].name,
  language: "es",
  category: "UTILITY",
  body: PLANTILLAS_SUGERIDAS[tipo].body,
  status,
  rejectionReason: null,
});

const RECORDATORIO = plantilla("tpl_r", "recordatorio");
const MAPEO = [...PLANTILLAS_SUGERIDAS.recordatorio.variables];
const ENCENDIDOS: AjustesGuardados = {
  ...SIN_NADA,
  activos: true,
  plantillaRecordatorioId: "tpl_r",
  variablesRecordatorio: MAPEO,
};

/** El formulario recién cargado, con los cambios que haga la persona. */
const formulario = (
  guardado: AjustesGuardados,
  plantillas: TemplateDto[],
  cambios: (f: Formulario) => Partial<Formulario> = () => ({})
): Formulario => {
  const f = formularioDe(guardado, plantillas);
  return { ...f, ...cambios(f) };
};
const conBloque = (tipo: TipoEnvio, plantillaId: string | null, variables: (VariableCita | "")[]) => (f: Formulario) => ({
  bloques: { ...f.bloques, [tipo]: { plantillaId, variables } },
});

describe("la lista editable", () => {
  it("muestra cada antelación en su unidad más grande y la devuelve en minutos", () => {
    expect(filaDeMinutos(2880)).toEqual({ cantidad: "2", unidad: "dias" });
    expect(filaDeMinutos(90)).toEqual({ cantidad: "90", unidad: "minutos" });
    expect(minutosDeFila({ cantidad: "3", unidad: "horas" })).toBe(180);
    expect(minutosDeFila({ cantidad: " ", unidad: "horas" })).toBeNaN();
  });

  it("dice qué le pasa a una fila: vacía o fuera de rango", () => {
    expect(errorDeFila({ cantidad: "10", unidad: "minutos" })).toBe(
      "Cada recordatorio va entre 15 minutos y 8 semanas antes"
    );
    expect(errorDeFila({ cantidad: "", unidad: "dias" })).toBe("Escribe una cantidad");
    expect(errorDeFila({ cantidad: "15", unidad: "minutos" })).toBeNull();
  });

  it("la lista entera: vacía, demasiado larga o con una fila mala", () => {
    const una = { cantidad: "1", unidad: "horas" as const };
    expect(errorDeLista([])).toBe("Agrega al menos un recordatorio");
    expect(errorDeLista(Array(6).fill(una))).toBe("Máximo 5 recordatorios");
    expect(errorDeLista([una, { cantidad: "9", unidad: "semanas" }])).toBe(
      "Cada recordatorio va entre 15 minutos y 8 semanas antes"
    );
    expect(errorDeLista([una])).toBeNull();
  });

  it("un recordatorio nuevo propone una antelación que aún no está", () => {
    expect(filaNueva([])).toEqual({ cantidad: "1", unidad: "dias" });
    expect(filaNueva([filaDeMinutos(1440), filaDeMinutos(60)])).toEqual({ cantidad: "1", unidad: "semanas" });
  });

  it("la unidad concuerda con la cantidad", () => {
    expect(nombreUnidad("dias", 1)).toBe("día");
    expect(nombreUnidad("dias", 2)).toBe("días");
    expect(nombreUnidad("semanas", 0)).toBe("semanas");
  });
});

describe("las plantillas sugeridas (plan §7)", () => {
  it.each([
    ["recordatorio", "recordatorio_cita",
      "Hola {{1}}, te recordamos tu cita en {{2}} a las {{3}} del {{4}}. Si necesitas cambiarla, respóndenos por aquí.",
      ["nombre", "negocio", "hora", "fecha"]],
    ["cancelacion", "cita_cancelada",
      "Hola {{1}}, tu cita de las {{2}} del {{3}} quedó cancelada. Si quieres agendar otra, escríbenos por aquí.",
      ["nombre", "hora", "fecha"]],
    ["reprogramacion", "cita_reprogramada",
      "Hola {{1}}, tu cita cambió: ahora es a las {{2}} del {{3}}. Si no te sirve, respóndenos por aquí.",
      ["nombre", "hora", "fecha"]],
    ["cambio_profesional", "cita_cambio_profesional",
      "Hola {{1}}, tu cita sigue a las {{2}} del {{3}}. Ahora te atiende {{4}}. Si no te sirve, respóndenos por aquí.",
      ["nombre", "hora", "fecha", "profesional"]],
  ] as const)("la de %s es %s, con su texto y su mapeo", (tipo, name, body, variables) => {
    expect(PLANTILLAS_SUGERIDAS[tipo]).toEqual({ name, body, variables });
    expect(countVariables(body)).toBe(variables.length);
    expect(revisarVariables([...variables], tipo)).toBeNull();
  });

  it("solo la reprogramación ofrece la fecha y la hora anteriores", () => {
    expect(variablesDe("recordatorio")).toEqual(["nombre", "fecha", "hora", "sede", "ubicacion", "negocio"]);
    expect(variablesDe("cancelacion")).toEqual(variablesDe("recordatorio"));
    expect(variablesDe("reprogramacion")).toEqual([...variablesDe("recordatorio"), "fecha_anterior", "hora_anterior"]);
  });

  it("la reconoce por nombre e idioma, sea cual sea su estado", () => {
    const enMexico = { ...plantilla("tpl_mx", "cancelacion"), language: "es_MX" };
    expect(sugeridaExistente([enMexico], "cancelacion")).toBeUndefined();
    expect(sugeridaExistente([enMexico, plantilla("tpl_c", "cancelacion", "rejected")], "cancelacion")?.id).toBe("tpl_c");
  });
});

describe("el mapeo al elegir una plantilla", () => {
  it("la guardada vuelve con lo guardado", () => {
    const guardado = { ...ENCENDIDOS, variablesRecordatorio: ["nombre", "sede", "hora", "fecha"] as VariableCita[] };
    expect(asignacionPara(RECORDATORIO, "recordatorio", guardado)).toEqual(["nombre", "sede", "hora", "fecha"]);
  });

  it("la que tiene el texto sugerido llega con el mapeo hecho", () => {
    expect(asignacionPara(RECORDATORIO, "recordatorio", SIN_NADA)).toEqual(MAPEO);
  });

  it("cualquier otra llega sin asignar, una casilla por variable", () => {
    const otra = { ...RECORDATORIO, id: "tpl_o", body: "Hola {{1}}, tu cita es el {{2}}." };
    expect(asignacionPara(otra, "recordatorio", SIN_NADA)).toEqual(["", ""]);
    expect(asignacionPara(undefined, "recordatorio", SIN_NADA)).toEqual([]);
  });
});

describe("por qué no se puede encender", () => {
  const motivo = (id: string | null, variables: (VariableCita | "")[], plantillas = [RECORDATORIO]) =>
    motivoDeBloque({ plantillaId: id, variables }, plantillas, "recordatorio");

  it("dice lo mismo que plantillaLista", () => {
    expect(motivo(null, [])).toBe("Elige la plantilla en Ajustes → Agenda → Recordatorios");
    expect(motivo("tpl_borrada", [])).toBe("Elige la plantilla en Ajustes → Agenda → Recordatorios");
    expect(motivo("tpl_r", MAPEO, [plantilla("tpl_r", "recordatorio", "pending")])).toBe(
      "La plantilla «recordatorio_cita» aún no está aprobada por Meta"
    );
    expect(motivo("tpl_r", ["nombre", "", "hora", "fecha"])).toBe(
      "Faltan variables por asignar en la plantilla «recordatorio_cita»"
    );
    expect(motivo("tpl_r", MAPEO)).toBeNull();
  });
});

describe("el interruptor «Enviar recordatorios»", () => {
  const SIN_APROBAR = "La plantilla «recordatorio_cita» aún no está aprobada por Meta";
  const INCOMPLETA = "Faltan variables por asignar en la plantilla «recordatorio_cita»";
  const RECHAZADA = plantilla("tpl_r", "recordatorio", "rejected");
  const OTRA = { ...RECORDATORIO, id: "tpl_o", name: "otra", body: "Hola {{1}}, te esperamos." };
  const estado = (
    guardado: AjustesGuardados,
    plantillas: TemplateDto[],
    cambios?: (f: Formulario) => Partial<Formulario>
  ) => estadoDelInterruptor(formulario(guardado, plantillas, cambios), guardado, plantillas);

  it("apagados y sin plantilla lista no se deja encender, y dice por qué", () => {
    expect(estado(SIN_NADA, [])).toEqual({
      bloqueado: true,
      avisos: ["Elige la plantilla en Ajustes → Agenda → Recordatorios"],
    });
    const pendiente = plantilla("tpl_r", "recordatorio", "pending");
    expect(estado(SIN_NADA, [pendiente], conBloque("recordatorio", "tpl_r", MAPEO))).toEqual({
      bloqueado: true,
      avisos: [SIN_APROBAR],
    });
  });

  it("apagados con la plantilla lista se deja encender, sin avisos", () => {
    expect(estado(SIN_NADA, [RECORDATORIO], conBloque("recordatorio", "tpl_r", MAPEO))).toEqual({
      bloqueado: false,
      avisos: [],
    });
  });

  it("recién encendido en la pantalla con algo que no sirve, lo dice y deja volver atrás", () => {
    const pendiente = plantilla("tpl_r", "recordatorio", "pending");
    const resultado = estado(SIN_NADA, [pendiente], (f) => ({
      ...conBloque("recordatorio", "tpl_r", MAPEO)(f),
      activos: true,
    }));
    expect(resultado).toEqual({ bloqueado: false, avisos: [SIN_APROBAR] });
  });

  it("encendidos y sanos, tocar el mapeo no los pone «En pausa»: solo dice qué falta", () => {
    expect(estado(ENCENDIDOS, [RECORDATORIO])).toEqual({ bloqueado: false, avisos: [] });
    expect(estado(ENCENDIDOS, [RECORDATORIO], conBloque("recordatorio", "tpl_r", ["nombre", "", "hora", "fecha"]))).toEqual({
      bloqueado: false,
      avisos: [INCOMPLETA],
    });
  });

  it("encendidos con la plantilla guardada sin aprobar, están en pausa y se dice una vez", () => {
    expect(estado(ENCENDIDOS, [RECHAZADA])).toEqual({ bloqueado: false, avisos: [`En pausa: ${SIN_APROBAR}`] });
  });

  it("la pausa es la de lo guardado, aunque en la pantalla ya haya otra cosa", () => {
    const sana = { ...RECORDATORIO, id: "tpl_s", name: "otra_sana" };
    expect(estado(ENCENDIDOS, [RECHAZADA, sana], conBloque("recordatorio", "tpl_s", MAPEO)).avisos)
      .toEqual([`En pausa: ${SIN_APROBAR}`]);
    expect(estado(ENCENDIDOS, [RECHAZADA, OTRA], conBloque("recordatorio", "tpl_o", [""])).avisos)
      .toEqual([`En pausa: ${SIN_APROBAR}`, "Faltan variables por asignar en la plantilla «otra»"]);
  });

  it("mira las variables tal como están guardadas, como el barrido", () => {
    const acortada = { ...RECORDATORIO, body: "Hola {{1}}, te esperamos." };
    expect(estado(ENCENDIDOS, [acortada]).avisos).toEqual([`En pausa: ${INCOMPLETA}`]);
  });

  it("encendidos pero sin la plantilla, la pausa pide elegirla", () => {
    expect(estado(ENCENDIDOS, []).avisos).toEqual(["En pausa: Elige la plantilla en Ajustes → Agenda → Recordatorios"]);
  });

  it("apagarlos sin guardar todavía siempre se puede deshacer", () => {
    expect(estado(ENCENDIDOS, [RECHAZADA], () => ({ activos: false }))).toEqual({ bloqueado: false, avisos: [] });
  });
});

describe("la vista previa", () => {
  const valores = valoresDeEjemplo("Clínica Sol", "");

  it("llena la plantilla con una cita de ejemplo", () => {
    expect(vistaPrevia(RECORDATORIO.body, MAPEO, valores)).toBe(
      "Hola Ana Pérez, te recordamos tu cita en Clínica Sol a las 3:00 p. m. del viernes 11 de diciembre. Si necesitas cambiarla, respóndenos por aquí."
    );
  });

  it("lo que falta por asignar se ve como {{n}}", () => {
    expect(vistaPrevia("A {{1}} B {{2}}", ["hora_anterior", ""], valores)).toBe("A 10:00 a. m. B {{2}}");
  });

  it("la ubicación usa la dirección por defecto y, si está vacía, el negocio", () => {
    expect(valoresDeEjemplo("Clínica Sol", "  Calle 10 # 5-20 ").ubicacion).toBe("Calle 10 # 5-20");
    expect(valoresDeEjemplo("Clínica Sol", "   ").ubicacion).toBe("Clínica Sol");
  });
});

describe("lo que se manda al guardar", () => {
  const enviar = (guardado: AjustesGuardados, plantillas: TemplateDto[], cambios?: (f: Formulario) => Partial<Formulario>) =>
    cuerpoDeGuardado(formulario(guardado, plantillas, cambios), guardado, plantillas);
  const BASE = { activos: false, minutos: [10080, 1440, 60], nombreRespaldo: "paciente", ubicacionPorDefecto: null };

  it("sin tocar nada no van plantillas, y nunca va vigentesDesde", () => {
    expect(enviar(SIN_NADA, [RECORDATORIO])).toEqual({ cuerpo: BASE, omitidos: [], listaSinGuardar: false });
  });

  it("manda la lista, el interruptor, los textos y la plantilla elegida con su mapeo", () => {
    const { cuerpo } = enviar(SIN_NADA, [RECORDATORIO], (f) => ({
      ...conBloque("recordatorio", "tpl_r", MAPEO)(f),
      activos: true,
      filas: [filaDeMinutos(2880), filaDeMinutos(180)],
      nombreRespaldo: "vecina",
      ubicacionPorDefecto: "Calle 10",
    }));
    expect(cuerpo).toEqual({
      activos: true,
      minutos: [2880, 180],
      nombreRespaldo: "vecina",
      ubicacionPorDefecto: "Calle 10",
      plantillaRecordatorioId: "tpl_r",
      variablesRecordatorio: MAPEO,
    });
  });

  it("una dirección en blanco viaja como null y una fila vacía como 0, para que responda el servidor", () => {
    const { cuerpo } = enviar(SIN_NADA, [], () => ({ ubicacionPorDefecto: "  ", filas: [{ cantidad: "", unidad: "dias" }] }));
    expect(cuerpo).toMatchObject({ ubicacionPorDefecto: null, minutos: [0] });
  });

  it("una plantilla recién elegida que Meta aún revisa viaja con su mapeo", () => {
    const pendiente = plantilla("tpl_c", "cancelacion", "pending");
    const resultado = enviar(SIN_NADA, [pendiente], conBloque("cancelacion", "tpl_c", ["nombre", "hora", "fecha"]));
    expect(resultado.cuerpo).toEqual({
      ...BASE,
      plantillaCancelacionId: "tpl_c",
      variablesCancelacion: ["nombre", "hora", "fecha"],
    });
    expect(resultado.omitidos).toEqual([]);
  });

  it("al encender con la de recordatorio pendiente sí viaja: el servidor dice por qué no", () => {
    const pendiente = plantilla("tpl_r", "recordatorio", "pending");
    const { cuerpo, omitidos } = enviar(SIN_NADA, [pendiente], (f) => ({
      ...conBloque("recordatorio", "tpl_r", MAPEO)(f),
      activos: true,
    }));
    expect(cuerpo).toMatchObject({ activos: true, plantillaRecordatorioId: "tpl_r" });
    expect(omitidos).toEqual([]);
  });

  it("un mapeo incompleto viaja sin los huecos, para que el servidor lo rechace", () => {
    const { cuerpo } = enviar(SIN_NADA, [RECORDATORIO], conBloque("recordatorio", "tpl_r", ["nombre", "", "hora", "fecha"]));
    expect(cuerpo.variablesRecordatorio).toEqual(["nombre", "hora", "fecha"]);
  });

  it("apagar siempre se puede: lo que está a medias no viaja ni se guarda", () => {
    const cancelacion = plantilla("tpl_c", "cancelacion");
    const resultado = enviar(ENCENDIDOS, [RECORDATORIO, cancelacion], (f) => ({
      ...conBloque("cancelacion", "tpl_c", ["nombre", "", "fecha"])(f),
      activos: false,
      filas: [{ cantidad: "10", unidad: "minutos" }],
    }));
    expect(resultado.cuerpo).toEqual({ activos: false, nombreRespaldo: "paciente", ubicacionPorDefecto: null });
    expect(resultado.listaSinGuardar).toBe(true);
    expect(resultado.omitidos).toEqual([
      { tipo: "cancelacion", motivo: "Faltan variables por asignar en la plantilla «cita_cancelada»" },
    ]);
  });

  it("al apagar, una pendiente completa viaja; a medias o rechazada se queda en la pantalla", () => {
    const pendiente = plantilla("tpl_c", "cancelacion", "pending");
    const rechazada = plantilla("tpl_p", "reprogramacion", "rejected");
    const mapeo: VariableCita[] = ["nombre", "hora", "fecha"];
    const completa = enviar(ENCENDIDOS, [RECORDATORIO, pendiente, rechazada], (f) => ({
      bloques: {
        ...f.bloques,
        cancelacion: { plantillaId: "tpl_c", variables: mapeo },
        reprogramacion: { plantillaId: "tpl_p", variables: mapeo },
      },
      activos: false,
    }));
    expect(completa.cuerpo).toMatchObject({ plantillaCancelacionId: "tpl_c", variablesCancelacion: mapeo });
    expect(completa.cuerpo).not.toHaveProperty("plantillaReprogramacionId");
    expect(completa.omitidos).toEqual([
      { tipo: "reprogramacion", motivo: "La plantilla «cita_reprogramada» aún no está aprobada por Meta" },
    ]);

    const aMedias = enviar(ENCENDIDOS, [RECORDATORIO, pendiente], (f) => ({
      ...conBloque("cancelacion", "tpl_c", ["nombre", "", "fecha"])(f),
      activos: false,
    }));
    expect(aMedias.cuerpo).not.toHaveProperty("plantillaCancelacionId");
    expect(aMedias.omitidos).toEqual([
      { tipo: "cancelacion", motivo: "Faltan variables por asignar en la plantilla «cita_cancelada»" },
    ]);
  });

  it("apagar con una plantilla guardada que Meta rechazó no la toca", () => {
    const rechazada = plantilla("tpl_r", "recordatorio", "rejected");
    expect(enviar(ENCENDIDOS, [rechazada], () => ({ activos: false })).cuerpo).toEqual({ ...BASE });
  });

  it("tras guardar manda lo del servidor, y lo que no viajó sigue como se escribió", () => {
    const cancelacion = plantilla("tpl_c", "cancelacion");
    const escrito = formulario(ENCENDIDOS, [RECORDATORIO, cancelacion], (f) => ({
      ...conBloque("cancelacion", "tpl_c", ["nombre", "", "fecha"])(f),
      activos: false,
      filas: [{ cantidad: "10", unidad: "minutos" }],
      nombreRespaldo: "  vecina ",
    }));
    const envio = cuerpoDeGuardado(escrito, ENCENDIDOS, [RECORDATORIO, cancelacion]);
    const servidor = { ...ENCENDIDOS, activos: false, nombreRespaldo: "vecina" };

    const despues = formularioTrasGuardar(escrito, servidor, [RECORDATORIO, cancelacion], envio);

    expect(despues.nombreRespaldo).toBe("vecina");
    expect(despues.filas).toEqual([{ cantidad: "10", unidad: "minutos" }]);
    expect(despues.bloques.cancelacion).toEqual(escrito.bloques.cancelacion);
    expect(despues.bloques.recordatorio).toEqual({ plantillaId: "tpl_r", variables: MAPEO });
  });
});

describe("avisoDePendiente", () => {
  it("un aviso, o el recordatorio con los recordatorios apagados, se puede guardar ya", () => {
    const ya = "Meta aún la revisa. Puedes guardarla ya: no se envía hasta que la apruebe.";
    expect(avisoDePendiente("cancelacion", true)).toBe(ya);
    expect(avisoDePendiente("reprogramacion", false)).toBe(ya);
    expect(avisoDePendiente("recordatorio", false)).toBe(ya);
  });

  it("el recordatorio con los recordatorios encendidos no invita a guardarla: el servidor la rechaza", () => {
    expect(avisoDePendiente("recordatorio", true)).not.toMatch(/Puedes guardarla ya/);
    expect(avisoDePendiente("recordatorio", true)).toMatch(/cuando Meta la apruebe/);
  });
});

/* ───────────── 075 T40a · la cuarta plantilla: misma hora, otro profesional ───────────── */

describe("075 S6 el formulario con y sin la cuarta plantilla", () => {
  const CAMBIO = plantilla("tpl_cp", "cambio_profesional");
  const CON_CAMBIO: AjustesGuardados = {
    ...SIN_NADA,
    plantillaCambioProfesionalId: "tpl_cp",
    variablesCambioProfesional: [...PLANTILLAS_SUGERIDAS.cambio_profesional.variables],
  };

  it("sin el tercer parámetro, el formulario es el de hoy: tres bloques y nada más", () => {
    const f = formularioDe(CON_CAMBIO, [CAMBIO]);
    expect(Object.keys(f.bloques)).toEqual(["recordatorio", "cancelacion", "reprogramacion"]);
    expect(f).toStrictEqual({
      activos: false,
      filas: [10080, 1440, 60].map(filaDeMinutos),
      bloques: {
        recordatorio: { plantillaId: null, variables: [] },
        cancelacion: { plantillaId: null, variables: [] },
        reprogramacion: { plantillaId: null, variables: [] },
      },
      nombreRespaldo: "paciente",
      ubicacionPorDefecto: "",
    });
  });

  it("con false, igual que sin él", () => {
    expect(formularioDe(CON_CAMBIO, [CAMBIO], false)).toStrictEqual(formularioDe(CON_CAMBIO, [CAMBIO]));
  });

  it("con true trae el cuarto bloque, con lo guardado y su mapeo", () => {
    const f = formularioDe(CON_CAMBIO, [CAMBIO], true);
    expect(Object.keys(f.bloques)).toEqual(["recordatorio", "cancelacion", "reprogramacion", "cambio_profesional"]);
    expect(f.bloques.cambio_profesional).toEqual({
      plantillaId: "tpl_cp",
      variables: ["nombre", "hora", "fecha", "profesional"],
    });
  });

  it("con true y sin nada guardado (ajustes que no traen los campos), el bloque está vacío", () => {
    expect(formularioDe(SIN_NADA, [], true).bloques.cambio_profesional).toEqual({ plantillaId: null, variables: [] });
  });

  it("los otros tres bloques no cambian por pedir el cuarto", () => {
    const sin = formularioDe(ENCENDIDOS, [RECORDATORIO]);
    const con = formularioDe(ENCENDIDOS, [RECORDATORIO], true);
    expect({ ...con, bloques: { ...con.bloques, cambio_profesional: undefined } }).toEqual({
      ...sin,
      bloques: { ...sin.bloques, cambio_profesional: undefined },
    });
  });

  it("la variable «Quién atiende» solo se ofrece con el tercer parámetro, y nunca en la reprogramación como «anterior»", () => {
    expect(variablesDe("recordatorio")).not.toContain("profesional");
    expect(variablesDe("cambio_profesional")).not.toContain("profesional");
    expect(variablesDe("cambio_profesional", true)).toEqual([...variablesDe("recordatorio"), "profesional"]);
    expect(variablesDe("cancelacion", true)).toContain("profesional");
    // La fecha y la hora anteriores siguen siendo solo de la reprogramación.
    expect(variablesDe("cambio_profesional", true)).not.toContain("fecha_anterior");
    expect(revisarVariables(["fecha_anterior"], "cambio_profesional")?.code).toBe("variable_invalida");
  });

  it("la etiqueta «Quién atiende» existe aparte: la tabla de siempre no la lleva, así que la API sin la bandera no la admite", () => {
    expect(etiquetaDeVariable("profesional")).toBe("Quién atiende");
    expect(etiquetaDeVariable("nombre")).toBe("Nombre del paciente");
    expect(Object.keys(ETIQUETA_VARIABLE)).not.toContain("profesional");
  });

  it("la vista previa de ejemplo llena «Quién atiende»", () => {
    const valores = valoresDeEjemplo("Clínica Sol", "");
    expect(valores.profesional).toBe("Dra. Ruiz");
    expect(vistaPrevia(CAMBIO.body, ["nombre", "hora", "fecha", "profesional"], valores)).toBe(
      "Hola Ana Pérez, tu cita sigue a las 3:00 p. m. del viernes 11 de diciembre. Ahora te atiende Dra. Ruiz. Si no te sirve, respóndenos por aquí."
    );
  });

  it("la plantilla sugerida del texto del plan llega con el mapeo hecho; una guardada, con lo guardado", () => {
    expect(asignacionPara(CAMBIO, "cambio_profesional", SIN_NADA)).toEqual(["nombre", "hora", "fecha", "profesional"]);
    const otroMapeo: AjustesGuardados = { ...CON_CAMBIO, variablesCambioProfesional: ["nombre", "hora", "fecha", "sede"] };
    expect(asignacionPara(CAMBIO, "cambio_profesional", otroMapeo)).toEqual(["nombre", "hora", "fecha", "sede"]);
  });

  it("se reconoce la sugerida existente por nombre e idioma", () => {
    expect(sugeridaExistente([CAMBIO], "cambio_profesional")?.id).toBe("tpl_cp");
    expect(sugeridaExistente([RECORDATORIO], "cambio_profesional")).toBeUndefined();
  });

  it("al guardar con el cuarto bloque tocado viajan sus dos campos; sin el bloque, nunca", () => {
    const con = formularioDe(SIN_NADA, [CAMBIO], true);
    const tocado: Formulario = {
      ...con,
      bloques: {
        ...con.bloques,
        cambio_profesional: { plantillaId: "tpl_cp", variables: ["nombre", "hora", "fecha", "profesional"] },
      },
    };
    expect(cuerpoDeGuardado(tocado, SIN_NADA, [CAMBIO]).cuerpo).toMatchObject({
      plantillaCambioProfesionalId: "tpl_cp",
      variablesCambioProfesional: ["nombre", "hora", "fecha", "profesional"],
    });
    // Sin el bloque (bandera apagada) el cuerpo es el de hoy, llave por llave.
    const sinBloque = cuerpoDeGuardado(formularioDe(SIN_NADA, [CAMBIO]), SIN_NADA, [CAMBIO]);
    expect(Object.keys(sinBloque.cuerpo).sort()).toEqual(["activos", "minutos", "nombreRespaldo", "ubicacionPorDefecto"]);
  });

  it("un cuarto bloque sin tocar no viaja", () => {
    const f = formularioDe(CON_CAMBIO, [CAMBIO], true);
    const { cuerpo } = cuerpoDeGuardado(f, CON_CAMBIO, [CAMBIO]);
    expect(cuerpo).not.toHaveProperty("plantillaCambioProfesionalId");
  });

  it("tras guardar, el cuarto bloque sigue en la pantalla (y sin él, tampoco aparece)", () => {
    const con = formularioDe(SIN_NADA, [CAMBIO], true);
    const envio = cuerpoDeGuardado(con, SIN_NADA, [CAMBIO]);
    expect(formularioTrasGuardar(con, CON_CAMBIO, [CAMBIO], envio).bloques.cambio_profesional).toEqual({
      plantillaId: "tpl_cp",
      variables: ["nombre", "hora", "fecha", "profesional"],
    });
    const sin = formularioDe(SIN_NADA, [CAMBIO]);
    const despues = formularioTrasGuardar(sin, CON_CAMBIO, [CAMBIO], cuerpoDeGuardado(sin, SIN_NADA, [CAMBIO]));
    expect(Object.keys(despues.bloques)).toEqual(["recordatorio", "cancelacion", "reprogramacion"]);
  });
});

describe("075 T43 la tarjeta de recordatorios con la cuarta plantilla", () => {
  const CAMBIO = plantilla("tpl_cp", "cambio_profesional");

  it("la cuarta plantilla se pinta solo si los ajustes traen sus campos (la bandera), tengan o no algo elegido", () => {
    expect(conCuartaPlantilla(SIN_NADA)).toBe(false);
    expect(conCuartaPlantilla({ ...SIN_NADA, plantillaCambioProfesionalId: null, variablesCambioProfesional: [] })).toBe(true);
    expect(conCuartaPlantilla({ ...SIN_NADA, plantillaCambioProfesionalId: "tpl_cp" })).toBe(true);
    expect(conCuartaPlantilla({ ...SIN_NADA, variablesCambioProfesional: ["nombre"] })).toBe(true);
  });

  it("los bloques que se pintan: los tres de siempre y, solo si el formulario trae el cuarto, el cuarto al final", () => {
    expect(tiposDelFormulario(formularioDe(SIN_NADA, [CAMBIO]))).toEqual(["recordatorio", "cancelacion", "reprogramacion"]);
    expect(tiposDelFormulario(formularioDe(SIN_NADA, [CAMBIO], true))).toEqual([
      "recordatorio",
      "cancelacion",
      "reprogramacion",
      "cambio_profesional",
    ]);
  });

  it("el título del cuarto bloque usa la palabra del negocio, en minúscula y sin artículos", () => {
    expect(textosDeBloque("cambio_profesional", VOCABULARIOS.clinica.profesional.uno).titulo).toBe("Misma hora, otro doctor");
    expect(textosDeBloque("cambio_profesional", VOCABULARIOS.general.profesional.uno).titulo).toBe(
      "Misma hora, otro profesional"
    );
    expect(textosDeBloque("cambio_profesional", "Doctor").ayuda).toBe(
      "El aviso de que su cita sigue a la misma hora, pero con otro doctor."
    );
  });

  it("los otros tres bloques tienen los textos de siempre, sin importar la palabra", () => {
    expect(textosDeBloque("recordatorio", "Doctor")).toEqual({
      titulo: "Recordatorio",
      ayuda: "Lo que le llega al paciente antes de su cita.",
    });
    expect(textosDeBloque("cancelacion", "Doctor")).toEqual({
      titulo: "Cancelación",
      ayuda: "El aviso de que su cita se canceló, cuando se decide notificarle.",
    });
    expect(textosDeBloque("reprogramacion", "Profesional")).toEqual({
      titulo: "Reprogramación",
      ayuda: "El aviso de que su cita cambió, cuando se decide notificarle.",
    });
  });

  it("el interruptor de avisos automáticos lleva el texto del encargo, con la palabra del negocio", () => {
    expect(textoDeAvisosAutomaticos("Doctor")).toEqual({
      titulo: "Enviar los avisos de cambio sin preguntar",
      ayuda: 'Al mover, cancelar o cambiar de doctor, la opción "lo envía el CRM" viene marcada. Si el envío falla, queda en Pendientes.',
    });
    expect(textoDeAvisosAutomaticos("Profesional").ayuda).toContain("cambiar de profesional,");
  });
});
