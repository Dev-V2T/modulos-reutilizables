# SQL de referencia — `integrations-webhooks`

Igual que en `@modulos/security-core`: este archivo **no se ejecuta desde el
paquete npm**. Un paquete de código no corre migraciones contra el proyecto
Supabase del consumidor.

## Cómo usarlo

1. Copiá `schema.sql` a `supabase/migrations/` de tu proyecto, con un
   timestamp de migración apropiado (ej.
   `20260714120000_integrations_webhooks_schema.sql`).
2. Ajustá `tenant_id` al tipo/FK real de tu proyecto si tu jerarquía de
   "cliente"/organización difiere de un simple `uuid`.
3. Configurá cifrado at-rest para `webhook_sources.secret` y
   `webhook_endpoints.secret` (ej. `pgsodium`, o cifrado a nivel de
   aplicación antes del INSERT) — a diferencia de `api_keys.key_hash`, estos
   dos SÍ necesitan quedar recuperables en texto plano porque cada
   verificación/firma de HMAC los vuelve a usar (ver README del paquete,
   "Decisiones y supuestos").
4. Corré `supabase db push` (o tu mecanismo de migraciones).

## Qué crea

- **`integrations.api_keys`**: una fila por API key emitida. `key_hash` es
  el único material persistido del secreto (SHA-256); `scopes` nunca puede
  quedar vacío (constraint `check`).
- **`integrations.webhook_sources`** + **`integrations.replay_nonces`**:
  fuentes autorizadas a mandar webhooks entrantes, y el dedupe anti-replay
  asociado.
- **`integrations.webhook_endpoints`** + **`integrations.webhook_deliveries`**:
  suscripciones de un cliente a webhooks salientes, y el log append-only de
  cada intento de entrega.
- RLS habilitada con cero policies (deny-by-default) en las cinco tablas:
  solo `service_role` (server-side) puede leer/escribir por defecto. Ver el
  comentario al final de `schema.sql` si tu app necesita exponer una vista
  de solo lectura al propio cliente.
