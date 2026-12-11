import { describe, expect, it } from "vitest";
import { hostOf, sameWebhookPath } from "@/server/whatsapp/connect";
import {
  CODIGOS_DE_LLAMADAS,
  EXPLICACIONES,
  TEXTOS,
  clasificarRuta,
  etiquetaNombre,
  etiquetaPlantillas,
  informeEnTexto,
  leerSalud,
  plantillasFaltantes,
  veredictoEntrantes,
  veredictoEnvios,
  veredictoPlantillas,
  type AppSuscrita,
  type CuentaRevisada,
  type Diagnostico,
  type Lectura,
  type PlantillasDeCuenta,
  type Ruta,
  type Salud,
} from "@/lib/revisar-meta";

/**
 * 074 — Lo puro de «Revisar la conexión con Meta»: clasificar una URL sin
 * soltarla, leer `health_status`, comparar plantillas, los tres veredictos
 * (una prueba por paso numerado del plan: el orden ES la regla) y el informe.
 */

const PROPIA = "/api/webhooks/wa/verify-token-xyz";
const clasificar = (url: unknown) => clasificarRuta(url, PROPIA, sameWebhookPath, hostOf);

// Las dos respuestas del caso de Oral 10, con los IDs cambiados.
const BLOQUEADA = {
  health_status: {
    can_send_message: "BLOCKED",
    entities: [
      {
        entity_type: "WABA",
        id: "900000000000001",
        can_send_message: "BLOCKED",
        errors: [
          {
            error_code: 141006,
            error_description:
              "There is an error with the payment method. This will block business initiated conversations.",
            possible_solution:
              "There was an error with your payment method. Please add a new payment method to the account.",
          },
        ],
      },
      { entity_type: "BUSINESS", id: "900000000000002", can_send_message: "AVAILABLE" },
      { entity_type: "APP", id: "900000000000003", can_send_message: "AVAILABLE" },
    ],
  },
};
const LIMITADA = {
  health_status: {
    can_send_message: "LIMITED",
    entities: [
      {
        entity_type: "PHONE_NUMBER",
        id: "900000000000004",
        can_send_message: "LIMITED",
        can_receive_call_sip: "BLOCKED",
        errors: [
          {
            error_code: 138024,
            error_description: "WhatsApp Business calling cannot use SIP because it is not enabled",
            possible_solution: "Configure SIP using {PHONE_NUMBER_ID}/settings API",
          },
        ],
        additional_info: [
          "Your display name has not been approved yet. Your message limit will increase after the display name is approved.",
        ],
      },
      { entity_type: "WABA", id: "900000000000005", can_send_message: "AVAILABLE" },
    ],
  },
};

describe("clasificarRuta", () => {
  it("vacío, null, indefinido o no-texto → ninguna", () => {
    expect(clasificar("")).toEqual({ tipo: "ninguna" });
    expect(clasificar("   ")).toEqual({ tipo: "ninguna" });
    expect(clasificar(null)).toEqual({ tipo: "ninguna" });
    expect(clasificar(undefined)).toEqual({ tipo: "ninguna" });
    expect(clasificar(42)).toEqual({ tipo: "ninguna" });
  });
  it("misma ruta, aunque cambie el dominio → este_crm", () => {
    expect(clasificar(`https://crm.ejemplo.test${PROPIA}`)).toEqual({ tipo: "este_crm" });
    expect(clasificar(`https://otro-dominio.test${PROPIA}`)).toEqual({ tipo: "este_crm" });
  });
  it("otra ruta → otro, solo con el host", () => {
    const r = clasificar("https://otro.ejemplo/hook/SECRETO123");
    expect(r).toEqual({ tipo: "otro", host: "otro.ejemplo" });
    expect(JSON.stringify(r)).not.toContain("SECRETO123");
  });
  it("texto que no es URL → otro, sin soltar el texto", () => {
    expect(clasificar("esto no es una url")).toEqual({ tipo: "otro", host: "URL no válida" });
  });
});

describe("leerSalud", () => {
  it("la respuesta BLOCKED: bloqueada, con el 141006 y su explicación", () => {
    const s = leerSalud(BLOQUEADA);
    expect(s.puedeEnviar).toBe("BLOCKED");
    expect(s.errores).toHaveLength(1);
    expect(s.errores[0]).toMatchObject({ codigo: 141006, entidad: "WABA" });
    expect(s.errores[0]!.explicacion).toBe(EXPLICACIONES[141006]);
    expect(s.llamadas).toEqual([]);
  });
  it("la respuesta LIMITED: el 138024 va a llamadas y no a errores, y trae el aviso", () => {
    const s = leerSalud(LIMITADA);
    expect(s.puedeEnviar).toBe("LIMITED");
    expect(s.errores).toEqual([]);
    expect(s.llamadas).toHaveLength(1);
    expect(s.llamadas[0]!.codigo).toBe(138024);
    expect(CODIGOS_DE_LLAMADAS.has(138024)).toBe(true);
    expect(s.avisos).toHaveLength(1);
    expect(s.avisos[0]).toContain("display name");
  });
  it("tolera null, {} y formas raras sin lanzar", () => {
    const vacia: Salud = { puedeEnviar: null, errores: [], llamadas: [], avisos: [] };
    expect(leerSalud(null)).toEqual(vacia);
    expect(leerSalud({})).toEqual(vacia);
    expect(leerSalud("texto")).toEqual(vacia);
    expect(leerSalud({ health_status: { can_send_message: "RARO", entities: "no" } })).toEqual(vacia);
    expect(
      leerSalud({ health_status: { entities: [null, 3, { errors: "x" }, { errors: [null, 7] }] } })
    ).toEqual(vacia);
  });
  it("un error repetido (mismo código y entidad) se cuenta una vez", () => {
    const e = { error_code: 141006, error_description: "x" };
    const s = leerSalud({
      health_status: {
        can_send_message: "BLOCKED",
        entities: [
          { entity_type: "WABA", errors: [e, e] },
          { entity_type: "WABA", errors: [e] },
          { entity_type: "BUSINESS", errors: [e] },
        ],
      },
    });
    expect(s.errores.map((x) => x.entidad)).toEqual(["WABA", "BUSINESS"]);
  });
  it("additional_info como texto o como arreglo, sin repetir", () => {
    const s = leerSalud({
      health_status: {
        entities: [
          { additional_info: "uno" },
          { additional_info: ["uno", "dos", 3] },
        ],
      },
    });
    expect(s.avisos).toEqual(["uno", "dos"]);
  });
});

describe("plantillasFaltantes", () => {
  it("el mismo nombre con otro idioma cuenta como faltante", () => {
    const f = plantillasFaltantes(
      [{ name: "a", language: "es" }],
      [{ name: "a", language: "en" }]
    );
    expect(f).toEqual([{ name: "a", language: "es" }]);
  });
  it("conserva el orden del CRM y solo devuelve las que faltan", () => {
    const f = plantillasFaltantes(
      [
        { name: "c", language: "es" },
        { name: "a", language: "es" },
        { name: "b", language: "es" },
      ],
      [{ name: "a", language: "es" }]
    );
    expect(f.map((p) => p.name)).toEqual(["c", "b"]);
  });
});

// ── Armado de cuentas para los veredictos ──

const ok = <T,>(valor: T): Lectura<T> => ({ ok: true, valor });
const mal = (error = "Meta no respondió."): { ok: false; error: string } => ({ ok: false, error });
const salud = (puedeEnviar: Salud["puedeEnviar"]): Salud => ({
  puedeEnviar,
  errores: [],
  llamadas: [],
  avisos: [],
});
const app = (ruta: Ruta): AppSuscrita => ({ id: "1", nombre: "Vocero", ruta });
const lista = (faltan: string[] = []): PlantillasDeCuenta => ({
  tipo: "lista",
  aprobadas: 2,
  faltan: faltan.map((name) => ({ name, language: "es" })),
});

function cuenta(p: Partial<CuentaRevisada> & Pick<CuentaRevisada, "papel">): CuentaRevisada {
  return {
    id: p.papel === "whatsapp" ? "111" : p.papel === "mensajes" ? "222" : "333",
    info: ok({ nombre: "Cuenta", moneda: "USD" }),
    suscripciones: ok([app({ tipo: "ninguna" })]),
    salud: ok(salud("AVAILABLE")),
    plantillas: ok(lista()),
    ...p,
  };
}

const este: Lectura<Ruta> = ok({ tipo: "este_crm" });
const ninguna: Lectura<Ruta> = ok({ tipo: "ninguna" });

describe("veredictoEntrantes", () => {
  const conApp = (r: Ruta) => cuenta({ papel: "whatsapp", suscripciones: ok([app(r)]) });

  it("1. no se pudo leer el override → desconocido (aunque no haya suscripciones)", () => {
    const c = cuenta({ papel: "whatsapp", suscripciones: ok([]) });
    expect(veredictoEntrantes(mal(), [c])).toEqual({ tipo: "desconocido" });
  });
  it("2. ninguna cuenta con apps y ninguna lectura falló → sin_suscripcion (gana al override)", () => {
    const a = cuenta({ papel: "whatsapp", suscripciones: ok([]) });
    const b = cuenta({ papel: "mensajes", suscripciones: ok([]) });
    expect(veredictoEntrantes(este, [a, b])).toEqual({ tipo: "sin_suscripcion" });
  });
  it("2b. con una lectura fallida no es sin_suscripcion", () => {
    const a = cuenta({ papel: "whatsapp", suscripciones: ok([]) });
    const b = cuenta({ papel: "mensajes", suscripciones: mal() });
    expect(veredictoEntrantes(ninguna, [a, b])).toEqual({ tipo: "desconocido" });
  });
  it("3. override del número a este CRM → ok", () => {
    expect(veredictoEntrantes(este, [conApp({ tipo: "ninguna" })])).toEqual({ tipo: "ok" });
  });
  it("4. override del número a otro host → otro_destino con el host", () => {
    const r = ok<Ruta>({ tipo: "otro", host: "otro.ejemplo" });
    expect(veredictoEntrantes(r, [conApp({ tipo: "este_crm" })])).toEqual({
      tipo: "otro_destino",
      host: "otro.ejemplo",
    });
  });
  it("5. sin override de número y una suscripción a este CRM → ok", () => {
    expect(veredictoEntrantes(ninguna, [conApp({ tipo: "este_crm" })])).toEqual({ tipo: "ok" });
  });
  it("6. sin override de número y una suscripción a otro host → otro_destino (el de la primera)", () => {
    const a = cuenta({
      papel: "whatsapp",
      suscripciones: ok([app({ tipo: "otro", host: "uno.test" }), app({ tipo: "otro", host: "dos.test" })]),
    });
    expect(veredictoEntrantes(ninguna, [a])).toEqual({ tipo: "otro_destino", host: "uno.test" });
  });
  it("7. sin override y una lectura de suscripciones falló → desconocido", () => {
    const a = conApp({ tipo: "ninguna" });
    const b = cuenta({ papel: "mensajes", suscripciones: mal() });
    expect(veredictoEntrantes(ninguna, [a, b])).toEqual({ tipo: "desconocido" });
  });
  it("7b. una lectura fallida no tapa una suscripción a este CRM (el paso 5 va antes)", () => {
    const a = conApp({ tipo: "este_crm" });
    const b = cuenta({ papel: "mensajes", suscripciones: mal() });
    expect(veredictoEntrantes(ninguna, [a, b])).toEqual({ tipo: "ok" });
  });
  it("8. todo lo demás → sin_ruta", () => {
    expect(veredictoEntrantes(ninguna, [conApp({ tipo: "ninguna" })])).toEqual({ tipo: "sin_ruta" });
  });
});

describe("veredictoEnvios", () => {
  const num = (e: Salud["puedeEnviar"]) => ok(salud(e));
  const c = (e: Salud["puedeEnviar"]) => cuenta({ papel: "whatsapp", salud: ok(salud(e)) });

  it("1. alguno BLOCKED → bloqueado (pesa más que una lectura fallida)", () => {
    expect(veredictoEnvios(num("AVAILABLE"), [c("BLOCKED")])).toBe("bloqueado");
    expect(veredictoEnvios(mal(), [c("BLOCKED")])).toBe("bloqueado");
  });
  it("2. alguno LIMITED → limitado (pesa más que una lectura fallida)", () => {
    expect(veredictoEnvios(num("LIMITED"), [c("AVAILABLE")])).toBe("limitado");
    expect(veredictoEnvios(mal(), [c("LIMITED")])).toBe("limitado");
  });
  it("3. una lectura falló → desconocido", () => {
    expect(veredictoEnvios(mal(), [c("AVAILABLE")])).toBe("desconocido");
    const f = cuenta({ papel: "mensajes", salud: mal() });
    expect(veredictoEnvios(num("AVAILABLE"), [f])).toBe("desconocido");
  });
  it("3b. una lectura sin can_send_message → desconocido", () => {
    expect(veredictoEnvios(num(null), [c("AVAILABLE")])).toBe("desconocido");
    expect(veredictoEnvios(num("AVAILABLE"), [c(null)])).toBe("desconocido");
  });
  it("4. todos AVAILABLE → ok", () => {
    expect(veredictoEnvios(num("AVAILABLE"), [c("AVAILABLE")])).toBe("ok");
  });
});

describe("veredictoPlantillas", () => {
  const c = (papel: CuentaRevisada["papel"], p: Lectura<PlantillasDeCuenta>) =>
    cuenta({ papel, plantillas: p });

  it("1. una lectura falló → desconocido, aunque otra cuenta tenga faltantes", () => {
    expect(veredictoPlantillas([c("whatsapp", mal()), c("mensajes", ok(lista(["a"])))])).toBe(
      "desconocido"
    );
  });
  it("2. una cuenta que guarda plantillas y le falta alguna → faltan", () => {
    expect(veredictoPlantillas([c("whatsapp", ok(lista(["a"]))), c("mensajes", ok(lista()))])).toBe(
      "faltan"
    );
  });
  it("3. ninguna guarda plantillas (todas no_guarda) → desconocido", () => {
    expect(veredictoPlantillas([c("whatsapp", ok({ tipo: "no_guarda" }))])).toBe("desconocido");
  });
  it("4. no_guarda más una lista completa → ok", () => {
    expect(
      veredictoPlantillas([c("whatsapp", ok({ tipo: "no_guarda" })), c("mensajes", ok(lista()))])
    ).toBe("ok");
  });
});

describe("la cuenta extra se muestra pero no cuenta", () => {
  it("añadir una extra con lo peor posible no cambia ningún veredicto", () => {
    const buena = cuenta({ papel: "whatsapp", suscripciones: ok([app({ tipo: "este_crm" })]) });
    const peor = cuenta({
      papel: "extra",
      suscripciones: ok([]),
      salud: ok(salud("BLOCKED")),
      plantillas: ok(lista(["a", "b"])),
    });
    const peorAun = cuenta({
      papel: "extra",
      suscripciones: mal(),
      salud: mal(),
      plantillas: mal(),
    });
    for (const extra of [peor, peorAun]) {
      expect(veredictoEntrantes(ninguna, [buena, extra])).toEqual(veredictoEntrantes(ninguna, [buena]));
      expect(veredictoEntrantes(ninguna, [buena, extra])).toEqual({ tipo: "ok" });
      expect(veredictoEnvios(ok(salud("AVAILABLE")), [buena, extra])).toBe(
        veredictoEnvios(ok(salud("AVAILABLE")), [buena])
      );
      expect(veredictoEnvios(ok(salud("AVAILABLE")), [buena, extra])).toBe("ok");
      expect(veredictoPlantillas([buena, extra])).toBe(veredictoPlantillas([buena]));
      expect(veredictoPlantillas([buena, extra])).toBe("ok");
    }
  });
});

describe("etiquetaNombre", () => {
  it("DECLINED es «Rechazado», en peligro y con arreglo", () => {
    expect(etiquetaNombre("DECLINED")).toEqual({ etiqueta: "Rechazado", tono: "peligro", arreglo: true });
  });
  it("un valor desconocido sale tal cual, apagado", () => {
    expect(etiquetaNombre("RARO")).toEqual({ etiqueta: "RARO", tono: "apagado", arreglo: false });
  });
});

describe("etiquetaPlantillas", () => {
  it("nombra hasta diez faltantes y cuenta el resto", () => {
    const nombres = Array.from({ length: 13 }, (_, i) => `p${i}`);
    const t = etiquetaPlantillas(lista(nombres));
    expect(t).toContain("p9 (es)");
    expect(t).not.toContain("p10 (es)");
    expect(t).toMatch(/ y 3 más$/);
  });
  it("con diez o menos, las nombra todas y no añade «más»", () => {
    const t = etiquetaPlantillas(lista(["a", "b"]));
    expect(t).toMatch(/faltan: a \(es\), b \(es\)$/);
  });
});

describe("informeEnTexto", () => {
  function diagnostico(over: Partial<Diagnostico> = {}): Diagnostico {
    const cuentas = [
      cuenta({
        papel: "whatsapp",
        suscripciones: ok([app({ tipo: "otro", host: "otro.ejemplo" })]),
        salud: ok(leerSalud(BLOQUEADA)),
        plantillas: ok(lista(["aviso", "otra"])),
      }),
      cuenta({ papel: "extra", plantillas: ok({ tipo: "no_guarda" }) }),
    ];
    return {
      revisadoEn: "2026-12-11T15:30:00.000Z",
      numero: {
        id: "PN-1",
        mostrado: "+52 55 1234 5678",
        override: ok({ tipo: "otro", host: "otro.ejemplo" }),
        salud: ok(leerSalud(LIMITADA)),
        nombre: ok({
          verificado: "Clínica Ejemplo",
          estado: "DECLINED",
          nuevoEstado: null,
          nuevoNombre: null,
          calidad: "GREEN",
          modo: "LIVE",
        }),
      },
      cuentas,
      plantillasDelCrm: 3,
      veredicto: {
        entrantes: { tipo: "otro_destino", host: "otro.ejemplo" },
        envios: "bloqueado",
        plantillas: "faltan",
      },
      ...over,
    };
  }

  it("trae los cuatro títulos, la hora y el número", () => {
    const t = informeEnTexto(diagnostico(), "09:30");
    for (const titulo of ["Mensajes que entran", "Envíos", "Plantillas", "Nombre para mostrar"]) {
      expect(t).toContain(titulo);
    }
    expect(t.startsWith("Revisión de la conexión con Meta — 09:30")).toBe(true);
    expect(t).toContain("Número: +52 55 1234 5678 (PN-1)");
    expect(t).toContain("Otra cuenta 333");
  });
  it("con una ruta otro: «Otro servicio: otro.ejemplo» y nunca /api/webhooks/", () => {
    const t = informeEnTexto(diagnostico(), "09:30");
    expect(t).toContain("Otro servicio: otro.ejemplo");
    expect(t).not.toContain("/api/webhooks/");
  });
  it("una sección fallida dice «No se pudo leer: »", () => {
    const d = diagnostico();
    d.numero.override = mal("Meta no respondió.");
    d.numero.nombre = mal("Meta no respondió.");
    d.cuentas[0] = { ...d.cuentas[0]!, salud: mal("El token no es válido o expiró.") };
    const t = informeEnTexto(d, "09:30");
    expect(t).toContain("Número (override): No se pudo leer: Meta no respondió.");
    expect(t).toContain("No se pudo leer: El token no es válido o expiró.");
    expect(t).toContain("Nombre para mostrar: No se pudo leer: Meta no respondió.");
  });
  it("con llamadas, escribe el texto de llamadas; sin ellas, no", () => {
    expect(informeEnTexto(diagnostico(), "09:30")).toContain(TEXTOS.llamadas);
    const d = diagnostico();
    d.numero.salud = ok(salud("AVAILABLE"));
    expect(informeEnTexto(d, "09:30")).not.toContain(TEXTOS.llamadas);
  });
  it("el 141006 lleva el texto de Meta y la explicación en español", () => {
    const t = informeEnTexto(diagnostico(), "09:30");
    expect(t).toContain("141006: There is an error with the payment method");
    expect(t).toContain(EXPLICACIONES[141006]!);
  });
  it("el nombre rechazado trae su etiqueta y cómo arreglarlo", () => {
    const t = informeEnTexto(diagnostico(), "09:30");
    expect(t).toContain("Nombre para mostrar: «Clínica Ejemplo» — Rechazado");
    expect(t).toContain(TEXTOS["nombre.arreglo"]);
  });
  it("las plantillas dicen cuántas tiene el CRM y cuáles faltan", () => {
    const t = informeEnTexto(diagnostico(), "09:30");
    expect(t).toContain("(3 aprobadas en el CRM)");
    expect(t).toContain("faltan: aviso (es), otra (es)");
    expect(t).toContain("No guarda plantillas");
  });
  it("sin número visible", () => {
    const d = diagnostico();
    d.numero.mostrado = null;
    expect(informeEnTexto(d, "09:30")).toContain("Número: sin número visible (PN-1)");
  });
});

describe("TEXTOS", () => {
  it("las frases de veredicto que cita la E2E siguen siendo estas", () => {
    expect(TEXTOS["entrantes.ok"]).toBe("Los mensajes de este número llegan a este CRM.");
    expect(TEXTOS["envios.bloqueado"]).toBe(
      "Meta bloquea los mensajes que inicia el negocio (plantillas, recordatorios, avisos). Mira el error."
    );
    expect(TEXTOS["plantillas.faltan"]).toBe(
      "A una cuenta le faltan plantillas del CRM. Si Meta las busca ahí, esos envíos fallan con #132001."
    );
  });
});
