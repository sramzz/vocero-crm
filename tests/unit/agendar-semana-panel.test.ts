import { describe, expect, it } from "vitest";
import { textoDelDetalleDelTipo, textoDelMotivo } from "@/lib/agenda-profesionales";
import {
  avisoDeMensajes,
  conLoQuePuede,
  consultaDelBorrador,
  consultaDeOpciones,
  consultaDePersonas,
  cuerpoDeAgendar,
  diasParaAgendar,
  horasDelDia,
  huecosDeLaLista,
  sePuedeAgendar,
  telefonoLimpio,
  telefonoValido,
  textoDeCitaAgendada,
  textoDeHuecos,
  textoDeLaSugerencia,
  textoDelMotivoProfesional,
  textoDelMotivoSala,
  textoDelProblema,
  textoSinHuecos,
  type Borrador,
  type EstadoDelPanel,
  type MotivoProfesional,
  type MotivoSala,
  type OpcionesDeHora,
  type ProblemaDeHora,
} from "@/lib/agendar-semana";
import { formatMoneyCents } from "@/lib/money";
import { VOCABULARIOS } from "@/lib/vocabulario";
import type { OpcionesDeHora as OpcionesDelServidor } from "@/server/agenda/profesionales/opciones-hora";

/** 080 T23 — Las reglas y los textos del panel «Agendar cita». */

const ZONA = "America/Bogota";
const CLINICA = VOCABULARIOS.clinica;
const ESTADO: EstadoDelPanel = {
  contactId: "ct_1", dia: "2027-01-04", hora: "14:00", servicioId: "sv_val", profesionalId: "pr_ruiz", salaId: "sa_c2",
};

const DE_DOCTOR: [MotivoProfesional, string][] = [
  [{ codigo: "no_hace_el_tipo" }, "No atiende lo que elegiste."],
  [{ codigo: "no_atiende_ese_dia" }, "No atiende el lunes."],
  [{ codigo: "fuera_de_horario", ventanas: [{ desde: "08:00", hasta: "13:00" }] }, "Atiende de 08:00 a 13:00."],
  [
    { codigo: "fuera_de_horario", ventanas: [{ desde: "08:00", hasta: "12:00" }, { desde: "14:00", hasta: "18:00" }] },
    "Atiende de 08:00 a 12:00 y de 14:00 a 18:00.",
  ],
  [{ codigo: "otra_sede", sede: "Laureles" }, "A esa hora atiende en Laureles."],
  [{ codigo: "ocupado", desde: "10:00", hasta: "10:30" }, "Tiene ocupado de 10:00 a 10:30."],
  [{ codigo: "sin_sala" }, "Sin consultorio libre a esa hora."],
];
const DE_SALA: [MotivoSala, string][] = [
  [{ codigo: "otra_sede", profesional: "Dr. Gómez", sede: "Laureles" }, "Dr. Gómez atiende en Laureles a esa hora."],
  [{ codigo: "sin_equipamiento", equipamiento: "Rayos X" }, "No tiene Rayos X."],
  [{ codigo: "no_admite_el_tipo" }, "Ahí no se atiende lo que elegiste."],
  [{ codigo: "fijada", profesional: "Dra. Pérez", sala: "Consultorio 2" }, "Dra. Pérez atiende en Consultorio 2 ese día."],
  [{ codigo: "reservada", profesional: "Dra. Pérez", desde: "09:00", hasta: "11:00" }, "Con reserva para Dra. Pérez de 09:00 a 11:00."],
  [{ codigo: "ocupada", desde: "10:00", hasta: "10:40" }, "No está libre de 10:00 a 10:40."],
];
const DE_HORA: [ProblemaDeHora, string][] = [
  [{ codigo: "ya_paso" }, "Esa hora ya pasó. Elige una desde ahora."],
  [{ codigo: "aviso_minimo", horas: 2 }, "Falta menos de 2 h para esa hora. Elige una más adelante."],
  [{ codigo: "muy_lejos", dias: 30 }, "Solo se agenda hasta 30 días adelante."],
  [{ codigo: "fuera_de_paso", pasoMinutos: 30 }, "Las citas empiezan cada 30 min."],
  [{ codigo: "cerrado" }, "A esa hora el negocio está cerrado."],
  [{ codigo: "cierre" }, "Hay un bloqueo a esa hora."],
  [{ codigo: "nadie_puede" }, "Nadie puede a esa hora. Prueba con otra hora."],
];
const IMPEDIMENTOS = ["sin_conversacion", "sin_whatsapp", "contacto_sin_recordatorios"];

describe("la persona", () => {
  it("080 G2 no se busca con menos de dos caracteres", () => {
    expect([consultaDePersonas(""), consultaDePersonas("  a "), consultaDePersonas(" an ")]).toEqual([null, null, "an"]);
  });

  it("080 G3 un teléfono válido son de 7 a 15 dígitos", () => {
    expect(telefonoLimpio("+57 (300) 123-4567")).toBe("573001234567");
    expect(["1234567", "123456789012345", "+57 300 123 4567"].map(telefonoValido)).toEqual([true, true, true]);
    expect(["123456", "1234567890123456", "300abc4567", ""].map(telefonoValido)).toEqual([false, false, false, false]);
  });
});

describe("el día y la hora", () => {
  it("080 G4 horasDelDia va de paso en paso dentro del horario", () => {
    const weeklyHours = { mon: [{ start: "14:00", end: "15:00" }, { start: "08:10", end: "09:30" }] };
    expect(horasDelDia({ dia: "2027-01-04", weeklyHours, pasoMinutos: 30 })).toEqual(["08:30", "09:00", "14:00", "14:30"]);
    expect(horasDelDia({ dia: "2027-01-05", weeklyHours, pasoMinutos: 30 })).toEqual([]);
  });

  it("080 G4 diasParaAgendar quita los pasados y los que pasan de hastaDia", () => {
    const dias = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"];
    expect(diasParaAgendar(dias, "2027-01-05", "2027-01-06")).toEqual(["2027-01-05", "2027-01-06"]);
  });
});

describe("los motivos", () => {
  it("080 G5 textoDelMotivoProfesional de cada código", () => {
    for (const [motivo, texto] of DE_DOCTOR) expect(textoDelMotivoProfesional(motivo, CLINICA, "lunes")).toBe(texto);
  });

  it("080 G6 textoDelMotivoSala de cada código", () => {
    for (const [motivo, texto] of DE_SALA) expect(textoDelMotivoSala(motivo)).toBe(texto);
  });

  it("080 G7 textoDelProblema de cada código", () => {
    for (const [problema, texto] of DE_HORA) expect(textoDelProblema(problema)).toBe(texto);
  });
});

describe("lo que va al servidor", () => {
  it("080 G8 cuerpoDeAgendar manda persona, hora, tipo, doctor y consultorio", () => {
    expect(cuerpoDeAgendar(ESTADO, ZONA)).toEqual({
      kind: "session", contactId: "ct_1", startUtc: "2027-01-04T19:00:00.000Z",
      servicioId: "sv_val", profesionalId: "pr_ruiz", salaId: "sa_c2",
    });
    for (const llave of ["contactId", "servicioId", "profesionalId", "salaId"] as const) {
      expect(cuerpoDeAgendar({ ...ESTADO, [llave]: null }, ZONA), llave).toBeNull();
    }
    expect(cuerpoDeAgendar({ ...ESTADO, hora: "" }, ZONA)).toBeNull();
    expect(cuerpoDeAgendar({ ...ESTADO, dia: "2027-02-30" }, ZONA)).toBeNull();
  });

  it("080 G10 consultaDeOpciones cambia cuando cambia cualquier campo", () => {
    const cambios: Partial<EstadoDelPanel>[] = [
      {}, { dia: "2027-01-05" }, { hora: "14:30" }, { servicioId: "sv_dis" }, { profesionalId: null }, { salaId: "sa_c1" }, { contactId: null },
    ];
    const consultas = cambios.map((c) => consultaDeOpciones({ ...ESTADO, ...c }, ZONA));
    expect(new Set(consultas).size).toBe(cambios.length);
    expect(Object.fromEntries(new URLSearchParams(consultas[0]!))).toEqual({
      startUtc: "2027-01-04T19:00:00.000Z", servicioId: "sv_val", profesionalId: "pr_ruiz", salaId: "sa_c2", contactId: "ct_1",
    });
    expect(consultaDeOpciones({ ...ESTADO, servicioId: null }, ZONA)).toBeNull();
    expect(consultaDeOpciones({ ...ESTADO, hora: "" }, ZONA)).toBeNull();
  });
});

describe("lo que hay puesto y lo que se puede", () => {
  const borrador = (cambios: Partial<Borrador> = {}): Borrador => ({
    persona: null, dia: "2027-01-04", hora: "14:00", servicioId: "sv_val", profesionalId: null, salaId: null,
    origen: { profesional: "sugerencia", sala: "sugerencia" }, ...cambios,
  });
  /** Quién y dónde: «+» puede, «*» puede y es la sugerencia, «-» no puede. */
  const opciones = (doctores: string, salas: string, problema: ProblemaDeHora | null = null): OpcionesDeHora => {
    const leer = (texto: string) => texto.split(" ").map((t) => ({ id: t.slice(1), nombre: t.slice(1), puede: t[0] !== "-", es: t[0] === "*", motivo: null }));
    return {
      hora: { startUtc: "", endUtc: "", termina: "14:30", problema },
      profesionales: leer(doctores).map(({ es, ...p }) => ({ ...p, sugerido: es })),
      salas: leer(salas).map(({ es, ...s }) => ({ ...s, sedeId: "sd", sugerida: es })),
      sugerencia: null, mensajes: null,
    };
  };

  it("sin nada elegido llegan puestos los dos sugeridos", () => {
    const nuevo = conLoQuePuede(borrador(), opciones("*ruiz +gomez", "*c1 +c2"));
    expect([nuevo.profesionalId, nuevo.salaId]).toEqual(["ruiz", "c1"]);
    expect(sePuedeAgendar(nuevo, opciones("*ruiz +gomez", "*c1 +c2"))).toBe(true);
  });

  it("lo que puso el foco no se cambia aunque no pueda", () => {
    const delFoco = borrador({ profesionalId: "gomez", salaId: "c2", origen: { profesional: "foco", sala: "foco" } });
    const leidas = opciones("*ruiz -gomez", "*c1 -c2");
    expect(conLoQuePuede(delFoco, leidas)).toEqual(delFoco);
    expect(sePuedeAgendar(delFoco, leidas)).toBe(false);
  });

  it("lo elegido a mano se cambia por la sugerencia solo si ya no puede, y de uno en uno", () => {
    const aMano = borrador({ profesionalId: "gomez", salaId: "c2", origen: { profesional: "mano", sala: "mano" } });
    expect(conLoQuePuede(aMano, opciones("*ruiz +gomez", "*c1 +c2"))).toEqual(aMano);
    // Las salas venían evaluadas para Gómez: con otro doctor hay que volver a preguntar.
    expect(conLoQuePuede(aMano, opciones("*ruiz -gomez", "*c1 -c2"))).toMatchObject({ profesionalId: "ruiz", salaId: "c2" });
    expect(conLoQuePuede(aMano, opciones("*ruiz +gomez", "*c1 -c2"))).toMatchObject({ profesionalId: "gomez", salaId: "c1" });
  });

  it("la sala que nadie eligió sigue a la sugerencia; la elegida a mano, no", () => {
    const con = (sala: Borrador["origen"]["sala"]) =>
      conLoQuePuede(borrador({ profesionalId: "ruiz", salaId: "c2", origen: { profesional: "foco", sala } }), opciones("*ruiz", "*c1 +c2")).salaId;
    expect([con("sugerencia"), con("mano"), con("foco")]).toEqual(["c1", "c2", "c2"]);
  });

  it("si nadie puede no se borra lo que había", () => {
    const aMano = borrador({ profesionalId: "gomez", salaId: "c2", origen: { profesional: "mano", sala: "mano" } });
    expect(conLoQuePuede(aMano, opciones("-ruiz -gomez", "-c1 -c2", { codigo: "nadie_puede" }))).toEqual(aMano);
  });

  it("una sala que solo es la sugerida no limita a los demás doctores", () => {
    const consulta = (sala: Borrador["origen"]["sala"]) =>
      new URLSearchParams(consultaDelBorrador(borrador({ salaId: "c1", origen: { profesional: "mano", sala } }), ZONA)!).get("salaId");
    expect([consulta("sugerencia"), consulta("mano"), consulta("foco")]).toEqual([null, "c1", "c1"]);
  });
});

describe("las dos líneas de solo lectura", () => {
  it("080 G11 textoDelDetalleDelTipo dice precio y sesiones, una sola parte o nada", () => {
    const precio = formatMoneyCents(180000000, "COP")!;
    expect(textoDelDetalleDelTipo({ precioCentavos: 180000000, sesiones: 2 }, "COP")).toBe(`Precio: ${precio} · 2 sesiones`);
    expect(textoDelDetalleDelTipo({ precioCentavos: 180000000, sesiones: null }, "COP")).toBe(`Precio: ${precio}`);
    expect(textoDelDetalleDelTipo({ precioCentavos: null, sesiones: 3 }, "COP")).toBe("3 sesiones");
    for (const nada of [{ precioCentavos: null, sesiones: null }, { precioCentavos: undefined, sesiones: undefined }, {}]) {
      expect(textoDelDetalleDelTipo(nada, "COP")).toBeNull();
    }
  });

  it("080 G12 textoDeLaSugerencia solo habla cuando el elegido es el sugerido", () => {
    const doctor = (id: string, nombre: string, sugerido: boolean) => ({ id, nombre, puede: true, sugerido, motivo: null });
    const opciones = (sugerencia: OpcionesDeHora["sugerencia"], sugerido = true) =>
      ({ profesionales: [doctor("ruiz", "Dra. Ruiz", sugerido), doctor("gomez", "Dr. Gómez", false)], sugerencia });
    const orden = opciones({ motivo: "orden", origen: null });
    expect(textoDeLaSugerencia(orden, "ruiz")).toBe(textoDelMotivo({ motivo: "orden", profesional: { nombre: "Dra. Ruiz" } }, null));
    expect(textoDeLaSugerencia(orden, "ruiz")).not.toBeNull();
    expect(textoDeLaSugerencia(orden, "gomez")).toBeNull();
    expect(textoDeLaSugerencia(orden, null)).toBeNull();
    expect(textoDeLaSugerencia(opciones(null), "ruiz")).toBeNull();
    expect(textoDeLaSugerencia(opciones({ motivo: "orden", origen: null }, false), "ruiz")).toBeNull();
    expect(textoDeLaSugerencia(opciones({ motivo: "otro", origen: null }), "ruiz")).toBeNull();
    expect(textoDeLaSugerencia(opciones({ motivo: "habitual", origen: "asistio" }), "ruiz")).toContain("le atendió la última vez");
  });
});

describe("los mensajes", () => {
  it("080 M2 avisoDeMensajes de cada impedimento y nada sin impedimento", () => {
    expect(IMPEDIMENTOS.map((i) => avisoDeMensajes(i, "Ana"))).toEqual([
      "Todavía no hay chat con Ana: no le van a llegar recordatorios ni avisos de esta cita. Avísale tú.",
      "Ana no escribe por WhatsApp: los recordatorios y avisos solo salen por WhatsApp.",
      "Ana pidió no recibir recordatorios.",
    ]);
    expect(avisoDeMensajes(null, "Ana")).toBeNull();
  });

  it("080 R4 ningún texto nuevo promete un mensaje", () => {
    const textos = [
      ...DE_DOCTOR.map(([m]) => textoDelMotivoProfesional(m, CLINICA, "lunes")),
      ...DE_SALA.map(([m]) => textoDelMotivoSala(m)),
      ...DE_HORA.map(([p]) => textoDelProblema(p)),
      ...IMPEDIMENTOS.map((i) => avisoDeMensajes(i, "Ana")!),
      textoDeCitaAgendada({ persona: "Ana", diaLargo: "lunes, 4 de enero", hora: "14:00", profesional: "Dra. Ruiz", sala: "Consultorio 2" }),
    ];
    const prometen = textos.filter((t) => /le (va a |van a )?llegar|se le (envía|enviará)|recibirá/i.test(t) && !t.includes("no le van a llegar"));
    expect(prometen).toEqual([]);
    expect(textos.at(-1)).toBe("Cita agendada: Ana, lunes, 4 de enero a las 14:00, con Dra. Ruiz en Consultorio 2.");
  });

  it("080 X5 los textos usan el vocabulario que reciben", () => {
    expect(textoDelMotivoProfesional({ codigo: "sin_sala" }, VOCABULARIOS.general, "lunes")).toBe("Sin sala libre a esa hora.");
  });
});

describe("Buscar hueco", () => {
  const hueco = (time: string, sede = "sd_mia") => ({ startUtc: `2027-01-04T${time}:00.000Z`, time, sede: { id: sede } });
  const horas = (slots: { time: string }[]) => slots.map((s) => s.time);

  it("080 H2 huecosDeLaLista da como mucho 8 y solo de mis sedes", () => {
    const slots = [hueco("09:00", "sd_otra"), ...["10", "08", "09", "11", "12", "13", "14", "15", "16"].map((h) => hueco(`${h}:30`))];
    const lista = huecosDeLaLista(slots, { jornada: "todo", sedeIds: ["sd_mia"], max: 8 });
    expect(horas(lista)).toEqual(["08:30", "09:30", "10:30", "11:30", "12:30", "13:30", "14:30", "15:30"]);
  });

  it("080 H3 la jornada parte en las 12:00", () => {
    const slots = [hueco("11:30"), hueco("12:00"), hueco("12:30")];
    const de = (jornada: "manana" | "tarde") => horas(huecosDeLaLista(slots, { jornada, sedeIds: ["sd_mia"], max: 8 }));
    expect([de("manana"), de("tarde")]).toEqual([["11:30"], ["12:00", "12:30"]]);
  });

  it("080 H5 textoSinHuecos de cada jornada", () => {
    expect((["todo", "manana", "tarde"] as const).map((j) => textoSinHuecos("Ortodoncia", j))).toEqual([
      "No quedan huecos de Ortodoncia esta semana.",
      "No quedan huecos de Ortodoncia en la mañana esta semana. Prueba con todo el día.",
      "No quedan huecos de Ortodoncia en la tarde esta semana. Prueba con todo el día.",
    ]);
    expect([textoDeHuecos("Valoración", 8), textoDeHuecos("Valoración", 1)]).toEqual([
      "Valoración: 8 huecos esta semana. Toca uno para agendar.", "Valoración: 1 hueco esta semana. Tócalo para agendar.",
    ]);
  });
});

it("lo que arma el servidor cabe en lo que lee el panel", () => {
  const delServidor = null as unknown as OpcionesDelServidor;
  const leido: Omit<OpcionesDeHora, "mensajes"> = delServidor;
  expect(leido).toBeNull();
});
