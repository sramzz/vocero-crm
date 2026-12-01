import { LabClient } from "@/components/lab/lab-client";
import { notFound } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { canConfigure } from "@/lib/auth/roles";

export const dynamic = "force-dynamic";

export default async function LabPage() {
  const session = await getSessionOrNull();
  if (!session || !canConfigure(session.role)) notFound();
  return <LabClient />;
}
