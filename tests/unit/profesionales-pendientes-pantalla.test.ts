import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { FilaDePendiente } from "@/components/agenda/pendientes-panel";
import { MOTIVO_AVISO_YA_INTENTADO, type PendienteDto } from "@/lib/agenda-profesionales";
import {
  botonesDePendiente,
  filasFijas,
  frasePendiente,
  numeroDelContador,
  panelVacio,
  textoCitasAfectadas,
  textoSinAviso,
} from "@/lib/pendientes-agenda";
import { VOCABULARIOS } from "@/lib/vocabulario";

/**
 * 075 (T55a) — Las reglas del panel de Pendientes: qué botones lleva cada tipo,
 * qué se dice cuando no se ofrece el aviso y qué filas fijas hay. Lo que es
 * solo pantalla lo prueba el guion de pantallas (sección `pendientes`).
 */

const pendiente = (extra: Partial<PendienteDto> = {}): PendienteDto => ({
  id: "pend_1",
  tipo: "avisar_cliente",
  sede: null,
  profesional: null,
  bookingId: "bk_1",
  solicitudId: null,
  conversationId: "cv_1",
  detalle: { tipo: "avisar_cliente", aviso: "cancelacion", resumen: "Cita de Ana", anteriorUtc: null },
  avisoDisponible: true,
  avisoMotivo: null,
  createdAt: "2026-12-21T10:00:00.000Z",
  ...extra,
});

describe("075 S7 los botones de cada pendiente", () => {
  it("075 S7 un aviso pendiente tiene sus tres botones", () => {
    const r = botonesDePendiente(pendiente());
    expect(r.acciones).toEqual(["enviar_aviso", "abrir_chat", "ya_avise"]);
    expect(r.sinAviso).toBeNull();
  });

  it("sin conversación visible no hay «Abrir chat»", () => {
    expect(botonesDePendiente(pendiente({ conversationId: null })).acciones).toEqual(["enviar_aviso", "ya_avise"]);
  });

  it("075 S7 sin avisoDisponible no hay «Enviar aviso» y el motivo del servidor ocupa su lugar", () => {
    const r = botonesDePendiente(pendiente({ avisoDisponible: false, avisoMotivo: "La plantilla no está aprobada" }));
    expect(r.acciones).toEqual(["abrir_chat", "ya_avise"]);
    expect(r.sinAviso).toBe("La plantilla no está aprobada");
  });

  it("075 S7 si ya se intentó, el texto manda al chat", () => {
    const r = botonesDePendiente(pendiente({ avisoDisponible: false, avisoMotivo: MOTIVO_AVISO_YA_INTENTADO }));
    expect(r.sinAviso).toBe("Ya hubo un intento de aviso para este cambio, y no se repite. Avísale por el chat.");
    expect(r.acciones).not.toContain("enviar_aviso");
  });

  it("una cita de prueba muestra su motivo, no «Sin plantilla aprobada»", () => {
    const motivo = "Es una cita de prueba: no se avisa por WhatsApp";
    const r = botonesDePendiente(pendiente({ avisoDisponible: false, avisoMotivo: motivo }));
    expect(r.sinAviso).toBe(motivo);
    expect(r.sinAviso).not.toMatch(/plantilla aprobada/i);
  });

  it("un servidor sin motivo no inventa «Sin plantilla aprobada»", () => {
    for (const avisoMotivo of [undefined, null, "  "]) {
      const texto = botonesDePendiente(pendiente({ avisoDisponible: false, avisoMotivo })).sinAviso;
      expect(texto).toBeTruthy();
      expect(texto).not.toMatch(/plantilla aprobada/i);
    }
  });

  it("textoSinAviso solo añade «Avísale por el chat.» al intento gastado", () => {
    expect(textoSinAviso("Otra cosa")).toBe("Otra cosa");
    expect(textoSinAviso(MOTIVO_AVISO_YA_INTENTADO)).toMatch(/Avísale por el chat\.$/);
  });

  it("075 S5 un cambio aplicado solo tiene «Entendido»", () => {
    const r = botonesDePendiente(pendiente({ tipo: "cambio_aplicado", detalle: { tipo: "cambio_aplicado", resumen: "x" } }));
    expect(r).toEqual({ acciones: ["entendido"], sinAviso: null });
  });

  it("075 S4 una solicitud solo tiene «Resolver» (no se cierra a mano)", () => {
    const r = botonesDePendiente(
      pendiente({ tipo: "solicitud_cambio", detalle: { tipo: "solicitud_cambio", resumen: "x", afectadas: 2 } })
    );
    expect(r).toEqual({ acciones: ["resolver_solicitud"], sinAviso: null });
  });

  it("la frase y las citas afectadas salen del detalle", () => {
    const solicitud = pendiente({
      tipo: "solicitud_cambio",
      detalle: { tipo: "solicitud_cambio", resumen: "Dra. Ruiz: Deja el lunes por la tarde.", afectadas: 2 },
    });
    expect(frasePendiente(solicitud)).toBe("Dra. Ruiz: Deja el lunes por la tarde.");
    expect(textoCitasAfectadas(solicitud)).toBe("2 citas afectadas");
    expect(
      textoCitasAfectadas(pendiente({ tipo: "solicitud_cambio", detalle: { tipo: "solicitud_cambio", resumen: "x", afectadas: 1 } }))
    ).toBe("1 cita afectada");
    expect(textoCitasAfectadas(pendiente())).toBeNull();
  });
});

describe("075 C6 las filas fijas", () => {
  const { clinica, general } = VOCABULARIOS;

  it("con las palabras del negocio", () => {
    const filas = filasFijas({ citasSinProfesional: 3, citasDeInactivos: 2 }, clinica);
    expect(filas.map((f) => f.texto)).toEqual(["3 citas sin doctor", "2 citas de doctores que ya no atienden"]);
    expect(filas[1]?.ayuda).toBe("Pásalas a otro doctor o cancélalas.");
    expect(filas.map((f) => f.filtro)).toEqual(["sin-profesional", "ya-no-atienden"]);
  });

  it("con el vocabulario general", () => {
    const filas = filasFijas({ citasSinProfesional: 1, citasDeInactivos: 1 }, general);
    expect(filas.map((f) => f.texto)).toEqual(["1 cita sin profesional", "1 cita de profesionales que ya no atienden"]);
  });

  it("una fila con cero no existe", () => {
    expect(filasFijas({ citasSinProfesional: 0, citasDeInactivos: 0 }, clinica)).toEqual([]);
    expect(filasFijas({ citasSinProfesional: 0, citasDeInactivos: 4 }, clinica).map((f) => f.clave)).toEqual(["ya-no-atienden"]);
  });
});

describe("075 S5 el panel vacío y el contador", () => {
  it("«Nada pendiente.» solo si la lista cargó y no hay nada de nada", () => {
    expect(panelVacio(null)).toBe(false); // sin datos (cargando o con error) nunca dice «Nada pendiente.»
    expect(panelVacio({ pendientes: [], citasSinProfesional: 0, citasDeInactivos: 0 })).toBe(true);
    expect(panelVacio({ pendientes: [], citasSinProfesional: 1, citasDeInactivos: 0 })).toBe(false);
    expect(panelVacio({ pendientes: [], citasSinProfesional: 0, citasDeInactivos: 2 })).toBe(false);
    expect(panelVacio({ pendientes: [pendiente()], citasSinProfesional: 0, citasDeInactivos: 0 })).toBe(false);
  });

  it("el número se pinta solo si hay algo", () => {
    expect(numeroDelContador(0)).toBeNull();
    expect(numeroDelContador(null)).toBeNull();
    expect(numeroDelContador(undefined)).toBeNull();
    expect(numeroDelContador(Number.NaN)).toBeNull();
    expect(numeroDelContador(-1)).toBeNull();
    expect(numeroDelContador(3)).toBe("3");
    expect(numeroDelContador(250)).toBe("99+");
  });
});

describe("075 S7 la fila, dibujada", () => {
  const dibujar = (p: PendienteDto, extra: { trabajando?: boolean; mensaje?: string | null } = {}) =>
    renderToStaticMarkup(createElement(FilaDePendiente, { pendiente: p, onResolver: () => undefined, ...extra }));

  it("un aviso pendiente dibuja sus tres botones y el chat apunta a su conversación", () => {
    const html = dibujar(pendiente());
    expect(html).toContain("Enviar aviso por WhatsApp");
    expect(html).toContain("Abrir chat");
    expect(html).toContain("Ya le avisé");
    expect(html).toContain('href="/inbox?conversation=cv_1"');
  });

  it("sin avisoDisponible no dibuja «Enviar aviso» y dice el motivo (no «Sin plantilla aprobada»)", () => {
    const html = dibujar(pendiente({ avisoDisponible: false, avisoMotivo: "Es una cita de prueba: no se avisa por WhatsApp" }));
    expect(html).not.toContain("Enviar aviso por WhatsApp");
    expect(html).toContain("Es una cita de prueba: no se avisa por WhatsApp");
    expect(html).not.toContain("Sin plantilla aprobada");
    expect(html).toContain("Ya le avisé");
  });

  it("ya intentado: el motivo y «Avísale por el chat.»", () => {
    const html = dibujar(pendiente({ avisoDisponible: false, avisoMotivo: MOTIVO_AVISO_YA_INTENTADO }));
    expect(html).toContain("Avísale por el chat.");
  });

  it("trabajando, ningún botón de la fila acepta otro clic", () => {
    const html = dibujar(pendiente(), { trabajando: true });
    const botones = html.match(/<button[^>]*>/g) ?? [];
    expect(botones.length).toBeGreaterThanOrEqual(2);
    for (const boton of botones) expect(boton).toContain("disabled");
  });

  it("lo que contestó el servidor se ve en la fila y reemplaza al texto de apoyo", () => {
    const html = dibujar(pendiente({ avisoDisponible: false, avisoMotivo: "x motivo" }), { mensaje: "No se envió el aviso: algo" });
    expect(html).toContain("No se envió el aviso: algo");
    expect(html).not.toContain("x motivo");
  });

  it("una solicitud dibuja «Resolver» y sus citas afectadas; un cambio aplicado, «Entendido»", () => {
    const solicitud = dibujar(
      pendiente({
        tipo: "solicitud_cambio",
        detalle: { tipo: "solicitud_cambio", resumen: "Dra. Ruiz: Deja el lunes.", afectadas: 2 },
      })
    );
    expect(solicitud).toContain("Resolver");
    expect(solicitud).toContain("2 citas afectadas");
    expect(solicitud).not.toContain("Ya le avisé");
    const aplicado = dibujar(pendiente({ tipo: "cambio_aplicado", detalle: { tipo: "cambio_aplicado", resumen: "Dra. Ruiz: Añade el sábado." } }));
    expect(aplicado).toContain("Entendido");
    expect(aplicado).not.toContain("Resolver");
  });
});
