import "server-only";
import { createSupabaseServerClient } from "./server-client.js";
import { credentialsSchema, emailSchema, passwordSchema, signUpCredentialsSchema } from "./schemas.js";
import { ok, err, type Result } from "../actions/result.js";
import { mapPostgresError, logServerError } from "../actions/errors.js";

/**
 * signIn/signUp/signOut/requestPasswordReset/updatePassword: bordes que
 * devuelven Result<T>, con validación Zod estricta de todo input antes de
 * tocar Supabase. No exponen mensajes de error crudos de Supabase (podrían
 * filtrar si un email existe, por ejemplo).
 */

export async function signIn(rawInput: unknown): Promise<Result<{ userId: string }>> {
  const parsed = credentialsSchema.safeParse(rawInput);
  if (!parsed.success) {
    return err("VALIDATION_ERROR", "Credenciales inválidas.");
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signInWithPassword(parsed.data);
    if (error || !data.user) {
      return err("UNAUTHENTICATED", "Email o contraseña incorrectos.");
    }
    return ok({ userId: data.user.id });
  } catch (e) {
    logServerError("signIn", e);
    const appError = mapPostgresError(e);
    return err(appError.code, appError.message);
  }
}

export async function signUp(rawInput: unknown): Promise<Result<{ userId: string }>> {
  // A diferencia de signIn, acá se valida con signUpCredentialsSchema (no
  // credentialsSchema): exige la política real de contraseñas (mínimo 12
  // caracteres + mayúscula/minúscula/número) para que el registro no pueda
  // crear cuentas con contraseñas triviales (ZT-004).
  const parsed = signUpCredentialsSchema.safeParse(rawInput);
  if (!parsed.success) {
    return err("VALIDATION_ERROR", "Datos de registro inválidos.");
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.signUp(parsed.data);
    if (error || !data.user) {
      return err("CONFLICT", "No se pudo completar el registro.");
    }
    return ok({ userId: data.user.id });
  } catch (e) {
    logServerError("signUp", e);
    const appError = mapPostgresError(e);
    return err(appError.code, appError.message);
  }
}

export async function signOut(): Promise<Result<null>> {
  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.signOut();
    if (error) {
      return err("INTERNAL_ERROR", "No se pudo cerrar la sesión.");
    }
    return ok(null);
  } catch (e) {
    logServerError("signOut", e);
    const appError = mapPostgresError(e);
    return err(appError.code, appError.message);
  }
}

export async function requestPasswordReset(rawEmail: unknown): Promise<Result<null>> {
  const parsed = emailSchema.safeParse(rawEmail);
  if (!parsed.success) {
    // Nunca revelar si un email existe o no en el sistema: mismo Result
    // (ok, sin dato) tanto si el formato es inválido como si el envío falla.
    return ok(null);
  }

  try {
    const supabase = await createSupabaseServerClient();
    await supabase.auth.resetPasswordForEmail(parsed.data);
  } catch (e) {
    logServerError("requestPasswordReset", e);
  }

  return ok(null);
}

export async function updatePassword(rawPassword: unknown): Promise<Result<null>> {
  const parsed = passwordSchema.safeParse(rawPassword);
  if (!parsed.success) {
    return err("VALIDATION_ERROR", "La nueva contraseña no cumple los requisitos mínimos.");
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.updateUser({ password: parsed.data });
    if (error) {
      return err("INTERNAL_ERROR", "No se pudo actualizar la contraseña.");
    }
    return ok(null);
  } catch (e) {
    logServerError("updatePassword", e);
    const appError = mapPostgresError(e);
    return err(appError.code, appError.message);
  }
}
