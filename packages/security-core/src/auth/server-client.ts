import "server-only";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import type { SupabaseClient } from "@supabase/supabase-js";

export interface ServerClientConfig {
  url: string;
  anonKey: string;
}

interface CookieToSet {
  name: string;
  value: string;
  options?: Record<string, unknown>;
}

/**
 * Cliente de servidor con manejo de cookies vía next/headers. `cookies()`
 * es async desde Next.js 15 (Dynamic APIs) — se espera explícitamente acá.
 */
export async function createSupabaseServerClient(config?: ServerClientConfig): Promise<SupabaseClient> {
  const url = config?.url ?? process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = config?.anonKey ?? process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !anonKey) {
    throw new Error(
      "[security-core] createSupabaseServerClient requiere NEXT_PUBLIC_SUPABASE_URL y " +
        "NEXT_PUBLIC_SUPABASE_ANON_KEY (o config explícita)."
    );
  }

  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: CookieToSet[]) {
        try {
          for (const { name, value, options } of cookiesToSet) {
            cookieStore.set(name, value, options);
          }
        } catch {
          // cookieStore.set() lanza si se llama desde un Server Component
          // puro (no puede escribir cookies fuera de una Server Action o
          // Route Handler). Es seguro ignorarlo cuando hay middleware
          // refrescando la sesión en paralelo, tal como recomienda la guía
          // oficial de @supabase/ssr para Next.js App Router.
        }
      },
    },
  });
}
