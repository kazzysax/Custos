const SECRET = /\b(?:sk-[\w-]{16,}|gh[a-z]_\w{20,}|github_pat_\w{20,}|AIza[\w-]{20,}|Bearer\s+[\w.~+/-]{16,})/g;

/** Masks anything shaped like a credential. Ledgers get published, and tool output cannot be trusted. */
export function redact(text: string): string {
  return text.replaceAll(SECRET, "[redacted]");
}
