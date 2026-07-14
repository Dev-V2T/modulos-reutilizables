export interface SafeNextPathConfig {
  allowedExact?: readonly string[];
  allowedPrefixes?: readonly string[];
  defaultPath: string;
}

/**
 * Fábrica de safeNextPath: el control estructural (no-absoluta, sin "//",
 * sin backslash inicial, sin esquema disfrazado en el primer segmento) es
 * responsabilidad de security-core; la allowlist de negocio (qué rutas
 * existen en la app) es responsabilidad del consumidor, que la pasa al
 * instanciar la función.
 */
export function createSafeNextPath(config: SafeNextPathConfig): (rawPath: unknown) => string {
  const allowedExact = new Set(config.allowedExact ?? []);
  const allowedPrefixes = config.allowedPrefixes ?? [];

  return function safeNextPath(rawPath: unknown): string {
    if (typeof rawPath !== "string" || rawPath.length === 0) {
      return config.defaultPath;
    }

    // Debe ser una ruta relativa a la raíz del sitio: empieza con "/" pero
    // no "//" (protocol-relative URL, ej. "//evil.com") ni con backslash
    // (algunos navegadores lo normalizan como "/").
    if (!rawPath.startsWith("/") || rawPath.startsWith("//") || rawPath.startsWith("/\\")) {
      return config.defaultPath;
    }

    // Ningún esquema disfrazado en el primer segmento (ej. "/javascript:...").
    if (/^\/[a-zA-Z][a-zA-Z0-9+.-]*:/.test(rawPath)) {
      return config.defaultPath;
    }

    if (allowedExact.has(rawPath)) {
      return rawPath;
    }

    for (const prefix of allowedPrefixes) {
      const normalizedPrefix = prefix.endsWith("/") ? prefix : `${prefix}/`;
      if (rawPath === prefix || rawPath.startsWith(normalizedPrefix)) {
        return rawPath;
      }
    }

    return config.defaultPath;
  };
}
