export interface SecurityHeader {
  key: string;
  value: string;
}

/**
 * CSP con nonce + strict-dynamic, sin 'unsafe-inline' en script-src.
 * `connectSrcOrigins` permite agregar orígenes adicionales (ej. la URL del
 * proyecto Supabase) sin que el consumidor tenga que reconstruir toda la
 * policy a mano.
 *
 * Decisión documentada (ver README "Decisiones y supuestos"): `style-src`
 * mantiene 'unsafe-inline' como default seguro pragmático — Next.js y
 * varias librerías de estilos inyectan `<style>` inline sin nonce en casos
 * comunes, y bloquearlo por completo sin una migración deliberada rompería
 * la app consumidora. El riesgo real de XSS vía CSS-only es mucho menor
 * que vía script-src, que sí queda estricto.
 */
export function buildContentSecurityPolicy(nonce: string, connectSrcOrigins: readonly string[] = []): string {
  const connectSrc = ["'self'", ...connectSrcOrigins].join(" ");

  const directives: Record<string, string> = {
    "default-src": "'self'",
    "script-src": `'self' 'nonce-${nonce}' 'strict-dynamic'`,
    "style-src": "'self' 'unsafe-inline'",
    "img-src": "'self' data: blob:",
    "font-src": "'self' data:",
    "connect-src": connectSrc,
    "frame-ancestors": "'none'",
    "base-uri": "'self'",
    "form-action": "'self'",
    "object-src": "'none'",
    "upgrade-insecure-requests": "",
  };

  return Object.entries(directives)
    .map(([key, value]) => (value ? `${key} ${value}` : key))
    .join("; ");
}

/**
 * Headers estáticos recomendados, independientes del nonce por-request.
 * `securityHeaders` es una función (no un array fijo) porque HSTS solo
 * debería enviarse sobre HTTPS real: forzarlo en un entorno servido por
 * HTTP plano (ej. desarrollo local sin TLS) puede ser difícil de revertir
 * para el usuario final una vez que el navegador lo cachea.
 */
export function securityHeaders(options: { includeHsts?: boolean } = {}): SecurityHeader[] {
  const headers: SecurityHeader[] = [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
    },
    { key: "X-Frame-Options", value: "DENY" },
  ];

  if (options.includeHsts ?? true) {
    headers.push({
      key: "Strict-Transport-Security",
      value: "max-age=63072000; includeSubDomains; preload",
    });
  }

  return headers;
}
