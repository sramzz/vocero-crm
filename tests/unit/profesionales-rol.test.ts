import { describe, expect, it } from "vitest";
import { appNavGroups, settingsSections } from "@/lib/nav";
import { esSoloProfesional } from "@/lib/auth/roles";

/**
 * 075 · T49 — La cuenta del doctor no ve nada que no sea suyo.
 *
 * El menú se afirma sobre el modelo (`appNavGroups`), sin dibujar nada. Las
 * rutas cerradas (T49d) se agregan al final de este archivo.
 */

const hrefs = (groups: { items: { href: string }[] }[]) =>
  groups.flatMap((g) => g.items.map((i) => i.href));
const labels = (groups: { items: { label: string }[] }[]) =>
  groups.flatMap((g) => g.items.map((i) => i.label));

describe("075 P1 el menú de la cuenta profesional", () => {
  it("con la bandera: exactamente Mis citas y Mi disponibilidad, en un solo grupo", () => {
    const groups = appNavGroups({ agenda: true, profesionales: true, role: "profesional" });
    expect(groups).toHaveLength(1);
    expect(groups[0]!.items.map((i) => [i.label, i.href])).toEqual([
      ["Mis citas", "/bookings"],
      ["Mi disponibilidad", "/bookings/disponibilidad"],
    ]);
    for (const item of groups[0]!.items) {
      expect(item.icon).toBeDefined();
      expect(item.badge).toBeUndefined();
    }
  });

  it("no lleva Bandeja, Pipeline, Contactos, Resultados, Agente, Laboratorio ni la guía", () => {
    const todos = hrefs(
      appNavGroups({ agenda: true, profesionales: true, role: "profesional" })
    );
    for (const cerrada of [
      "/inbox",
      "/pipeline",
      "/contacts",
      "/results",
      "/agent",
      "/lab",
      "/onboarding",
      "/settings",
      "/settings/team",
    ]) {
      expect(todos).not.toContain(cerrada);
    }
  });

  it("sin la bandera de profesionales: ninguna entrada (ni con la agenda encendida)", () => {
    expect(appNavGroups({ agenda: true, profesionales: false, role: "profesional" })).toEqual([]);
    expect(appNavGroups({ agenda: true, role: "profesional" })).toEqual([]);
    expect(appNavGroups({ role: "profesional" })).toEqual([]);
  });

  it("la bandera de profesionales basta: `profesionalesEnabled()` ya exige la agenda", () => {
    expect(labels(appNavGroups({ profesionales: true, role: "profesional" }))).toEqual([
      "Mis citas",
      "Mi disponibilidad",
    ]);
  });

  it("settingsSections con el rol: []", () => {
    expect(settingsSections({ role: "profesional" })).toEqual([]);
    expect(
      settingsSections({
        agenda: true,
        profesionales: true,
        sedes: true,
        atribucion: true,
        instagram: true,
        messenger: true,
        tiktok: true,
        role: "profesional",
      })
    ).toEqual([]);
  });

  it("ningún otro rol cambia: la opción nueva no los toca", () => {
    for (const role of ["owner", "admin", "member", "supervisor", null, undefined]) {
      for (const agenda of [false, true]) {
        const sin = appNavGroups({ agenda, role });
        const con = appNavGroups({ agenda, profesionales: true, role });
        expect(labels(con)).toEqual(labels(sin));
        expect(hrefs(con)).toEqual(hrefs(sin));
      }
    }
    // Y el menú de un operador sigue siendo el de hoy.
    expect(labels(appNavGroups({ agenda: true, profesionales: true, role: "member" }))).toEqual([
      "Bandeja",
      "Pipeline",
      "Contactos",
      "Citas",
      "Resultados",
    ]);
  });

  it("settingsSections de otro rol no cambia: un operador sigue viendo Apariencia", () => {
    const secciones = settingsSections({ role: "member" });
    expect(secciones.flatMap((s) => s.links.map((l) => l.label))).toContain("Apariencia");
  });
});

describe("075 P1 esSoloProfesional", () => {
  it("solo el rol `profesional`", () => {
    expect(esSoloProfesional("profesional")).toBe(true);
    for (const role of ["owner", "admin", "member", "supervisor", "", null, undefined]) {
      expect(esSoloProfesional(role)).toBe(false);
    }
  });
});
