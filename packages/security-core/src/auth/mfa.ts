import "server-only";
import { createSupabaseServerClient } from "./server-client.js";
import { totpCodeSchema } from "./schemas.js";
import { ok, err, type Result } from "../actions/result.js";
import { mapPostgresError, logServerError } from "../actions/errors.js";

export interface TotpFactor {
  id: string;
  friendlyName: string | null;
  status: "verified" | "unverified";
}

export async function enrollTotp(
  friendlyName?: string
): Promise<Result<{ factorId: string; qrCode: string; secret: string }>> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.mfa.enroll({
      factorType: "totp",
      friendlyName,
    });
    if (error || !data) {
      return err("INTERNAL_ERROR", "No se pudo iniciar el enrolamiento de MFA.");
    }
    return ok({ factorId: data.id, qrCode: data.totp.qr_code, secret: data.totp.secret });
  } catch (e) {
    logServerError("enrollTotp", e);
    const appError = mapPostgresError(e);
    return err(appError.code, appError.message);
  }
}

export async function challengeTotp(factorId: string): Promise<Result<{ challengeId: string }>> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.mfa.challenge({ factorId });
    if (error || !data) {
      return err("INTERNAL_ERROR", "No se pudo iniciar el desafío MFA.");
    }
    return ok({ challengeId: data.id });
  } catch (e) {
    logServerError("challengeTotp", e);
    const appError = mapPostgresError(e);
    return err(appError.code, appError.message);
  }
}

export async function verifyTotp(rawInput: {
  factorId: string;
  challengeId: string;
  code: unknown;
}): Promise<Result<null>> {
  const parsedCode = totpCodeSchema.safeParse(rawInput.code);
  if (!parsedCode.success) {
    return err("VALIDATION_ERROR", "El código MFA debe tener 6 dígitos.");
  }

  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.mfa.verify({
      factorId: rawInput.factorId,
      challengeId: rawInput.challengeId,
      code: parsedCode.data,
    });
    if (error) {
      return err("UNAUTHENTICATED", "Código MFA inválido o expirado.");
    }
    return ok(null);
  } catch (e) {
    logServerError("verifyTotp", e);
    const appError = mapPostgresError(e);
    return err(appError.code, appError.message);
  }
}

export async function listFactors(): Promise<Result<TotpFactor[]>> {
  try {
    const supabase = await createSupabaseServerClient();
    const { data, error } = await supabase.auth.mfa.listFactors();
    if (error || !data) {
      return err("INTERNAL_ERROR", "No se pudieron listar los factores MFA.");
    }
    return ok(
      data.totp.map((f) => ({
        id: f.id,
        friendlyName: f.friendly_name ?? null,
        status: f.status,
      }))
    );
  } catch (e) {
    logServerError("listFactors", e);
    const appError = mapPostgresError(e);
    return err(appError.code, appError.message);
  }
}

export async function unenrollFactor(factorId: string): Promise<Result<null>> {
  try {
    const supabase = await createSupabaseServerClient();
    const { error } = await supabase.auth.mfa.unenroll({ factorId });
    if (error) {
      return err("INTERNAL_ERROR", "No se pudo desactivar el factor MFA.");
    }
    return ok(null);
  } catch (e) {
    logServerError("unenrollFactor", e);
    const appError = mapPostgresError(e);
    return err(appError.code, appError.message);
  }
}
