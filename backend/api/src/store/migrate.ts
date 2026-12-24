import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";
import { loadConfig } from "../config.js";

export async function runMigrations(pool: Pool, migrationsDir?: string): Promise<string[]> {
  const defaultDir = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    "../../migrations"
  );
  const dir = migrationsDir ?? defaultDir;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      filename TEXT PRIMARY KEY,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const files = (await fs.readdir(dir))
    .filter((f) => f.endsWith(".sql"))
    .sort((a, b) => a.localeCompare(b));

  const applied: string[] = [];
  for (const filename of files) {
    const existing = await pool.query(
      "SELECT filename FROM schema_migrations WHERE filename = $1",
      [filename]
    );
    if ((existing.rowCount ?? 0) > 0) {
      continue;
    }

    const sql = await fs.readFile(path.join(dir, filename), "utf8");
    const client = await pool.connect();
    try {
      await client.query("BEGIN");
      await client.query(sql);
      await client.query("INSERT INTO schema_migrations (filename) VALUES ($1)", [filename]);
      await client.query("COMMIT");
      applied.push(filename);
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  }

  return applied;
}

const isMain =
  process.argv[1] !== undefined &&
  path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));

if (isMain) {
  const config = loadConfig();
  if (!config.databaseUrl) {
    console.error("DATABASE_URL is required to run migrations.");
    process.exit(1);
  }
  const pool = new Pool({ connectionString: config.databaseUrl });
  runMigrations(pool)
    .then((applied) => {
      console.log(
        applied.length > 0
          ? `Applied migrations: ${applied.join(", ")}`
          : "No pending migrations."
      );
      return pool.end();
    })
    .catch((err: unknown) => {
      console.error("Migration failed:", err);
      void pool.end();
      process.exit(1);
    });
}
