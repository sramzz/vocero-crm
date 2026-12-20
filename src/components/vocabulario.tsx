"use client";

import { createContext, useContext } from "react";
import { VOCABULARIO_POR_DEFECTO, type Vocabulario } from "@/lib/vocabulario";

/**
 * 075 — Las palabras del negocio (plan § 11) para las pantallas de cliente.
 * El layout de la app lee el vocabulario en el servidor y `AppShell` lo pone
 * en este contexto; sin proveedor, `useVocabulario()` devuelve el de por
 * defecto («Profesional», «Sala», «Servicio»).
 */
const VocabularioContext = createContext<Vocabulario>(VOCABULARIO_POR_DEFECTO);

export function VocabularioProvider({
  value,
  children,
}: {
  value: Vocabulario;
  children: React.ReactNode;
}) {
  return <VocabularioContext.Provider value={value}>{children}</VocabularioContext.Provider>;
}

export function useVocabulario(): Vocabulario {
  return useContext(VocabularioContext);
}
