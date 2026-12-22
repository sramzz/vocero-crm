"use client";

import { useId } from "react";
import { etiquetaDeRolEnEquipo, rolesDeEquipo, rolesOfrecidos, sedesAlCambiarDeRol, type RolDeEquipo, type Sede } from "@/lib/equipo";
import { Label } from "@/components/ui/label";
import { useVocabulario } from "@/components/vocabulario";

export type AmbitoEquipo = { role: RolDeEquipo; sedeIds: string[] };

export function ambitoInicial(sedes: Sede[]): AmbitoEquipo {
  const predeterminada = sedes.find((sede) => sede.predeterminada);
  return { role: "member", sedeIds: predeterminada ? [predeterminada.id] : [] };
}

export function ambitoCompleto({ role, sedeIds }: AmbitoEquipo) {
  // 075 — El profesional no lleva sedes: sin sedes es lo correcto, no una falta.
  return role === "owner" || role === "profesional" || sedeIds.length > 0;
}

export function SelectorAmbito({ ambito, sedes, profesionales = false, onChange }: {
  ambito: AmbitoEquipo;
  sedes: Sede[];
  /** 075 — El rol Profesional solo se ofrece con la bandera (la decide el servidor). */
  profesionales?: boolean;
  onChange: (ambito: AmbitoEquipo) => void;
}) {
  const id = useId();
  const { role, sedeIds } = ambito;
  const palabraProfesional = useVocabulario().profesional.uno;

  return (
    <div className="space-y-3">
      <div className="space-y-1.5">
        <Label htmlFor={id}>Rol</Label>
        <select
          id={id}
          className="block h-10 w-full rounded-md border border-input bg-background px-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          value={role}
          onChange={(e) => {
            const nuevoRol = rolesDeEquipo.find((rol) => rol === e.target.value);
            if (!nuevoRol) return;
            onChange({ role: nuevoRol, sedeIds: sedesAlCambiarDeRol(nuevoRol, sedeIds, ambitoInicial(sedes).sedeIds) });
          }}
        >
          {rolesOfrecidos(profesionales, role).map((rol) => (
            <option key={rol} value={rol}>{etiquetaDeRolEnEquipo(rol, palabraProfesional)}</option>
          ))}
        </select>
      </div>
      {role === "owner" ? (
        <p className="text-sm text-muted-foreground">Acceso a todas las sedes.</p>
      ) : role === "profesional" ? (
        <p className="text-sm text-muted-foreground">No atiende chats. Sus sedes salen de su horario.</p>
      ) : (
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium">{role === "member" ? "Sede" : "Sedes"}</legend>
          {sedes.map((sede) => (
            <label key={sede.id} className="flex items-center gap-2 text-sm">
              <input
                className="accent-primary"
                type={role === "member" ? "radio" : "checkbox"}
                name={id}
                checked={sedeIds.includes(sede.id)}
                onChange={(e) => onChange({ role, sedeIds: role === "member" ? [sede.id]
                  : e.target.checked ? [...sedeIds, sede.id] : sedeIds.filter((sedeId) => sedeId !== sede.id) })}
              />
              {sede.nombre}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
