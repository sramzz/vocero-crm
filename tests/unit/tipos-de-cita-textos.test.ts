import { describe, expect, it } from "vitest";
import { textoDelDetalleDelTipo, textoDelMotivo, textoHabitual, textoSesiones } from "@/lib/agenda-profesionales";

/** 079 — Los textos que ve el equipo al agendar: el detalle del tipo y el porqué de cada doctor. */

describe("lo que cuesta y cuántas sesiones lleva", () => {
  it("079 TC2 una sesión se dice en singular", () => {
    expect(textoSesiones(1)).toBe("1 sesión");
    expect(textoSesiones(2)).toBe("2 sesiones");
    expect(textoSesiones(99)).toBe("99 sesiones");
  });

  it("079 TC1 el detalle junta el precio y las sesiones, y falta lo que no se sabe", () => {
    const precio = /^Precio: .*1,800,000\.00/;
    expect(textoDelDetalleDelTipo({ precioCentavos: 180_000_000, sesiones: 2 }, "COP")).toMatch(new RegExp(`${precio.source} · 2 sesiones$`));
    expect(textoDelDetalleDelTipo({ precioCentavos: 180_000_000, sesiones: null }, "COP")).toMatch(new RegExp(`${precio.source}$`));
    expect(textoDelDetalleDelTipo({ sesiones: 1 }, "COP")).toBe("1 sesión");
    // Gratis no es lo mismo que sin precio.
    expect(textoDelDetalleDelTipo({ precioCentavos: 0 }, "COP")).toMatch(/^Precio: .*0\.00$/);
    expect(textoDelDetalleDelTipo({ precioCentavos: null, sesiones: null }, "COP")).toBeNull();
    expect(textoDelDetalleDelTipo({}, "COP")).toBeNull();
  });
});

describe("textoDelMotivo", () => {
  const profesional = { nombre: "Dra. Ruiz" };

  it("079 PF6 cada motivo tiene su texto", () => {
    const casos: [string, string | null | undefined, string][] = [
      ["pedido", null, "Se ofrece a Dra. Ruiz porque lo elegiste."],
      ["habitual", "asistio", "Se ofrece a Dra. Ruiz porque le atendió la última vez."],
      ["habitual", null, "Se ofrece a Dra. Ruiz porque le atendió la última vez."],
      ["habitual", "otra_cosa", "Se ofrece a Dra. Ruiz porque le atendió la última vez."],
      ["habitual", "ultima_cita", "Se ofrece a Dra. Ruiz porque tuvo con esa persona su última cita."],
      ["unico", undefined, "Se ofrece a Dra. Ruiz porque nadie más lo atiende."],
      ["orden", undefined, "Se ofrece a Dra. Ruiz porque va primero en el orden."],
      ["menos_citas", undefined, "Se ofrece a Dra. Ruiz porque tiene menos citas ese día."],
      ["azar", undefined, "Se ofrece a Dra. Ruiz porque le tocó al azar."],
      ["reparto", undefined, "Se ofrece a Dra. Ruiz porque le tocó en el reparto."],
    ];
    for (const [motivo, origen, texto] of casos) expect(textoDelMotivo({ motivo, profesional }, origen)).toBe(texto);
    // El origen es del habitual: no cambia los demás.
    expect(textoDelMotivo({ motivo: "orden", profesional }, "ultima_cita")).toBe(casos[6]![2]);
  });

  it("sin doctor, sin motivo o con uno que no se conoce no se dice nada", () => {
    expect(textoDelMotivo({ motivo: "orden" }, null)).toBeNull();
    expect(textoDelMotivo({ profesional }, null)).toBeNull();
    for (const motivo of ["loteria", "toString"]) expect(textoDelMotivo({ motivo, profesional }, null)).toBeNull();
  });
});

describe("textoHabitual", () => {
  const preferido = { id: "prof_1", nombre: "Dr. Gómez", motivo: "habitual" };

  it("079 PF2 la línea del habitual nombra la última cita", () => {
    expect(textoHabitual({ ...preferido, origen: "ultima_cita" }, false))
      .toBe("Se ofrece primero a Dr. Gómez, con quien tuvo su última cita.");
    for (const p of [preferido, { ...preferido, origen: "asistio" }, { ...preferido, origen: null }]) {
      expect(textoHabitual(p, false)).toBe("Se ofrece primero a Dr. Gómez, que le atendió la última vez.");
    }
    expect(textoHabitual({ ...preferido, origen: "ultima_cita" }, true)).toBeNull();
  });
});
