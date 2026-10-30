import { closeDb, createDb, ensureDatabase, migrateDb } from '@proov/db';
import { ADMIN_URL, API_TEST_DB_URL } from './test-db.js';

export async function setup(): Promise<void> {
  try {
    await ensureDatabase(ADMIN_URL, 'proov_api_test');
  } catch (e) {
    throw new Error(`Postgres is not reachable at ${ADMIN_URL.replace(/:[^:@/]+@/, ':***@')} — run "docker compose up -d postgres". (${(e as Error).message})`);
  }
  await migrateDb(createDb(API_TEST_DB_URL));
  await closeDb(API_TEST_DB_URL); // this runs in the main vitest process: let it exit
}
