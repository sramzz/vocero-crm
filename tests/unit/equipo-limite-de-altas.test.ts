import { APIError } from "better-auth/api";
import { describe, expect, it } from "vitest";
import { resultadoDeErrorDeAlta } from "@/server/equipo/errores-alta";
import { respuestaEquipo } from "@/server/equipo/http";

/**
 * Crear una cuenta desde Equipo pasa por Better Auth, que limita las altas
 * (10 cada 10 minutos). Ese límite no es un dato inválido: se dice como límite.
 */

describe("el error de un alta en Equipo", () => {
  it("el límite de altas (429 de Better Auth) es «demasiadas_cuentas», no un dato inválido", () => {
    const limite = new APIError("TOO_MANY_REQUESTS", { message: "Demasiados intentos; espera unos minutos" });
    expect(resultadoDeErrorDeAlta(limite)).toBe("demasiadas_cuentas");
  });

  it("un correo repetido sigue siendo «cuenta_duplicada»", () => {
    const repetido = new APIError("UNPROCESSABLE_ENTITY", {
      message: "User already exists. Use another email.",
      code: "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL",
    });
    expect(resultadoDeErrorDeAlta(repetido)).toBe("cuenta_duplicada");
  });

  it("cualquier otro error de Better Auth sigue siendo «cuenta_invalida»", () => {
    expect(resultadoDeErrorDeAlta(new APIError("BAD_REQUEST", { message: "Contraseña muy corta", code: "PASSWORD_TOO_SHORT" })))
      .toBe("cuenta_invalida");
    expect(resultadoDeErrorDeAlta(new APIError("FORBIDDEN", { message: "No" }))).toBe("cuenta_invalida");
  });

  it("lo que no es de Better Auth no se disfraza: devuelve null para que se relance", () => {
    expect(resultadoDeErrorDeAlta(new Error("se cayó la base"))).toBeNull();
    expect(resultadoDeErrorDeAlta("texto")).toBeNull();
    expect(resultadoDeErrorDeAlta(undefined)).toBeNull();
  });

  it("la respuesta HTTP: 429 con el texto del límite, y el 422 de siempre para un dato inválido", async () => {
    const limite = respuestaEquipo("demasiadas_cuentas");
    expect(limite.status).toBe(429);
    expect(await limite.json()).toEqual({
      error: {
        code: "rate_limit",
        message: "Se crearon muchas cuentas en poco tiempo. Espera unos minutos e inténtalo de nuevo.",
      },
    });
    const invalida = respuestaEquipo("cuenta_invalida");
    expect(invalida.status).toBe(422);
    expect(((await invalida.json()) as { error: { message: string } }).error.message).toBe("No se pudo crear la cuenta");
  });
});
