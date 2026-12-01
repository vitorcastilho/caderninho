import { describe, it, expect, vi } from 'vitest';

import {
  parseMigrateArgs,
  envFileFor,
  describeTarget,
  checkTarget,
  resolveDatabaseUrl,
  databaseUrlFromEnvFile,
  legacyEnvFilesError,
  LEGACY_ENV_FILES,
  isGithubActions,
  checkRemoteMigrateAllowed,
  drizzleKitDatabaseUrl,
  drizzleKitCredentials,
  projectRefFromUrl,
  envFilePath,
  PROJECT_REFS,
} from './migrate-env';

// Project refs vêm do próprio módulo: uma só fonte, o teste não diverge do código.
const STAGING_REF = PROJECT_REFS.staging;
const PRODUCTION_REF = PROJECT_REFS.production;
const POOLER_HOST = 'aws-1-us-east-1.pooler.supabase.com';

// Story 1.13 — `db:migrate` escolhe o banco pelo ambiente (local: .env.local;
// staging/produção: só a variável do job no CI, Story 1.15), nunca por URL
// colada no terminal, e recusa destinos perigosos.
describe('parseMigrateArgs', () => {
  it('sem argumentos usa o ambiente local (compatível com o uso atual)', () => {
    expect(parseMigrateArgs([])).toEqual({ env: 'local', confirmProduction: false });
  });

  it('aceita --env staging e --env=production', () => {
    expect(parseMigrateArgs(['--env', 'staging']).env).toBe('staging');
    expect(parseMigrateArgs(['--env=production']).env).toBe('production');
  });

  it('lê --confirm-production', () => {
    expect(parseMigrateArgs(['--env', 'production', '--confirm-production'])).toEqual({
      env: 'production',
      confirmProduction: true,
    });
  });

  it('recusa ambiente desconhecido', () => {
    expect(() => parseMigrateArgs(['--env', 'prod'])).toThrow(/local, staging ou production/);
  });

  it('recusa --env sem valor', () => {
    expect(() => parseMigrateArgs(['--env'])).toThrow(/--env exige um valor/);
    expect(() => parseMigrateArgs(['--env', '--confirm-production'])).toThrow(/--env exige um valor/);
    expect(() => parseMigrateArgs(['--env='])).toThrow(/--env exige um valor/);
  });

  it('recusa argumento desconhecido (ex.: flag com erro de digitação)', () => {
    expect(() => parseMigrateArgs(['--env', 'production', '--confim-production'])).toThrow(
      /Argumento desconhecido: "--confim-production"/,
    );
  });

  it('recusa argumento solto e lembra do "--" do npm (npm run db:migrate --env staging)', () => {
    expect(() => parseMigrateArgs(['staging'])).toThrow(/npm run db:migrate -- --env/);
  });

  // Code review 7ª rodada: quem digitou `npm run db:migrate --env staging`
  // entende que o `--env local` sugerido é o único que vale fora do CI.
  it('argumento solto: diz que fora do CI só vale o local', () => {
    expect(() => parseMigrateArgs(['staging'])).toThrow(/Fora do CI, só o local \(npm run db:migrate -- --env local\)/);
  });

  // Code review 6ª rodada (AC 9): as mensagens não ensinam a rodar staging ou
  // produção pela máquina local; lembram que o remoto é só pelo CI.
  it.each([
    ['argumento solto', ['staging']],
    ['opção desconhecida', ['--confim-production']],
  ])('mensagem de %s não sugere o remoto pela máquina local', (_caso, argv) => {
    let message = '';
    try {
      parseMigrateArgs(argv);
    } catch (error) {
      message = (error as Error).message;
    }

    expect(message).not.toMatch(/<local\|staging\|production>/);
    expect(message).toMatch(/--env local/);
    expect(message).toMatch(/só pelo CI/);
  });
});

describe('parseMigrateArgs — combinações ambíguas (5ª rodada)', () => {
  it('recusa --env repetido (não vale "o último" em silêncio)', () => {
    expect(() => parseMigrateArgs(['--env', 'production', '--env', 'local'])).toThrow(/--env.*uma vez/);
    expect(() => parseMigrateArgs(['--env=staging', '--env', 'staging'])).toThrow(/--env.*uma vez/);
  });

  it('recusa --confirm-production fora de produção', () => {
    expect(() => parseMigrateArgs(['--confirm-production'])).toThrow(/--confirm-production.*production/);
    expect(() => parseMigrateArgs(['--env', 'staging', '--confirm-production'])).toThrow(
      /--confirm-production.*production/,
    );
  });
});

// Story 1.15 (correct course 2026-12-01): staging e produção só recebem
// migration pelo job `deploy-migrations` do GitHub Actions. Não existe
// credencial de banco remoto na máquina local, e o script recusa antes de ler
// qualquer arquivo ou conectar.
describe('checkRemoteMigrateAllowed', () => {
  const ciMessage = (env: string) =>
    `${env} só recebe migration pelo job deploy-migrations do CI (GitHub Actions). Para reaplicar, use "Re-run" do job no GitHub.`;

  it('recusa staging e produção fora do GitHub Actions, com a mensagem do job e do "Re-run"', () => {
    expect(checkRemoteMigrateAllowed('staging', {})).toEqual({ ok: false, reason: ciMessage('staging') });
    expect(checkRemoteMigrateAllowed('production', {})).toEqual({ ok: false, reason: ciMessage('production') });
  });

  it('caso real de 2026-11-16: CI=true e DATABASE_URL no shell não liberam staging', () => {
    const shell = { CI: 'true', DATABASE_URL: `postgresql://postgres.${STAGING_REF}:senha@${POOLER_HOST}:6543/postgres` };

    expect(checkRemoteMigrateAllowed('staging', shell)).toEqual({ ok: false, reason: ciMessage('staging') });
  });

  it('GITHUB_ACTIONS diferente de "true" não libera', () => {
    expect(checkRemoteMigrateAllowed('production', { GITHUB_ACTIONS: '1' }).ok).toBe(false);
    expect(checkRemoteMigrateAllowed('production', { GITHUB_ACTIONS: '' }).ok).toBe(false);
  });

  it('a mensagem nunca repete a URL do shell', () => {
    const result = checkRemoteMigrateAllowed('staging', { DATABASE_URL: 'postgresql://u:SuperSecreta@h:6543/postgres' });

    expect(!result.ok && result.reason).not.toContain('SuperSecreta');
  });

  it('libera staging e produção no GitHub Actions', () => {
    expect(checkRemoteMigrateAllowed('staging', { GITHUB_ACTIONS: 'true' })).toEqual({ ok: true });
    expect(checkRemoteMigrateAllowed('production', { GITHUB_ACTIONS: 'true', CI: 'true' })).toEqual({ ok: true });
  });

  it('local sempre liberado (dentro e fora do CI)', () => {
    expect(checkRemoteMigrateAllowed('local', {})).toEqual({ ok: true });
    expect(checkRemoteMigrateAllowed('local', { GITHUB_ACTIONS: 'true' })).toEqual({ ok: true });
  });
});

describe('envFilePath', () => {
  it('monta o caminho do .env.local a partir da raiz do repositório (não do diretório atual)', () => {
    expect(envFilePath('local', '/repo')).toBe('/repo/.env.local');
  });

  // Code review 7ª rodada: a mesma regra do `envFileFor` (só o local tem
  // arquivo), sem o chamador precisar consultar as duas funções.
  it('staging e produção não têm caminho de arquivo (só a variável do CI)', () => {
    expect(envFilePath('staging', '/repo')).toBeUndefined();
    expect(envFilePath('production', '/repo')).toBeUndefined();
  });
});

describe('envFileFor', () => {
  it('só o local tem arquivo: staging e produção não têm arquivo local (só a variável do CI)', () => {
    expect(envFileFor('local')).toBe('.env.local');
    expect(envFileFor('staging')).toBeUndefined();
    expect(envFileFor('production')).toBeUndefined();
  });
});

describe('describeTarget', () => {
  it('descreve host, porta e projeto sem expor a senha', () => {
    const text = describeTarget('staging', `postgresql://postgres.${STAGING_REF}:SuperSecreta@${POOLER_HOST}:6543/postgres`);

    expect(text).toBe(`staging → ${POOLER_HOST}:6543 (projeto ${STAGING_REF})`);
    expect(text).not.toContain('SuperSecreta');
  });

  it('no local não cita projeto (pooler-dev é o tenant do Supavisor, não um project ref)', () => {
    expect(describeTarget('local', 'postgresql://postgres.pooler-dev:postgres@127.0.0.1:54329/postgres')).toBe(
      'local → 127.0.0.1:54329',
    );
  });

  it('usa a porta padrão 5432 quando a URL não tem porta', () => {
    expect(describeTarget('staging', 'postgresql://u:p@db.example.com/postgres')).toBe('staging → db.example.com:5432');
  });
});

describe('resolveDatabaseUrl', () => {
  const FILE_URL = 'postgresql://u:p@arquivo.example.com:6543/postgres';
  const SHELL_URL = 'postgresql://u:p@shell.example.com:6543/postgres';

  it('local fora do CI usa o DATABASE_URL do .env.local, mesmo com outro no shell', () => {
    expect(resolveDatabaseUrl({ env: 'local', fileValue: FILE_URL, shellValue: SHELL_URL, isCi: false })).toEqual({
      ok: true,
      url: FILE_URL,
      source: '.env.local',
    });
  });

  it('local fora do CI recusa usar o DATABASE_URL do shell quando falta o .env.local (ou o valor nele)', () => {
    const result = resolveDatabaseUrl({ env: 'local', fileValue: undefined, shellValue: SHELL_URL, isCi: false });

    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(/DATABASE_URL não definido em \.env\.local/);
  });

  it('local no CI: o .env.local, se existir, ainda prevalece; sem ele, a variável do job', () => {
    const withFile = resolveDatabaseUrl({ env: 'local', fileValue: FILE_URL, shellValue: SHELL_URL, isCi: true });
    const withoutFile = resolveDatabaseUrl({ env: 'local', fileValue: undefined, shellValue: SHELL_URL, isCi: true });

    expect(withFile.ok && withFile.url).toBe(FILE_URL);
    expect(withoutFile).toEqual({ ok: true, url: SHELL_URL, source: 'variável DATABASE_URL do CI' });
  });

  it('staging/produção no CI usam só a variável do job (não há arquivo remoto)', () => {
    expect(resolveDatabaseUrl({ env: 'production', fileValue: undefined, shellValue: SHELL_URL, isCi: true })).toEqual({
      ok: true,
      url: SHELL_URL,
      source: 'variável DATABASE_URL do CI',
    });
    expect(resolveDatabaseUrl({ env: 'staging', fileValue: FILE_URL, shellValue: SHELL_URL, isCi: true })).toEqual({
      ok: true,
      url: SHELL_URL,
      source: 'variável DATABASE_URL do CI',
    });
  });

  it('staging/produção fora do CI nunca resolvem URL (nem do shell, nem de arquivo)', () => {
    const result = resolveDatabaseUrl({ env: 'staging', fileValue: FILE_URL, shellValue: SHELL_URL, isCi: false });

    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(/deploy-migrations/);
  });

  it('no CI sem a variável, diz o que falta', () => {
    const result = resolveDatabaseUrl({ env: 'staging', fileValue: undefined, shellValue: '', isCi: true });

    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(/DATABASE_URL não definido na variável DATABASE_URL do CI/);
  });
});

describe('databaseUrlFromEnvFile', () => {
  it('sem arquivo não há valor', () => {
    expect(databaseUrlFromEnvFile(undefined)).toBeUndefined();
  });

  it('lê o DATABASE_URL do conteúdo do arquivo (com aspas e comentários)', () => {
    const content = '# banco\nNEXT_PUBLIC_APP_URL=http://localhost:3000\nDATABASE_URL="postgresql://u:p@h:6543/postgres"\n';

    expect(databaseUrlFromEnvFile(content)).toBe('postgresql://u:p@h:6543/postgres');
  });

  it('arquivo sem DATABASE_URL não tem valor', () => {
    expect(databaseUrlFromEnvFile('BETTER_AUTH_SECRET=x\n')).toBeUndefined();
  });
});

// 7ª rodada: um arquivo com o nome antigo esquecido (outra máquina, backup)
// recoloca o banco e os segredos de produção no `next build`/`next start` local.
describe('legacyEnvFilesError', () => {
  it('cobre os dois nomes antigos dos arquivos de banco remoto', () => {
    expect(LEGACY_ENV_FILES).toEqual(['.env.staging.local', '.env.production.local']);
  });

  it('sem arquivo antigo não há erro', () => {
    expect(legacyEnvFilesError([])).toBeUndefined();
  });

  // Correct course 2026-12-01: não há mais nome novo para onde renomear — a
  // credencial de banco remoto não fica na máquina local.
  it('com arquivo antigo, cita o nome e pede para apagar (sem sugerir outro arquivo local)', () => {
    const message = legacyEnvFilesError(['.env.production.local']);

    expect(message).toContain('.env.production.local');
    expect(message).toMatch(/[Aa]pague/);
    expect(message).toMatch(/só pelo CI/);
    expect(message).not.toMatch(/env\.migrate/);
    expect(message).not.toMatch(/[Rr]enomeie/);
    expect(message).not.toContain('.env.staging.local');
  });

  it('com os dois arquivos antigos, cita os dois', () => {
    const message = legacyEnvFilesError([...LEGACY_ENV_FILES]);

    expect(message).toContain('.env.staging.local');
    expect(message).toContain('.env.production.local');
  });
});

describe('isGithubActions', () => {
  it('reconhece o runner do GitHub Actions', () => {
    expect(isGithubActions({ GITHUB_ACTIONS: 'true', CI: 'true' })).toBe(true);
  });

  it('CI=true sozinho (exportado no terminal) não libera o DATABASE_URL do shell', () => {
    expect(isGithubActions({ CI: 'true' })).toBe(false);
    expect(isGithubActions({})).toBe(false);
  });
});

// drizzle-kit (`db:push`, `db:studio`) só no banco local, com as mesmas regras do
// `db:migrate --env local` (correção feita depois da 2ª rodada do code review da 1.13).
describe('drizzleKitDatabaseUrl', () => {
  const POOLER = 'postgresql://postgres.pooler-dev:postgres@127.0.0.1:54329/postgres';
  const REMOTE = 'postgresql://postgres.abc:x@aws-1-us-east-1.pooler.supabase.com:6543/postgres';

  it('usa o DATABASE_URL do .env.local, ignorando o do shell', () => {
    expect(drizzleKitDatabaseUrl(`DATABASE_URL=${POOLER}\n`, { DATABASE_URL: REMOTE })).toBe(POOLER);
  });

  it('sem .env.local recusa o DATABASE_URL do shell', () => {
    expect(() => drizzleKitDatabaseUrl(undefined, { DATABASE_URL: REMOTE })).toThrow(
      /drizzle-kit cancelado: DATABASE_URL não definido em \.env\.local/,
    );
  });

  it('recusa .env.local apontando para um banco remoto (6543)', () => {
    expect(() => drizzleKitDatabaseUrl(`DATABASE_URL=${REMOTE}\n`, {})).toThrow(/drizzle-kit cancelado: .*54329/);
  });

  it('no GitHub Actions, sem arquivo, aceita a variável do job (só o pooler local)', () => {
    expect(drizzleKitDatabaseUrl(undefined, { GITHUB_ACTIONS: 'true', DATABASE_URL: POOLER })).toBe(POOLER);
    expect(() => drizzleKitDatabaseUrl(undefined, { GITHUB_ACTIONS: 'true', DATABASE_URL: REMOTE })).toThrow(
      /54329/,
    );
  });
});

// O `db:generate` não conecta no banco: a URL só é lida e validada quando o
// drizzle-kit a usa (`db:push`, `db:studio`) — um clone novo sem `.env.local` gera migrations.
describe('drizzleKitCredentials', () => {
  const POOLER = 'postgresql://postgres.pooler-dev:postgres@127.0.0.1:54329/postgres';

  it('não lê o .env.local nem valida ao montar o config', () => {
    const readEnvLocal = vi.fn(() => undefined);

    expect(() => drizzleKitCredentials(readEnvLocal, {})).not.toThrow();
    expect(readEnvLocal).not.toHaveBeenCalled();
  });

  it('valida quando a URL é usada', () => {
    const credentials = drizzleKitCredentials(() => undefined, { DATABASE_URL: POOLER });

    expect(() => credentials.url).toThrow(/drizzle-kit cancelado: DATABASE_URL não definido em \.env\.local/);
  });

  it('devolve a URL do .env.local quando válida', () => {
    expect(drizzleKitCredentials(() => `DATABASE_URL=${POOLER}\n`, {}).url).toBe(POOLER);
  });
});

describe('projectRefFromUrl', () => {
  it('extrai o project ref do usuário postgres.<ref> do pooler', () => {
    expect(projectRefFromUrl(`postgresql://postgres.${STAGING_REF}:p@${POOLER_HOST}:6543/postgres`)).toBe(STAGING_REF);
  });

  it('extrai o project ref do host db.<ref>.supabase.co do pooler dedicado (usuário postgres)', () => {
    expect(projectRefFromUrl(`postgresql://postgres:p@db.${STAGING_REF}.supabase.co:6543/postgres`)).toBe(STAGING_REF);
  });

  it('usuário com codificação % inválida não lança (não há ref)', () => {
    expect(() => projectRefFromUrl(`postgresql://postgres.%E0:p@${POOLER_HOST}:6543/postgres`)).not.toThrow();
    expect(projectRefFromUrl(`postgresql://postgres.%E0:p@${POOLER_HOST}:6543/postgres`)).toBeUndefined();
  });

  it('sem o formato postgres.<ref> não há ref', () => {
    expect(projectRefFromUrl('postgresql://postgres:p@db.example.com:6543/postgres')).toBeUndefined();
    expect(projectRefFromUrl('postgresql://u:p@db.example.com/postgres')).toBeUndefined();
  });
});

describe('checkTarget', () => {
  const STAGING_6543 = `postgresql://postgres.${STAGING_REF}:p@${POOLER_HOST}:6543/postgres`;
  const STAGING_5432 = `postgresql://postgres.${STAGING_REF}:p@${POOLER_HOST}:5432/postgres`;
  const PRODUCTION_6543 = `postgresql://postgres.${PRODUCTION_REF}:p@${POOLER_HOST}:6543/postgres`;

  it('recusa staging com a URL do projeto de produção (mesmo host e porta)', () => {
    const result = checkTarget({ env: 'staging', confirmProduction: false }, PRODUCTION_6543);

    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(new RegExp(`${STAGING_REF}.*${PRODUCTION_REF}`));
  });

  it('recusa produção com a URL do projeto de staging, mesmo com --confirm-production', () => {
    const result = checkTarget({ env: 'production', confirmProduction: true }, STAGING_6543);

    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(new RegExp(`${PRODUCTION_REF}.*${STAGING_REF}`));
  });

  it('recusa staging/produção sem project ref no usuário', () => {
    const result = checkTarget(
      { env: 'staging', confirmProduction: false },
      `postgresql://postgres:p@${POOLER_HOST}:6543/postgres`,
    );

    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(/project ref/);
    expect(!result.ok && result.reason).toMatch(/postgres\.<ref>.*db\.<ref>\.supabase\.co/);
  });

  it('aceita staging pelo pooler dedicado (db.<ref>.supabase.co:6543, usuário postgres)', () => {
    expect(
      checkTarget({ env: 'staging', confirmProduction: false }, `postgresql://postgres:p@db.${STAGING_REF}.supabase.co:6543/postgres`),
    ).toEqual({ ok: true });
  });

  it('recusa produção pelo pooler dedicado do projeto de staging', () => {
    const result = checkTarget(
      { env: 'production', confirmProduction: true },
      `postgresql://postgres:p@db.${STAGING_REF}.supabase.co:6543/postgres`,
    );

    expect(result.ok).toBe(false);
  });

  it('sem origem explícita, staging/produção citam a variável do CI (não há arquivo remoto) e o local, o .env.local', () => {
    const staging = checkTarget({ env: 'staging', confirmProduction: false }, STAGING_5432);
    const production = checkTarget(
      { env: 'production', confirmProduction: true },
      `postgresql://postgres.${PRODUCTION_REF}:p@${POOLER_HOST}:5432/postgres`,
    );
    const local = checkTarget({ env: 'local', confirmProduction: false }, 'postgresql://p:p@127.0.0.1:54322/postgres');

    expect(!staging.ok && staging.reason).toMatch(/variável DATABASE_URL do CI/);
    expect(!production.ok && production.reason).toMatch(/variável DATABASE_URL do CI/);
    expect(!local.ok && local.reason).toMatch(/\.env\.local/);
  });

  it('cita a origem da URL na mensagem de erro', () => {
    const result = checkTarget({ env: 'staging', confirmProduction: false }, STAGING_5432, 'variável DATABASE_URL do CI');

    expect(!result.ok && result.reason).toMatch(/variável DATABASE_URL do CI/);
  });

  it('aceita staging na porta 6543 (pooler em modo transação)', () => {
    expect(checkTarget({ env: 'staging', confirmProduction: false }, STAGING_6543)).toEqual({ ok: true });
  });

  it('recusa staging/produção fora da porta 6543', () => {
    const result = checkTarget({ env: 'staging', confirmProduction: false }, STAGING_5432);

    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(/6543/);
  });

  it('recusa produção sem --confirm-production', () => {
    const result = checkTarget({ env: 'production', confirmProduction: false }, PRODUCTION_6543);

    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(/--confirm-production/);
  });

  it('aceita produção na 6543 com --confirm-production', () => {
    expect(checkTarget({ env: 'production', confirmProduction: true }, PRODUCTION_6543)).toEqual({ ok: true });
  });

  it('no local aceita o pooler em modo transação (54329)', () => {
    expect(
      checkTarget({ env: 'local', confirmProduction: false }, 'postgresql://p:p@127.0.0.1:54329/postgres'),
    ).toEqual({ ok: true });
  });

  it('no local aceita localhost e ::1 na 54329', () => {
    expect(checkTarget({ env: 'local', confirmProduction: false }, 'postgresql://p:p@localhost:54329/postgres')).toEqual({
      ok: true,
    });
    expect(checkTarget({ env: 'local', confirmProduction: false }, 'postgresql://p:p@[::1]:54329/postgres')).toEqual({
      ok: true,
    });
  });

  it('no local recusa host remoto, mesmo na 54329', () => {
    const result = checkTarget({ env: 'local', confirmProduction: false }, 'postgresql://p:p@db.example.com:54329/postgres');

    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(/127\.0\.0\.1/);
  });

  it('no local recusa a conexão direta (54322) e indica a URL do pooler', () => {
    const result = checkTarget({ env: 'local', confirmProduction: false }, 'postgresql://p:p@127.0.0.1:54322/postgres');

    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(/54329/);
  });

  it('recusa usuário com codificação % inválida, com mensagem de migration cancelada (sem URIError)', () => {
    const run = () =>
      checkTarget({ env: 'staging', confirmProduction: false }, `postgresql://postgres.%E0:p@${POOLER_HOST}:6543/postgres`);

    expect(run).not.toThrow();
    const result = run();
    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(/usuário.*codificação/);
  });

  it('recusa refs divergentes entre o usuário e o host (postgres.<staging>@db.<produção>.supabase.co)', () => {
    const result = checkTarget(
      { env: 'staging', confirmProduction: false },
      `postgresql://postgres.${STAGING_REF}:p@db.${PRODUCTION_REF}.supabase.co:6543/postgres`,
    );

    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(new RegExp(`${STAGING_REF}.*${PRODUCTION_REF}`));
  });

  it('aceita usuário e host com o mesmo ref (postgres.<ref>@db.<ref>.supabase.co)', () => {
    expect(
      checkTarget(
        { env: 'staging', confirmProduction: false },
        `postgresql://postgres.${STAGING_REF}:p@db.${STAGING_REF}.supabase.co:6543/postgres`,
      ),
    ).toEqual({ ok: true });
  });

  // O Next (@next/env) expande $VAR/${VAR} no .env.local; o dotenv.parse do
  // migrate não. Com `$` na URL, app e migrate usariam URLs diferentes.
  it('recusa "$" na URL (o Next expande $VAR, o migrate não) e indica o %24', () => {
    const result = checkTarget(
      { env: 'local', confirmProduction: false },
      'postgresql://postgres.pooler-dev:${DB_PASS}@127.0.0.1:54329/postgres',
      '.env.local',
    );

    expect(result.ok).toBe(false);
    expect(!result.ok && result.reason).toMatch(/\$.*%24/);
    expect(!result.ok && result.reason).toMatch(/\.env\.local/);
  });

  // 6ª rodada: a URL do CI vem do secret do repositório e não passa pelo Next;
  // um "$" literal na senha não diverge de nada e não pode ser recusado.
  it('aceita "$" na URL vinda da variável do CI (não passa pelo Next)', () => {
    expect(
      checkTarget(
        { env: 'staging', confirmProduction: false },
        `postgresql://postgres.${STAGING_REF}:a$b@${POOLER_HOST}:6543/postgres`,
        'variável DATABASE_URL do CI',
      ),
    ).toEqual({ ok: true });
  });

  it('sem origem explícita, staging aceita "$" na URL (a URL remota só vem da variável do CI)', () => {
    expect(
      checkTarget({ env: 'staging', confirmProduction: false }, `postgresql://postgres.${STAGING_REF}:a$b@${POOLER_HOST}:6543/postgres`),
    ).toEqual({ ok: true });
  });

  it('aceita "$" codificado como %24 na senha', () => {
    expect(
      checkTarget({ env: 'local', confirmProduction: false }, 'postgresql://postgres.pooler-dev:a%24b@127.0.0.1:54329/postgres'),
    ).toEqual({ ok: true });
  });

  it('recusa URL inválida', () => {
    const result = checkTarget({ env: 'local', confirmProduction: false }, 'não é url');

    expect(result.ok).toBe(false);
  });
});
