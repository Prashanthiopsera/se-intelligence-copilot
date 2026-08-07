/**
 * Input sanitization helpers (policy A05 - Injection).
 *
 * Applied to any free-text, user-supplied field before it is passed to
 * downstream services or persisted, to reduce the risk of stored XSS /
 * markup injection when the content is later rendered by the SPA.
 */

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes characters that have special meaning in HTML to neutralize markup/script injection. */
export function escapeHtml(input: string): string {
  return input.replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char]);
}

/** Strips control characters (except common whitespace) that have no legitimate use in free text. */
export function stripControlCharacters(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\x7F]/g, '');
}

export interface SanitizeTextOptions {
  maxLength?: number;
}

export interface SanitizeTextResult {
  value: string;
  truncated: boolean;
  originalLength: number;
}

/**
 * Sanitizes free-text input (e.g. meeting_notes): strips control
 * characters, escapes HTML-significant characters, and enforces a
 * maximum length with an explicit truncation flag rather than silently
 * dropping data (policy A10 - no silent swallow of exceptional input).
 */
export function sanitizeText(input: string, options: SanitizeTextOptions = {}): SanitizeTextResult {
  const originalLength = input.length;
  let value = stripControlCharacters(input).trim();
  value = escapeHtml(value);

  let truncated = false;
  if (options.maxLength !== undefined && value.length > options.maxLength) {
    value = value.slice(0, options.maxLength);
    truncated = true;
  }

  return { value, truncated, originalLength };
}

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_REGEX.test(value);
}
