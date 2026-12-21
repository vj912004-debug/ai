/**
 * Register (or update) a client from a JSON file and issue an API key.
 *
 *   npm run client:create -- --file ../database/clients/example-supabase-client.json --key-name "portal backend" --permissions "*"
 *   npm run client:create -- --slug acme --name "ACME Industries"
 */
import { promises as fs } from 'fs';
import * as path from 'path';
import { Client } from 'pg';
import { loadEnv } from './env';
import { issueApiKey, upsertClient } from './provision';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main(): Promise<void> {
  loadEnv();
  const url = process.env.DATABASE_ADMIN_URL || process.env.DATABASE_URL;
  if (!url) throw new Error('Set DATABASE_URL');
  let slug = arg('slug');
  let name = arg('name');
  let config: unknown = {};
  const file = arg('file');
  if (file) {
    const json = JSON.parse(await fs.readFile(path.resolve(file), 'utf8'));
    slug = slug ?? json.slug;
    name = name ?? json.name;
    config = json.config ?? {};
  }
  if (!slug || !name) throw new Error('Provide --file <client.json> or --slug <slug> --name <name>');
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    const id = await upsertClient(db, slug, name, config);
    console.log(`✓ client "${slug}" → ${id}`);
    if (!process.argv.includes('--no-key')) {
      const permissions = (arg('permissions') ?? 'ai.chat,ai.documents.read,ai.reports,erp.*,crm.*,accounts.read').split(',').map((s) => s.trim());
      const key = await issueApiKey(db, id, arg('key-name') ?? 'default', permissions);
      console.log(`✓ API key (store it securely, it is shown only once):\n  ${key}`);
    }
  } finally {
    await db.end();
  }
}

main().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
