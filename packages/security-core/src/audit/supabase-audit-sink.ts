import "server-only";
import type { AuditEntry, AuditSink } from "./types.js";
import { createAdminClient, type AdminClientFactory } from "../auth/admin-client.js";

export interface SupabaseAuditSinkOptions {
  /** Nombre de la RPC SECURITY DEFINER a invocar; ver sql/audit-schema.sql. */
  rpcName?: string;
  adminClientFactory?: AdminClientFactory;
}

/**
 * Implementación por defecto de AuditSink sobre Supabase: escribe vía una
 * RPC SECURITY DEFINER (ver sql/audit-schema.sql) para que el registro sea
 * append-only incluso para el propio actor — ni el actor autenticado ni el
 * rol de aplicación pueden hacer UPDATE/DELETE directo sobre audit.logs;
 * la única vía de escritura es esta función.
 */
export function createSupabaseAuditSink(options: SupabaseAuditSinkOptions = {}): AuditSink {
  const rpcName = options.rpcName ?? "write_audit_log";
  const adminClientFactory = options.adminClientFactory ?? createAdminClient;

  return async (entry: AuditEntry): Promise<void> => {
    const client = adminClientFactory();
    const { error } = await client.rpc(rpcName, {
      p_actor_id: entry.actorId,
      p_action: entry.action,
      p_occurred_at: entry.occurredAt,
      p_target_id: entry.targetId ?? null,
      p_metadata: entry.metadata ?? {},
    });
    if (error) {
      throw new Error(`[security-core] audit sink RPC "${rpcName}" falló: ${error.message}`);
    }
  };
}
