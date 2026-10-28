import { drizzle } from 'drizzle-orm/postgres-js';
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
