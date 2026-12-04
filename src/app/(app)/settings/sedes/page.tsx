import { notFound, redirect } from "next/navigation";
import { SedesClient } from "@/components/settings/sedes-client";
import { OperacionClient } from "@/components/settings/operacion-client";
import { filtroDeAmbito } from "@/lib/auth/capacidades";
import { getSessionOrNull } from "@/lib/auth/session";
import { listarSedes } from "@/server/equipo/acceso";

export const dynamic = "force-dynamic";

export default async function SedesPage() {
  const session = await getSessionOrNull();
  if (!session) redirect("/login");
  if (filtroDeAmbito(session.politica, "sedes.leer", "sedes") === "ninguno") notFound();
  return (
    <div className="space-y-8">
      <SedesClient sedes={await listarSedes(session)} puedeCrear={session.politica["sedes.crear"] === "organizacion"}
        puedeRetirar={session.politica["sedes.retirar"] === "organizacion"} />
      {session.politica["sedes.crear"] === "organizacion" && <OperacionClient />}
    </div>
  );
}
