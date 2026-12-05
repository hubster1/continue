const REDACTED = "[REDACTED]";

// Header names and URL parameters that usually carry credentials
const SENSITIVE_NAME =
  /auth|cookie|key|token|secret|passw|credential|signature|session|^(sig|code)$/i;

// Narrower on purpose: body fields such as `max_tokens` must stay readable
const SENSITIVE_BODY_FIELD =
  /^(api[-_]?key|authorization|(access|refresh|id|bearer)[-_]?token|token|client[-_]?secret|secret|passw(or)?d)$/i;

function decode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/** Masks user info and credential-like parameters in URLs or free text such as error messages. */
export function redactText(text: string): string {
  return text
    .replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^\s/?#@]+@/gi, `$1${REDACTED}@`)
    .replace(
      /((?:^|[?&;#])([^=&#\s"']*)=)([^&#\s"']*)/gm,
      (match, prefix: string, name: string) =>
        SENSITIVE_NAME.test(decode(name)) ? `${prefix}${REDACTED}` : match,
    );
}

export function redactHeaderValue(name: string, value: string): string {
  if (!SENSITIVE_NAME.test(name)) {
    return value;
  }
  const scheme = /^(Bearer|Basic|Digest|Token)\s+/i.exec(value);
  return scheme ? `${scheme[1]} ${REDACTED}` : REDACTED;
}

export function redactHeaders(
  headers: Record<string, string>,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(headers).map(([name, value]) => [
      name,
      redactHeaderValue(name, String(value)),
    ]),
  );
}

function redactJson(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(redactJson);
  }
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([name, field]) => [
        name,
        typeof field === "string" && SENSITIVE_BODY_FIELD.test(name)
          ? REDACTED
          : redactJson(field),
      ]),
    );
  }
  return value;
}

/** Masks secret-named fields in JSON bodies and credential-like pairs in form bodies. */
export function redactBody(body: unknown): string {
  if (typeof body !== "string") {
    return String(body);
  }
  try {
    return JSON.stringify(redactJson(JSON.parse(body)));
  } catch {
    return redactText(body);
  }
}
