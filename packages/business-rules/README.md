# `@modulos/business-rules`

Motor de reglas de negocio genérico: una **máquina de estados configurable**. Vos definís
estados, transiciones válidas entre ellos y qué permiso (`ActionRef` de
`@modulos/security-core`) puede dispararlas — el motor no sabe qué es un "lead" ni un
"documento", ni codifica ninguna regla de un cliente puntual. La config vive **afuera** del
paquete, en el proyecto consumidor (o, para referencia, en `src/examples/` de este mismo
paquete — ver más abajo).

Construido **sobre** `@modulos/security-core`, nunca al lado ni en reemplazo suyo: la
autorización (`can()`) y la auditoría de cada transición pasan 100% por `security-core`. Este
paquete no reimplementa auth ni un sistema de roles propio.

---

## Instalación

Dentro de este monorepo (`pnpm` workspaces):

```jsonc
// apps/tu-app/package.json
{
  "dependencies": {
    "@modulos/business-rules": "workspace:*",
    "@modulos/security-core": "workspace:*",
    "next": "^15.2.3",
    "zod": "^4.0.0"
  }
}
```

Si `business-rules` viviera en otro repo: `"@modulos/business-rules": "github:tu-org/business-rules#v0.1.0"`.

`next` no es una dependencia directa de este paquete (no se importa nunca en su código), pero
es un requisito **transitivo real**: el entry point raíz (`@modulos/business-rules`) importa
`can()`/`Subject` de la raíz de `@modulos/security-core`, que a su vez importa
`next/headers`/`next/navigation` a nivel de módulo. Ver el punto 7 de "Decisiones y supuestos"
para el porqué de esa elección (no fue un descuido).

### Los tres entry points del paquete

| Import | Contenido | ¿Requiere Next? |
|---|---|---|
| `@modulos/business-rules` | `defineStateMachine()` + tipos — el motor puro | Sí (transitivamente, ver arriba) |
| `@modulos/business-rules/transitions` | `createTransitionAction()` — integración con `authedAction()` de `security-core` para Server Actions | Sí |
| `@modulos/business-rules/examples` | Las dos configs de ejemplo (`leadDeVentaDefinition`, `documentoCumplimientoDefinition`) — solo datos | No |

---

## Uso

### 1. Definí tu máquina de estados (`machine.ts`, código del módulo consumidor)

```ts
// src/modules/documentos/machine.ts
import { defineStateMachine, type StateMachineDefinition } from "@modulos/business-rules";

export type DocumentoState = "borrador" | "en_revision" | "aprobado" | "rechazado" | "publicado" | "archivado";

export interface DocumentoResource {
  id: string;
  autorId: string;
  revisadoEn: string | null;
}

export interface DocumentoTransitionContext {
  motivoRechazo?: string;
}

const definition: StateMachineDefinition<DocumentoState, DocumentoResource, DocumentoTransitionContext> = {
  id: "documento-cumplimiento",
  states: ["borrador", "en_revision", "aprobado", "rechazado", "publicado", "archivado"],
  initial: "borrador",
  transitions: [
    { name: "enviar_a_revision", from: "borrador", to: "en_revision", action: "documento:enviar_a_revision" },
    { name: "aprobar", from: "en_revision", to: "aprobado", action: "documento:aprobar" },
    {
      name: "rechazar",
      from: "en_revision",
      to: "rechazado",
      action: "documento:rechazar",
      guard: ({ context }) => Boolean(context.motivoRechazo?.trim()),
    },
    { name: "reenviar_a_revision", from: "rechazado", to: "en_revision", action: "documento:reenviar_a_revision" },
    {
      name: "publicar",
      from: "aprobado",
      to: "publicado",
      action: "documento:publicar",
      guard: ({ resource }) => resource.revisadoEn !== null,
    },
    { name: "archivar", from: "*", to: "archivado", action: "documento:archivar" },
  ],
};

export const documentoMachine = defineStateMachine(definition);
```

`defineStateMachine()` valida la config al construirla (falla fuerte si `initial` no está en
`states`, si un `to`/`from` referencia un estado inexistente, o si dos transiciones con el mismo
`name` tienen `from` superpuestos) — un error de config nunca llega a producción sin haber roto
el build/arranque primero.

### 2. (Si aplica) Registrá las `PolicyFn` de ABAC/ReBAC que dependan del subject (`policies.ts`)

```ts
// src/modules/documentos/policies.ts
import { registerPolicy } from "@modulos/security-core";
import type { DocumentoResource } from "./machine";

// La regla de "cuatro ojos" (el revisor no puede ser el autor) depende de
// QUIÉN es el subject frente al recurso — por diseño, un guard de
// business-rules NUNCA recibe `subject` (ver "Decisiones y supuestos" #2),
// así que esto se registra acá, no en `machine.ts`.
registerPolicy<DocumentoResource>("documento:aprobar", (subject, _action, resource) => resource.autorId !== subject.id);
```

### 3. `queries.ts` — obtención del cliente Supabase (misma costura que `crud-kit`)

```ts
// src/modules/documentos/queries.ts
import "server-only";
import { createSupabaseServerClient } from "@modulos/security-core/auth";
import type { Subject } from "@modulos/security-core";

export async function getSupabaseForSubject(_subject: Subject) {
  return createSupabaseServerClient();
}
```

### 4. `actions.ts` — la Server Action de la transición

```ts
// src/modules/documentos/actions.ts
"use server";
import "server-only";
import { z } from "zod";
import { AppError } from "@modulos/security-core";
import { createTransitionAction } from "@modulos/business-rules/transitions";
import "./policies"; // registra las PolicyFn ANTES de que actions.ts se use
import { documentoMachine, type DocumentoResource } from "./machine";
import { getSupabaseForSubject } from "./queries";

type DocumentoRow = DocumentoResource & { estado: "borrador" | "en_revision" | "aprobado" | "rechazado" | "publicado" | "archivado" };

const aprobarSchema = z.strictObject({ id: z.uuid() });

export const aprobarDocumento = createTransitionAction<
  DocumentoRow["estado"],
  z.infer<typeof aprobarSchema>,
  DocumentoRow,
  DocumentoRow
>({
  machine: documentoMachine,
  transitionName: "aprobar",
  schema: aprobarSchema,
  getState: (resource) => resource.estado,
  loadResource: async (input, subject) => {
    const supabase = await getSupabaseForSubject(subject);
    const { data } = await supabase
      .from("documentos")
      .select("id,autor_id,revisado_en,estado")
      .eq("id", input.id)
      .maybeSingle();
    return data
      ? { id: data.id, autorId: data.autor_id, revisadoEn: data.revisado_en, estado: data.estado }
      : undefined;
  },
  persist: async (input, resource, to, subject) => {
    const supabase = await getSupabaseForSubject(subject);
    // Update CONDICIONADO al estado que el motor asumió como `from`: si otra
    // request ya movió el documento entre `loadResource` y acá, esto afecta
    // 0 filas — se detecta y se reporta CONFLICT, nunca un éxito fantasma
    // (mismo patrón que `crud-kit` usa para update/remove).
    const { data, error } = await supabase
      .from("documentos")
      .update({ estado: to })
      .eq("id", input.id)
      .eq("estado", resource.estado)
      .select("id,autor_id,revisado_en,estado")
      .maybeSingle();
    if (error) throw error;
    if (!data) {
      throw new AppError("CONFLICT", "El documento cambió de estado antes de esta operación.");
    }
    return { id: data.id, autorId: data.autor_id, revisadoEn: data.revisado_en, estado: data.estado };
  },
});
```

`aprobarDocumento` es una Server Action `Result<T>` normal — se llama exactamente igual que
cualquier acción hecha a mano con `authedAction()` de `security-core`, o que las que devuelve
`createCrudResource()` de `crud-kit`.

### 5. UI: qué botones mostrar (`@modulos/business-rules`, motor puro, sin Server Action)

```ts
// Server Component
import { documentoMachine } from "@/modules/documentos/machine";

const disponibles = await documentoMachine.listAllowedTransitions({
  subject,
  from: documento.estado,
  resource: documento,
});
// disponibles: solo las transiciones para las que el subject tiene PERMISO
// y cuyo guard de negocio pasa AHORA MISMO — nunca un botón que falle al primer click.
```

### Los ejemplos incluidos (`@modulos/business-rules/examples`)

```ts
import { leadDeVentaDefinition, documentoCumplimientoDefinition } from "@modulos/business-rules/examples";
import { defineStateMachine } from "@modulos/business-rules";

const leadMachine = defineStateMachine(leadDeVentaDefinition);
```

Son ilustrativos — demuestran que el motor es agnóstico corriendo dos dominios sin relación
(`lead-de-venta.ts`, un CRM de ventas; `documento-cumplimiento.ts`, control documental) sobre el
mismo `defineStateMachine()`. No son un requisito del paquete ni deberían importarse en código de
producción real de un cliente — copiá el patrón, no el import.

---

## Investigación previa (2025-2026)

Antes de escribir código se revisaron fuentes de buenas prácticas actuales sobre máquinas de
estado configurables y control de acceso, para contrastar contra el diseño elegido:

- Guías 2025/2026 de máquinas de estado en TypeScript (ej. artículos sobre XState v5, "Composable
  State Machines in TypeScript", "State Machines in Practice") coinciden en: mantener el núcleo de
  la máquina determinístico (mismo estado + evento → mismo resultado), poner los efectos de lado
  en los bordes, y **hacer imposibles las transiciones inválidas** en vez de manejarlas como caso
  de error en runtime. Los guards deberían ser puros y rápidos, sin I/O.
- Comparativas RBAC vs. ABAC vs. PBAC 2025 (oso.dev) recomiendan RBAC para permisos de función
  estables + ABAC para atributos dinámicos de recurso, y advierten específicamente contra la
  **fragmentación de autorización**: reglas ABAC repetidas o reimplementadas en distintos
  servicios llevan a decisiones inconsistentes e inauditables. La recomendación es centralizar la
  decisión en un único motor de políticas.
- Documentación de patentes/diseños de motores de transición de estado dirigidos por metadata
  (USPTO, "Meta data driven state transition engine") describe el patrón general que se adoptó
  acá: reglas de transición en config, evaluadas en runtime, con handlers plegables por acción.

**Dónde se siguió un enfoque distinto al hallado, y por qué:**

- Se consideró usar una librería de statecharts completa (XState v5, la referencia del
  ecosistema) en vez de escribir el motor a mano. Se descartó: XState modela jerarquías de
  estados, actores y estados paralelos — mucho más de lo que este paquete necesita (una máquina
  plana de estados de negocio con permiso + guard por transición), y no tiene ningún punto de
  integración nativo con `can()`/auditoría de `security-core`. Adoptarla habría significado
  aprender su propio modelo mental y de todos modos escribir una capa de integración equivalente
  a la de acá — con una superficie de dependencia mucho mayor para un beneficio que el caso de uso
  no pide.
- La guía de que los guards sean **puros y sin I/O** se adoptó como recomendación fuerte
  (documentada en `TransitionGuard`), pero NO se fuerza en el tipo: `TransitionGuard` puede
  devolver `Promise<boolean>`. Se prefirió flexibilidad documentada sobre una restricción dura,
  porque algunas reglas de forma del dato legítimamente necesitan una lectura adicional (ej.
  "¿ya existe otro documento del mismo tipo en revisión?"). Lo que si se forzó estructuralmente
  (no solo documentó) fue la frontera guard vs. autorización: ver el punto 2 más abajo — ahí el
  argumento de "evitar fragmentación de autorización" (oso.dev) se aplicó literalmente,
  eliminando `subject` del tipo de guard para que ninguna regla de "quién" pueda colarse fuera de
  `security-core`.

---

## Decisiones y supuestos

Esta sección documenta cada punto donde una decisión quedaba abierta, tomando siempre la opción
más segura por defecto.

1. **`from` admite un estado, un array de estados, o `"*"` (comodín, cualquier estado).**
   `defineStateMachine()` rechaza en construcción (nunca en runtime) que dos transiciones
   compartan `name` con `from` superpuestos — incluyendo el comodín, que se considera superpuesto
   con cualquier otro `from`. Efecto: cada par `(estado, nombre de transición)` resuelve a
   **una única** transición activa, determinística. No hay reglas de precedencia que aprender ni
   ambigüedad posible sobre qué `to`/`action` aplica.

2. **Un guard NUNCA recibe `subject` — es una restricción de tipos, no solo una convención.**
   `TransitionGuardInput` no tiene ningún campo `subject`. Cualquier regla que dependa de quién es
   el subject (ownership, rol, relación con el recurso — ej. "el revisor no puede ser el autor")
   es autorización (ABAC/ReBAC) y pertenece a una `PolicyFn` registrada en `security-core`
   (`registerPolicy`) para el mismo `action` de la transición, nunca a un guard de acá. Es la
   frontera más importante que define este paquete: sin ella, sería trivial que un guard se
   convirtiera con el tiempo en un segundo sistema de autorización compitiendo con `can()` —
   exactamente el problema de "fragmentación de autorización" que la investigación previa
   describe. El ejemplo de `documento-cumplimiento.ts` (regla de "cuatro ojos" en `aprobar`)
   documenta el patrón correcto.

3. **`createTransitionAction()` exige un único `action` por `transitionName`, verificado en
   construcción.** Si `machine` tiene el mismo `transitionName` definido desde distintos estados
   de origen con `action` distinto, `createTransitionAction()` lanza al construirse (no en el
   primer request): `authedAction()` fija su `action` una sola vez, en construcción — no puede
   variar por request según el estado real del recurso. Si el permiso genuinamente depende del
   estado de origen, la alternativa correcta es una `PolicyFn` para un `action` compartido que
   branchee internamente sobre `getState(resource)`, o transiciones con nombres distintos (una
   `createTransitionAction()` por cada una).

4. **Dentro de `createTransitionAction()`, la transición se resuelve con `machine.resolveTransition()`
   (estructura + guard), NUNCA con `machine.canFire()` (que además llama `can()`).** `can()` ya
   se evaluó en el paso 5 de `authedAction()` con el `action` fijado en construcción; volver a
   llamarlo sería, en el mejor caso, trabajo redundante, y en el peor, una segunda invocación de
   una `PolicyFn` que puede implicar I/O (ej. una consulta ReBAC). `canFire()`/`listAllowedTransitions()`
   (que sí llaman `can()`) están pensadas para usarse **standalone**, fuera de una Server Action ya
   autorizada — por ejemplo, para decidir qué botones mostrar en un Server Component.

5. **Un rechazo de transición dentro de `createTransitionAction()` (`UNKNOWN_TRANSITION` o
   `GUARD_REJECTED`) se mapea a `AppError("CONFLICT")`, nunca a `VALIDATION_ERROR` ni `FORBIDDEN`.**
   Ambos casos son un conflicto entre el estado real del recurso y lo que la request asumía (ej.
   una carrera: el estado cambió entre que el cliente vio el botón y este request) — no un error
   de input (eso ya lo filtró Zod) ni de autorización (eso ya lo decidió `can()`). El motivo
   puntual viaja en `error.fieldErrors.transition` (`["UNKNOWN_TRANSITION"]` o
   `["GUARD_REJECTED"]`) para que el cliente pueda distinguirlos si lo necesita (ej. refrescar el
   estado del recurso vs. mostrar el mensaje de guard).

6. **La metadata de auditoría de `createTransitionAction()` SIEMPRE incluye `{ transition:
   transitionName }`, pero NUNCA `from`/`to` automáticamente.** Se consideró y se descartó agregar
   `from`/`to` por defecto: la única forma de capturarlos entre que `handler()` los calcula y que
   `auditMetadata()` los audita habría sido una variable mutable en el closure de
   `createTransitionAction()` — pero esa función se construye **una vez** y la Server Action
   resultante se **invoca una vez por request**; cualquier variable así declarada quedaría
   compartida entre requests concurrentes (una carrera clásica: el request A podría auditar el
   `to` del request B). Si el consumidor necesita auditar `from`/`to`, la forma segura es que su
   propio `persist()`/DTO de salida los incluya explícitamente (ej. devolver
   `{ ...dto, estado_anterior, estado_nuevo }`), y su propio `auditMetadata()` los lea de
   `output` — que sí es seguro, porque `output` es el valor de retorno de ESA invocación puntual,
   no una variable compartida.

7. **`can()`/`Subject`/`ActionRef` se importan de la RAÍZ de `@modulos/security-core`, no del
   subpath `/authz`, aunque eso arrastra el requisito transitivo de Next.** Se consideró
   activamente la alternativa (importar de `/authz`, que no depende de `next/headers`/
   `next/navigation` a nivel de módulo, dejando el motor puro 100% libre de Next). Se descartó por
   una razón de correctitud, no de conveniencia: con la config real de `tsup` de `security-core`
   en este workspace (`splitting: false`, un entry point por subpath), cada subpath se bundlea de
   forma independiente, y el `Map` singleton de `authz/registry.ts` puede terminar inlineado por
   separado en el chunk de `/authz` y en el de la raíz — el mismo fenómeno que `crud-kit` ya
   documentó en su propio README (hallazgo sobre `security-core` vs. `security-core/testing`). La
   convención de todo el ecosistema (`crud-kit`, cualquier `policies.ts` de un módulo) es registrar
   `PolicyFn` vía `registerPolicy()` importado de la RAÍZ; un `can()` de este motor resuelto contra
   el chunk de `/authz` correría el riesgo real y silencioso de no ver esas policies. Se prefirió
   esa garantía de correctitud por sobre ahorrarse una dependencia transitiva que, en la práctica,
   todo proyecto que usa este ecosistema ya tiene instalada de todos modos (la necesita para
   `security-core`).

8. **Las dos configs de ejemplo (`src/examples/`) son datos puros — no importan
   `@modulos/security-core` en absoluto (ni siquiera de forma transitiva).** El único uso de
   tipos de `security-core` en `types.ts` (`ActionRef`, `Subject`) es `import type`, borrado en
   compilación. El subpath `@modulos/business-rules/examples` puede importarse sin instalar Next
   ni `security-core` como dependencia runtime — solo como referencia/fixture de tests.

9. **`transitions` no puede estar vacío; `states` tampoco; toda transición necesita `action`.**
   Fallar en construcción ante una máquina "vacía" o con una transición sin permiso asociado es
   más seguro que aceptarla y descubrir el problema en el primer request real — mismo principio
   ("hacer imposibles las transiciones inválidas") citado en la investigación previa.

10. **Self-loops (`to === from`) y comodines que incluyen el propio estado destino (ej. `archivar`
    desde `"archivado"`) están permitidos, no son un caso especial.** Un guard/permiso sigue
    aplicando igual; el motor no le asigna significado especial a que el estado no cambie.

11. **Ningún estado se marca como "terminal" a nivel del motor.** Es 100% responsabilidad del
    consumidor no definir transiciones salientes de un estado que considere terminal (ej. `ganado`
    en el ejemplo de lead) — el motor simplemente no encontrará ninguna, y eso ya produce
    `UNKNOWN_TRANSITION`/lista vacía en `listAllowedTransitions()`.

12. **Este paquete nunca crea un cliente Supabase ni conoce el motor de datos.** `loadResource` y
    `persist` son 100% código del módulo consumidor (misma costura que `getSupabase(subject)` de
    `crud-kit`). El patrón recomendado para `persist()` — condicionar el `UPDATE` al `estado`
    (`from`) que el motor asumió, y tratar "0 filas afectadas" como `CONFLICT` en vez de éxito — se
    documenta en el ejemplo de uso, pero no se fuerza con ningún tipo: no hay forma de que este
    paquete, agnóstico del motor de datos, verifique que tu `persist()` realmente lo hace.

13. **`zod` se fija en `^4.0.0`**, igual que `security-core`/`crud-kit` en este workspace — misma
    instancia vía `workspace:*`, evitando la combinación (nunca ejercitada acá) de soportar `zod@3`
    en paralelo.

14. **Los tests usan namespaces de `action` únicos por archivo al registrar una `PolicyFn` ad hoc
    (ej. `"lead:contactar"` solo en `state-machine.test.ts`, `"documento:aprobar"` una sola vez por
    archivo), en vez de depender de que `resetPolicyRegistry()` (subpath `/testing`) efectivamente
    comparta el `Map` singleton con `registerPolicy()`/`can()` (raíz).** Es la misma precaución
    documentada por `crud-kit` (su hallazgo #15): si `security-core` se consume ya compilado con
    `splitting: false`, ese reset podría no limpiar la instancia real. Esta suite no depende de que
    funcione.

15. **Correr los tests requiere el monorepo instalado y `security-core` buildeado — no se
    ejecutaron en este entorno.** La tarea indicó explícitamente no correr `npm install`; por lo
    tanto `pnpm --filter @modulos/business-rules test` no se corrió acá. El código se escribió y
    revisó manualmente contra las firmas reales de `security-core` (leídas directamente de su
    código fuente en este mismo workspace), pero falta la verificación de ejecución real una vez
    que el monorepo tenga `pnpm install` + `pnpm --filter @modulos/security-core build`.

    En una revisión posterior sí se corrió `tsc --noEmit` sobre `src/` y `tests/` (sin `pnpm
    install`, usando `.d.ts` locales escritos a mano para imitar exactamente la superficie
    pública real de `@modulos/security-core`/`zod`/`vitest` — no una instalación real). Eso detectó
    y corrigió un error de tipos genuino en `tests/transition-action.test.ts` (el segundo test de
    "construcción": `defineStateMachine(...)` sin anotar `TResource` explícito quedaba inferido
    como `unknown`, incompatible con el `resource` tipado que esperaba `getState` en el
    `createTransitionAction(...)` de ese mismo test — invisible en `vitest run`, que transpila con
    esbuild sin chequear tipos, pero real para el script `typecheck`/`tsc --noEmit`). El resto de
    `src/` y `tests/` tipechequeó limpio contra esos stubs. Sigue sin ser equivalente a correr
    `pnpm install` + `tsc --noEmit` reales dentro del monorepo — solo reduce (no elimina) el riesgo
    de un error de tipos no detectado.

16. **`zod` se usa 100% a nivel de tipo, nunca en runtime, en el código de `src/`.**
    `transitions/transition-action.ts` importa `ZodType` con `import type` (borrado en
    compilación) solo para tipar `TransitionActionConfig.schema` contra lo que el consumidor pasa
    — ningún archivo de `src/` llama código real de `zod`. Igual queda como `peerDependency`
    (`^4.0.0`, misma versión que `security-core`/`crud-kit`) porque la forma del tipo
    `ZodType<T>` sí necesita resolver contra la misma instancia de `zod` que use el proyecto
    consumidor para que los genéricos tipen correctamente.

---

## Limitaciones conocidas

- **No es un motor de statecharts.** No hay estados jerárquicos, estados paralelos, historial, ni
  actores (a diferencia de XState). Es intencionalmente una máquina plana: un estado, transiciones
  con un único `to` cada una. Si tu dominio necesita sub-estados o concurrencia real de estado,
  este paquete no alcanza tal cual.
- **Sin generación de diagramas.** El campo `description` de cada transición es documentación
  humana; el paquete no genera un diagrama (Mermaid/Graphviz) automáticamente a partir de la
  config, aunque la forma de los datos se presta bien a que un script separado lo haga.
- **Sin helper de concurrencia optimista incorporado.** `persist()` es responsabilidad 100% del
  consumidor; el paquete no provee un helper tipo `updateIfState(...)` — solo documenta el patrón
  recomendado (ver punto 12 de "Decisiones y supuestos").
- **No valida en runtime que un guard sea realmente puro/sin I/O.** Se recomienda fuertemente
  (ver investigación previa), pero nada en el tipo ni en `defineStateMachine()` lo impide.
- **No se ejecutaron los tests en este entorno** (ver punto 15 de "Decisiones y supuestos");
  quedan escritos y listos para correr una vez que el monorepo esté instalado.
- **Sin auditoría de seguridad adversarial dedicada** (a diferencia de `security-core`/`crud-kit`,
  que sí pasaron por esa ronda según `docs/PLAN-MODULOS.md`): este paquete es tier 2
  ("Investigación + build"), no tier 1. Tratalo como un borrador de buena calidad que aún no
  reemplaza una revisión de seguridad humana antes de usarse contra un cliente real.

---

## Estructura

```
packages/business-rules/
├── package.json
├── tsconfig.json / tsup.config.ts / vitest.config.ts / eslint.config.mjs
├── src/
│   ├── index.ts               # barrel raíz: defineStateMachine() + tipos (el motor puro)
│   ├── types.ts                # StateMachineDefinition, TransitionDefinition, TransitionGuard, ...
│   ├── state-machine.ts        # defineStateMachine(): validación + getTransition/resolveTransition/canFire/listAllowedTransitions
│   ├── transitions/
│   │   ├── index.ts            # barrel del subpath ./transitions
│   │   └── transition-action.ts # createTransitionAction(), sobre authedAction() de security-core
│   └── examples/
│       ├── index.ts            # barrel del subpath ./examples
│       ├── lead-de-venta.ts     # ejemplo: ciclo de vida de un lead de venta
│       └── documento-cumplimiento.ts # ejemplo: ciclo de vida de un documento de cumplimiento
└── tests/
    ├── state-machine.test.ts
    ├── transition-action.test.ts
    ├── examples/{lead-de-venta,documento-cumplimiento}.test.ts
    └── fixtures/fake-security-core.ts  # re-exporta los fakes REALES de security-core/testing
```
