import "server-only";
import type { Subject } from "../authz/types.js";
import { createSupabaseServerClient } from "./server-client.js";

/** Ventana de frescura por defecto para considerar válido un AAL2 ya emitido. */
export const AAL2_FRESHNESS_MS = 5 * 60 * 1000; // 5 minutos

interface SupabaseAppMetadataClaims {
  app_permissions?: string[];
  app_roles?: string[];
}

/**
 * Única fuente de identidad válida para autorizar: usa `auth.getUser()`,
 * que revalida contra el servidor de Auth de Supabase. `auth.getSession()`
 * NUNCA debe usarse para decisiones de autorización — lee la cookie sin
 * revalidar y es spoofeable.
 */
export async function getCurrentUser(): Promise<Subject | null> {
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.auth.getUser();

  if (error || !data.user) {
    return null;
  }

  const user = data.user;
  const appMetadata = (user.app_metadata ?? {}) as SupabaseAppMetadataClaims;

  const { data: aalData } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();

  return {
    id: user.id,
    email: user.email ?? null,
    permissions: appMetadata.app_permissions ?? [],
    roles: appMetadata.app_roles ?? [],
    aal: (aalData?.currentLevel as "aal1" | "aal2" | undefined) ?? null,
    // Caveat documentado (ver README "Decisiones y supuestos"): el SDK de
    // Supabase no expone directamente "cuándo se verificó AAL2"; se usa
    // last_sign_in_at como la mejor aproximación disponible sin metadata
    // adicional. Si tu proyecto necesita precisión real, escribí un claim
    // propio (ej. "aal2_at") en el Custom Access Token Hook y leelo acá.
    aalAuthenticatedAt: user.last_sign_in_at ?? null,
  };
}

/**
 * true si el subject está en AAL2 y ese AAL2 fue emitido dentro de la
 * ventana de frescura dada. No alcanza con "tuvo AAL2 alguna vez": se exige
 * verificación reciente, alineado con el enfoque zero-trust de
 * "verificación continua", no solo en el login.
 */
export function isFreshAAL2(subject: Subject, freshnessMs: number = AAL2_FRESHNESS_MS): boolean {
  if (subject.aal !== "aal2") {
    return false;
  }
  if (!subject.aalAuthenticatedAt) {
    return false;
  }
  const authenticatedAt = new Date(subject.aalAuthenticatedAt).getTime();
  if (Number.isNaN(authenticatedAt)) {
    return false;
  }
  return Date.now() - authenticatedAt <= freshnessMs;
}
