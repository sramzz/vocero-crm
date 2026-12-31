import { z } from "zod";
import { apiError, parseBody, withAuth } from "@/lib/api";
import { getSessionOrNull } from "@/lib/auth/session";
import { isValidHex, resolveAccentSet } from "@/lib/branding";
import { CURRENCIES } from "@/lib/money";
import { getBranding, saveBranding } from "@/server/branding";

export const dynamic = "force-dynamic";

/** GET público: el login necesita la marca antes de autenticarse. */
export async function GET() {
  const session = await getSessionOrNull();
  const branding = await getBranding(session?.organizationId);
  return Response.json({ branding, accentSet: resolveAccentSet(branding.accent) });
}

/** 081 — Por partes: el nombre y la moneda se guardan en Marca; el color, en Apariencia. */
const putSchema = z
  .object({
    name: z.string().trim().min(1).max(30),
    accent: z.string().refine(isValidHex, "Color hex inválido (#rrggbb)"),
    /** La moneda del negocio: la única que el tablero suma. */
    currency: z.enum(CURRENCIES),
  })
  .partial()
  .refine((d) => Object.values(d).some((v) => v !== undefined), "Indica qué cambiar");

export const PUT = withAuth(async (session, req: Request) => {
  if (session.politica["marca.editar"] !== "organizacion") {
    return apiError(403, "forbidden", "Solo el propietario puede cambiar la marca");
  }
  const body = await parseBody(req, putSchema);
  if (!body.ok) return body.response;
  // Lo que no viene se conserva: cada pantalla envía solo lo suyo. El icono
  // siempre: se sube y se quita por su propia ruta, y sin esto guardar el
  // nombre borraría el logo sin que nadie lo pidiera.
  const actual = await getBranding(session.organizationId);
  await saveBranding(session.organizationId, {
    ...actual,
    ...body.data,
    favicon: actual.favicon,
  });
  return Response.json({ ok: true });
});
