import { describe, expect, it } from "vitest";
import { textoDelDetalleDelTipo, textoSesiones } from "@/lib/agenda-profesionales";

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
