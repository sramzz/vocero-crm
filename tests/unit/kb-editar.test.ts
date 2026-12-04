import { beforeEach, describe, expect, it, vi } from "vitest";
import { validarCambioKb } from "@/server/kb/editar";

describe("validarCambioKb (069 · B01)", () => {
  it("P/R: acepta solo la pregunta, solo la respuesta o ambas, recortadas", () => {
    expect(validarCambioKb("qa", { question: "  ¿A qué hora abren?  " })).toEqual({
      ok: true, cambio: { kind: "qa", question: "¿A qué hora abren?" },
    });
    expect(validarCambioKb("qa", { answer: "A las 9" }).ok).toBe(true);
    expect(validarCambioKb("qa", { question: "a", answer: "b" }).ok).toBe(true);
  });

  it("P/R: vacío, cuerpo vacío o `content` dan error", () => {
    expect(validarCambioKb("qa", { question: "   " }).ok).toBe(false);
    expect(validarCambioKb("qa", { answer: "" }).ok).toBe(false);
    expect(validarCambioKb("qa", {}).ok).toBe(false);
    expect(validarCambioKb("qa", { content: "x" }).ok).toBe(false);
    expect(validarCambioKb("qa", { question: "x", content: "y" }).ok).toBe(false);
  });

  it("bloque: solo `content`, no vacío; P/R o campos ajenos dan error", () => {
    expect(validarCambioKb("block", { content: " Horario " })).toEqual({
      ok: true, cambio: { kind: "block", content: "Horario" },
    });
    expect(validarCambioKb("block", { content: " " }).ok).toBe(false);
    expect(validarCambioKb("block", { question: "x" }).ok).toBe(false);
    expect(validarCambioKb("block", { content: "x", kind: "qa" }).ok).toBe(false);
    expect(validarCambioKb("block", null).ok).toBe(false);
  });

  it("respeta los topes de longitud", () => {
    expect(validarCambioKb("qa", { question: "x".repeat(501) }).ok).toBe(false);
    expect(validarCambioKb("qa", { answer: "x".repeat(4001) }).ok).toBe(false);
    expect(validarCambioKb("block", { content: "x".repeat(8001) }).ok).toBe(false);
  });
});

const estado = vi.hoisted(() => ({
  permiso: "organizacion" as string,
  kind: "qa" as "qa" | "block" | null,
  sets: [] as unknown[],
}));

vi.mock("@/lib/auth/session", () => ({
  UnauthorizedError: class UnauthorizedError extends Error {},
  requireSession: async () => ({
    organizationId: "org_a",
    politica: { "agente.conocimiento.editar": estado.permiso },
  }),
}));

vi.mock("@/lib/db", () => {
  const cadena = (resultado: () => unknown) => {
    const c: Record<string, unknown> = {};
    for (const m of ["from", "set", "where"]) c[m] = (...a: unknown[]) => {
      if (m === "set") estado.sets.push(a[0]);
      return c;
    };
    c.returning = async () => resultado();
    c.then = (ok: (v: unknown) => unknown) => Promise.resolve(resultado()).then(ok);
    return c;
  };
  return {
    schema: { kbEntry: { organizationId: "o", id: "i", kind: "k" } },
    getDb: () => ({
      select: () => cadena(() => (estado.kind ? [{ kind: estado.kind }] : [])),
      update: () => cadena(() => [{ id: "kb_1", kind: estado.kind }]),
    }),
  };
});

describe("PATCH /api/kb/[id] (069 · B01)", () => {
  beforeEach(() => {
    estado.permiso = "organizacion";
    estado.kind = "qa";
    estado.sets = [];
  });

  async function patch(body: unknown) {
    const { PATCH } = await import("@/app/api/kb/[id]/route");
    const req = new Request("http://x/api/kb/kb_1", { method: "PATCH", body: JSON.stringify(body) });
    return PATCH(req, { params: Promise.resolve({ id: "kb_1" }) });
  }

  it("sin permiso: 403 sin escribir", async () => {
    estado.permiso = "ninguno";
    expect((await patch({ question: "x" })).status).toBe(403);
    expect(estado.sets).toHaveLength(0);
  });

  it("entrada inexistente: 404", async () => {
    estado.kind = null;
    expect((await patch({ question: "x" })).status).toBe(404);
  });

  it("contenido vacío o de otro tipo: 422 sin escribir", async () => {
    expect((await patch({ question: " " })).status).toBe(422);
    expect((await patch({ content: "x" })).status).toBe(422);
    estado.kind = "block";
    expect((await patch({ question: "x" })).status).toBe(422);
    expect(estado.sets).toHaveLength(0);
  });

  it("válido: 200 y solo escribe los campos del tipo", async () => {
    expect((await patch({ question: "Nueva" })).status).toBe(200);
    expect(estado.sets[0]).toMatchObject({ question: "Nueva" });
    expect(estado.sets[0]).not.toHaveProperty("kind");
    expect(estado.sets[0]).not.toHaveProperty("answer");
  });
});
