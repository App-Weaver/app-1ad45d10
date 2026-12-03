import "server-only";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";
import { MIGRATIONS } from "./migrations";

let client: NeonQueryFunction<false, false> | undefined;
let migrated: Promise<void> | undefined;

function getClient(): NeonQueryFunction<false, false> {
  if (!client) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not configured.");
    client = neon(url);
  }
  return client;
}

async function runMigrations(): Promise<void> {
  const sql = getClient();
  await sql.query(
    `CREATE TABLE IF NOT EXISTS app_schema_migrations (
      id TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT now()
    )`,
  );
  const rows = (await sql.query("SELECT id FROM app_schema_migrations")) as { id: string }[];
  const applied = new Set(rows.map((r) => r.id));
  for (const migration of MIGRATIONS) {
    if (applied.has(migration.id)) continue;
    await sql.transaction([
      sql.query("SELECT pg_advisory_xact_lock(724501)"),
      ...migration.statements.map((s) => sql.query(s)),
      sql.query("INSERT INTO app_schema_migrations (id) VALUES ($1) ON CONFLICT (id) DO NOTHING", [migration.id]),
    ]);
  }
}

export async function getDb(): Promise<NeonQueryFunction<false, false>> {
  if (!migrated) {
    migrated = runMigrations().catch((error) => {
      migrated = undefined;
      throw error;
    });
  }
  await migrated;
  return getClient();
}
