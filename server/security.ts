/** CSP that still allows browser-wallet extensions (they inject outside page scripts). */
export function contentSecurityPolicy(analyticsSrc: string | null): string {
  let extra = "";
  if (analyticsSrc) {
    try {
      extra = ` ${new URL(analyticsSrc).origin}`;
    } catch {
      extra = "";
    }
  }
  return [
    "default-src 'self'",
    `script-src 'self'${extra}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self'",
    `connect-src 'self'${extra}`,
    "frame-ancestors 'none'",
    "base-uri 'self'",
    "object-src 'none'",
    "form-action 'self'",
  ].join("; ");
}

export function securityHeaders(analyticsSrc: string | null): Headers {
  const headers = new Headers();
  headers.set("content-security-policy", contentSecurityPolicy(analyticsSrc));
  headers.set("x-frame-options", "DENY");
  headers.set("x-content-type-options", "nosniff");
  headers.set("referrer-policy", "strict-origin-when-cross-origin");
  headers.set("permissions-policy", "camera=(), microphone=(), geolocation=(), payment=()");
  headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  return headers;
}
