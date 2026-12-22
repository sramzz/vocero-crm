import { beforeEach, describe, expect, it, vi } from "vitest";
import type { VariableCita } from "@/lib/recordatorios";
import type { AjustesRecordatorios } from "@/server/recordatorios/ajustes";
import type { ClaveEnvio } from "@/server/recordatorios/tipos";
import { dbFalsa, falsa } from "./helpers/db-falsa-075";

/**
 * 075 T40b — Lo que `enviarBajoCandado` le pasa a las plantillas de cita:
 * el nombre de quien atiende y la dirección de la sede SOLO con el modo por
 * profesional encendido. Con la bandera o el interruptor apagados, cada
 * variable dice exactamente lo de siempre y ni siquiera se consulta al
 * profesional (los recordatorios están en producción en una clínica real).
 *
 * La base, Meta y las dos banderas son de mentira (reglas 4 y 5).
 */

const h = vi.hoisted(() => ({
  bandera: false,
  modo: false,
  /** Las tablas leídas, en orden, para saber si se consultó al profesional. */
  leidas: [] as unknown[],
  enviadas: [] as { variables: string[]; templateId: string }[],
}));

vi.mock("@/lib/db", async () => {
  const schema = await import("@/lib/db/schema");
  const conRegistro = () => {
    const db = dbFalsa();
    const select = db.select as (...a: unknown[]) => Record<string, (...a: unknown[]) => unknown>;
    db.select = (...args: unknown[]) => {
      const consulta = select(...args);
      const from = consulta.from!;
      consulta.from = (tabla: unknown) => {
        h.leidas.push(tabla);
        return from(tabla);
      };
      return consulta;
    };
    return db;
  };
  return { schema, getDb: conRegistro };
});
vi.mock("@/server/inbox/escritura-hilo", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/server/inbox/escritura-hilo")>();
  const { getDb } = await import("@/lib/db");
  return {
    ...original,
    escribirEnHilo: async (_input: unknown, ejecutar: () => Promise<unknown>) => ejecutar(),
    dbDelHilo: () => getDb(),
  };
});
vi.mock("@/server/whatsapp/templates", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/server/whatsapp/templates")>()),
  sendTemplate: async (input: { variables: string[]; templateId: string }) => {
    h.enviadas.push({ variables: input.variables, templateId: input.templateId });
    return { messageId: "msg_1" };
  },
}));
vi.mock("@/server/agenda/settings", () => ({
  getSettings: async () => ({ timezone: "America/Bogota", agendarPorProfesional: h.modo }),
}));
vi.mock("@/server/agenda/profesionales/flag", () => ({
  profesionalesEnabled: () => h.bandera,
  profesionalesDisabledResponse: () => new Response(null, { status: 404 }),
}));

const { schema } = await import("@/lib/db");
const { enviarEnvio } = await import("@/server/recordatorios/envio");

const HORARIO = new Date("2026-12-11T15:00:00Z"); // viernes, 10:00 a. m. en Bogotá

const AJUSTES: AjustesRecordatorios = {
  activos: true,
  minutos: [1440],
  vigentesDesde: null,
  plantillaRecordatorioId: "tpl_r",
  variablesRecordatorio: [],
  plantillaCancelacionId: null,
  variablesCancelacion: [],
  plantillaReprogramacionId: null,
  variablesReprogramacion: [],
  nombreRespaldo: "paciente",
  ubicacionPorDefecto: "Calle 10 # 5-20",
};

const CITA = {
  id: "bk_1",
  organizationId: "org_1",
  status: "agendada",
  isTest: false,
  scheduledAt: HORARIO,
  conversationId: "cv_1",
  contactId: "ct_1",
  sedeId: "sd_norte",
  profesionalId: "pr_ruiz",
  ubicacion: null as string | null,
  sinRecordatorios: false,
};

const SEDE = { nombre: "Norte", direccion: "Carrera 7 # 80-10" as string | null };

function preparar(
  cita: Partial<typeof CITA> = {},
  paciente: Record<string, unknown> = {},
  sede: typeof SEDE = SEDE
) {
  falsa.conEnOrden(schema.booking, [[{ conversationId: "cv_1", canal: "whatsapp" }], [{ ...CITA, ...cita }]]);
  falsa.con(schema.organization, [{ name: "Oral 10" }]);
  falsa.con(schema.contact, [
    { name: "Ana Pérez", phone: "573001112233", waUserId: null, sinRecordatorios: false, ...paciente },
  ]);
  falsa.con(schema.sede, [sede]);
  falsa.con(schema.profesional, [{ nombre: "Dra. Ruiz" }]);
}

async function enviar(tipo: ClaveEnvio["tipo"], variables: VariableCita[]) {
  const clave: ClaveEnvio = { bookingId: "bk_1", tipo, minutosAntes: tipo === "recordatorio" ? 1440 : 0, horario: HORARIO };
  return enviarEnvio({
    organizationId: "org_1",
    envioId: "env_1",
    clave,
    plantillaId: "tpl_1",
    variables,
    anteriorAt: null,
    ajustes: AJUSTES,
  });
}

beforeEach(() => {
  falsa.reset();
  h.bandera = false;
  h.modo = false;
  h.leidas = [];
  h.enviadas = [];
});

describe("075 T40b — con la bandera apagada, cada variable dice lo de siempre", () => {
  it("«ubicacion» no usa la dirección de la sede y «profesional» no consulta a nadie", async () => {
    preparar();
    const resultado = await enviar("recordatorio", ["ubicacion", "profesional", "sede"]);
    expect(resultado.estado).toBe("enviado");
    // La ubicación: la de la cita → la de por defecto → el negocio. Nunca la de la sede.
    expect(h.enviadas[0]?.variables).toEqual(["Calle 10 # 5-20", "Oral 10", "Norte"]);
    expect(h.leidas).not.toContain(schema.profesional);
  });

  it("una cita con su propia ubicación sigue diciendo esa", async () => {
    preparar({ ubicacion: "Consultorio 2" });
    await enviar("recordatorio", ["ubicacion"]);
    expect(h.enviadas[0]?.variables).toEqual(["Consultorio 2"]);
  });
});

describe("075 T40b — con la bandera encendida pero el interruptor del modo apagado, también", () => {
  it("la dirección de la sede no entra y no se consulta al profesional", async () => {
    h.bandera = true;
    h.modo = false;
    preparar();
    await enviar("recordatorio", ["ubicacion", "profesional"]);
    expect(h.enviadas[0]?.variables).toEqual(["Calle 10 # 5-20", "Oral 10"]);
    expect(h.leidas).not.toContain(schema.profesional);
  });
});

describe("075 T40b — con el modo por profesional encendido", () => {
  beforeEach(() => {
    h.bandera = true;
    h.modo = true;
  });

  it("«profesional» es el nombre de quien atiende la cita (el actual)", async () => {
    preparar();
    await enviar("cambio_profesional", ["nombre", "hora", "fecha", "profesional"]);
    expect(h.enviadas[0]?.variables).toEqual(["Ana Pérez", "10:00 a. m.", "viernes 11 de diciembre", "Dra. Ruiz"]);
    expect(h.leidas).toContain(schema.profesional);
  });

  it("«ubicacion»: la de la cita, luego la dirección de la sede, luego la de por defecto", async () => {
    preparar({ ubicacion: "Consultorio 2" });
    await enviar("recordatorio", ["ubicacion"]);
    preparar();
    await enviar("recordatorio", ["ubicacion"]);
    preparar({}, {}, { nombre: "Norte", direccion: null });
    await enviar("recordatorio", ["ubicacion"]);
    expect(h.enviadas.map((e) => e.variables[0])).toEqual(["Consultorio 2", "Carrera 7 # 80-10", "Calle 10 # 5-20"]);
  });

  it("una cita sin profesional (de antes) no consulta a nadie y dice el negocio", async () => {
    preparar({ profesionalId: null as unknown as string });
    await enviar("recordatorio", ["profesional"]);
    expect(h.enviadas[0]?.variables).toEqual(["Oral 10"]);
    expect(h.leidas).not.toContain(schema.profesional);
  });

  it("un profesional que ya no existe tampoco deja el parámetro vacío", async () => {
    preparar();
    falsa.con(schema.profesional, []);
    await enviar("cambio_profesional", ["profesional"]);
    expect(h.enviadas[0]?.variables).toEqual(["Oral 10"]);
  });

  it("el aviso de cambio sale aunque el paciente no quiera recordatorios (como los demás avisos)", async () => {
    preparar({ sinRecordatorios: true }, { sinRecordatorios: true });
    const resultado = await enviar("cambio_profesional", ["profesional"]);
    expect(resultado.estado).toBe("enviado");
    expect(h.enviadas).toHaveLength(1);
  });

  it("una cita del Laboratorio nunca sale: se omite sin llegar a Meta", async () => {
    preparar({ isTest: true });
    const resultado = await enviar("cambio_profesional", ["profesional"]);
    expect(resultado).toMatchObject({ estado: "omitido", motivo: "cita_cambio" });
    expect(h.enviadas).toHaveLength(0);
  });
});
