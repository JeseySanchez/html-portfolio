// eslint-disable-next-line @typescript-eslint/triple-slash-reference -- type-only augmentation; a runtime import of a .d.ts would fail
/// <reference path="./provided-context.d.ts" />
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import type { TestProject } from 'vitest/node';

/**
 * Creates a fresh, uniquely named database, applies the test-only Supabase auth shim and every
 * migration in order, and exposes its URL to tests via `inject('databaseUrl')`.
 * Requires TEST_DATABASE_URL (an admin connection to any Postgres ≥ 15). See docs/README.
 */
const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, '..');

export default async function setup(project: TestProject) {
  const adminUrl = process.env.TEST_DATABASE_URL;
  if (!adminUrl) {
    throw new Error(
      'TEST_DATABASE_URL is not set. Database tests need a Postgres server, e.g. ' +
        'TEST_DATABASE_URL=postgres://postgres@localhost:54329/postgres pnpm test:db',
    );
  }
  const dbName = `lumen_test_${Date.now()}_${process.pid}`;
  const admin = new pg.Client({ connectionString: adminUrl });
  await admin.connect();
  await admin.query(`create database ${dbName}`);
  await admin.end();

  const url = new URL(adminUrl);
  url.pathname = `/${dbName}`;
  const databaseUrl = url.toString();

  const client = new pg.Client({ connectionString: databaseUrl });
  await client.connect();
  try {
    await client.query(await readFile(path.join(root, 'tests/shim/auth-shim.sql'), 'utf8'));
    const migrations = (await readdir(path.join(root, 'migrations'))).filter((f) => f.endsWith('.sql')).sort();
    for (const file of migrations) {
      try {
        await client.query(await readFile(path.join(root, 'migrations', file), 'utf8'));
      } catch (error) {
        throw new Error(`Migration ${file} failed: ${(error as Error).message}`);
      }
    }
  } finally {
    await client.end();
  }

  project.provide('databaseUrl', databaseUrl);

  return async () => {
    const teardown = new pg.Client({ connectionString: adminUrl });
    await teardown.connect();
    await teardown.query(`drop database if exists ${dbName} with (force)`);
    await teardown.end();
  };
}
