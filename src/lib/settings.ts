/**
 * The value the client edits at /admin/: where /contact/ enquiries go.
 * See migrations/0003_admin_settings.sql.
 *
 * Reads never throw. If Postgres is unreachable (or the migration has not run
 * yet) the recipients fall back to the CONTACT_TO variable, which is exactly
 * how the form behaved before the table existed. Writes do throw: the admin page has to say when a save
 * did not happen.
 */
import { getPool } from './db';

export const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;

const CONTACT_RECIPIENTS = 'contact_recipients';

const problem = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 300);

const fromEnv = () =>
  (process.env.CONTACT_TO ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

/** Where /contact/ enquiries go. */
export async function getContactRecipients(): Promise<{
  recipients: string[];
  source: 'database' | 'variable' | 'none';
}> {
  const db = getPool();
  if (db) {
    try {
      const res = await db.query<{ value: unknown }>('SELECT value FROM site_settings WHERE key = $1', [
        CONTACT_RECIPIENTS,
      ]);
      const value = res.rows[0]?.value;
      if (Array.isArray(value)) {
        const list = value.filter((v): v is string => typeof v === 'string' && EMAIL_RE.test(v));
        if (list.length) return { recipients: list, source: 'database' };
      }
    } catch (e) {
      console.error('[settings] contact recipients:', problem(e));
    }
  }
  const env = fromEnv();
  return { recipients: env, source: env.length ? 'variable' : 'none' };
}

function requirePool() {
  const db = getPool();
  if (!db) throw new Error('DATABASE_URL is not set');
  return db;
}

export async function saveContactRecipients(list: string[]): Promise<void> {
  await requirePool().query(
    `INSERT INTO site_settings (key, value, updated_at) VALUES ($1, $2::jsonb, now())
     ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`,
    [CONTACT_RECIPIENTS, JSON.stringify(list)],
  );
}
