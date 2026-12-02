# Story 1.16: App em container igual a staging e produção

Status: done

<!-- Criada pelo create-story (comando /bmad-bmm-create-story 1-16 digitado pelo PO) em 2026-12-01, a partir do correct course de 2026-12-01 (_bmad-output/planning-artifacts/sprint-change-proposal-2026-12-01.md, 4.3, 4.5b, 4.5c e ação P3). -->

## Story

As a developer,
I want the app to run locally in a container built the same way as the deploy,
so that runtime and build differences show up on my machine or in CI, not after deploy.

## Contexto (por que esta story existe)

Em 2026-11-15 o PO pediu "um ambiente local igual ao ambiente de prod e staging", pensando em **containers que tornassem os ambientes idênticos**. A Story 1.13 entregou só a paridade de conexão (pooler em modo transação em todos os ambientes) e, por engano, um caminho local de migration remota, removido pela 1.15. Esta story entrega o que faltou: o **app Next em container**, com a versão do Node fixada e igual no container, no CI e na Vercel, e um job de CI que constrói e sobe a imagem.

Hoje: Supabase local já roda em Docker (`npm run db:start`); o app roda fora de container (`npm run dev`); a versão do Node não está fixada (CI no `"22"`, sem `.nvmrc` nem `engines`, Vercel com a versão configurada no projeto; máquina do PO em `v22.16.0`).

## Acceptance Criteria

1. **Node fixado (uma versão LTS).** **Given** o repositório **When** a versão do Node é consultada **Then** uma única versão LTS (major definido na Decisão 1) está em `.nvmrc` e em `engines.node` do `package.json`, e é a mesma usada pelo `Dockerfile` e por **todos** os `actions/setup-node` do `.github/workflows/ci.yml` (via `node-version-file: .nvmrc`). A Vercel lê o `engines.node`.
   **And** um teste automatizado falha se `.nvmrc`, `engines.node`, o `Dockerfile` ou algum `setup-node` do CI divergirem.

2. **App em container, modo `dev`.** **Given** o Supabase local no ar (`npm run db:start`) **When** o desenvolvedor roda `npm run app:up` **Then** o compose sobe o Next em `next dev` num container na rede `supabase_network_caderninho`, com o código montado como volume (hot reload), acessível em `http://localhost:3000`
   **And** o app conecta ao banco pelo pooler em modo transação **dentro da rede Docker** (`supabase_pooler_caderninho:6543`, tenant `pooler-dev`), a mesma porta 6543 de staging e produção.

3. **App em container, modo `prod`.** **Given** o Supabase local no ar **When** o desenvolvedor roda `npm run app:up:prod` **Then** a imagem roda `next build` e o container roda `next start` (a mesma sequência do deploy), na mesma rede e com a mesma conexão do AC 2
   **And** `npm run app:down` derruba os dois modos.

4. **Sem credencial remota na imagem nem no container.** **Given** o `.dockerignore`, o `Dockerfile` e o compose **When** a imagem é construída e o container sobe **Then** nenhum `.env*` entra na imagem (só o `.env.example` pode entrar); as variáveis de runtime vêm só do `.env.local` (via `env_file`) com o `DATABASE_URL` sobrescrito pelo compose para o pooler da rede Docker; nenhum valor de staging/produção é lido, copiado ou pedido (regra "Bancos remotos" do `CLAUDE.md`).

5. **Job de CI `app-container`.** **Given** uma PR ou push em `staging`/`main` **When** o CI roda **Then** o job `app-container` sobe o Supabase do CI (Postgres + Supavisor), aplica as migrations pelo pooler, constrói a imagem, sobe o app em modo `prod` pelo mesmo compose e confere que: (a) `GET /login` responde 200; (b) uma requisição que **toca o banco pelo pooler** responde com sucesso (Decisão 2)
   **And** em falha, o job imprime os logs do container antes de sair.

6. **`npm run dev` fora do container continua funcionando**, igual a hoje (`.env.local`, pooler `127.0.0.1:54329`), assim como `db:*`, `test`, `test:e2e` (Playwright continua com `webServer: npm run dev`) e `build`.

7. **Documentação.** **Given** README, arquitetura e `project-context.md` **When** alguém procura como subir o ambiente local **Then** o README descreve o setup com container como **caminho principal** (pré-requisitos com a versão do Node do `.nvmrc`, `npm run db:start` → `npm run db:migrate` → `npm run app:up`), mantém `npm run dev` como alternativa, e ganha entradas de Troubleshooting (rede `supabase_network_caderninho` não encontrada, porta 3000 ocupada)
   **And** a arquitetura aplica a 4.5b (linha Development, subseção "Paridade por containers" com o que o container **garante** — versão do Node, build `next build` + `next start`, serviços — e o que **não garante** — a Vercel roda o app em Functions serverless, não em container) e a linha `app-container` da 4.5c (só esta linha; `reset-database` é da Story 3.5).

8. **Validação.** **Given** a story completa **When** a validação roda **Then** TDD com a saída vermelha no Debug Log; `npx tsc --noEmit` 0 erros; `npm run lint` 0 avisos; `npx vitest run` 100%; `npx next build` ok; `check-story-process` local ok; CI da PR verde (`ci`, `bmad-process`, `migrations`, `app-container`)
   **And** teste real na sessão: `npm run app:up` e `npm run app:up:prod` com o Supabase local no ar, `/login` 200 nos dois modos, uma edição em `src/` refletida no modo `dev` sem reiniciar o container, e `npm run app:down`.

## Tasks / Subtasks

<!-- Sem UI: a Fase 0 (Design System & Protótipos) não se aplica. -->

- [x] Task 1 (AC: #1): Node fixado, com TDD
  - [x] 1.1 Teste vermelho em `scripts/container-parity.test.ts` (só lê arquivos; sem rede, sem Docker): `.nvmrc` existe e tem só o major (ex.: `24`); `engines.node` = `"<major>.x"`; `Dockerfile` tem `ARG NODE_VERSION=<major>` usado no `FROM node:${NODE_VERSION}-bookworm-slim`; todo `uses: actions/setup-node` do `ci.yml` tem `node-version-file: .nvmrc` e nenhum `node-version:` literal. Colar a saída vermelha no Debug Log
  - [x] 1.2 Criar `.nvmrc`, `engines` no `package.json`, trocar os 4 `node-version: "22"` do `ci.yml` (`ci`, `bmad-process`, `migrations`, `deploy-migrations`) por `node-version-file: .nvmrc`
  - [x] 1.3 `@types/node` alinhado ao major escolhido (`^<major>`), com `npm install` atualizando o `package-lock.json`; `tsc` verde
  - [x] 1.4 Verde
- [x] Task 2 (AC: #2, #3, #4): `Dockerfile`, `.dockerignore` e `compose.yaml`, com TDD
  - [x] 2.1 Testes vermelhos no mesmo `scripts/container-parity.test.ts` (asserções de texto; **sem** biblioteca YAML nova — `js-yaml` só existe como dependência transitiva e não deve ser importado): `.dockerignore` exclui `.env*` (com `!.env.example`), `node_modules`, `.next`, `.git`; `compose.yaml` declara a rede externa `supabase_network_caderninho`, os serviços dos dois modos (profiles `dev` e `prod`), `env_file` só `.env.local`, `DATABASE_URL` do pooler da rede (`@supabase_pooler_caderninho:6543/`), porta `3000:3000`, e não cita `.env.migrate`, `6543` com host remoto, `pooler.supabase.com` nem `supabase.co`
  - [x] 2.2 `Dockerfile` multi-stage (ver "Dockerfile" nas Dev Notes): `base` → `deps` (`npm ci`) → `dev` (`next dev -H 0.0.0.0`) → `builder` (`next build`) → `prod` (`next start -H 0.0.0.0`)
  - [x] 2.3 `.dockerignore` e `compose.yaml` (ver Dev Notes)
  - [x] 2.4 Scripts no `package.json`: `app:up` (dev), `app:up:prod` (prod), `app:down` (os dois profiles)
  - [x] 2.5 Verde
- [x] Task 3 (AC: #5): job `app-container` no `ci.yml`
  - [x] 3.1 Teste vermelho: `ci.yml` tem o job `app-container` (PR e push), que roda `docker compose` com o profile `prod`, confere `/login` e a requisição ao banco, e imprime `docker compose logs` em falha (`if: failure()`)
  - [x] 3.2 Implementar (ver "Job app-container" nas Dev Notes); verde
- [x] Task 4 (AC: #7): documentação
  - [x] 4.1 README: "Pré-requisitos" (Node do `.nvmrc`, ex.: `nvm use`), "Setup Local" com o container como caminho principal e `npm run dev` como alternativa, tabela de Scripts (`app:up`, `app:up:prod`, `app:down`), "CI/CD" com o job novo, Troubleshooting (rede externa não encontrada → `npm run db:start`; porta 3000 ocupada; `npm run dev` e `app:up` ao mesmo tempo disputam a 3000)
  - [x] 4.2 `architecture.md`: 4.5b (linha Development e subseção "Paridade por containers") e linha `app-container` da 4.5c (texto nas Dev Notes); bullet "Development 100% local via Docker" com o `app:up`
  - [x] 4.3 `_bmad-output/project-context.md`: "3 Ambientes isolados" → Development com `npm run app:up` (container) e Node do `.nvmrc`
  - [x] 4.4 `docs/deploy-producao.md`: no passo da Vercel e no checklist, "Node.js Version" igual ao `engines.node` (ação P3 do PO)
- [x] Task 5 (AC: #6, #8): validação
  - [x] 5.1 `npx tsc --noEmit`, `npm run lint`, `npx vitest run`, `npx next build`, `check-story-process` local
  - [x] 5.2 Teste real na sessão (só local; Supabase local no ar, conferido com `npm run db:status`): `npm run app:up` → `curl -s -o /dev/null -w '%{http_code}' http://localhost:3000/login` = 200; editar um texto em `src/` e conferir o reflexo sem reiniciar; `npm run app:down`; `npm run app:up:prod` → `/login` 200 e a requisição da Decisão 2; `npm run app:down`; `npm run dev` fora do container continua subindo. Registrar no Debug Log. Se o `npm run dev` do PO estiver na porta 3000, perguntar antes de parar qualquer processo
  - [x] 5.3 Commit (`git commit -F <arquivo>`, sem `Co-Authored-By`), push e PR para `staging` (`gh pr create --body-file`, sem "Generated with Claude Code"); CI verde, inclusive `app-container`
  - [x] 5.4 Lembrar o PO da ação P3 (Node da Vercel igual ao `engines.node`) e de instalar o Node do `.nvmrc` na máquina (ex.: `nvm install`), registrando a confirmação

### Review Follow-ups (AI)

- [x] [AI-Review][Medium] Volumes anônimos (`/app/node_modules`, `/app/.next`) são reaproveitados quando o compose recria o container: depois de mudar dependências, `npm run app:up` sem `app:down` antes sobe com `node_modules` velho (`Module not found`); `app:down` sem `-v` deixa volumes órfãos (2 soltos de 2026-12-01 20:43:57). Usar `app:up` = `docker compose --profile dev up --build -V` e `app:down` = `... down -v`, com o teste ajustado [compose.yaml:13-15, package.json scripts `app:*`]
- [x] [AI-Review][Medium] Porta publicada em todas as interfaces (`"3000:3000"` → `0.0.0.0`, e as regras do Docker passam por cima do `ufw`): o app de dev fica visível na LAN. Usar `"127.0.0.1:3000:3000"` nos dois serviços e ajustar a asserção [compose.yaml:11,24; scripts/container-parity.test.ts]
- [x] [AI-Review][Medium] O teste do job `app-container` só confere se as URLs aparecem: não verifica `test "$status" = 200`, a contagem `select count(*) from users … = 1` (prova do AC 5b) nem o `down` com `if: always()` [scripts/container-parity.test.ts:203-206]
- [x] [AI-Review][Low] No modo `dev`, o bind mount `.:/app` deixa os `.env*` do host visíveis e o `next dev` os lê por conta própria; README e arquitetura dizem só "as variáveis vêm do `.env.local`… nenhum `.env*` entra na imagem". Documentar que o container de dev enxerga os arquivos montados [README.md, _bmad-output/planning-artifacts/architecture.md]
- [x] [AI-Review][Low] `NEXT_PUBLIC_APP_URL` é embutido no `next build` da imagem `prod` sem o valor do `.env.local` (o cliente cai no padrão `http://localhost:3000`); mudar no `.env.local` não tem efeito no `app:up:prod`. Documentar ou passar como `ARG` [Dockerfile:22-25, src/client/utils/auth-client.ts:5]
- [x] [AI-Review][Low] `ARG DATABASE_URL` do `builder` fica no histórico da imagem (`docker history`); hoje inofensivo (URL local), mas uma URL real passada por `--build-arg` vazaria. Comentário curto: só para o build, nunca URL real [Dockerfile:24]
- [x] [AI-Review][Low] `deploy-migrations` tem `needs: [ci, migrations]`, sem o `app-container`: num push, as migrations são aplicadas mesmo com o app em modo prod falhando. Fora do escopo desta story (o `deploy-migrations` só muda no `setup-node`); decisão do PO se vira story ou correct course [.github/workflows/ci.yml:217]

## Dev Notes

### Estado atual (conferido em 2026-12-01)

- `package.json`: `next` 16.1.6, `react` 19.2.3, `typescript` 5.9.3, `@types/node` `^20`, sem `engines`. Scripts `dev`/`build`/`start` puros (`next dev|build|start`); `db:start` = `supabase start --exclude vector`.
- `ci.yml`: 4 jobs com `actions/setup-node@v4` + `node-version: "22"` (`ci`, `bmad-process`, `migrations`, `deploy-migrations`). O job `migrations` já sobe o Supabase só com Postgres + Supavisor: `npx supabase start -x gotrue,realtime,storage-api,imgproxy,kong,mailpit,postgrest,postgres-meta,studio,edge-runtime,logflare,vector`.
- Supabase local (`supabase/config.toml`, `project_id = "caderninho"`): rede Docker `supabase_network_caderninho`; container `supabase_pooler_caderninho` (Supavisor) escuta **6543** (modo transação) dentro da rede e publica `54329` no host; tenant `pooler-dev`. Por isso, dentro da rede: `postgresql://postgres.pooler-dev:postgres@supabase_pooler_caderninho:6543/postgres`.
- O app (servidor) usa só `DATABASE_URL` (`src/server/infrastructure/database/client.ts`, que **lança erro no import** se faltar), `BETTER_AUTH_URL`/`BETTER_AUTH_SECRET`, `GOOGLE_CLIENT_*` (`src/server/infrastructure/auth/config.ts`) e `NEXT_PUBLIC_APP_URL` (cliente, embutido no build, com padrão `http://localhost:3000`). O Supabase JS não é chamado no servidor.
- `next.config.ts` importa `./scripts/lib/migrate-env` (recusa `.env.production.local`/`.env.staging.local`), e esse módulo importa `dotenv` (**devDependency**). O `next start` carrega o `next.config.ts`: a imagem `prod` precisa de `scripts/lib/` e das devDependencies (Decisão 3).
- `/login` é uma página estática (`src/app/(auth)/login/page.tsx`): 200 nela **não** prova a conexão com o banco (por isso o item (b) do AC 5).
- Rotas de API: só `src/app/api/auth/[...all]/route.ts` (better-auth). `src/proxy.ts` aplica rate limit (auth: 10/min por IP).
- Máquina do PO: Docker 29.1.3, Docker Compose v5.1.4, Linux, UID 1000, Node v22.16.0.

### Versão do Node (AC 1, Decisão 1)

- Opções da Vercel hoje: 26.x (LTS atual e padrão para projetos novos), 24.x, 22.x; o 20 foi descontinuado em 2026-10-01 (deploys falham). Next 16 exige Node ≥ 20.9.
- `.nvmrc`: só o major (ex.: `24`). `engines.node`: `"24.x"` (a Vercel usa o major do `engines`; com ele definido, prevalece sobre a configuração do projeto). `Dockerfile`: `ARG NODE_VERSION=24` + `FROM node:${NODE_VERSION}-bookworm-slim`. CI: `node-version-file: .nvmrc`.
- Imagem **Debian (bookworm-slim), não Alpine**: no modo `dev` o `node_modules` é o da imagem, mas binários nativos (SWC, `@tailwindcss/oxide`, `lightningcss`) em musl/Alpine já deram problema em projetos Next; o glibc evita surpresa.
- `npm` com `engines` só avisa (`EBADENGINE`) quando a versão local é outra; não ativar `engine-strict`.

### Dockerfile (AC 2, 3, 4)

Esqueleto (ajustar e conferir na sessão):

```dockerfile
ARG NODE_VERSION=24
FROM node:${NODE_VERSION}-bookworm-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci

FROM deps AS dev
# Código montado como volume pelo compose; node_modules e .next ficam em volumes do container.
CMD ["npx", "next", "dev", "-H", "0.0.0.0", "-p", "3000"]

FROM deps AS builder
COPY . .
# Só valores locais e não secretos, iguais aos do job `ci` (o client.ts lança erro sem DATABASE_URL no import,
# e o `next build` importa as rotas ao coletar dados das páginas). Nunca ler o .env.local no build.
ENV DATABASE_URL=postgresql://postgres.pooler-dev:postgres@supabase_pooler_caderninho:6543/postgres \
    BETTER_AUTH_SECRET=build-only-secret-minimum-32-chars-long \
    BETTER_AUTH_URL=http://localhost:3000 \
    NEXT_PUBLIC_APP_URL=http://localhost:3000
RUN npm run build

FROM builder AS prod
ENV NODE_ENV=production
EXPOSE 3000
CMD ["npx", "next", "start", "-H", "0.0.0.0", "-p", "3000"]
```

- **Confirmar na sessão** se o `next build` precisa mesmo dessas variáveis (rode o build da imagem sem elas e registre o erro no Debug Log); mantenha só as necessárias. As de runtime vêm do compose e sobrescrevem as do build (variáveis do processo têm prioridade sobre os `.env*` no Next).
- `prod` herda o `builder` (com devDependencies) de propósito: Decisão 3. **Não** usar `output: "standalone"` no `next.config.ts` (mudaria o build também na Vercel).
- O pacote `supabase` (devDependency) baixa o binário do CLI no `postinstall` durante o `npm ci`: se o build da imagem falhar ou ficar lento por isso, registrar e perguntar ao PO antes de trocar para `--ignore-scripts` (outras dependências podem precisar de scripts).
- Usuário: rodar como `node` (UID 1000, igual ao do PO) evita arquivos de root no volume montado; conferir que os volumes de `node_modules`/`.next` ficam graváveis para ele.

### compose.yaml (AC 2, 3, 4)

Na raiz (nome padrão do Compose v2+). Esqueleto:

```yaml
name: caderninho

services:
  app-dev:
    profiles: [dev]
    build: { context: ., target: dev }
    env_file: .env.local
    environment:
      DATABASE_URL: postgresql://postgres.pooler-dev:postgres@supabase_pooler_caderninho:6543/postgres
    ports: ["3000:3000"]
    volumes:
      - .:/app
      - /app/node_modules   # node_modules da imagem, não o do host
      - /app/.next          # .next do container, não sobrescreve o do host
    networks: [supabase]

  app-prod:
    profiles: [prod]
    build: { context: ., target: prod }
    env_file: .env.local
    environment:
      DATABASE_URL: postgresql://postgres.pooler-dev:postgres@supabase_pooler_caderninho:6543/postgres
    ports: ["3000:3000"]
    networks: [supabase]

networks:
  supabase:
    name: supabase_network_caderninho
    external: true
```

- Scripts: `"app:up": "docker compose --profile dev up --build"`, `"app:up:prod": "docker compose --profile prod up --build"`, `"app:down": "docker compose --profile dev --profile prod down"`.
- `env_file: .env.local`: o mesmo arquivo do `npm run dev`; o compose só sobrescreve o `DATABASE_URL` (o do `.env.local` aponta para `127.0.0.1:54329`, que dentro do container é o próprio container). `BETTER_AUTH_URL`/`NEXT_PUBLIC_APP_URL` continuam `http://localhost:3000` (porta publicada 3000, igual às URLs de redirect do Google OAuth).
- No CI não existe `.env.local`: o job cria um a partir das mesmas variáveis do job `ci` (valores locais e não secretos) antes do `docker compose up`, ou usa `env_file` com `required: false`; escolher o mais simples e registrar.
- Hot reload: bind mount no Linux propaga eventos do inotify; se não refletir, testar `WATCHPACK_POLLING=true` e registrar (em Mac/Windows costuma ser necessário; documentar no README).
- O `DATABASE_URL` dentro da rede usa a porta 6543 e o host `supabase_pooler_caderninho`: o `checkTarget` do `db:migrate` (`scripts/lib/migrate-env.ts`) recusaria essa URL para `--env local` (só aceita loopback:54329). Isso é intencional: **migrations continuam rodando no host** (`npm run db:migrate`), não no container. Não afrouxar o `checkTarget`.

### Job app-container (AC 5)

Novo job no `.github/workflows/ci.yml`, em paralelo aos demais (PR e push em `staging`/`main`):

1. `actions/checkout@v4`; `actions/setup-node@v4` com `node-version-file: .nvmrc` e `cache: npm`; `npm ci` (para o `npx supabase` e o `migrate`).
2. Subir o Supabase como no job `migrations` (mesmo `-x …`).
3. `npx tsx scripts/migrate.ts --env local` com `DATABASE_URL=postgresql://postgres.pooler-dev:postgres@127.0.0.1:54329/postgres` (pelo host, como no job `migrations`).
4. Criar o `.env.local` do CI (valores do job `ci`: `BETTER_AUTH_SECRET` de teste etc.) e `docker compose --profile prod up -d --build --wait` (ou esperar com um laço de `curl` com tempo limite, ~90 s).
5. `curl` em `http://localhost:3000/login` → 200.
6. Requisição que toca o banco pelo pooler (Decisão 2): recomendado `POST /api/auth/sign-up/email` com usuário de teste (`{"email":"ci@example.com","password":"…","name":"CI"}`) → 200 e usuário criado; se o better-auth exigir `Origin`, enviar `-H "Origin: http://localhost:3000"`. Alternativa mais fraca: `GET /api/auth/get-session` (pode não consultar o banco sem cookie).
7. `if: failure()` → `docker compose --profile prod logs`; no fim, `docker compose --profile prod down`.

- A imagem `node:*` vem do Docker Hub e as do Supabase do `public.ecr.aws`: o job `migrations` já falhou por `Data limit exceeded` no registro de imagens. Falha de pull = infraestrutura; refazer o job (`gh run rerun --failed`) antes de investigar o código.
- O job **não** acessa staging/produção nem usa secrets do repositório.

### Arquitetura (AC 7, texto da proposta 4.5b/4.5c)

Linha Development da tabela "3 Ambientes Isolados":

```markdown
| **Development** | Desenvolvimento local + TDD | App Next em container (compose, modos dev/prod) + Supabase CLI no Docker | feature branches |
```

Subseção nova "Paridade por containers" (depois da tabela de conexões): versão única do Node (`.nvmrc` + `engines.node`) para container, CI e Vercel; modo `prod` = `next build` + `next start`, a mesma sequência do deploy; o app conecta pelo pooler em modo transação na porta 6543 dentro da rede Docker, igual a staging/produção; **limite:** a Vercel roda o app em Functions (serverless, Fluid Compute), não em container — o container não reproduz cold start, limites de função nem o roteamento da Vercel.

Linha nova na tabela de jobs:

```markdown
| `app-container` | PR e push | Constrói a imagem, sobe o app em modo prod contra o Supabase do CI e confere que responde (Story 1.16) |
```

A linha `reset-database` e a nota de "Cópia de Base de Produção" são da Story 3.5: **não** entram aqui.

### Arquitetura e padrões a seguir

- **TDD obrigatório** (project-context, Testing Rules): teste antes, vermelho no Debug Log. Os testes desta story são de configuração (`scripts/container-parity.test.ts`, conferência de arquivos); o comportamento do container é provado pelo job `app-container` e pelo teste real (Task 5.2).
- Testes não dependem de Docker nem de rede (rodam no job `ci`, que não tem Docker configurado para isso).
- Sem dependência nova (nada de `js-yaml`/`yaml` direto, nem `dockerode`). Se parecer necessária, HALT e perguntar ao PO.
- **Bancos remotos** (`CLAUDE.md`): nada desta story toca staging/produção; o container só fala com o Supabase local. Não ler `.env.local` em voz alta no log, nem copiar valores dele para o Debug Log.
- **Git** (`CLAUDE.md`): branch `feat/1-16-app-em-container-igual-a-staging-e-producao` a partir da `staging` atualizada, na pasta principal (`git switch -c`), nunca `git worktree`. PR para `staging`.
- Mensagens e documentação em português.
- Não mudam: `src/` (nenhum código do app), `next.config.ts`, `drizzle.config.ts`, `scripts/lib/migrate-env.ts`, `playwright.config.ts`, `vercel.json`, `supabase/config.toml`, os jobs `migrations`/`deploy-migrations` (só o `setup-node` deles).

### File structure

- Novos: `.nvmrc`, `Dockerfile`, `.dockerignore`, `compose.yaml`, `scripts/container-parity.test.ts`.
- Alterados: `package.json` (`engines`, scripts `app:*`, `@types/node`), `package-lock.json`, `.github/workflows/ci.yml`, `README.md`, `_bmad-output/planning-artifacts/architecture.md`, `_bmad-output/project-context.md`, `docs/deploy-producao.md`.

### Aprendizados das Stories 1.13–1.15

- A 1.13 virou 7 rodadas de review por acrescentar um caminho que o PO não pediu (migration remota local). Aqui: **só o que os ACs pedem**; nada de "ambiente staging em container" ou URLs remotas.
- A 1.15 mostrou que regras sobre texto (listas de bloqueio) não convergem: os testes de configuração desta story conferem **presença** do que é exigido, não tentam proibir toda forma possível.
- Commitar e conferir o CI depois de cada leva; o job `migrations` já falhou por infraestrutura (`Data limit exceeded`): refazer antes de investigar.
- Commit com `git commit -F <arquivo>` e PR com `--body-file`, sem `Co-Authored-By` e sem "Generated with Claude Code" (preferência do PO).
- Rodar o `check-story-process` local antes do `review` (a 1.14 achou um falso positivo assim).
- Testes reais na sessão só com comandos locais e inofensivos.

### Git intelligence (2026-12-01)

- `staging` em `1dcb73f` (Story 1.15, #54); antes `2152903` (1.13, #51), `4d347f2` (1.14, #53). Nenhuma PR aberta.
- Padrão: commits em português com prefixo convencional (`feat:`, `fix:`, `docs:`, `ci:`); squash na PR para `staging`.

### Project Structure Notes

- `Dockerfile`, `compose.yaml`, `.dockerignore` e `.nvmrc` na raiz (convenção do Docker, do Compose e do nvm); o teste em `scripts/` ao lado dos demais testes de infraestrutura (`scripts/bmad/guard-hooks.test.ts`, `scripts/lib/next-env-files.test.ts`), coberto pelo `vitest.config.ts` atual e pelo ESLint.
- Sem conflito com a estrutura de `src/` (nenhum arquivo do app muda).

### References

- [Source: _bmad-output/planning-artifacts/sprint-change-proposal-2026-12-01.md#1, #4.3, #4.5b, #4.5c, #4.8 (P3)]
- [Source: _bmad-output/planning-artifacts/epics.md#Story-1.16] e #Story-1.13 (correção)
- [Source: _bmad-output/planning-artifacts/architecture.md#Infrastructure--Deployment] ("3 Ambientes Isolados", tabela de conexões, jobs do `ci.yml`)
- [Source: .github/workflows/ci.yml] (jobs `ci`, `migrations`, `deploy-migrations`; env do job `ci`)
- [Source: supabase/config.toml#db.pooler] (porta 54329 no host; 6543 no container `supabase_pooler_caderninho`, conferido com `docker ps`)
- [Source: src/server/infrastructure/database/client.ts], [Source: src/server/infrastructure/auth/config.ts], [Source: next.config.ts], [Source: scripts/lib/migrate-env.ts] (`checkTarget`, `LEGACY_ENV_FILES`)
- [Source: _bmad-output/implementation-artifacts/1-15-pedir-permissao-e-proteger-bancos-remotos.md] (aprendizados, padrão de commit/CI)
- Versões do Node na Vercel (26.x padrão, 24.x, 22.x; 20 descontinuado em 2026-10-01): atualização de conhecimento da Vercel de 2026-10-29, carregada nesta sessão. A documentação do Next 16.1.6 não vem no pacote (só a partir da 16.2).

## Decisões do PO na criação (a confirmar)

1. **Versão do Node (AC 1).** **Recomendação: 24 (LTS, suporte até abril de 2028).** O 22 é o atual (zero mudança, mas termina em abril de 2027, perto do lançamento); o 26 é o LTS mais novo e o padrão da Vercel para projetos novos, com menos tempo de uso pelo ecossistema. Com o 24, o PO instala o Node 24 na máquina (`nvm install 24`).
2. **Requisição que toca o banco no CI (AC 5b).** **Recomendação: `POST /api/auth/sign-up/email`** com usuário de teste (prova escrita pelo pooler, pelo better-auth). Alternativa: só `/login` 200, como o exemplo do épico (não prova a conexão).
3. **Imagem `prod` com devDependencies.** **Recomendação: sim** (o `next.config.ts` importa `scripts/lib/migrate-env`, que usa o `dotenv`, devDependency; podar exigiria mudar o `next.config.ts` ou mover o `dotenv`, fora do escopo). Imagem maior, só local/CI.
4. **Profiles e scripts (AC 2, 3).** **Recomendação:** um `compose.yaml` com os serviços `app-dev`/`app-prod` nos profiles `dev`/`prod` e os scripts `app:up`, `app:up:prod`, `app:down`. Porta 3000 nos dois (as URLs do better-auth e do Google OAuth usam `localhost:3000`): `npm run dev` e o container não rodam juntos.

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5), workflow `dev-story` (comando `/bmad-bmm-dev-story 1-16` digitado pelo PO).

### Debug Log References

- Decisões do PO no início do dev-story (2026-12-01): Node **26** (não o 24 recomendado); prova de banco pelo `POST /api/auth/sign-up/email`; Decisões 3 e 4 confirmadas; story e sprint-status levados para a branch `feat/1-16-app-em-container-igual-a-staging-e-producao`.
- Task 1.1 (RED): `npx vitest run scripts/container-parity.test.ts` → `Tests 5 failed (5)`: `.nvmrc` ausente (`expected '' not to be ''`), `engines.node` `undefined`, `@types/node` `'^20'`, `Dockerfile` ausente, `setup-node` sem `node-version-file: .nvmrc`.
- Task 1.2/1.3: `.nvmrc` = `26`; `engines.node` = `26.x`; os 4 `setup-node` com `node-version-file: .nvmrc`; `@types/node` `^26` (lock: `@types/node` 20.19.37 → 26.6.11, `undici-types` 6.21.0 → 8.9.0). `npm install` avisa `EBADENGINE` (máquina em 22.16.0), esperado. `tsc` verde. `docker manifest inspect node:26-bookworm-slim` ok.
- Task 2.1 (RED): `Tests 13 failed | 7 passed (20)` (Dockerfile, `.dockerignore`, `compose.yaml` e scripts `app:*` ausentes).
- Task 2.2, variáveis de build: build do alvo `prod` **sem** variáveis → `Error: DATABASE_URL environment variable is not set` / `Failed to collect page data for /api/auth/[...all]`. Com **só** `DATABASE_URL` (como `ARG`, não vai para o runtime) → build ok; o better-auth loga `default secret` e `Base URL could not be determined` ao coletar dados, sem falhar. Mantido só o `DATABASE_URL` (o secret de runtime vem do `.env.local`).
- Task 2.2: o `npm ci` (com o `postinstall` do `supabase`) funcionou na imagem, sem `--ignore-scripts`. Usuário `node` desde o estágio `base` (`chown /app`, `COPY --chown`), `.next` criado no estágio `dev` para o volume anônimo nascer gravável. A asserção do `COPY` passou a aceitar `--chown=node:node`.
- Task 2 (GREEN): `Tests 20 passed (20)`; `docker compose --profile dev --profile prod config --quiet` ok.
- PO pediu menos comentários no código (clean code): só os que informam restrição não óbvia; nada de citar story/processo.
- Task 2/3, `NODE_ENV`: o `.env.example` (e um `.env.local` copiado dele) tem `NODE_ENV=development`, e o `env_file` sobrescreveria o `NODE_ENV=production` da imagem; o `app-prod` fixa `NODE_ENV: production` no `environment` do compose (prioridade sobre o `env_file`).
- Task 3.1 (RED): `Tests 5 failed | 20 passed (25)` (job `app-container` ausente). Task 3.2 (GREEN): `Tests 25 passed (25)`; `ci.yml` validado com o `yaml` do Python do sistema (jobs `ci`, `bmad-process`, `migrations`, `app-container`, `deploy-migrations`; o heredoc do `.env.local` do CI sai sem indentação). O CI cria o `.env.local` com os valores locais não secretos do job `ci` (mais simples que `env_file` com `required: false`).
- Task 5.1: `npx tsc --noEmit` 0 erros; `npm run lint` 0 avisos; `npx vitest run` → `Test Files 152 passed (152)`, `Tests 1439 passed (1439)`; `npx next build` ok; `check-story-process` local → `Processo BMAD ok.`
- Task 5.2 (teste real, só local; Supabase local no ar, porta 3000 livre): `npm run app:up` → `/login` 200 (~130 s, quase tudo no build da imagem; `Ready in 1533ms`); hot reload: placeholder do `LoginForm.tsx` alterado → refletido em ~1 s, sem reinício (`RestartCount=0`), arquivo restaurado (`git diff` vazio); nenhum arquivo de root criado no projeto; `npm run app:down` ok. `npm run app:up:prod` → `/login` 200 (~24 s, `next start` `Ready in 331ms`); no container: Node `v26.14.0`, `NODE_ENV=production`, só `.env.example` em `/app`; `POST /api/auth/sign-up/email` (com `Origin`) → 200 e `select count(*) from users where email = …` = 1; `DATABASE_URL` no container → `supabase_pooler_caderninho:6543/postgres`; `npm run app:down` ok. `npx next dev` no host → `/login` 200 (AC 6). Hot reload sem `WATCHPACK_POLLING` no Linux.
- O teste deixou um usuário `container-test-1796168721@example.com` no banco local (some com `npm run db:reset:local`).
- Task 5.3: commit `b9ecb02`, PR #55 para `staging`. CI da PR verde: `ci` (2m22s), `bmad-process` (58s), `migrations` (2m25s), `app-container` (5m21s); `deploy-migrations` pulado (só push).
- Task 5.4: PO lembrado das duas ações; confirmou (2026-12-01) o Node 26 instalado na máquina e a **Node.js Version** da Vercel já em 26.x (ação P3).
- Review follow-ups (dev-story, comando `/bmad-bmm-dev-story 1-16` digitado pelo PO, 2026-12-01):
  - Item 1 (RED): teste `app:up … -V` / `app:down … --volumes` → `Tests 1 failed | 25 passed (26)`; GREEN com `--renew-anon-volumes`. Teste real: o `-V` troca os volumes, mas deixa os anteriores órfãos a cada `app:up`, e o `app:down --volumes` só remove os do container atual. Trocado por `app:up` = `docker compose --profile dev down --volumes && docker compose --profile dev up --build` (RED: `Tests 2 failed | 26 passed (28)`; GREEN: `28 passed`). Teste real: dois `app:up` seguidos → os volumes do 1º removidos, `/login` 200; `app:down` → nenhum volume órfão novo (comparado com a lista de volumes soltos antes). Os 2 órfãos criados no teste do `-V` foram removidos; os 2 de 2026-12-01 20:43:57 (do teste do dev-story anterior) continuam na máquina (`docker volume prune` limpa, a critério do PO).
  - Item 2 (RED): asserção `ports: ["127.0.0.1:3000:3000"]` → `Tests 2 failed | 24 passed (26)`; GREEN. Teste real: `docker port` → `127.0.0.1:3000`; `/login` pelo IP da LAN → sem resposta (`000`), pelo `localhost` → 200, nos dois modos.
  - Item 3: os testes novos passaram de primeira (o job já estava certo); prova de que pegam regressão: sem o `test … = 200` do `/login`, sem `test "$status" = 200`/`test "$users" = 1` e sem o `if: always()` do `down` → `Tests 3 failed | 24 passed (27)`; `ci.yml` restaurado (`git diff` vazio) → `27 passed`.
  - Itens 4–6: documentação (README e arquitetura: `.env*` visíveis no modo `dev` pelo volume; `NEXT_PUBLIC_*` fixas no `next build` da imagem) e comentário no `Dockerfile` sobre o `ARG DATABASE_URL` no histórico da imagem.
  - Item 7: o PO escolheu registrar sem mudar o código (2026-12-01). Motivo: a Vercel publica o código no push (`vercel.json`), sem esperar o CI; pôr o `app-container` no `needs` do `deploy-migrations` não impede o deploy de um app quebrado e, se o `app-container` falhar (inclusive por infraestrutura), deixa o código novo no ar sem as migrations, além de alongar de ~2,5 para ~5,5 min a janela com código novo e schema velho. Um portão real exige o deploy da Vercel esperar o CI: story ou correct course futuro.
  - Validação: `npx tsc --noEmit` 0 erros; `npm run lint` 0 avisos; `npx vitest run` → `Test Files 152 passed (152)`, `Tests 1441 passed (1441)` (antes da troca do item 1; `container-parity` depois com 28); `npx next build` ok. Teste real: `app:up:prod` → `/login` 200, `POST /api/auth/sign-up/email` 200 e usuário no banco (= 1); `app:down` ok; `npx next dev` no host → `/login` 200 (AC 6). O teste deixou o usuário `container-review-…@example.com` no banco local. O shell desta sessão estava em Node v22.16.0 (o `nvm use` não persiste entre comandos); a imagem roda o 26.

- Code review, 2ª rodada (`/bmad-bmm-code-review 1-16` digitado pelo PO, 2026-12-01), opção 1 (corrigir): follow-ups commitados e enviados (`91b0034`); assertiva redundante do `app:up` removida do teste; README com o `.next` recriado a cada `app:up` e o Troubleshooting de `EACCES` (UID 1000). `npx tsc --noEmit` 0 erros; `npm run lint` 0 avisos; `npx vitest run` → `Test Files 152 passed (152)`, `Tests 1442 passed (1442)`. CI da PR #55 no `91b0034` verde: `ci` (2m20s), `bmad-process` (36s), `migrations` (1m56s), `app-container` (4m16s); `deploy-migrations` pulado.

### Completion Notes List

- 2026-12-01 (create-story): Ultimate context engine analysis completed - comprehensive developer guide created. Criada pelo workflow `create-story` (comando `/bmad-bmm-create-story 1-16` digitado pelo PO), a partir da 4.3/4.5b/4.5c do correct course de 2026-12-01; decisões de criação listadas para o PO confirmar antes do `dev-story`.

- 2026-12-01 (dev-story): implementada com TDD. Node 26 fixado em `.nvmrc`/`engines.node`/`Dockerfile`/CI (Decisão 1 do PO: 26, não o 24 recomendado); `Dockerfile` multi-stage (`dev`: `next dev`; `prod`: `next build` + `next start`), usuário `node`, Debian slim, só `DATABASE_URL` como `ARG` de build (o único necessário, conferido); `compose.yaml` com `app-dev`/`app-prod` na rede `supabase_network_caderninho`, pelo pooler `supabase_pooler_caderninho:6543`, `NODE_ENV: production` fixo no `app-prod`; scripts `app:up`, `app:up:prod`, `app:down`; job `app-container` com `GET /login` e `POST /api/auth/sign-up/email` + contagem no banco (Decisão 2). 25 testes de configuração em `scripts/container-parity.test.ts`. Teste real ok nos dois modos e `npm run dev` no host; CI da PR #55 verde. Docs: README, arquitetura (4.5b e linha `app-container`), `project-context.md`, `docs/deploy-producao.md`.
- 2026-12-01 (dev-story, follow-ups do review):
  - ✅ Resolved review finding [Medium]: volumes anônimos — `app:up` derruba o container anterior com os volumes antes de subir (`node_modules` sempre o da imagem nova, sem órfãos); `app:down --volumes`. O `-V` sugerido no review foi descartado no teste real (deixava órfãos).
  - ✅ Resolved review finding [Medium]: porta publicada só em `127.0.0.1:3000` nos dois serviços.
  - ✅ Resolved review finding [Medium]: teste do job `app-container` confere o `= 200` do `/login`, o status do sign-up, a contagem no banco e o `down` com `if: always()`.
  - ✅ Resolved review finding [Low]: README e arquitetura explicam que o container de dev lê os `.env*` montados.
  - ✅ Resolved review finding [Low]: README e arquitetura explicam que as `NEXT_PUBLIC_*` ficam fixas no `next build` da imagem `prod`.
  - ✅ Resolved review finding [Low]: comentário no `Dockerfile`: o `ARG DATABASE_URL` fica no histórico da imagem; nunca URL real.
  - ✅ Resolved review finding [Low]: `deploy-migrations` sem o `app-container` no `needs` — registrado sem mudança, por decisão do PO (motivo no Debug Log).
- Fora do escopo, só registrado: o `npm run db:start` local sobe a pilha completa do Supabase (11 containers), mas o app usa só `db` + `pooler` (o CI já sobe só esses dois). O PO perguntou por que há tantos containers; enxugar seria uma story ou correct course futuro, se o PO quiser.

### File List

- `.nvmrc` (novo)
- `Dockerfile` (novo)
- `.dockerignore` (novo)
- `compose.yaml` (novo)
- `scripts/container-parity.test.ts` (novo)
- `package.json`
- `package-lock.json`
- `.github/workflows/ci.yml`
- `README.md`
- `docs/deploy-producao.md`
- `_bmad-output/planning-artifacts/architecture.md`
- `_bmad-output/project-context.md`
- `_bmad-output/implementation-artifacts/1-16-app-em-container-igual-a-staging-e-producao.md`
- `_bmad-output/implementation-artifacts/sprint-status.yaml`

## Senior Developer Review (AI)

- **Revisor:** Vitorcastilho (workflow `code-review`, comando `/bmad-bmm-code-review 1-16` digitado pelo PO), 2026-12-01.
- **Resultado:** Changes Requested. 0 High, 3 Medium, 4 Low; PO escolheu criar action items (opção 2), em "Review Follow-ups (AI)".
- Git vs File List: sem divergência (14 arquivos em `origin/staging...HEAD`, working tree limpo).
- ACs 1–8 implementados; tasks [x] conferidas no código, nenhuma falsa.
- Conferido e descartado: `npx` como PID 1 não atrasa o `docker stop` (0,7 s medido na imagem `prod`).

### 2ª rodada (2026-12-01)

- **Revisor:** Vitorcastilho (workflow `code-review`, comando `/bmad-bmm-code-review 1-16` digitado pelo PO).
- **Resultado:** Approve depois das correções. 0 High, 1 Medium, 3 Low; o PO escolheu corrigir (opção 1).
- [Medium] Follow-ups sem commit, e o CI verde era do `666b2ea` → commit `91b0034`, CI da PR #55 verde.
- [Low] Assertiva redundante do `app:up` no `scripts/container-parity.test.ts` → removida (fica o `toBe` exato).
- [Low] O `app:up` recria o volume do `.next` (primeira página compila do zero) → documentado na tabela de scripts do README.
- [Low] O usuário `node` (UID 1000) grava na pasta montada no modo dev → Troubleshooting `EACCES` no README.
- Conferido e descartado: o `down --volumes` não remove a rede externa; o `app-prod` não tem volumes.

## Change Log

- 2026-12-01: Story 1.16 implementada (dev-story): Node 26 fixado, app Next em container (modos dev e prod), job de CI `app-container`, documentação. Status → `review`.
- 2026-12-01: Code review (AI): 3 Medium e 4 Low registrados como action items em "Review Follow-ups (AI)". Status → `in-progress`.
- 2026-12-01: Addressed code review findings - 7 items resolved (Date: 2026-12-01). Status → `review`.
- 2026-12-01: Code review (AI), 2ª rodada: 1 Medium e 3 Low corrigidos; CI da PR #55 verde. Status → `done`.
