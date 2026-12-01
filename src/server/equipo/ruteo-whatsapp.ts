import { and, asc, eq } from "drizzle-orm";
import type { z } from "zod";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { bloquearEquipo, type TransaccionEquipo } from "@/server/equipo/bloqueo";
import type { configuracionWhatsappSchema } from "@/server/equipo/validacion";

export type ConfiguracionWhatsapp = z.infer<typeof configuracionWhatsappSchema>;
export type EnrutamientoWhatsapp =
  | { mode: "dedicated"; sedeId: string }
  | {
      mode: "shared";
      pregunta: string;
      respuestas: { respuesta: string; normalizada: string; sedeId: string; sede: string }[];
    };

export type ResultadoDestinoWhatsapp =
  | { kind: "routed"; sedeId: string; source: "dedicated" | "rule" }
  | { kind: "reception"; question: string; options: { sedeId: string; sede: string }[] };

export function normalizarRespuestaTerritorial(respuesta: string): string {
  return respuesta.normalize("NFD").replace(/\p{M}/gu, "")
    .toLocaleLowerCase("es")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/\s+/gu, " ");
}

export function normalizarRespuestasTerritoriales<T extends { respuesta: string }>(
  respuestas: readonly T[]
): (T & { normalizada: string })[] | null {
  const normalizadas = respuestas.map((regla) => ({
    ...regla,
    normalizada: normalizarRespuestaTerritorial(regla.respuesta),
  }));
  const respuestasUnicas = new Set(normalizadas.map((regla) => regla.normalizada));
  if (respuestasUnicas.size !== normalizadas.length || normalizadas.some((regla) => !regla.normalizada)) {
    return null;
  }
  return normalizadas;
}

export function resolverDestinoWhatsapp(
  config: EnrutamientoWhatsapp | null,
  respuesta: string | null
): ResultadoDestinoWhatsapp | null {
  if (!config) return null;
  if (config.mode === "dedicated") {
    return { kind: "routed", sedeId: config.sedeId, source: "dedicated" };
  }

  const normalizada = respuesta ? normalizarRespuestaTerritorial(respuesta) : "";
  const coincidencia = config.respuestas.find((regla) => regla.normalizada === normalizada);
  if (coincidencia) {
    return { kind: "routed", sedeId: coincidencia.sedeId, source: "rule" };
  }

  const opcionesPorSede = new Map<string, string>();
  for (const regla of config.respuestas) {
    opcionesPorSede.set(regla.sedeId, regla.sede);
  }
  return {
    kind: "reception",
    question: config.pregunta,
    options: Array.from(opcionesPorSede, ([sedeId, sede]) => ({ sedeId, sede })),
  };
}

export async function guardarConfiguracionWhatsapp(
  organizationId: string,
  phoneNumberId: string,
  configuracion: ConfiguracionWhatsapp
): Promise<"ok" | "numero_inexistente" | "sede_inexistente" | "respuesta_duplicada"> {
  const respuestasNormalizadas = configuracion.mode === "shared"
    ? normalizarRespuestasTerritoriales(configuracion.respuestas)
    : [];
  if (respuestasNormalizadas === null) {
    return "respuesta_duplicada";
  }

  const db = getDb();
  return db.transaction(async (tx) => {
    await bloquearEquipo(tx, organizationId);
    const { metaCredentials, sede, whatsappRouting, whatsappRoutingRule } = schema;
    const [numero] = await tx.select({ phoneNumberId: metaCredentials.phoneNumberId })
      .from(metaCredentials)
      .where(scoped(metaCredentials.organizationId, organizationId,
        eq(metaCredentials.phoneNumberId, phoneNumberId)))
      .for("key share");
    if (!numero) return "numero_inexistente";

    const sedeIds = configuracion.mode === "dedicated"
      ? [configuracion.sedeId]
      : configuracion.respuestas.map((regla) => regla.sedeId);
    const sedes = await tx.select({ id: sede.id })
      .from(sede)
      .where(scoped(sede.organizationId, organizationId));
    const permitidas = new Set(sedes.map((fila) => fila.id));
    if (sedeIds.some((sedeId) => !permitidas.has(sedeId))) return "sede_inexistente";

    const datos = configuracion.mode === "dedicated"
      ? {
          organizationId,
          phoneNumberId,
          mode: "dedicated" as const,
          sedeId: configuracion.sedeId,
          question: null,
        }
      : {
          organizationId,
          phoneNumberId,
          mode: "shared" as const,
          sedeId: null,
          question: configuracion.pregunta,
        };
    await tx.insert(whatsappRouting).values(datos).onConflictDoUpdate({
      target: [whatsappRouting.organizationId, whatsappRouting.phoneNumberId],
      set: { mode: datos.mode, sedeId: datos.sedeId, question: datos.question },
    });
    await tx.delete(whatsappRoutingRule).where(scoped(
      whatsappRoutingRule.organizationId, organizationId,
      eq(whatsappRoutingRule.phoneNumberId, phoneNumberId)
    ));
    if (configuracion.mode === "shared") {
      await tx.insert(whatsappRoutingRule).values(respuestasNormalizadas.map((regla) => ({
        organizationId,
        phoneNumberId,
        normalizedResponse: regla.normalizada,
        response: regla.respuesta,
        sedeId: regla.sedeId,
      })));
    }
    return "ok";
  });
}

export async function getWhatsappRoutingConfig({
  organizationId,
  phoneNumberId,
}: {
  organizationId: string;
  phoneNumberId: string;
}, db: ReturnType<typeof getDb> | TransaccionEquipo = getDb()): Promise<EnrutamientoWhatsapp | null> {
  const { sede, whatsappRouting, whatsappRoutingRule } = schema;
  const whereConfig = scoped(whatsappRouting.organizationId, organizationId,
    eq(whatsappRouting.phoneNumberId, phoneNumberId));
  const [config] = await db.select({
    mode: whatsappRouting.mode,
    sedeId: whatsappRouting.sedeId,
    question: whatsappRouting.question,
  }).from(whatsappRouting).where(whereConfig);
  if (!config) return null;
  if (config.mode === "dedicated") {
    return config.sedeId ? { mode: "dedicated", sedeId: config.sedeId } : null;
  }
  if (config.mode !== "shared" || !config.question) return null;

  const reglas = await db.select({
    respuesta: whatsappRoutingRule.response,
    normalizada: whatsappRoutingRule.normalizedResponse,
    sedeId: whatsappRoutingRule.sedeId,
    sede: sede.nombre,
  }).from(whatsappRoutingRule)
    .innerJoin(sede, and(
      eq(whatsappRoutingRule.organizationId, sede.organizationId),
      eq(whatsappRoutingRule.sedeId, sede.id)
    ))
    .where(scoped(whatsappRoutingRule.organizationId, organizationId,
      eq(whatsappRoutingRule.phoneNumberId, phoneNumberId)))
    .orderBy(asc(whatsappRoutingRule.normalizedResponse));
  return {
    mode: "shared",
    pregunta: config.question,
    respuestas: reglas.map((regla) => ({
      respuesta: regla.respuesta,
      normalizada: regla.normalizada,
      sedeId: regla.sedeId,
      sede: regla.sede,
    })),
  };
}

export async function listarConfigurableWhatsapp(organizationId: string) {
  const db = getDb();
  const { metaCredentials, sede } = schema;
  const [conexion] = await db.select({
    phoneNumberId: metaCredentials.phoneNumberId,
    displayPhoneNumber: metaCredentials.displayPhoneNumber,
  }).from(metaCredentials)
    .where(scoped(metaCredentials.organizationId, organizationId));
  if (!conexion) return { connection: null, sedes: [] };

  const sedes = await db.select({
    id: sede.id,
    nombre: sede.nombre,
    predeterminada: sede.predeterminada,
  }).from(sede).where(scoped(sede.organizationId, organizationId)).orderBy(sede.nombre);
  const config = await getWhatsappRoutingConfig({ organizationId, phoneNumberId: conexion.phoneNumberId });
  return { connection: conexion, sedes, config };
}
