import { z } from "zod";
import { parseBody } from "@/lib/api";
import { mockGuard } from "@/lib/dev-guard";
import { getWaMockState } from "@/server/dev/wa-mock-state";

export const dynamic = "force-dynamic";

/**
 * 074 — Siembra lo que «Revisar la conexión con Meta» lee: la salud de un
 * número o una cuenta, el nombre para mostrar, el nombre de una cuenta, qué
 * plantillas lista cada una, y los fallos y cuelgues por id. También las
 * suscripciones y los overrides de número, que el `POST` normal del mock no
 * deja poner hacia un host ajeno (verifica el callback de verdad).
 *
 * Una sola regla: los registros se mezclan POR CLAVE (cada clave que viene
 * reemplaza la del estado; con `null`, la borra) y los arreglos se reemplazan
 * enteros. Tras `mockGuard()`: en producción, 404.
 */
const esquema = z.object({
  salud: z.record(z.string(), z.unknown().nullable()).optional(),
  nombres: z
    .record(
      z.string(),
      z
        .object({
          verified_name: z.string().optional(),
          name_status: z.string().optional(),
          quality_rating: z.string().optional(),
          new_name_status: z.string().optional(),
          new_display_name: z.string().optional(),
        })
        .nullable()
    )
    .optional(),
  infoCuentas: z
    .record(
      z.string(),
      z.object({ name: z.string().optional(), currency: z.string().optional() }).nullable()
    )
    .optional(),
  plantillasPorCuenta: z.record(z.string(), z.array(z.string()).nullable()).optional(),
  fallan: z.array(z.string()).optional(),
  colgadas: z.array(z.string()).optional(),
  suscripciones: z
    .record(z.string(), z.object({ overrideCallbackUri: z.string().nullable() }).nullable())
    .optional(),
  overridesDeNumero: z.record(z.string(), z.string().nullable()).optional(),
});

/** Mezcla por clave: `null` borra la clave; lo demás la reemplaza. */
function mezclar<T>(destino: Record<string, T>, origen: Record<string, T | null> | undefined) {
  for (const [clave, valor] of Object.entries(origen ?? {})) {
    if (valor === null) delete destino[clave];
    else destino[clave] = valor;
  }
}

export async function POST(req: Request) {
  const guard = mockGuard();
  if (guard) return guard;

  const body = await parseBody(req, esquema);
  if (!body.ok) return body.response;

  const state = getWaMockState();
  const d = body.data;
  mezclar(state.salud, d.salud);
  mezclar(state.nombres, d.nombres);
  mezclar(state.infoCuentas, d.infoCuentas);
  mezclar(state.plantillasPorCuenta, d.plantillasPorCuenta);
  mezclar(state.wabaSubscriptions, d.suscripciones);
  mezclar(state.phoneWebhooks, d.overridesDeNumero);
  if (d.fallan) state.fallan = d.fallan;
  if (d.colgadas) state.colgadas = d.colgadas;
  return Response.json({ ok: true });
}

/** Vacía solo los seis campos 074: no toca suscripciones ni overrides. */
export async function DELETE() {
  const guard = mockGuard();
  if (guard) return guard;

  const state = getWaMockState();
  state.salud = {};
  state.nombres = {};
  state.infoCuentas = {};
  state.plantillasPorCuenta = {};
  state.fallan = [];
  state.colgadas = [];
  return Response.json({ ok: true });
}
