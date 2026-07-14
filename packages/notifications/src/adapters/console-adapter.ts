import type { Channel } from "../types.js";
import type { NotificationAdapter, AdapterSendInput, AdapterSendResult } from "./types.js";

export interface ConsoleAdapterConfig {
  channel: Channel;
  /** Costura para tests/logging alternativo. Default: `console.log`. */
  log?: (line: string) => void;
}

/**
 * Adapter de ejemplo para desarrollo/tests: nunca llama a una red real,
 * solo loguea lo que hubiera enviado. Sirve como referencia mínima de "cómo
 * se ve" un adapter de SMS o push antes de conectar Twilio/FCM/APNs de
 * verdad — la interfaz (`NotificationAdapter`) es exactamente la misma que
 * usa `ResendEmailAdapter`. NO USAR EN PRODUCCIÓN (ver README, límites
 * conocidos): no valida forma del contenido, no simula fallas ni reintentos,
 * y "enviar" acá nunca significa que un destinatario real reciba nada.
 */
export function createConsoleAdapter(config: ConsoleAdapterConfig): NotificationAdapter {
  const log = config.log ?? ((line: string) => console.log(line));

  return {
    channel: config.channel,
    async send(input: AdapterSendInput): Promise<AdapterSendResult> {
      log(
        `[notifications:console-adapter:${config.channel}] destinatario=${JSON.stringify(
          input.destinatario
        )} content=${JSON.stringify(input.content)}`
      );
      return { status: "sent", providerId: `console-${Date.now()}` };
    },
  };
}
