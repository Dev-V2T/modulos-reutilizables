# Arquitectura — principios y relación con TEMPLATE-Crud

## Qué se hereda de `Dev-V2T/TEMPLATE-Crud`

Ese repo ya resolvió, con mucho rigor, el núcleo Zero-Trust para Next.js + Supabase: `getUser()`
server-side siempre, RLS default-deny en toda tabla, doble autorización (TypeScript + SQL) con
tests de paridad, `service_role` aislada, validación Zod `.strict()` anti mass-assignment, DTOs
explícitos (nunca `select('*')` al cliente), auditoría append-only no bloqueante, y una regla de
lint que impide que `core` importe de `modules`. Tiene además una rúbrica propia de 29 controles
(`estandar.yaml`) con "gates" que fuerzan nota F si fallan (RLS ausente, `service_role` filtrada,
secretos `NEXT_PUBLIC_`, etc.). Todo esto es una base excelente y se usa como punto de partida.

## Qué se separa y por qué

En `TEMPLATE-Crud`, `src/core/actions/` mezcla dos cosas de naturaleza distinta:

1. `action-wrapper.ts` (`authedAction`) — el pipeline de seguridad puro: origen → sesión →
   autorización → validación → auditoría → resultado saneado. Esto es **agnóstico de cómo se
   guardan los datos**.
2. `crud.ts` (`createCrudActions`) — un factory que asume un patrón concreto de CRUD sobre una
   tabla Postgres. Esto **sí es una decisión de modelado de datos**, no un requisito de seguridad.

Un proyecto puede necesitar el pipeline de seguridad sin ese factory de CRUD (por ejemplo, si
opera sobre una API externa en vez de una tabla propia), o puede querer el factory de CRUD con
menos ceremonia en un contexto de bajo riesgo. Mezclarlos en un solo núcleo obliga a todo o nada.

**Por eso acá son dos paquetes:**

- `packages/security-core` — únicamente el pipeline de seguridad (`authedAction` o equivalente),
  autenticación, motor de autorización (RBAC/ABAC), auditoría, validación, config de entorno,
  headers de seguridad. Cero conocimiento de "tablas" o "entidades".
- `packages/crud-kit` — el factory de CRUD genérico, construido **sobre** `security-core` (lo
  importa, nunca al revés), con la misma filosofía de "seguro por construcción" pero como capa
  opcional.

Cualquier otro paquete de negocio (`business-rules`, `notifications`, etc.) puede depender de
`security-core` solo, de `security-core` + `crud-kit`, o de ninguno de los dos si no maneja datos
sensibles — la dependencia es explícita, nunca implícita.

## Principios que se mantienen (heredados, generalizados)

1. Nunca decidir autorización sobre una sesión sin revalidar contra el proveedor de auth.
2. El middleware/proxy nunca es la frontera de seguridad real.
3. Credenciales de máximo privilegio (service role / admin) aisladas y marcadas `server-only`.
4. RLS (o el equivalente del motor de datos que se use) default-deny en todo recurso nuevo.
5. Toda mutación pasa por un wrapper único que compone: origen → sesión → autorización →
   validación estricta → handler → saneo de errores → auditoría no bloqueante.
6. Autorización evaluada en más de una capa cuando el motor de datos lo permite (defensa en
   profundidad), con test de paridad entre capas.
7. Errores nunca crudos al cliente.
8. Validación estricta (anti mass-assignment) como única fuente de verdad del input.
9. Servidor → cliente solo DTOs explícitos, nunca filas crudas.
10. Auditoría append-only, no bloqueante: su fallo nunca tumba la operación principal.
11. Configuración/entorno validados al boot (fail-fast); nada sensible expuesto al bundle cliente.
12. El núcleo de seguridad es agnóstico: no importa de ningún paquete de negocio.

## Qué falta decidir (para revisión humana, no automática)

- Si en algún proyecto futuro se consolidan varios clientes en una sola base de datos
  (multi-tenant real, no la jerarquía interna de un solo cliente), `security-core` necesita un
  mecanismo explícito de aislamiento por tenant a nivel de motor de datos — está fuera del
  alcance de la corrida automática inicial y debe diseñarse con el caso real sobre la mesa.
- Cruce contra `TEMPLATE-Crud` completo (migraciones SQL, tests de paridad, fases documentadas)
  pendiente de una sesión con acceso completo al repo para decidir qué se migra tal cual y qué se
  reescribe.
