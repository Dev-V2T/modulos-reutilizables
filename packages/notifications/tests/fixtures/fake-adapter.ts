import type { AdapterSendInput, AdapterSendResult, NotificationAdapter } from "../../src/adapters/types.js";
import { NotificationSendError } from "../../src/adapters/types.js";
import type { Channel } from "../../src/types.js";

export interface FakeAdapterScript {
  /** Cola de resultados/errores a devolver en orden, uno por cada `.send()` invocado. */
  respuestas: Array<AdapterSendResult | { throw: NotificationSendError }>;
}

export interface FakeAdapter extends NotificationAdapter {
  llamadas: AdapterSendInput[];
}

/**
 * Adapter in-memory para tests: nunca pega a una red real. Se le precarga un
 * guion (`respuestas`) de qué devolver/lanzar en cada llamada sucesiva a
 * `.send()`, para poder ejercitar reintentos, fallback entre canales, etc.
 * sin depender de temporizadores ni de un servidor HTTP de mentira.
 */
export function createFakeAdapter(channel: Channel, script: FakeAdapterScript): FakeAdapter {
  const llamadas: AdapterSendInput[] = [];
  let cursor = 0;

  return {
    channel,
    llamadas,
    async send(input: AdapterSendInput): Promise<AdapterSendResult> {
      llamadas.push(input);
      const siguiente = script.respuestas[cursor];
      cursor += 1;
      if (!siguiente) {
        throw new Error(`[fake-adapter] Se agotó el guion de respuestas para el canal "${channel}".`);
      }
      if ("throw" in siguiente) {
        throw siguiente.throw;
      }
      return siguiente;
    },
  };
}
