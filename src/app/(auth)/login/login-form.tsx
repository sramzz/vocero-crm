"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { signIn } from "@/lib/auth/client";
import { debeAvisarExpirada, huboSesionPrevia, TEXTO_SESION_EXPIRADA } from "@/lib/sesion";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function LoginForm({
  registroAbierto,
  haySesion,
}: {
  registroAbierto: boolean;
  /** 077 — ¿El servidor reconoce una sesión en esta petición? */
  haySesion: boolean;
}) {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [expirada, setExpirada] = useState(false);

  // 077 — En el efecto y no al pintar: el servidor no conoce `localStorage`.
  useEffect(() => {
    setExpirada(debeAvisarExpirada({ hubo: huboSesionPrevia(), haySesion }));
  }, [haySesion]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    const { error: err } = await signIn.email({ email, password });
    setLoading(false);
    if (err) {
      setError(
        err.status === 429
          ? "Demasiados intentos. Espera unos minutos."
          : "Correo o contraseña incorrectos."
      );
      return;
    }
    // A la raíz, no a la Bandeja: ahí se decide si toca la guía de inicio
    // (#86) o la Bandeja de siempre.
    router.push("/");
    router.refresh();
  }

  return (
    <Card className="shadow-md">
      <CardHeader>
        <CardTitle>Iniciar sesión</CardTitle>
      </CardHeader>
      <CardContent>
        {expirada && (
          <p role="status" className="mb-4 text-sm text-text-2">
            {TEXTO_SESION_EXPIRADA}
          </p>
        )}
        <form onSubmit={onSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="email">Correo</Label>
            <Input
              id="email"
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="password">Contraseña</Label>
            <Input
              id="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>
          {error && <p className="text-sm text-destructive">{error}</p>}
          <Button type="submit" className="w-full" disabled={loading}>
            {loading ? "Entrando…" : "Entrar"}
          </Button>
          <p className="text-center text-sm">
            <Link href="/forgot-password" className="text-primary hover:underline">Olvidé mi contraseña</Link>
          </p>
          {registroAbierto && (
            <p className="text-center text-sm text-muted-foreground">
              ¿Primera vez aquí?{" "}
              <Link href="/register" prefetch={false} className="text-primary hover:underline">
                Crear la cuenta inicial
              </Link>
            </p>
          )}
        </form>
      </CardContent>
    </Card>
  );
}
