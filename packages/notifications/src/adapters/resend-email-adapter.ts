import type { NotificationAdapter, AdapterSendInput, AdapterSendResult } from "./types.js";
import { NotificationSendError, isRetryableHttpStatus } from "./types.js";
import type { RenderedEmail } from "../templates/types.js";

export interface ResendEmailAdapterConfig {
  apiKey: string;
  /** Remitente por defecto, ej. `"Acme <notificaciones@acme.com>"`. */
  from: string;
  baseUrl?: string;
  /** Costura para tests: por defecto, el `fetch` global (Node 20+ lo trae nativo). */
  fetchFn?: typeof fetch;
}

function isRenderedEmail(content: unknown): content is RenderedEmail {
  return (
    typeof content === "object" &&
    content !== null &&
    typeof (content as Partial<RenderedEmail>).subject === "string" &&
    typeof (content as Partial<RenderedEmail>).html === "string"
  );
}

/**
 * Adapter de ejemplo para el canal "email", con la forma de la API REST de
 * Resend (https://resend.com/docs/api-reference/emails/send-email). No usa
 * el SDK oficial `resend` como dependencia (para no atar el paquete a esa
 * librería concreta): implementa el mismo contrato `NotificationAdapter` que
 * cualquier otro proveedor debería implementar, sobre `fetch` puro. Agregar
 * SMS (Twilio) o push (FCM/APNs/Expo) es exactamente este mismo patrón: un
 * archivo nuevo que exporta `create<Proveedor><Canal>Adapter(config)`.
 */
export function createResendEmailAdapter(config: ResendEmailAdapterConfig): NotificationAdapter {
  const baseUrl = config.baseUrl ?? "https://api.resend.com";
  const fetchFn = config.fetchFn ?? fetch;

  return {
    channel: "email",

    async send(input: AdapterSendInput): Promise<AdapterSendResult> {
      if (!input.destinatario.email) {
        throw new NotificationSendError(
          "Falta destinatario.email: requerido para el canal \"email\".",
          { retryable: false, channel: "email" }
        );
      }
      if (!isRenderedEmail(input.content)) {
        throw new NotificationSendError(
          'El contenido renderizado no tiene forma de email (se esperaba { subject, html }).',
          { retryable: false, channel: "email" }
        );
      }

      let response: Response;
      try {
        response = await fetchFn(`${baseUrl}/emails`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${config.apiKey}`,
            ...(input.idempotencyKey ? { "Idempotency-Key": input.idempotencyKey } : {}),
          },
          body: JSON.stringify({
            from: config.from,
            to: [input.destinatario.email],
            subject: input.content.subject,
            html: input.content.html,
            text: input.content.text,
          }),
        });
      } catch (networkError) {
        // Fallas de red (DNS, timeout, conexión rechazada) son transitorias por definición.
        throw new NotificationSendError("Fallo de red al llamar a la API de Resend.", {
          retryable: true,
          channel: "email",
          cause: networkError,
        });
      }

      if (response.ok) {
        const data = (await response.json().catch(() => ({}))) as { id?: string };
        return { status: "sent", providerId: data.id };
      }

      const retryable = isRetryableHttpStatus(response.status);
      const bodyText = await response.text().catch(() => "");
      throw new NotificationSendError(
        `Resend respondió ${response.status} al enviar el email${bodyText ? `: ${bodyText}` : "."}`,
        { retryable, channel: "email", cause: { status: response.status, body: bodyText } }
      );
    },
  };
}
