import 'server-only';
import { createDb, type Db } from '@lumen/db';
import { env } from './env';

const globalForDb = globalThis as unknown as { __lumenDb?: Db };

/** One pool per server process (survives dev hot reloads). */
export function db(): Db {
  globalForDb.__lumenDb ??= createDb({ connectionString: env().DATABASE_URL, max: 10 });
  return globalForDb.__lumenDb;
}
