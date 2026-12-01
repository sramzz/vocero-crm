"use client";

import { useId } from "react";
import { etiquetasDeRol, rolesDeEquipo, type RolDeEquipo, type Sede } from "@/lib/equipo";
import { Label } from "@/components/ui/label";

export type AmbitoEquipo = { role: RolDeEquipo; sedeIds: string[] };

export function ambitoInicial(sedes: Sede[]): AmbitoEquipo {
  const predeterminada = sedes.find((sede) => sede.predeterminada);
  return { role: "member", sedeIds: predeterminada ? [predeterminada.id] : [] };
}

export function ambitoCompleto({ role, sedeIds }: AmbitoEquipo) {
  return role === "owner" || sedeIds.length > 0;
}

export function SelectorAmbito({ ambito, sedes, onChange }: {
  ambito: AmbitoEquipo;
  sedes: Sede[];
  onChange: (ambito: AmbitoEquipo) => void;
}) {
  const id = useId();
  const { role, sedeIds } = ambito;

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
            const actuales = sedeIds.length ? sedeIds : ambitoInicial(sedes).sedeIds;
            const nuevasSedes = nuevoRol === "owner" ? [] : nuevoRol === "member" ? actuales.slice(0, 1) : actuales;
            onChange({ role: nuevoRol, sedeIds: nuevasSedes });
          }}
        >
          {rolesDeEquipo.map((rol) => <option key={rol} value={rol}>{etiquetasDeRol[rol]}</option>)}
        </select>
      </div>
      {role === "owner" ? (
        <p className="text-sm text-muted-foreground">Acceso a todas las sedes.</p>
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
