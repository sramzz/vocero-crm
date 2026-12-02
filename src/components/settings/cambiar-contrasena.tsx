"use client";

import { useState, type FormEvent } from "react";
import { z } from "zod";
import { authClient } from "@/lib/auth/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const contrasenas = z.object({
  actual: z.string().min(1, "Escribe tu contraseña actual."),
  nueva: z.string().min(8, "Usa al menos 8 caracteres.").max(128, "Usa hasta 128 caracteres."),
  confirmacion: z.string(),
}).refine(({ nueva, confirmacion }) => nueva === confirmacion, "Las contraseñas nuevas no coinciden.");

export function CambiarContrasena() {
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [exito, setExito] = useState(false);

  async function guardar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const formulario = evento.currentTarget;
    const datos = contrasenas.safeParse(Object.fromEntries(new FormData(formulario)));
    setExito(false);
    setError("");
    if (!datos.success) {
      setError(datos.error.issues[0]?.message ?? "Revisa los campos.");
      return;
    }
    setGuardando(true);
    try {
      const respuesta = await authClient.changePassword({
        currentPassword: datos.data.actual,
        newPassword: datos.data.nueva,
        revokeOtherSessions: true,
      });
      if (respuesta.error) {
        setError(respuesta.error.code === "INVALID_PASSWORD"
          ? "La contraseña actual es incorrecta." : "No se pudo cambiar la contraseña.");
        return;
      }
      formulario.reset();
      setExito(true);
    } catch {
      setError("No se pudo cambiar la contraseña. Revisa la conexión.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Card className="max-w-lg">
      <CardHeader>
        <CardTitle>Cambiar contraseña</CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={guardar} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="contrasena-actual">Contraseña actual</Label>
            <Input id="contrasena-actual" name="actual" type="password" autoComplete="current-password" required />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="contrasena-nueva">Contraseña nueva</Label>
            <Input id="contrasena-nueva" name="nueva" type="password" autoComplete="new-password"
              required minLength={8} maxLength={128} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="contrasena-confirmacion">Confirma la contraseña nueva</Label>
            <Input id="contrasena-confirmacion" name="confirmacion" type="password" autoComplete="new-password" required />
          </div>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          {exito && <p role="status" className="text-sm text-success-text">Contraseña cambiada. Se cerraron tus otras sesiones.</p>}
          <Button type="submit" disabled={guardando}>{guardando ? "Guardando…" : "Guardar contraseña"}</Button>
        </form>
      </CardContent>
    </Card>
  );
}
