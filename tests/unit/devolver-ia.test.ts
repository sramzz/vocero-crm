import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TrabajoHilo } from "@/components/inbox/trabajo-hilo";
import type { ConversationDto } from "@/lib/types";
import { cambioTrabajoSchema } from "@/server/trabajo/operar";

/**
 * 068 — «Devolver a la IA»: suelta la conversación y deja al agente contestando.
 * Que de verdad quede así lo prueba `scripts/e2e-roles-sedes.mjs`.
 */

const hilo = (cambios: Partial<ConversationDto>) => ({
  id: "cv_1", contact: { id: "ct_1", name: "Ana" }, aiEnabled: false, handoffAt: "2026-12-17T15:00:00.000Z",
  soloHistorial: false, tramo: { id: "tr_1", sedeId: "sd_1", phoneNumberId: null },
  trabajo: { estado: "atencion", propio: true, version: 3, responsable: "Eva" },
  ...cambios,
}) as unknown as ConversationDto;

const dibujar = (cambios: Partial<ConversationDto>) =>
  renderToStaticMarkup(createElement(TrabajoHilo, {
    hilo: hilo(cambios), mensajes: [], agendaActiva: false, enEncabezado: true,
    puedeAsignar: true, puedeRecepcion: false, actualizar: () => {},
  }));

describe("068 «Devolver a la IA»", () => {
  it("se ofrece a quien lleva la conversación, junto a «Finalizar atención»", () => {
    const html = dibujar({});
    expect(html).toContain("Devolver a la IA");
    expect(html).toContain("Finalizar atención");
  });

  it("a nadie más", () => {
    expect(dibujar({ trabajo: { estado: "atencion", propio: false, version: 3, responsable: "Luis" } as never }))
      .not.toContain("Devolver a la IA");
  });

  it("devuelta, dice que la lleva la IA; finalizada, que la atención terminó", () => {
    const trabajo = { estado: "finalizado", propio: false, version: 4, responsable: null } as never;
    expect(dibujar({ trabajo, aiEnabled: true, handoffAt: null })).toContain("En atención con IA");
    expect(dibujar({ trabajo })).toContain("Atención finalizada");
  });

  it("la acción exige la versión que se vio", () => {
    expect(cambioTrabajoSchema.safeParse({ accion: "devolver_ia", version: 3 }).success).toBe(true);
    expect(cambioTrabajoSchema.safeParse({ accion: "devolver_ia" }).success).toBe(false);
  });
});
