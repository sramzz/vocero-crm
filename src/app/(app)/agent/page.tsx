import { AgentClient } from "@/components/agent/agent-client";
import { notFound } from "next/navigation";
import { getSessionOrNull } from "@/lib/auth/session";
import { canConfigure } from "@/lib/auth/roles";

export const dynamic = "force-dynamic";

export default async function AgentPage() {
  const session = await getSessionOrNull();
  if (!session || !canConfigure(session.role)) notFound();
  return <AgentClient />;
}
