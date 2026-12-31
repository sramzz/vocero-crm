import { describe, expect, it } from "vitest";
import {
  camposDePlantilla,
  faltantes,
  renderBody,
  valoresIniciales,
  vistaPrevia,
} from "@/lib/templates";

/** 081 — Los huecos de una plantilla: cómo se llaman, con qué empiezan y cómo se ven. */

const CITA = "Hola {{1}}, te escribimos por tu cita.\n\nTu cita es el {{2}} a las {{3}}.";

describe("camposDePlantilla · el nombre", () => {
  it("081 P2 el hueco tras el saludo es el nombre de la persona", () => {
    const campos = camposDePlantilla(CITA);
    expect(campos.map((c) => c.etiqueta)).toEqual(["Nombre de la persona", "Dato 2", "Dato 3"]);
    expect(campos[0]).toEqual({
      n: 1,
      esNombre: true,
      etiqueta: "Nombre de la persona",
      pista: null,
    });
  });

  it.each([
    "hola",
    "HOLA",
    "Buenas",
    "Buenos días",
    "BUENOS DÍAS",
    "buenos dias",
    "Buenas tardes",
    "Buenas noches",
    "Estimado",
    "Estimada",
    "Apreciado",
    "Apreciada",
    "Querido",
    "Querida",
    "Señor",
    "SEÑOR",
    "senor",
    "Señora",
    "Sr.",
    "Sra.",
    "Don",
    "Doña",
    "DOÑA",
    "Hi",
    "Hello",
    "Dear",
  ])("tras «%s» el hueco es el nombre", (saludo) => {
    expect(camposDePlantilla(`${saludo} {{1}}, te esperamos.`)[0]?.esNombre).toBe(true);
  });

  it.each(["¡Hola, {{1}}!", "Hola *{{1}}*, ¿qué tal?", "Hola ¡{{1}}!", "Hola{{1}}", "Ey, hola {{ 1 }}."])(
    "entre el saludo y el hueco caben espacios, comas, ¡ y *: «%s»",
    (texto) => {
      expect(camposDePlantilla(texto)[0]?.esNombre).toBe(true);
    }
  );

  it.each([
    "Caracola {{1}} te espera.", // termina en «hola» solo a medias
    "Hola. {{1}} tiene cita.",
    "Hola a {{1}} de parte de todos.",
    "Se lo dije al condon {{1}}.",
    "Hola\n{{1}} tiene cita.",
  ])("no se confunde con «%s»", (texto) => {
    expect(camposDePlantilla(texto)[0]?.esNombre).toBe(false);
  });

  it("solo un campo es el nombre: el de número más bajo", () => {
    const campos = camposDePlantilla("Hola {{2}}, saludos. Estimada {{1}}, te esperamos.");
    expect(campos.map((c) => c.esNombre)).toEqual([true, false]);
  });

  it("081 P2 un hueco repetido es un solo campo", () => {
    const campos = camposDePlantilla("Hola {{1}}. Gracias, {{1}}: nos vemos el {{2}}.");
    expect(campos.map((c) => c.n)).toEqual([1, 2]);
    expect(campos[0]?.esNombre).toBe(true);
  });

  it("081 P3 sin saludo ningún hueco es el nombre", () => {
    const campos = camposDePlantilla("Recordatorio: {{1}} tiene cita el {{2}}.");
    expect(campos.some((c) => c.esNombre)).toBe(false);
    expect(campos.map((c) => c.etiqueta)).toEqual(["Dato 1", "Dato 2"]);
  });

  it("sin huecos no hay campos", () => {
    expect(camposDePlantilla("Hola, te esperamos.")).toEqual([]);
    expect(camposDePlantilla("")).toEqual([]);
  });
});

describe("camposDePlantilla · la pista", () => {
  it("081 P3 los demás huecos son Dato N con su pista", () => {
    const campos = camposDePlantilla("Tu cita es el {{2}} a las {{3}}. Hola {{1}}");
    expect(campos[1]).toMatchObject({ etiqueta: "Dato 2", pista: "Va después de “Tu cita es el”" });
    expect(campos[2]).toMatchObject({ etiqueta: "Dato 3", pista: "Va después de “a las”" });
    expect(camposDePlantilla("Recordatorio: {{1}} tiene cita pendiente.")[0]?.pista).toBe(
      "Va antes de “tiene cita pendiente”"
    );
  });

  it("081 P3 la pista no cruza otro hueco ni un signo de corte", () => {
    // Otro hueco, antes y después.
    expect(camposDePlantilla("Cita {{1}} {{2}} mañana").map((c) => c.pista)).toEqual([
      "Va después de “Cita”",
      "Va antes de “mañana”",
    ]);
    expect(camposDePlantilla("{{1}} {{2}}").map((c) => c.pista)).toEqual([null, null]);
    // Cada signo de corte, y la línea nueva.
    for (const corte of [".", "!", "?", ":", "\n"]) {
      expect(camposDePlantilla(`Te esperamos${corte} {{1}} en la sede`)[0]?.pista).toBe(
        "Va antes de “en la sede”"
      );
      expect(camposDePlantilla(`{{1}}${corte} en la sede`)[0]?.pista).toBeNull();
    }
  });

  it("como mucho cuatro palabras, sin la puntuación de los extremos", () => {
    expect(camposDePlantilla("Te confirmamos, con gusto, tu cita («{{1}}»)")[0]?.pista).toBe(
      "Va después de “con gusto, tu cita”"
    );
    expect(camposDePlantilla("{{1}}, la sede de siempre está abierta")[0]?.pista).toBe(
      "Va antes de “la sede de siempre”"
    );
  });
});

describe("valoresIniciales", () => {
  it("pone el primer nombre en su campo y deja vacío el resto", () => {
    expect(valoresIniciales(camposDePlantilla(CITA), "Persona Prueba")).toEqual(["Persona", "", ""]);
  });

  it("081 P7 un nombre sin letras deja el campo vacío", () => {
    const campos = camposDePlantilla(CITA);
    expect(valoresIniciales(campos, "+57 300 000 0000")).toEqual(["", "", ""]);
    expect(valoresIniciales(campos, "bsuid:abc")).toEqual(["", "", ""]);
    expect(valoresIniciales(campos, null)).toEqual(["", "", ""]);
  });
});

describe("vistaPrevia", () => {
  it("081 P1 la vista previa conserva los saltos de línea", () => {
    const campos = camposDePlantilla(CITA);
    expect(vistaPrevia(CITA, [" Persona ", "", "3 p. m."], campos)).toEqual([
      { tipo: "texto", texto: "Hola " },
      { tipo: "valor", n: 1, texto: "Persona" },
      { tipo: "texto", texto: ", te escribimos por tu cita.\n\nTu cita es el " },
      { tipo: "falta", n: 2, etiqueta: "Dato 2" },
      { tipo: "texto", texto: " a las " },
      { tipo: "valor", n: 3, texto: "3 p. m." },
      { tipo: "texto", texto: "." },
    ]);
  });

  it("con todo lleno dice lo mismo que renderBody", () => {
    const valores = ["Persona", "lunes", "3 p. m."];
    const leido = vistaPrevia(CITA, valores, camposDePlantilla(CITA))
      .map((t) => (t.tipo === "falta" ? "" : t.texto))
      .join("");
    expect(leido).toBe(renderBody(CITA, valores));
  });

  it("sin huecos es el texto entero", () => {
    expect(vistaPrevia("Te esperamos.", [], [])).toEqual([{ tipo: "texto", texto: "Te esperamos." }]);
  });
});

describe("faltantes", () => {
  it("081 P5 faltantes lista los huecos vacíos", () => {
    const campos = camposDePlantilla(CITA);
    expect(faltantes(campos, ["Persona", "  ", ""]).map((c) => c.etiqueta)).toEqual(["Dato 2", "Dato 3"]);
    expect(faltantes(campos, []).map((c) => c.n)).toEqual([1, 2, 3]);
    expect(faltantes(campos, ["a", "b", "c"])).toEqual([]);
  });
});
