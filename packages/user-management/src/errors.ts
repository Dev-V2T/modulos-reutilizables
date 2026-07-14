/**
 * Marca explícita de "esto es un stub de diseño, no una implementación
 * incompleta por descuido". Los services de `organizations/`, `teams/`,
 * `members/` e `invitations/` lanzan esto desde el `handler` de cada
 * `authedAction()` — la validación Zod, el `ActionRef`, y (donde aplica)
 * `loadResource` SÍ están conectados de verdad; falta exclusivamente la
 * lectura/escritura a Postgres, documentada en el comentario de cada
 * función. Ver README §"Qué falta implementar".
 */
export class NotImplementedError extends Error {
  constructor(fnName: string) {
    super(
      `[@modulos/user-management] "${fnName}" es un stub de diseño sin implementación de datos. ` +
        'Ver README § "Qué falta implementar" antes de usar en producción.'
    );
    this.name = "NotImplementedError";
  }
}
