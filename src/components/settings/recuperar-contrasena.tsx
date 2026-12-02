"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import { z } from "zod";
import { authClient } from "@/lib/auth/client";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const correo = z.email().max(254);
const tokenDeRecuperacion = z.string().regex(/^[\w-]{24,128}$/);

export function RecuperarContrasena({ modo }: { modo: "ayuda" | "solicitar" | "restablecer" }) {
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [confirmado, setConfirmado] = useState(false);

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const datos = new FormData(evento.currentTarget);
    setError("");
    setGuardando(true);
    try {
      if (modo === "solicitar") {
        const email = correo.safeParse(datos.get("email"));
        if (!email.success) {
          setError("Escribe un correo válido.");
          return;
        }
        const respuesta = await authClient.requestPasswordReset({ email: email.data });
        if (respuesta.error) {
          setError(respuesta.error.status === 429
            ? "Demasiadas solicitudes. Espera unos minutos." : "No se pudo enviar la solicitud. Inténtalo de nuevo.");
          return;
        }
      } else {
        const nueva = z.string().min(8).max(128).safeParse(datos.get("nueva"));
        if (!nueva.success || nueva.data !== datos.get("confirmacion")) {
          setError("Usa entre 8 y 128 caracteres y confirma la misma contraseña.");
          return;
        }
        const token = tokenDeRecuperacion.safeParse(window.location.hash.slice(1));
        if (!token.success) {
          setError("El enlace venció o ya se usó. Solicita otro desde el login.");
          return;
        }
        const respuesta = await authClient.resetPassword({ newPassword: nueva.data, token: token.data });
        if (respuesta.error) {
          setError(respuesta.error.code === "INVALID_TOKEN"
            ? "El enlace venció o ya se usó. Solicita otro desde el login."
            : "No se pudo restablecer la contraseña. Inténtalo de nuevo.");
          return;
        }
        window.history.replaceState(null, "", "/reset-password");
      }
      setConfirmado(true);
    } catch {
      setError("No se pudo conectar. Inténtalo de nuevo.");
    } finally {
      setGuardando(false);
    }
  }

  return (
    <Card className="shadow-md">
      <CardHeader>
        <CardTitle>{modo === "restablecer" ? "Restablecer contraseña" : "Recuperar contraseña"}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {modo === "ayuda" ? (
          <p className="text-sm">Pide al responsable de esta instancia que te ayude a recuperar el acceso.</p>
        ) : confirmado ? (
          <p role="status" className="text-sm">
            {modo === "solicitar" ? "Si el correo corresponde a una cuenta, recibirás un enlace para recuperar el acceso."
              : "Contraseña restablecida. Inicia sesión con la nueva contraseña."}
          </p>
        ) : (
          <form onSubmit={enviar} className="space-y-4">
            {modo === "solicitar" ? (
              <div className="space-y-1.5">
                <Label htmlFor="recuperar-correo">Correo</Label>
                <Input id="recuperar-correo" name="email" type="email" autoComplete="email" required />
              </div>
            ) : (
              <>
                <div className="space-y-1.5">
                  <Label htmlFor="recuperar-nueva">Contraseña nueva</Label>
                  <Input id="recuperar-nueva" name="nueva" type="password" autoComplete="new-password"
                    minLength={8} maxLength={128} required />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="recuperar-confirmacion">Confirma la contraseña nueva</Label>
                  <Input id="recuperar-confirmacion" name="confirmacion" type="password" autoComplete="new-password" required />
                </div>
              </>
            )}
            {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
            <Button type="submit" className="w-full" disabled={guardando}>
              {guardando ? "Enviando…" : modo === "solicitar" ? "Solicitar enlace" : "Guardar contraseña"}
            </Button>
          </form>
        )}
        <Link href="/login" className="block text-center text-sm text-primary hover:underline">Volver al inicio de sesión</Link>
      </CardContent>
    </Card>
  );
}
