import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ContactPanel } from "@/components/inbox/contact-panel";
import { trasLeerNotas } from "@/components/inbox/use-notas-contacto";
import type { ConversationDto } from "@/lib/types";

/**
 * 070 — Las notas del contacto no se pueden pisar: sin haber leído lo guardado,
 * ni se escriben ni se guardan. Que el panel lo cumpla con lecturas de verdad lo
 * prueba el guion E2E (`bajaSinCarreras`).
 */

/** Dibujado en el servidor no corren efectos: el estado de la lectura se pone a mano. */
const lectura = vi.hoisted(() => ({ como: null as null | { texto: string | null; fallo: boolean } }));
vi.mock("@/components/inbox/use-notas-contacto", async (original) => {
  const real = await original<typeof import("@/components/inbox/use-notas-contacto")>();
  return {
    ...real,
    useNotasDelContacto: (contactId: string) => {
      const notas = real.useNotasDelContacto(contactId);
      return { ...notas, ...lectura.como };
    },
  };
});

const HILO = {
  id: "cv_1",
  contact: { id: "ct_1", name: "Ana Pérez", phone: "573000000001", notes: null, stageName: null, archivedAt: null },
  aiEnabled: true,
  handoffAt: null,
  handoffReason: null,
} as unknown as ConversationDto;

function dibujar() {
  const html = renderToStaticMarkup(
    createElement(ContactPanel, {
      conversation: HILO,
      agendaActiva: false,
      onPatchConversation: async () => null,
      onClose: () => {},
    })
  );
  const campo = /<textarea[^>]*placeholder="Lo fijo del cliente[^>]*>([^<]*)<\/textarea>/.exec(html);
  const boton = /<button[^>]*>Guardar notas del contacto<\/button>/.exec(html)?.[0] ?? "";
  return { html, campo: campo?.[0] ?? "", texto: campo?.[1], boton };
}

// El atributo, no las clases: las del campo y el botón ya traen «disabled:…».
const BLOQUEADO = /\sdisabled=""/;
const AVISO = "No pudimos cargar el contacto";

beforeEach(() => {
  lectura.como = null;
});

describe("070 panel del contacto: las notas y la lectura del contacto", () => {
  it("mientras carga no se escriben ni se guardan, y todavía no se habla de fallo", () => {
    const { html, campo, boton } = dibujar();

    expect(campo).toMatch(BLOQUEADO);
    expect(boton).toMatch(BLOQUEADO);
    expect(html).not.toContain(AVISO);
  });

  it("si la lectura falló siguen bloqueadas y el panel lo dice", () => {
    lectura.como = { texto: null, fallo: true };

    const { html, campo, boton } = dibujar();

    expect(campo).toMatch(BLOQUEADO);
    expect(boton).toMatch(BLOQUEADO);
    expect(html).toContain(AVISO);
  });

  it.each(["Paga en efectivo", ""])("leídas («%s»), se pueden editar y guardar", (guardadas) => {
    lectura.como = { texto: guardadas, fallo: false };

    const { html, campo, texto, boton } = dibujar();

    expect(texto).toBe(guardadas);
    expect(campo).not.toMatch(BLOQUEADO);
    expect(boton).not.toMatch(BLOQUEADO);
    expect(html).not.toContain(AVISO);
  });
});

describe("070 trasLeerNotas: qué queda después de leer el contacto", () => {
  const SIN_LEER = { contactId: "ct_1", texto: null, fallo: false };
  const LEIDAS = { contactId: "ct_1", texto: "Paga en efectivo", fallo: false };

  it.each([
    ["no llegó nada", null],
    ["llegó sin contacto", undefined],
  ])("si la lectura falló (%s) sigue sin saberse qué hay guardado", (_caso, contacto) => {
    expect(trasLeerNotas(SIN_LEER, "ct_1", contacto)).toEqual({ ...SIN_LEER, fallo: true });
  });

  it.each([
    [{ notes: "Paga en efectivo" }, "Paga en efectivo"],
    [{ notes: null }, ""],
  ])("una lectura buena trae lo guardado, también después de un fallo", (contacto, texto) => {
    expect(trasLeerNotas(SIN_LEER, "ct_1", contacto)).toEqual({ contactId: "ct_1", texto, fallo: false });
    expect(trasLeerNotas({ ...SIN_LEER, fallo: true }, "ct_1", contacto)).toEqual({ contactId: "ct_1", texto, fallo: false });
  });

  it.each([
    ["otra buena", { notes: "Otra cosa" }],
    ["una fallida", null],
  ])("ya leídas, releer (%s) no pisa lo que se esté escribiendo", (_caso, contacto) => {
    expect(trasLeerNotas(LEIDAS, "ct_1", contacto)).toBe(LEIDAS);
  });

  it("lo que llega de un contacto que ya no se mira no cuenta", () => {
    expect(trasLeerNotas(SIN_LEER, "ct_anterior", { notes: "De otra persona" })).toBe(SIN_LEER);
    expect(trasLeerNotas(SIN_LEER, "ct_anterior", null)).toBe(SIN_LEER);
  });
});
