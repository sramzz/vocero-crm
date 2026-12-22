import { describe, expect, it } from "vitest";
import {
  cuerpoDeAplicar,
  estadoDeAprobar,
  opcionesDeCita,
  puedeAplicar,
  resultadoDeSolicitud,
  TEXTO_DE_RECHAZO,
  textoDeRetirar,
  textoDeAprobar,
  textoDeLoQuePasara,
  tipoDeAvisoDe,
  vistaDeSolicitud,
} from "@/lib/resolver-solicitud";

/**
 * 075 (T56a) — Resolver una solicitud de un doctor, las citas afectadas: qué
 * opciones tiene cada cita, cuándo se puede aplicar y qué se le dice a la
 * persona antes de que ocurra. Lo que es solo pantalla lo prueba el guion de
 * pantallas (sección `pendientes`).
 */

describe("075 S4 las opciones de cada cita afectada", () => {
  it("con alguien libre las tres están habilitadas", () => {
    const [mover, pasar, cancelar] = opcionesDeCita({ profesionalesLibres: 2 }, "doctor");
    expect([mover?.valor, pasar?.valor, cancelar?.valor]).toEqual(["mover", "pasar", "cancelar"]);
    expect([mover?.habilitada, pasar?.habilitada, cancelar?.habilitada]).toEqual([true, true, true]);
    expect(pasar?.texto).toBe("Pasar a otro doctor a la misma hora");
    expect(pasar?.nota).toBeNull();
  });

  it("075 S4 sin nadie libre Pasar a otro doctor está apagado y dice «nadie puede»", () => {
    const [mover, pasar, cancelar] = opcionesDeCita({ profesionalesLibres: 0 }, "doctor");
    expect(pasar?.habilitada).toBe(false);
    expect(pasar?.nota).toBe("nadie puede");
    // Mover y cancelar no dependen de eso.
    expect(mover?.habilitada).toBe(true);
    expect(cancelar?.habilitada).toBe(true);
  });

  it("mientras se busca quién puede, «Pasar» espera y no dice «nadie puede»", () => {
    const pasar = opcionesDeCita({ profesionalesLibres: null }, "doctor")[1];
    expect(pasar?.habilitada).toBe(false);
    expect(pasar?.nota).toBe("buscando quién puede…");
  });

  it("si no se pudo comprobar, lo dice y no inventa «nadie puede»", () => {
    const pasar = opcionesDeCita({ profesionalesLibres: 0, fallo: true }, "doctor")[1];
    expect(pasar?.habilitada).toBe(false);
    expect(pasar?.nota).toBe("no se pudo comprobar");
  });

  it("usa la palabra del negocio", () => {
    expect(opcionesDeCita({ profesionalesLibres: 1 }, "estilista")[1]?.texto).toBe("Pasar a otro estilista a la misma hora");
  });
});

describe("075 S4 cuándo se puede aplicar", () => {
  const base = { que: "cancelar" as const, startUtc: null, profesionalId: null, avisoListo: true, trabajando: false };

  it("cancelar solo necesita que se sepa cómo se avisa", () => {
    expect(puedeAplicar(base)).toBe(true);
    expect(puedeAplicar({ ...base, avisoListo: false })).toBe(false);
  });

  it("mover pide una hora; pasar, a quién", () => {
    expect(puedeAplicar({ ...base, que: "mover" })).toBe(false);
    expect(puedeAplicar({ ...base, que: "mover", startUtc: "2026-12-22T15:00:00.000Z" })).toBe(true);
    expect(puedeAplicar({ ...base, que: "pasar" })).toBe(false);
    expect(puedeAplicar({ ...base, que: "pasar", profesionalId: "prof_2" })).toBe(true);
  });

  it("sin haber elegido qué hacer, no", () => {
    expect(puedeAplicar({ ...base, que: null })).toBe(false);
  });

  it("mientras trabaja, no (un doble clic no manda dos veces)", () => {
    expect(puedeAplicar({ ...base, trabajando: true })).toBe(false);
  });
});

describe("075 S4 el PATCH de cada cita", () => {
  it("mover manda reschedule con la hora y el aviso elegido", () => {
    expect(
      cuerpoDeAplicar({ que: "mover", startUtc: "2026-12-22T15:00:00.000Z", profesionalId: null, aviso: "crm" })
    ).toEqual({ action: "reschedule", startUtc: "2026-12-22T15:00:00.000Z", aviso: "crm" });
  });

  it("mover a la hora de otro profesional lo lleva", () => {
    expect(
      cuerpoDeAplicar({ que: "mover", startUtc: "2026-12-22T15:00:00.000Z", profesionalId: "prof_2", aviso: "recepcion" })
    ).toEqual({ action: "reschedule", startUtc: "2026-12-22T15:00:00.000Z", profesionalId: "prof_2", aviso: "recepcion" });
  });

  it("pasar manda reassign con el profesional y el aviso", () => {
    expect(cuerpoDeAplicar({ que: "pasar", startUtc: null, profesionalId: "prof_2", aviso: "ninguno" })).toEqual({
      action: "reassign",
      profesionalId: "prof_2",
      aviso: "ninguno",
    });
  });

  it("cancelar manda cancel con el aviso", () => {
    expect(cuerpoDeAplicar({ que: "cancelar", startUtc: null, profesionalId: null, aviso: "recepcion" })).toEqual({
      action: "cancel",
      aviso: "recepcion",
    });
  });

  it("cada acción avisa con su tipo de plantilla", () => {
    expect(tipoDeAvisoDe("mover")).toBe("reprogramacion");
    expect(tipoDeAvisoDe("cancelar")).toBe("cancelacion");
    expect(tipoDeAvisoDe("pasar")).toBe("cambio_profesional");
  });
});

describe("075 S4 lo que va a pasar, dicho antes del clic", () => {
  const cita = { contactoNombre: "Ana", label: "lun 21 dic, 15:00" };

  it("cancelar dice que se cancela y cómo se avisa", () => {
    expect(textoDeLoQuePasara({ ...cita, que: "cancelar", aviso: "crm" })).toBe(
      "Se cancelará la cita de Ana del lun 21 dic, 15:00. Se le avisa por WhatsApp desde el CRM."
    );
    expect(textoDeLoQuePasara({ ...cita, que: "cancelar", aviso: "recepcion" })).toContain("Recepción hablará con el cliente");
    expect(textoDeLoQuePasara({ ...cita, que: "cancelar", aviso: "ninguno" })).toContain("No se le avisa");
  });

  it("mover dice a qué hora y con quién", () => {
    expect(
      textoDeLoQuePasara({ ...cita, que: "mover", aviso: "crm", nuevaHora: "mar 22 dic, 10:00", profesionalNombre: "Dr. Gómez" })
    ).toBe("Se moverá la cita de Ana al mar 22 dic, 10:00, con Dr. Gómez. Se le avisa por WhatsApp desde el CRM.");
  });

  it("mover sin hora elegida pide elegirla", () => {
    expect(textoDeLoQuePasara({ ...cita, que: "mover", aviso: "crm" })).toBe("Elige a qué hora se mueve la cita de Ana.");
  });

  it("pasar dice a quién, a la misma hora", () => {
    expect(textoDeLoQuePasara({ ...cita, que: "pasar", aviso: "recepcion", profesionalNombre: "Dr. Gómez" })).toBe(
      "La cita de Ana del lun 21 dic, 15:00 pasará a Dr. Gómez, a la misma hora. Recepción hablará con el cliente."
    );
    expect(textoDeLoQuePasara({ ...cita, que: "pasar", aviso: "crm" })).toBe("Elige a quién pasa la cita de Ana.");
  });

  it("sin haber elegido qué hacer no promete nada", () => {
    expect(textoDeLoQuePasara({ ...cita, que: null, aviso: "crm" })).toBe("Elige qué hacer con la cita de Ana.");
  });
});

describe("075 S4 sin permiso para aprobar, solo lectura", () => {
  it("quien puede aprobar edita; quien no, ve la solicitud y la frase de quién la resuelve", () => {
    expect(vistaDeSolicitud({ puedoAprobar: true })).toEqual({ editable: true, nota: null });
    expect(vistaDeSolicitud({ puedoAprobar: false })).toEqual({
      editable: false,
      nota: "Lo resuelve quien supervisa la sede.",
    });
  });

  it("una solicitud que ya no está pendiente no se edita, aunque pueda aprobar", () => {
    expect(vistaDeSolicitud({ puedoAprobar: true, estado: "pendiente" }).editable).toBe(true);
    expect(vistaDeSolicitud({ puedoAprobar: true, estado: "aprobada" })).toEqual({
      editable: false,
      nota: "Esta solicitud ya fue aprobada.",
    });
    expect(vistaDeSolicitud({ puedoAprobar: true, estado: "rechazada" }).nota).toBe("Esta solicitud ya fue rechazada.");
    expect(vistaDeSolicitud({ puedoAprobar: true, estado: "retirada" }).nota).toBe("Esta solicitud ya fue retirada.");
  });
});

describe("075 S4 Aprobar cambio", () => {
  it("075 S4 Aprobar cambio está apagado hasta resolver todas, y dice cuántas faltan", () => {
    expect(estadoDeAprobar({ afectadas: 2, trabajando: false })).toEqual({ habilitado: false, texto: "Faltan 2 citas" });
    expect(estadoDeAprobar({ afectadas: 1, trabajando: false })).toEqual({ habilitado: false, texto: "Falta 1 cita" });
  });

  it("075 S4 resueltas todas, se habilita", () => {
    expect(estadoDeAprobar({ afectadas: 0, trabajando: false })).toEqual({ habilitado: true, texto: "Aprobar cambio" });
  });

  it("mientras trabaja no acepta otro clic aunque ya no falte nada", () => {
    expect(estadoDeAprobar({ afectadas: 0, trabajando: true })).toEqual({ habilitado: false, texto: "Aprobando…" });
  });

  it("antes de apretar se dice qué hace aprobar y qué hace rechazar", () => {
    expect(textoDeAprobar("Dra. Ruiz")).toBe("Aprobar cambia el horario de Dra. Ruiz como lo pidió y cierra la solicitud.");
    expect(TEXTO_DE_RECHAZO).toBe("El horario queda como estaba. Las citas ya movidas no se deshacen.");
  });
});

describe("075 S4 lo que contesta el servidor", () => {
  it("200 es hecho", () => {
    expect(resultadoDeSolicitud(200, { estado: "aprobada" })).toEqual({ tipo: "hecho" });
  });

  it("075 S4 409 citas_sin_resolver vuelve a pedir la solicitud y lo dice, con cuántas faltan", () => {
    const r = resultadoDeSolicitud(409, { error: { code: "citas_sin_resolver", message: "Faltan 1 cita por resolver" }, afectadas: 1 });
    expect(r).toEqual({
      tipo: "faltan",
      mensaje: "Mientras tanto se añadió una cita que también hay que resolver. Falta 1 cita.",
    });
    const varias = resultadoDeSolicitud(409, { error: { code: "citas_sin_resolver", message: "x" }, afectadas: 3 });
    expect(varias).toEqual({
      tipo: "faltan",
      mensaje: "Mientras tanto se añadió una cita que también hay que resolver. Faltan 3 citas.",
    });
  });

  it("citas_sin_resolver sin número tampoco inventa uno", () => {
    const r = resultadoDeSolicitud(409, { error: { code: "citas_sin_resolver", message: "x" } });
    expect(r).toEqual({ tipo: "faltan", mensaje: "Mientras tanto se añadió una cita que también hay que resolver." });
  });

  it("075 S4 409 ya_resuelta se dice y cierra", () => {
    const r = resultadoDeSolicitud(409, { error: { code: "ya_resuelta", message: "Esa solicitud ya fue resuelta" } });
    expect(r).toEqual({ tipo: "ya_resuelta", mensaje: "Otra persona ya resolvió esta solicitud." });
  });

  it("un 404 es una solicitud que ya no está: se dice y cierra", () => {
    expect(resultadoDeSolicitud(404, { error: { code: "not_found", message: "x" } }).tipo).toBe("ya_resuelta");
  });

  it("no_aplicable (una ausencia que ya no cabe) deja el mensaje del servidor y la pantalla abierta", () => {
    const r = resultadoDeSolicitud(409, { error: { code: "no_aplicable", message: "Esa ausencia ya no cabe" } });
    expect(r).toEqual({ tipo: "error", mensaje: "Esa ausencia ya no cabe" });
  });

  it("403 dice que no tiene permiso", () => {
    expect(resultadoDeSolicitud(403, { error: { code: "forbidden", message: "x" } })).toEqual({
      tipo: "error",
      mensaje: "No tienes permiso para resolver esta solicitud.",
    });
  });

  it("sin respuesta (la red falló) o con un cuerpo ilegible, un error que se puede reintentar", () => {
    expect(resultadoDeSolicitud(null, null)).toEqual({ tipo: "error", mensaje: "No se pudo conectar con el servidor. Intenta de nuevo." });
    expect(resultadoDeSolicitud(500, "<html>")).toEqual({ tipo: "error", mensaje: "No se pudo completar la acción. Intenta de nuevo." });
    expect(resultadoDeSolicitud(422, { error: { message: "Cuerpo inválido" } })).toEqual({ tipo: "error", mensaje: "Cuerpo inválido" });
  });
});

describe("075 S2 retirar una solicitud desde el editor", () => {
  it("se dice antes qué pasa al retirar", () => {
    expect(textoDeRetirar()).toBe("Retirar anula esta solicitud: el horario sigue como está.");
  });

  it("retirar: hecho, ya resuelta (se dice y se vuelve a leer) y sin permiso con su propia frase", () => {
    expect(resultadoDeSolicitud(200, { estado: "retirada" }, "retirar")).toEqual({ tipo: "hecho" });
    expect(resultadoDeSolicitud(409, { error: { code: "ya_resuelta", message: "x" } }, "retirar")).toEqual({
      tipo: "ya_resuelta",
      mensaje: "Otra persona ya resolvió esta solicitud.",
    });
    expect(resultadoDeSolicitud(403, { error: { code: "forbidden", message: "x" } }, "retirar")).toEqual({
      tipo: "error",
      mensaje: "No tienes permiso para retirar esta solicitud.",
    });
    expect(resultadoDeSolicitud(null, null, "retirar").tipo).toBe("error");
  });
});
