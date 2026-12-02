import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

// Só leem arquivos: o container em si é provado pelo job `app-container` do CI.

const ROOT = join(import.meta.dirname, '..');

function read(file: string): string {
  return readFileSync(join(ROOT, file), 'utf8');
}

/** Blocos `uses: actions/setup-node` do ci.yml, cada um com as linhas do seu `with:`. */
function setupNodeBlocks(ciYml: string): string[] {
  const lines = ciYml.split('\n');
  const blocks: string[] = [];
  lines.forEach((line, i) => {
    if (!/^\s*(-\s+)?uses:\s*actions\/setup-node@/.test(line)) return;
    const indent = line.search(/uses:/);
    const block = [line];
    for (let j = i + 1; j < lines.length; j++) {
      const next = lines[j];
      if (next.trim() === '') continue;
      if (next.search(/\S/) < indent) break;
      if (next.search(/\S/) === indent && !/^\s*with:/.test(next)) break;
      block.push(next);
    }
    blocks.push(block.join('\n'));
  });
  return blocks;
}

describe('versão do Node fixada (AC 1)', () => {
  const nvmrc = existsSync(join(ROOT, '.nvmrc')) ? read('.nvmrc') : '';
  const major = nvmrc.trim();

  it('o .nvmrc existe e tem só o major de uma versão LTS (par)', () => {
    expect(nvmrc).not.toBe('');
    expect(major).toMatch(/^\d+$/);
    expect(Number(major) % 2).toBe(0);
  });

  it('o engines.node do package.json é "<major>.x", igual ao .nvmrc', () => {
    const pkg = JSON.parse(read('package.json')) as { engines?: { node?: string } };
    expect(pkg.engines?.node).toBe(`${major}.x`);
  });

  it('o @types/node acompanha o major do .nvmrc', () => {
    const pkg = JSON.parse(read('package.json')) as { devDependencies: Record<string, string> };
    expect(pkg.devDependencies['@types/node']).toBe(`^${major}`);
  });

  it('o Dockerfile usa ARG NODE_VERSION=<major> no FROM da imagem Debian slim', () => {
    const dockerfile = existsSync(join(ROOT, 'Dockerfile')) ? read('Dockerfile') : '';
    expect(dockerfile).toMatch(new RegExp(`^ARG NODE_VERSION=${major}$`, 'm'));
    expect(dockerfile).toMatch(/^FROM node:\$\{NODE_VERSION\}-bookworm-slim AS base$/m);
    expect(dockerfile.match(/^FROM node:/gm)).toHaveLength(1);
  });

  it('todo actions/setup-node do ci.yml lê o .nvmrc e nenhum fixa node-version literal', () => {
    const ciYml = read('.github/workflows/ci.yml');
    const blocks = setupNodeBlocks(ciYml);
    expect(blocks.length).toBeGreaterThanOrEqual(4);
    for (const block of blocks) {
      expect(block).toMatch(/node-version-file:\s*\.nvmrc\s*$/m);
    }
    expect(ciYml).not.toMatch(/^\s*node-version:/m);
  });
});

const DOCKER_POOLER_URL = 'postgresql://postgres.pooler-dev:postgres@supabase_pooler_caderninho:6543/postgres';

function readIfExists(file: string): string {
  return existsSync(join(ROOT, file)) ? read(file) : '';
}

/** Bloco de um serviço do compose.yaml (da linha `  nome:` até o próximo serviço ou seção). */
function composeService(compose: string, name: string): string {
  const match = compose.match(new RegExp(`^  ${name}:\\n((?:(?:    .*)?\\n)*)`, 'm'));
  return match ? match[1] : '';
}

describe('Dockerfile multi-stage (AC 2, 3, 4)', () => {
  const dockerfile = readIfExists('Dockerfile');

  it('tem os estágios base → deps → dev → builder → prod, nessa ordem', () => {
    const stages = [...dockerfile.matchAll(/^FROM \S+ AS (\w+)$/gm)].map((m) => m[1]);
    expect(stages).toEqual(['base', 'deps', 'dev', 'builder', 'prod']);
  });

  it('instala com npm ci a partir do package-lock.json', () => {
    expect(dockerfile).toMatch(/^COPY (--chown=node:node )?package\.json package-lock\.json \.\/$/m);
    expect(dockerfile).toMatch(/^RUN npm ci$/m);
  });

  it('o modo dev roda next dev e o prod roda next build + next start (a sequência do deploy), escutando em 0.0.0.0', () => {
    expect(dockerfile).toMatch(/^CMD \["npx", "next", "dev", "-H", "0\.0\.0\.0", "-p", "3000"\]$/m);
    expect(dockerfile).toMatch(/^RUN npm run build$/m);
    expect(dockerfile).toMatch(/^CMD \["npx", "next", "start", "-H", "0\.0\.0\.0", "-p", "3000"\]$/m);
  });

  it('roda como o usuário node, não como root', () => {
    expect(dockerfile).toMatch(/^USER node$/m);
  });

  it('não copia nem lê arquivos .env no build', () => {
    expect(dockerfile).not.toMatch(/\.env/);
  });
});

describe('.dockerignore (AC 4)', () => {
  const lines = readIfExists('.dockerignore')
    .split('\n')
    .map((l) => l.trim());

  it('exclui todo .env* menos o .env.example', () => {
    expect(lines).toContain('.env*');
    expect(lines).toContain('!.env.example');
    expect(lines.indexOf('!.env.example')).toBeGreaterThan(lines.indexOf('.env*'));
  });

  it('exclui node_modules, .next e .git', () => {
    expect(lines).toEqual(expect.arrayContaining(['node_modules', '.next', '.git']));
  });
});

describe('compose.yaml (AC 2, 3, 4)', () => {
  const compose = readIfExists('compose.yaml');
  const dev = composeService(compose, 'app-dev');
  const prod = composeService(compose, 'app-prod');

  it('usa a rede externa do Supabase local (supabase_network_caderninho)', () => {
    expect(compose).toMatch(/^networks:\n {2}supabase:\n {4}name: supabase_network_caderninho\n {4}external: true$/m);
  });

  it('declara app-dev no profile dev (alvo dev) e app-prod no profile prod (alvo prod)', () => {
    expect(dev).toMatch(/^ {4}profiles: \[dev\]$/m);
    expect(dev).toMatch(/target: dev\b/);
    expect(prod).toMatch(/^ {4}profiles: \[prod\]$/m);
    expect(prod).toMatch(/target: prod\b/);
  });

  it.each([
    ['app-dev', () => dev],
    ['app-prod', () => prod],
  ])('%s: env_file só .env.local, DATABASE_URL do pooler da rede Docker, porta 3000 só no localhost e rede supabase', (_name, block) => {
    const service = block();
    expect(service).toMatch(/^ {4}env_file: \.env\.local$/m);
    expect(service).toContain(`DATABASE_URL: ${DOCKER_POOLER_URL}`);
    expect(service).toMatch(/^ {4}ports: \["127\.0\.0\.1:3000:3000"\]$/m);
    expect(service).toMatch(/^ {4}networks: \[supabase\]$/m);
  });

  it('app-dev monta o código como volume (hot reload), com node_modules e .next do container', () => {
    expect(dev).toMatch(/^ {6}- \.:\/app$/m);
    expect(dev).toMatch(/^ {6}- \/app\/node_modules$/m);
    expect(dev).toMatch(/^ {6}- \/app\/\.next$/m);
  });

  it('não cita arquivo de credencial nem host de banco remoto', () => {
    expect(compose).not.toMatch(/\.env\.(migrate|production|staging)/);
    expect(compose).not.toMatch(/pooler\.supabase\.com|supabase\.co\b/);
    for (const match of compose.matchAll(/@([\w.-]+):6543\//g)) {
      expect(match[1]).toBe('supabase_pooler_caderninho');
    }
  });
});

describe('scripts app:* do package.json (AC 2, 3)', () => {
  const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };

  it('app:up:prod sobe o modo prod e app:down derruba os dois', () => {
    expect(scripts['app:up:prod']).toMatch(/^docker compose --profile prod up --build\b/);
    expect(scripts['app:down']).toMatch(/^docker compose --profile dev --profile prod down\b/);
  });

  it('app:up remove o container anterior e os volumes dele antes de subir (node_modules da imagem nova, sem volume órfão)', () => {
    expect(scripts['app:up']).toBe(
      'docker compose --profile dev down --volumes && docker compose --profile dev up --build',
    );
  });

  it('app:down remove os volumes anônimos do container', () => {
    expect(scripts['app:down']).toMatch(/\s(-v|--volumes)(\s|$)/);
  });

  it('dev, build e start continuam os comandos puros do Next (AC 6)', () => {
    expect(scripts.dev).toBe('next dev');
    expect(scripts.build).toBe('next build');
    expect(scripts.start).toBe('next start');
  });
});

/** Bloco de um job do ci.yml (da linha `  nome:` até o próximo job). */
function ciJob(ciYml: string, name: string): string {
  const match = ciYml.match(new RegExp(`^  ${name}:\\n((?:(?:(?:    .*)|(?:\\s*))\\n)*)`, 'm'));
  return match ? match[1] : '';
}

describe('job app-container do CI (AC 5)', () => {
  const job = ciJob(read('.github/workflows/ci.yml'), 'app-container');

  it('existe e roda em PR e em push (sem if no nível do job)', () => {
    expect(job).not.toBe('');
    expect(job).not.toMatch(/^ {4}if:/m);
  });

  it('sobe o Supabase do CI e aplica as migrations pelo pooler antes do app', () => {
    expect(job).toMatch(/npx supabase start -x /);
    expect(job).toMatch(/npx tsx scripts\/migrate\.ts --env local/);
  });

  it('constrói e sobe o app em modo prod pelo mesmo compose', () => {
    expect(job).toMatch(/docker compose --profile prod up -d --build/);
  });

  it('falha se GET /login não responder 200', () => {
    expect(job).toMatch(/test "\$\(curl -s -o \/dev\/null -w '%\{http_code\}' http:\/\/localhost:3000\/login\)" = 200/);
  });

  it('falha se o POST /api/auth/sign-up/email não responder 200 ou o usuário não estiver no banco', () => {
    expect(job).toMatch(/status=\$\(curl [^\n]*-X POST[^\n]*http:\/\/localhost:3000\/api\/auth\/sign-up\/email/);
    expect(job).toMatch(/^\s+test "\$status" = 200$/m);
    expect(job).toMatch(/users=\$\(docker exec supabase_db_caderninho psql [^\n]*select count\(\*\) from users where email = 'ci@example\.com'/);
    expect(job).toMatch(/^\s+test "\$users" = 1$/m);
  });

  it('em falha imprime os logs do container e sempre derruba o app no fim', () => {
    expect(job).toMatch(/if: failure\(\)\n\s+run: docker compose --profile prod logs/);
    expect(job).toMatch(/if: always\(\)\n\s+run: docker compose --profile prod down/);
  });
});
