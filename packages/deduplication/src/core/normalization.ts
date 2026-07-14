import type { Contact, NormalizedContact } from "../types.js";

/**
 * Lógica pura, SÍ implementada completa (no es un stub) — mismo criterio que
 * `core/tenant-guard.ts`: es chica, autocontenida y central al requisito de
 * negocio ("comparar strings que en teoría representan el mismo dato pero
 * llegaron escritos distinto"), tal como recomienda la fuente consultada
 * (ver README §"Investigación previa", punto 1): normalizar ANTES de
 * comparar mejora sustancialmente la tasa de match en datasets grandes.
 *
 * Ninguna de estas funciones hace I/O ni conoce Supabase/Next — corren igual
 * en un worker batch, un cron o un test unitario.
 */

const DIACRITICS_REGEX = /[̀-ͯ]/g;

/**
 * Normaliza un nombre para comparación: minúsculas, sin acentos/diacríticos,
 * espacios colapsados y recortados. Deliberadamente NO reordena tokens (ej.
 * "Juan Pérez" vs "Pérez Juan" no se normalizan al mismo string) — eso es
 * responsabilidad de la estrategia de similitud (`core/similarity.ts`), que
 * puede usar comparación por tokens si el proyecto lo necesita; normalizar
 * ya reordenando ocultaría esa señal antes de que la capa de scoring pueda
 * decidir qué peso darle.
 */
export function normalizeName(name: string): string {
  return name
    .normalize("NFD")
    .replace(DIACRITICS_REGEX, "")
    .toLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Normaliza un email: minúsculas y recorte de espacios. Deliberadamente NO
 * intenta canonicalizar alias específicos de proveedor (ej. Gmail ignora
 * puntos en el local-part y trata "+lo-que-sea" como un alias del mismo
 * buzón) — ver README, decisión 4, sobre por qué eso queda fuera de este
 * esqueleto en vez de asumirse como regla general para cualquier dominio.
 * Devuelve `null` si, tras recortar, el string queda vacío.
 */
export function normalizeEmail(email: string): string | null {
  const trimmed = email.trim().toLowerCase();
  return trimmed.length > 0 ? trimmed : null;
}

/**
 * Normaliza un teléfono a solo dígitos, conservando un `+` inicial si el
 * número ya venía en formato internacional. NO es un parser E.164 completo
 * (no valida longitud por país, no infiere el código de país de un número
 * en formato local) — ver README, decisión 4: se prefirió no adivinar el
 * país por defecto (podría normalizar mal y generar falsos positivos/
 * negativos) antes que integrar una librería de parsing telefónico completa
 * en un paquete tier 3. Un proyecto con necesidad real de esto debería
 * normalizar con `libphonenumber-js` ANTES de pasarle contactos a este
 * paquete, o envolver esta función.
 */
export function normalizePhone(phone: string): string | null {
  const hasLeadingPlus = phone.trim().startsWith("+");
  const digitsOnly = phone.replace(/\D/g, "");
  if (digitsOnly.length === 0) return null;
  return hasLeadingPlus ? `+${digitsOnly}` : digitsOnly;
}

/**
 * Normaliza un identificador fiscal (CUIT/CUIL en Argentina, RUC, NIF, etc.):
 * quita todo lo que no sea alfanumérico y pasa a mayúsculas. No valida
 * dígito verificador ni formato por país — ese conocimiento es específico
 * del proyecto consumidor (ej. el dígito verificador de un CUIT argentino),
 * y este paquete se mantiene agnóstico de país. Devuelve `null` si, tras
 * limpiar, el string queda vacío.
 */
export function normalizeTaxId(taxId: string): string | null {
  const cleaned = taxId.replace(/[^a-zA-Z0-9]/g, "").toUpperCase();
  return cleaned.length > 0 ? cleaned : null;
}

/**
 * Normaliza una empresa/razón social con el mismo criterio que
 * `normalizeName()` (minúsculas, sin diacríticos, espacios colapsados).
 * Deliberadamente NO quita sufijos societarios (S.A., S.R.L., LLC, Inc.) —
 * quitarlos podría, en algunos rubros, ser exactamente lo que distingue dos
 * entidades legales relacionadas pero distintas (ej. una casa matriz y su
 * subsidiaria). Ver README, decisión 4.
 */
export function normalizeCompany(company: string): string | null {
  const normalized = normalizeName(company);
  return normalized.length > 0 ? normalized : null;
}

/**
 * Convierte un `Contact` crudo a su forma `NormalizedContact`, aplicando las
 * funciones de arriba a cada campo relevante. Único punto de la capa de
 * normalización con conocimiento de la forma completa de `Contact` — el
 * resto de este archivo son funciones de campo único, reutilizables fuera
 * de este contexto (ej. para normalizar un filtro de búsqueda de UI).
 */
export function toNormalizedContact(contact: Contact): NormalizedContact {
  return {
    id: contact.id,
    tenantId: contact.tenantId,
    ownerUserId: contact.ownerUserId,
    normalizedName: normalizeName(contact.fullName),
    normalizedEmails: (contact.emails ?? [])
      .map(normalizeEmail)
      .filter((e): e is string => e !== null),
    normalizedPhones: (contact.phones ?? [])
      .map(normalizePhone)
      .filter((p): p is string => p !== null),
    normalizedTaxId: contact.taxId ? normalizeTaxId(contact.taxId) : null,
    normalizedCompany: contact.company ? normalizeCompany(contact.company) : null,
    source: contact,
  };
}
