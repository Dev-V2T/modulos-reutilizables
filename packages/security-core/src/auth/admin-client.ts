import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

export type AdminClientFactory = () => SupabaseClient;

export interface AdminClientConfig {
  url: string;
  serviceRoleKey: string;
}

/**
 * Cliente con service_role: bypassea RLS por completo. Aislado
 * deliberadamente en este único archivo (marcado "server-only") para que
 * cualquier uso de privilegios elevados sea auditable por revisión de
 * código — grep de este import es la forma de encontrar todos los puntos
 * que bypassean RLS en un proyecto consumidor.
 *
 * Nunca importar este módulo desde código que pueda ejecutarse en el
 * cliente: "server-only" hace que el build falle si ocurre.
 */
export function createAdminClient(config?: AdminClientConfig): SupabaseClient {
  const url = config?.url ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceRoleKey = config?.serviceRoleKey ?? process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceRoleKey) {
    throw new Error(
      "[security-core] createAdminClient requiere NEXT_PUBLIC_SUPABASE_URL y " +
        "SUPABASE_SERVICE_ROLE_KEY (o config explícita). No hay un default silencioso " +
        "para credenciales de este nivel de privilegio."
    );
  }

  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });
}
