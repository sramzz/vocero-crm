import { UserRound } from "lucide-react";
import { EmptyState } from "@/components/ui/empty-state";
import { MENSAJE_SIN_VINCULAR } from "@/lib/mis-citas";

/**
 * 075 · T51/T52 — Lo que ve la cuenta del doctor mientras nadie la vincula a un
 * profesional: «Mis citas» y «Mi disponibilidad» no tienen de quién ser.
 */
export function CuentaSinVincular() {
  return (
    <EmptyState
      icon={UserRound}
      className="min-h-0 flex-1 p-8"
      title="Cuenta sin vincular"
      description={MENSAJE_SIN_VINCULAR}
    />
  );
}
