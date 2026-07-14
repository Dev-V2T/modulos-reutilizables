import { createBrowserClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

/**
 * Cliente de browser. A diferencia de server-client.ts, no lee
 * process.env directamente acá: recibe url/anonKey explícitos para que la
 * app consumidora controle cómo los expone (normalmente vía variables
 * NEXT_PUBLIC_*), sin acoplar este módulo a un nombre de variable de
 * entorno específico.
 */
export function createSupabaseBrowserClient(url: string, anonKey: string): SupabaseClient {
  return createBrowserClient(url, anonKey);
}
