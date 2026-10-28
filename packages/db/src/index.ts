import { fileURLToPath } from 'node:url';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';
import postgres from 'postgres';
import * as schema from './schema.js';

export * as schema from './schema.js';
export * from './queue.js';
export type Schema = typeof schema;

function make(connectionString: string) {
  const client = postgres(connectionString, { max: 10, onnotice: () => {} });
  return drizzle(client, { schema });
}

export type Db = ReturnType<typeof make>;

const clients = new Map<string, Db>();

/**
 * Create (or reuse) a Drizzle client bound to our schema. One pool per connection string,
 * so the API and the worker share connections instead of opening a pool per call.
 * The connection string comes from the caller (one config module), never read here directly.
 */
export function createDb(connectionString: string): Db {
  let db = clients.get(connectionString);
  if (!db) {
    db = make(connectionString);
    clients.set(connectionString, db);
  }
  return db;
}

/** Close a pool opened by createDb (scripts and test setup that must let the process exit). */
export async function closeDb(connectionString: string): Promise<void> {
  const db = clients.get(connectionString);
  if (!db) return;
  clients.delete(connectionString);
  await db.$client.end();
}

/** Apply every pending migration in packages/db/migrations (same files drizzle-kit migrate uses). */
export async function migrateDb(db: Db): Promise<void> {
  await migrate(db, { migrationsFolder: fileURLToPath(new URL('../migrations', import.meta.url)) });
}

/** Create a database if it does not exist (test setup). `adminUrl` points at an existing db. */
export async function ensureDatabase(adminUrl: string, name: string): Promise<void> {
  if (!/^[a-z_][a-z0-9_]*$/.test(name)) throw new Error(`invalid database name: ${name}`);
  const admin = postgres(adminUrl, { max: 1, onnotice: () => {} });
  try {
    const rows = await admin`SELECT 1 FROM pg_database WHERE datname = ${name}`;
    if (!rows.length) await admin.unsafe(`CREATE DATABASE ${name}`);
  } finally {
    await admin.end();
  }
}
