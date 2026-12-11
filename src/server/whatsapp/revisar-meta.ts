import { eq } from "drizzle-orm";
import { getDb, schema } from "@/lib/db";
import { scoped } from "@/lib/db/tenant";
import { graphRequest, MetaApiError } from "@/lib/meta/client";
import {
  clasificarRuta,
  leerSalud,
  plantillasFaltantes,
  veredictoEntrantes,
  veredictoEnvios,
  veredictoPlantillas,
  type AppSuscrita,
  type CuentaRevisada,
  type Diagnostico,
  type Lectura,
  type NombreParaMostrar,
  type Papel,
  type PlantillaClave,
  type PlantillasDeCuenta,
} from "@/lib/revisar-meta";
import { hostOf, sameWebhookPath } from "@/server/whatsapp/connect";
import type { Credentials } from "@/server/whatsapp/credentials";
import { webhookPath } from "@/server/whatsapp/webhook-url";

/**
 * 074 — Revisar la conexión con Meta: solo lectura.
 *
 * Todo lo que pregunta es un GET a Graph con el token guardado (descifrado en
 * el servidor, como siempre). No escribe en Meta ni en la base, y no devuelve
 * ni una URL de webhook ni el token (spec D1 y D2): las URLs se reducen a
 * «este CRM», «otro servicio» (solo el host) o «ninguna».
 *
 * Las lecturas van todas a la vez, cada una con su tiempo máximo. Una que
 * falla deja SU sección con `error`; las demás se pintan igual (spec D6). La
 * única que no se protege es la de la base: si falla, falla la ruta (500).
 */

const TIEMPO_MAXIMO_MS = 8000;

/** `#100` subcode `2388339`: la cuenta de WhatsApp ya está partida y no guarda plantillas. */
const SUBCODIGO_CUENTA_PARTIDA = 2388339;

/** El texto que se le enseña a quien administra, nunca el token, la URL ni `details`. */
export function describirErrorDeMeta(err: unknown): string {
  if (err instanceof MetaApiError) {
    if (err.isAuthError) return "El token no es válido o expiró.";
    if (err.status === 0) return "Meta no respondió.";
    if (err.code === 200 || err.code === 10 || err.status === 403) {
      return "El token no tiene permiso sobre esta cuenta. Asígnala al usuario del sistema en Meta.";
    }
    if (err.code === 100 && err.subcode === 33) {
      return "Meta no encuentra esta cuenta, o el token no la ve.";
    }
    return `Meta: ${err.message}`;
  }
  return "Error inesperado al consultar a Meta.";
}

/** Convierte cualquier fallo en `{ ok: false }`: ninguna lectura rechaza el `Promise.all`. */
async function leer<T>(fn: () => Promise<T>): Promise<Lectura<T>> {
  try {
    return { ok: true, valor: await fn() };
  } catch (err) {
    return { ok: false, error: describirErrorDeMeta(err) };
  }
}

const texto = (x: unknown): string | null => (typeof x === "string" && x ? x : null);

type RespuestaDePlantillas = {
  data?: { name?: unknown; language?: unknown; status?: unknown }[];
  paging?: { cursors?: { after?: string }; next?: string };
} | null;

type AprobadasDeMeta = { tipo: "no_guarda" } | { tipo: "lista"; aprobadas: PlantillaClave[] };

/** Las aprobadas de una cuenta, paginando como `syncTemplates`. */
async function aprobadasDeMeta(cuenta: string, token: string): Promise<AprobadasDeMeta> {
  const aprobadas: PlantillaClave[] = [];
  try {
    let after: string | undefined;
    const vistos = new Set<string>();
    for (let pagina = 0; pagina < 100; pagina += 1) {
      const res: RespuestaDePlantillas = await graphRequest<RespuestaDePlantillas>(
        `${cuenta}/message_templates?fields=name,language,status&limit=100${
          after ? `&after=${encodeURIComponent(after)}` : ""
        }`,
        { token, timeoutMs: TIEMPO_MAXIMO_MS }
      );
      for (const t of Array.isArray(res?.data) ? res.data : []) {
        if (t?.status === "APPROVED" && typeof t.name === "string" && typeof t.language === "string") {
          aprobadas.push({ name: t.name, language: t.language });
        }
      }
      after = res?.paging?.next ? res.paging.cursors?.after : undefined;
      if (!after || vistos.has(after)) break;
      vistos.add(after);
    }
  } catch (err) {
    if (err instanceof MetaApiError && err.subcode === SUBCODIGO_CUENTA_PARTIDA) {
      return { tipo: "no_guarda" };
    }
    throw err;
  }
  return { tipo: "lista", aprobadas };
}

export async function revisarConexionMeta(opts: {
  organizationId: string;
  creds: Credentials; // la ruta ya los leyó con getCredentialsByOrg
  cuentaExtra: string | null;
}): Promise<Diagnostico> {
  const { organizationId, creds, cuentaExtra } = opts;
  const token = creds.token;
  const llamada = { token, timeoutMs: TIEMPO_MAXIMO_MS };
  const rutaPropia = webhookPath("wa");
  const numero = creds.phoneNumberId;

  const cuentas: { id: string; papel: Papel }[] = [{ id: creds.wabaId, papel: "whatsapp" }];
  if (creds.messagingAccountId && creds.messagingAccountId !== creds.wabaId) {
    cuentas.push({ id: creds.messagingAccountId, papel: "mensajes" });
  }
  if (cuentaExtra && !cuentas.some((c) => c.id === cuentaExtra)) {
    cuentas.push({ id: cuentaExtra, papel: "extra" });
  }

  // ── Las lecturas del número ──
  const override = leer(async () => {
    const res = await graphRequest<{ webhook_configuration?: { phone_number?: unknown } } | null>(
      `${numero}?fields=webhook_configuration`,
      llamada
    );
    return clasificarRuta(res?.webhook_configuration?.phone_number, rutaPropia, sameWebhookPath, hostOf);
  });
  const saludNumero = leer(async () =>
    leerSalud(await graphRequest<unknown>(`${numero}?fields=health_status`, llamada))
  );
  const nombre = (async (): Promise<Lectura<NombreParaMostrar>> => {
    // Los dos campos nuevos no se probaron en Meta real: si fallan, se omiten
    // sin marcar la sección como fallida.
    const nuevo = graphRequest<{ new_name_status?: unknown; new_display_name?: unknown } | null>(
      `${numero}?fields=new_name_status,new_display_name`,
      llamada
    ).then(
      (r) => ({ nuevoEstado: texto(r?.new_name_status), nuevoNombre: texto(r?.new_display_name) }),
      () => ({ nuevoEstado: null, nuevoNombre: null })
    );
    const base = await leer(async () => {
      const r = await graphRequest<{
        verified_name?: unknown;
        name_status?: unknown;
        quality_rating?: unknown;
        account_mode?: unknown;
      } | null>(`${numero}?fields=verified_name,name_status,quality_rating,account_mode`, llamada);
      return {
        verificado: texto(r?.verified_name),
        estado: texto(r?.name_status),
        calidad: texto(r?.quality_rating),
        modo: texto(r?.account_mode),
      };
    });
    const extra = await nuevo;
    if (!base.ok) return base;
    return { ok: true, valor: { ...base.valor, ...extra } };
  })();

  // ── Las lecturas de cada cuenta ──
  const porCuenta = cuentas.map(({ id }) => ({
    info: leer(async () => {
      const r = await graphRequest<{ name?: unknown; currency?: unknown } | null>(
        `${id}?fields=name,currency`,
        llamada
      );
      return { nombre: texto(r?.name), moneda: texto(r?.currency) };
    }),
    suscripciones: leer(async (): Promise<AppSuscrita[]> => {
      const r = await graphRequest<{
        data?: {
          whatsapp_business_api_data?: { id?: unknown; name?: unknown };
          override_callback_uri?: unknown;
        }[];
      } | null>(`${id}/subscribed_apps`, llamada);
      return (Array.isArray(r?.data) ? r.data : []).map((app) => ({
        id: texto(app?.whatsapp_business_api_data?.id),
        nombre: texto(app?.whatsapp_business_api_data?.name),
        ruta: clasificarRuta(app?.override_callback_uri, rutaPropia, sameWebhookPath, hostOf),
      }));
    }),
    salud: leer(async () =>
      leerSalud(await graphRequest<unknown>(`${id}?fields=health_status`, llamada))
    ),
    plantillas: leer(() => aprobadasDeMeta(id, token)),
  }));

  // ── Las aprobadas del CRM: de la base, sin leer(); si falla, la ruta da 500 ──
  const { template } = schema;
  const delCrmP = getDb()
    .select({ name: template.name, language: template.language })
    .from(template)
    .where(scoped(template.organizationId, organizationId, eq(template.status, "approved")));

  const [override_, salud_, nombre_, delCrm, cuentasLeidas] = await Promise.all([
    override,
    saludNumero,
    nombre,
    delCrmP,
    Promise.all(
      porCuenta.map(async (p) => ({
        info: await p.info,
        suscripciones: await p.suscripciones,
        salud: await p.salud,
        plantillas: await p.plantillas,
      }))
    ),
  ]);

  const revisadas: CuentaRevisada[] = cuentas.map(({ id, papel }, i) => {
    const l = cuentasLeidas[i]!;
    const plantillas: Lectura<PlantillasDeCuenta> = !l.plantillas.ok
      ? l.plantillas
      : {
          ok: true,
          valor:
            l.plantillas.valor.tipo === "no_guarda"
              ? { tipo: "no_guarda" }
              : {
                  tipo: "lista",
                  aprobadas: l.plantillas.valor.aprobadas.length,
                  faltan: plantillasFaltantes(delCrm, l.plantillas.valor.aprobadas),
                },
        };
    return { id, papel, info: l.info, suscripciones: l.suscripciones, salud: l.salud, plantillas };
  });

  return {
    revisadoEn: new Date().toISOString(),
    numero: {
      id: numero,
      mostrado: creds.displayPhoneNumber,
      override: override_,
      salud: salud_,
      nombre: nombre_,
    },
    cuentas: revisadas,
    plantillasDelCrm: delCrm.length,
    veredicto: {
      entrantes: veredictoEntrantes(override_, revisadas),
      envios: veredictoEnvios(salud_, revisadas),
      plantillas: veredictoPlantillas(revisadas),
    },
  };
}
