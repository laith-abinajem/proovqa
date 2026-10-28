import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema.js';

export * as schema from './schema.js';
export type Schema = typeof schema;

export type Db = ReturnType<typeof createDb>;

/**
 * Create a Drizzle client bound to our schema.
 * The connection string comes from the caller (one config module), never read here directly.
 */
export function createDb(connectionString: string) {
  const client = postgres(connectionString, { max: 10 });
  return drizzle(client, { schema });
}
