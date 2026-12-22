import { redirect } from "next/navigation";
import { PipelineClient } from "@/components/pipeline/pipeline-client";
import { esSoloProfesional } from "@/lib/auth/roles";
import { getSessionOrNull } from "@/lib/auth/session";

export const dynamic = "force-dynamic";

export default async function PipelinePage() {
  // 075 — La cuenta del doctor no ve el pipeline: la raíz decide a dónde va.
  const session = await getSessionOrNull();
  if (esSoloProfesional(session?.role)) redirect("/");
  return <PipelineClient />;
}
