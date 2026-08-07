/**
 * Centralized environment configuration for the BFF.
 * Values are read from process.env with safe defaults for local/dev use;
 * secrets are injected at runtime by the platform secrets manager and are
 * never hard-coded here (Secrets Management policy).
 */

function readInt(name: string, fallback: number): number {
  const raw = process.env[name];
  if (!raw) return fallback;
  const parsed = Number.parseInt(raw, 10);
  return Number.isNaN(parsed) ? fallback : parsed;
}

export const config = {
  port: readInt('PORT', 3000),
  db: {
    connectionString: process.env.DATABASE_URL || 'postgresql://localhost:5432/se_copilot',
    // pgcrypto encryption key used for field-level encryption of PII columns
    // (e.g. followup_drafts.draft_content). Injected at runtime; never
    // committed to source control.
    encryptionKey: process.env.PGCRYPTO_KEY || 'dev-only-insecure-key-do-not-use-in-prod',
  },
  aiOrchestration: {
    baseUrl: process.env.AI_ORCHESTRATION_URL || 'http://localhost:8000',
    timeoutMs: readInt('AI_ORCHESTRATION_TIMEOUT_MS', 30_000),
  },
  meetingNotes: {
    maxLength: readInt('MEETING_NOTES_MAX_LENGTH', 50_000),
  },
} as const;
