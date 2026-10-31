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

type Client = Db['$client'];

/** A handle for one organization's request. Every query runs in its own short transaction as the
 *  role proov_api with app.org_id set, so Postgres row-level security (migration 0024) lets only
 *  that organization's rows through — even if a query forgets to say which organization. Each
 *  query takes a connection from the pool for its own transaction only: nothing is held while a
 *  request waits on something else (a connection held per request is how ShopHawk's event bus
 *  froze). Transactions (db.transaction) set both once, at their start. */
export function orgScoped(db: Db, orgId: string): Db {
  const base = db.$client;
  const enter = (tx: Client) => tx.unsafe("select set_config('role', 'proov_api', true), set_config('app.org_id', $1, true)", [orgId]);
  // The result travels wrapped: postgres-js treats an array a transaction returns as queries to run.
  const run = async (query: string, params: unknown[] | undefined, values: boolean) =>
    (
      await base.begin(async (tx) => {
        await enter(tx as unknown as Client);
        const q = (tx as unknown as Client).unsafe(query, params as never[]);
        return { rows: values ? await q.values() : await q };
      })
    ).rows;
  // Drizzle calls unsafe() and then awaits it, or calls .values() on it: nothing runs until then.
  const lazy = (query: string, params: unknown[] | undefined, values: boolean) => {
    let started: Promise<unknown> | undefined;
    const go = () => (started ??= run(query, params, values));
    return { then: (a: never, b: never) => go().then(a, b), catch: (b: never) => go().catch(b), finally: (f: never) => go().finally(f) };
  };
  const client = {
    options: base.options,
    unsafe: (query: string, params?: unknown[]) => Object.assign(lazy(query, params, false), { values: () => lazy(query, params, true) }),
    begin: (work: (tx: Client) => Promise<unknown>) =>
      base.begin(async (tx) => {
        await enter(tx as unknown as Client);
        return { result: await work(tx as unknown as Client) };
      }).then((r) => (r as { result: unknown }).result),
    end: async () => {},
  };
  return drizzle(client as unknown as Client, { schema });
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
