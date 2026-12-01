import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

import postgres from 'postgres';
import { drizzle } from 'drizzle-orm/postgres-js';
import { migrate } from 'drizzle-orm/postgres-js/migrator';

import {
  parseMigrateArgs,
  envFileFor,
  envFilePath,
  describeTarget,
  checkTarget,
  checkRemoteMigrateAllowed,
  resolveDatabaseUrl,
  databaseUrlFromEnvFile,
  legacyEnvFilesError,
  LEGACY_ENV_FILES,
  isGithubActions,
  type MigrateArgs,
} from './lib/migrate-env';

// Uso:
//   npm run db:migrate            → banco local (.env.local, pooler 54329)
// Staging e produção só no CI (Story 1.15, correct course 2026-12-01): o job
// deploy-migrations do GitHub Actions roda `--env staging` ou
// `--env production --confirm-production` com o DATABASE_URL do secret do
// repositório. Fora do GitHub Actions o script recusa antes de ler qualquer
// arquivo ou conectar; não existe credencial de banco remoto na máquina local.
// Emergência: "Re-run" do job no GitHub.
// O .env.local é lido da raiz do repositório: o script funciona de qualquer
// diretório.
const ROOT_DIR = resolve(__dirname, '..');

let args: MigrateArgs;
try {
  args = parseMigrateArgs(process.argv.slice(2));
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

// Antes de qualquer leitura de arquivo ou conexão.
const remoteCheck = checkRemoteMigrateAllowed(args.env, process.env);
if (!remoteCheck.ok) {
  console.error(`Migration cancelada: ${remoteCheck.reason}`);
  process.exit(1);
}

const legacyError = legacyEnvFilesError(LEGACY_ENV_FILES.filter((file) => existsSync(join(ROOT_DIR, file))));
if (legacyError) {
  console.error(`Migration cancelada: ${legacyError}`);
  process.exit(1);
}

// Só o local tem arquivo; staging/produção (no CI) usam só a variável do job.
const envFile = envFileFor(args.env) === undefined ? undefined : envFilePath(ROOT_DIR);
const envFileContent = envFile && existsSync(envFile) ? readFileSync(envFile, 'utf8') : undefined;

const resolved = resolveDatabaseUrl({
  env: args.env,
  fileValue: databaseUrlFromEnvFile(envFileContent),
  shellValue: process.env.DATABASE_URL,
  isCi: isGithubActions(process.env),
});

if (!resolved.ok) {
  console.error(`Migration cancelada: ${resolved.reason}`);
  process.exit(1);
}

const connectionString = resolved.url;
const check = checkTarget(args, connectionString, resolved.source);

if (!check.ok) {
  console.error(`Migration cancelada: ${check.reason}`);
  process.exit(1);
}

console.log(`Destino: ${describeTarget(args.env, connectionString)}`);

// max: 1 — exigido pelo postgres.js para DDL transacional.
// prepare: false — o pooler em modo transação (6543 remoto, 54329 local) não
// suporta prepared statements (Story 1.10).
const migrationClient = postgres(connectionString, { max: 1, prepare: false, onnotice: () => {} });
const db = drizzle(migrationClient);

async function main() {
  console.log('Running migrations...');
  await migrate(db, {
    migrationsFolder: join(ROOT_DIR, 'src/server/infrastructure/database/migrations'),
  });
  console.log('Migrations applied successfully!');
  await migrationClient.end();
}

main().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
