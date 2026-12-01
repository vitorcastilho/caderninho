# Sprint Change Proposal — Paridade por containers e operação remota só pelo CI

**Data:** 2026-12-01
**Workflow:** `/bmad-bmm-correct-course` (comando digitado pelo PO), modo incremental
**Gatilho:** Story 1.15, code review (AI) 5ª rodada, item [Medium] "Abordagem no limite" (HALT do `dev-story` em 2026-11-17); causa raiz na Story 1.13, AC 2
**Escopo:** Moderate — reorganização do backlog do Epic 1 (story ajustada + story nova) e AC novo na Story 3.5
**Status:** Aprovada pelo PO em 2026-12-01

---

## 1. Resumo do problema

**Tipo:** requisito original mal entendido.

Em 2026-11-15 o PO pediu "um ambiente local igual ao ambiente de prod e staging". A intenção era **paridade por containers**: app e serviços rodando localmente como no deploy (a arquitetura de março já registrava "mais familiaridade com Docker que serverless" e "Docker local + staging + produção").

A Story 1.13 entregou a paridade de conexão (Supabase local com pooler em modo transação, job `migrations` do zero, job `deploy-migrations` com secrets do repositório), mas acrescentou um caminho que o PO não pediu: `db:migrate --env staging|production` lendo `.env.migrate.staging`/`.env.migrate.production`, ou seja, a senha dos bancos remotos na pasta do repositório. O app em container ficou de fora.

Esse caminho gerou um risco (Claude ou build local alcançando produção) e, para contê-lo, um correct course (2026-11-17, troca de nomes) e uma story inteira de proteção (1.15), cujo guard virou um analisador de shell feito à mão que, depois de 5 rodadas de review, ainda deixa passar formas novas.

**Como foi descoberto:** a 5ª rodada do code review da 1.15 propôs avaliar um controle no nível do sistema. No correct course, o PO esclareceu: "quando relatei que queria o ambiente local, staging e produção era pensando em containers que tornassem os ambientes idênticos. E não sobre subir produção no ambiente local... talvez essas decisões estejam criando mais confusão do que solução".

**Evidências:**

| Evidência | Valor |
|---|---|
| Código que só existe pelas credenciais locais | `scripts/bmad/remote-db-guard.mjs` (589 linhas) + teste (447); parte de `scripts/lib/migrate-env.ts` (346) + teste (515) |
| Rodadas de review | 1.13: 7 rodadas; 1.15: 5 rodadas, 6 follow-ups abertos |
| Documentação | Bullet "Bancos remotos" de ~30 linhas em "Limites das proteções" do `CLAUDE.md`, carregado em toda sessão |
| Caminho remoto que já funciona | Job `deploy-migrations` com `STAGING_DATABASE_URL`/`PRODUCTION_DATABASE_URL` configurados; último push em `staging` (2026-11-18, run 44205565991) aplicou em `staging → pooler :6543` com sucesso |
| Paridade que falta | App (Next) roda fora de container; versão do Node não fixada (CI no 22, sem `.nvmrc` nem `engines`, Vercel com a versão do projeto) |

## 2. Análise de impacto

### Épicos

- **Epic 1** (in-progress): continua viável. Story 1.15 reduzida (absorve a remoção do caminho local de migration remota), Story 1.16 nova (app em container). A 1.13 continua `done`, com nota de correção no `epics.md`.
- **Epic 3**: Story 3.5 ganha AC do workflow manual `reset-database` (o reset de staging/produção previsto nela deixa de depender de credencial local).
- **Epic 9**: Story 9.3 (cópia prod → staging) já previa `workflow_dispatch`; fica coerente com a regra "operação remota só pelo CI" e pode reaproveitar o workflow da 3.5.
- Nenhum épico novo, removido ou resequenciado.

### Stories

| Story | Impacto |
|---|---|
| 1.13 (`done`) | Nota de correção no `epics.md`; arquivo da story sem mudança |
| 1.15 (`in-progress`, PR #54) | Parte "Bancos remotos" substituída: migrate só no CI, `permissions.deny`, remoção do guard; "Quem conduz" e skill-guard ficam; follow-ups da 5ª rodada fechados como obsoletos |
| 1.16 (nova, `backlog`) | App em container, Node fixado, job de CI |
| 3.5 (`backlog`) | AC do workflow `reset-database` |

### Artefatos

| Artefato | Impacto |
|---|---|
| PRD | Nenhum. A mudança aproxima a entrega da intenção ("três ambientes, dados isolados, deploy controlado"); MVP inalterado |
| Arquitetura | Tabela e bullets de "3 Ambientes Isolados"; Development com app em container; subseção "Paridade por containers"; jobs `app-container` e `reset-database` |
| UX | Nenhum |
| `CLAUDE.md` | "Bancos remotos" curta; bullet de limites substituído |
| README, `docs/deploy-producao.md`, `project-context.md`, `.gitignore`, `scripts/migrate.ts` | Sem caminho manual de migration remota; emergência = "Re-run" do job |
| `.claude/settings.json` | `permissions.deny`; sai o registro do `remote-db-guard` |
| `.github/workflows/` | `deploy-migrations` inalterado; jobs novos `app-container` (1.16) e `reset-database` (3.5) |

### Impacto técnico

- Remoção de código (guard e parte do `migrate-env`), não reescrita.
- `next.config.ts` mantém a recusa de `.env.production.local` (defesa barata para o build local).
- Ressalva da 1.16: o container garante versão do Node, build (`next build` + `next start`) e serviços; o runtime da Vercel é serverless (Functions), não container.

## 3. Abordagem recomendada

**Híbrido: ajuste direto + reversão cirúrgica.**

| Opção | Avaliação |
|---|---|
| 1. Ajuste direto | Viável. Esforço médio (maior parte é remoção; a 1.16 é trabalho novo), risco baixo |
| 2. Reversão | Viável só em parte: reverter a 1.13 ou a 1.15 inteiras perderia paridade real e o "Quem conduz"; reverte-se só o caminho local de migration remota e o guard que existe por ele |
| 3. Revisão do MVP | Desnecessária |

**Por quê:** remove a causa (credencial local) em vez de tratar sintomas no guard; encerra o ciclo de rodadas da 1.15; reduz o `CLAUDE.md`; entrega o que o PO pediu (containers).

**Decisões do PO neste correct course:**

1. App também em container (não só o banco).
2. Migration de staging/produção só pelo CI; emergência = "Re-run" do job.
3. Ajuste do migrate dentro da 1.15 reduzida, na mesma PR (#54): credencial local e guard saem juntos, sem janela de proteção parcial.
4. Fila: 1.15 reduzida → 1.16 → 3.5.
5. Reset de staging/produção por workflow manual no GitHub (task da 3.5).
6. `remote-db-guard` removido e substituído por `permissions.deny` (opção a).

**Esforço:** 1.15 reduzida — baixo/médio; 1.16 — médio; AC da 3.5 — baixo.
**Risco:** baixo. O caminho do CI já está provado em staging. Risco residual: formas indiretas não cobertas pelo `deny` (`npx supabase@x`, prefixos), mitigado por não haver credencial local.
**Prazo:** a 3.5 espera a 1.16 (antes esperava só a 1.15).

## 4. Propostas de mudança detalhadas

### 4.1 `epics.md` — Story 1.13 (AC) — aplicada por este correct course

ANTES:
```
**And** `db:migrate --env <local|staging|production>` le o arquivo do ambiente, recusa staging/producao fora da 6543 e producao sem `--confirm-production`
**And** o CI aplica todas as migrations do zero pelo pooler e, apos merge em staging/main, aplica no banco do ambiente via secret do repositorio
```

DEPOIS:
```
**And** o CI aplica todas as migrations do zero pelo pooler e, apos merge em staging/main, aplica no banco do ambiente via secret do repositorio — o unico caminho para staging/producao

**⚠️ Correção (correct-course 2026-12-01, `sprint-change-proposal-2026-12-01.md`):** o pedido original era paridade por containers, nao acesso local aos bancos remotos. O `db:migrate` local aceita so `--env local`; staging/producao so no CI (`GITHUB_ACTIONS=true`). Os arquivos `.env.migrate.*` deixam de existir (Story 1.15). App em container: Story 1.16.
```

Justificativa: correção registrada no lugar, no formato das correções de 2026-11-15 (Stories 2.4–2.6). A 1.13 continua `done`.

### 4.2 Story 1.15 — `epics.md` (aplicada por este correct course) e arquivo da story (aplicado pelo `create-story`)

**`epics.md`**, ANTES:
```
**Given** o hook `PreToolUse`
**When** o `Bash` tenta rodar o `migrate`/`db:migrate` com `--env staging|production` ou ler `.env.migrate.staging`/`.env.migrate.production` (ou os nomes antigos `.env.staging.local`/`.env.production.local`, caso ainda existam em alguma maquina)
**Then** a acao e bloqueada com "Comandos em bancos remotos sao do PO"
**And** testes cobrem o caso real de 2026-11-16 (`CI=true DATABASE_URL=... npx tsx scripts/migrate.ts --env staging`)
```

DEPOIS:
```
**Given** a maquina local
**When** alguem roda `db:migrate --env staging|production` fora do GitHub Actions
**Then** o script recusa e explica que staging/producao so recebem migration pelo job `deploy-migrations`
**And** nao existe arquivo local com credencial de banco remoto (`.env.migrate.*` removidos do codigo, da documentacao e da maquina do PO)

**Given** o `.claude/settings.json`
**When** o Claude tenta usar caminhos que levam a credencial remota (`supabase link`, `supabase db push|pull|dump`, `vercel env pull`, ferramentas do MCP da Vercel que leem variaveis de ambiente)
**Then** a acao e negada por `permissions.deny`
**And** o `remote-db-guard` e removido (hook, logica, testes e registro)

**⚠️ Correção (correct-course 2026-12-01):** a protecao passa a ser na origem (sem credencial local), nao por lista de bloqueio sobre o shell.
```

Os ACs do `CLAUDE.md` ("Quem conduz") e do skill-guard não mudam.

**Arquivo da story** (instruções para o `create-story`):

| Parte | Mudança |
|---|---|
| AC 1 | "Bancos remotos" do `CLAUDE.md` com o texto da 4.6 |
| AC 2, 3, 5 (guard) | Substituídos por: (A) `db:migrate` recusa staging/produção fora do GitHub Actions, com TDD em `scripts/lib/migrate-env.test.ts`; (B) `permissions.deny` com a lista exata (a definir no `create-story`, conferindo a sintaxe do Claude Code e os nomes das ferramentas do MCP da Vercel); (C) remoção do `remote-db-guard` (`.claude/hooks/remote-db-guard.mjs`, `scripts/bmad/remote-db-guard.mjs`, teste e registro no `settings.json`; casos do guard no `guard-hooks.test.ts`) |
| AC 6 | Só o skill-guard |
| AC 7 | "Limites das proteções" com o texto da 4.6 |
| AC novo (docs) | README, `docs/deploy-producao.md`, `_bmad-output/project-context.md`, comentário do `.gitignore` e `scripts/migrate.ts` sem o caminho manual; emergência = "Re-run" do job |
| Tasks | Código do guard fica no histórico do git. Novas tasks: remover o guard; TDD do migrate só no CI; `permissions.deny`; docs; arquitetura (4.5a); validação real na sessão (o `deny` bloqueia, ex.: `supabase link --help`) |
| Follow-ups da 5ª rodada | Os 6 abertos fechados como "[Obsoleto] resolvido pelo correct course 2026-12-01: sem credencial local", uma linha cada |
| `next.config.ts` | Recusa de `.env.production.local` fica |
| Ações do PO | P1 e P2 da 4.8 |
| Status | Continua `in-progress`; `dev-story` implementa, depois `code-review` |

### 4.3 `epics.md` — nova Story 1.16 — aplicada por este correct course

Inserida depois da Story 1.15:

```
### Story 1.16: App em Container Igual a Staging e Producao

_(Criada pelo correct course de 2026-12-01, `sprint-change-proposal-2026-12-01.md`. Intencao original do pedido da Story 1.13: ambientes identicos por containers. Antes da Story 3.5.)_

As a developer,
I want the app to run locally in a container built the same way as the deploy,
So that runtime and build differences show up on my machine or in CI, not after deploy.

**Acceptance Criteria:**

**Given** o repositorio
**When** a versao do Node e consultada
**Then** uma unica versao LTS esta fixada em `.nvmrc` e `engines.node` do `package.json`, usada pelo container, pelo CI e pela Vercel (a Vercel le o `engines.node`)

**Given** o Supabase local no ar (`npm run db:start`)
**When** o desenvolvedor roda o comando do app em container (ex.: `npm run app:up`)
**Then** o compose sobe o Next em container na mesma rede do Supabase local, conectando pelo pooler em modo transacao
**And** ha dois modos: `dev` (hot reload, codigo montado como volume) e `prod` (`next build` + `next start`, a mesma sequencia do deploy)

**Given** uma PR
**When** o CI roda
**Then** um job constroi a imagem, sobe o app em modo `prod` contra o Supabase do CI e confere que responde (ex.: `/login` com 200)

**And** o README descreve o setup com container como caminho principal (`npm run dev` fora do container continua possivel)
**And** a arquitetura registra o que o container garante (versao do Node, build, servicos) e o que nao garante (o runtime da Vercel e serverless, nao container)
**And** `tsc`, `eslint`, `vitest`, `next build` e o job novo do CI verdes
```

Justificativa: entrega a parte da intenção original que ficou de fora; fixar o Node resolve uma diferença real (CI 22, Vercel não fixada). Detalhes (qual LTS, nomes dos comandos, rede do Supabase) ficam com o `create-story`.

### 4.4 `epics.md` — Story 3.5 (reset dos bancos remotos) — aplicada por este correct course

ANTES:
```
**Given** o sistema ainda nao foi lancado
**When** a migration e aplicada
**Then** o banco de staging e zerado (sem migracao de dados); o de producao e zerado na release do Epic 3
```

DEPOIS:
```
**Given** o sistema ainda nao foi lancado
**When** a migration e aplicada
**Then** o banco de staging e zerado (sem migracao de dados); o de producao e zerado na release do Epic 3

**Given** o reset de um banco remoto
**When** o PO dispara o workflow manual `reset-database` no GitHub Actions (`workflow_dispatch`, entrada `ambiente` = staging|production)
**Then** o job zera o schema do app e aplica todas as migrations do zero pelo pooler, com a URL do secret do repositorio (o mesmo de `deploy-migrations`)
**And** em producao o job so roda com a confirmacao digitada `production` e recusa depois do lancamento (variavel do repositorio que marca o lancamento)
**And** nenhum reset de banco remoto e feito pela maquina local (correct-course 2026-12-01)
```

Justificativa: reset remoto segue a regra das migrations (só CI, com histórico e trava); a trava pós-lançamento transforma a regra do PO em código; reaproveitável na 9.3. "Zera o schema do app" preserva `auth`/`storage`; detalhes no `create-story`.

### 4.5 `architecture.md` — aplicada por cada story ao entregar sua parte

**4.5a (Story 1.15)** — tabela de "3 Ambientes Isolados":

ANTES:
```
| Ambiente | Conexão (`DATABASE_URL`) | Arquivo local das migrations |
| **Development** | Pooler local, porta **54329** (...) | `.env.local` |
| **Staging** | Pooler do projeto Supabase de staging, porta **6543** | `.env.migrate.staging` |
| **Production** | Pooler do projeto Supabase de produção, porta **6543** | `.env.migrate.production` |
```

DEPOIS:
```
| Ambiente | Conexão (`DATABASE_URL`) | Onde rodam as migrations |
| **Development** | Pooler local, porta **54329** (...) | `npm run db:migrate` (lê `.env.local`) |
| **Staging** | Pooler do projeto Supabase de staging, porta **6543** | Só no CI: job `deploy-migrations` (secret `STAGING_DATABASE_URL`) |
| **Production** | Pooler do projeto Supabase de produção, porta **6543** | Só no CI: job `deploy-migrations` (secret `PRODUCTION_DATABASE_URL`) |
```

O parágrafo sobre `.env.migrate.*` e o bullet "Migrations: `npm run db:migrate -- --env <local|staging|production>`…" são substituídos por:

```
- **Operação em banco remoto só pelo CI** (correct course 2026-12-01): migration, reset e cópia de base em
  staging/produção rodam só no GitHub Actions, com a URL nos secrets do repositório. Nenhuma credencial de
  banco remoto fica na máquina local; o `db:migrate` recusa `--env staging|production` fora do GitHub Actions.
  Emergência: "Re-run" do job no GitHub.
- `next.config.ts` e `db:migrate` recusam rodar com `.env.production.local`/`.env.staging.local` na raiz
  (o Next carregaria esses arquivos no build local).
- Migrations locais: `npm run db:migrate` (pooler local 54329; recusa 54322 e argumentos desconhecidos).
```

Os bullets "Nunca a conexão direta" e "Testar migrations do zero" ficam.

**4.5b (Story 1.16)** — linha Development:

ANTES: `| **Development** | Desenvolvimento local + TDD | Supabase CLI + Docker (PostgreSQL, Realtime, Auth locais) | feature branches |`

DEPOIS: `| **Development** | Desenvolvimento local + TDD | App Next em container (compose, modos dev/prod) + Supabase CLI no Docker | feature branches |`

Subseção nova "Paridade por containers": versão única do Node (`.nvmrc` + `engines.node`) para container, CI e Vercel; modo `prod` = `next build` + `next start`; limite: a Vercel roda o app em Functions, não em container.

**4.5c (Stories 1.16 e 3.5)** — tabela de jobs:

```
| `app-container` | PR e push | Constrói a imagem, sobe o app em modo prod contra o Supabase do CI e confere que responde (Story 1.16) |
| `reset-database` (workflow manual) | `workflow_dispatch` pelo PO | Zera o schema do app em staging/produção e aplica as migrations do zero; produção exige confirmação digitada e é recusada depois do lançamento (Story 3.5) |
```

Nota em "Cópia de Base de Produção (FR54)": segue o mesmo padrão (`workflow_dispatch` + secrets).

### 4.6 `CLAUDE.md` — aplicada pela Story 1.15

"Bancos remotos", ANTES:
```
## Bancos remotos
- O Claude nunca executa comandos contra staging ou produção, nem "só para testar" ou "só leitura":
  `db:migrate -- --env staging|production`, `scripts/migrate.ts --env staging|production`,
  clientes SQL ou CLI `supabase` apontando para os projetos remotos.
- O Claude não lê nem altera `.env.migrate.staging`/`.env.migrate.production` (nem os nomes
  antigos `.env.staging.local`/`.env.production.local`). Quem roda é o PO: o Claude passa o comando.
```

DEPOIS:
```
## Bancos remotos
- Operação em staging/produção (migration, reset, cópia de base) só pelo CI, com os secrets do repositório.
  Não existe credencial de banco remoto na máquina local, e o Claude não cria nem busca uma
  (`vercel env pull`, variáveis da Vercel pelo MCP, `supabase link`).
- O Claude nunca executa comandos contra staging ou produção, nem "só para testar" ou "só leitura".
  Se uma operação remota for necessária, o Claude descreve o workflow do CI para o PO disparar.
```

"Limites das proteções": o texto de abertura cita o `permissions.deny` no lugar do `remote-db-guard.mjs`, e o bullet "Bancos remotos" (~30 linhas) é substituído por:

```
- Bancos remotos: a proteção principal é não haver credencial local. O `permissions.deny` do
  `.claude/settings.json` nega `supabase link`, `supabase db push|pull|dump`, `vercel env pull` e as
  ferramentas do MCP da Vercel que leem variáveis; ele casa pelo começo do comando, então formas
  indiretas (`npx supabase@x …`, prefixos como `sudo`/`env`) não são cobertas.
```

Os bullets do story-guard, do skill-guard e "Sem proteção de branch" ficam.

### 4.7 `sprint-status.yaml` — aplicada por este correct course

```yaml
  epic-1: in-progress  # reaberto para hotfixes 1-9 a 1-16; ... (1-15: correct course 2026-11-16; 1-15 reduzida e 1-16 nova: correct course 2026-12-01)
  1-13-ambiente-local-igual-staging-e-producao: done  # code review 7ª rodada ok (2026-11-17); migration remota local removida pela 1-15 (correct course 2026-12-01)
  1-15-pedir-permissao-e-proteger-bancos-remotos: in-progress  # escopo reduzido pelo correct course 2026-12-01 (sprint-change-proposal-2026-12-01.md): create-story aplica, depois dev-story
  1-16-app-em-container-igual-a-staging-e-producao: backlog  # correct course 2026-12-01 — depois da 1-15, antes da 3-5
  3-5-hierarquia-completa-orcamento-e-metodo-nos-4-niveis: backlog  # depois da 1-16; inclui workflow reset-database (correct course 2026-12-01)
```

### 4.8 Ações do PO

| # | Ação | Quando |
|---|---|---|
| P1 | Apagar `.env.migrate.staging` e `.env.migrate.production` da máquina (se quiser guardar as URLs, num gerenciador de senhas, fora da pasta do repositório) | Antes do merge da PR #54 |
| P2 | Conferir que não sobrou `.env.staging.local` nem `.env.production.local` na raiz | Junto da P1 |
| P3 | Conferir a versão do Node no projeto da Vercel (Settings → Build and Deployment → Node.js Version) e alinhar com o `engines.node` | Na validação da 1.16 |
| P4 | Disparar o workflow `reset-database` em staging (e em produção na release do Epic 3) | Na 3.5 |
| P5 | *(Opcional)* `supabase logout` na máquina, se ninguém usa o CLI logado | Quando quiser |

## 5. Handoff de implementação

**Classificação:** Moderate — reorganização do backlog do Epic 1 com coordenação PO/SM; sem replanejamento de PRD ou arquitetura de fundo.

| Quem | Responsabilidade |
|---|---|
| Este correct course | Aplicar 4.1, 4.2 (`epics.md`), 4.3, 4.4 e 4.7 depois da aprovação final |
| PO (Vitorcastilho) | Aprovar; P1–P5; invocar os workflows na ordem abaixo |
| `create-story` (Story 1.15) | Aplicar 4.2 no arquivo da story e validar pelo checklist (o hook do processo bloqueia o correct-course de editar stories, como nos correct courses de 2026-11-16 e 2026-11-17) |
| `dev-story` (Story 1.15) | Implementar a 1.15 reduzida (4.2, 4.5a, 4.6) na PR #54 |
| `code-review` (Story 1.15) | Revisar a 1.15 reduzida |
| `create-story` → `dev-story` → `code-review` (Story 1.16) | App em container (4.3, 4.5b, 4.5c) |
| `create-story` → `dev-story` → `code-review` (Story 3.5) | Inclui o workflow `reset-database` (4.4, 4.5c) |

**Ordem:** (1) aprovação desta proposta e ajustes de 4.1/4.2/4.3/4.4/4.7 → (2) Story 1.15 reduzida (`create-story` → `dev-story` → `code-review`) e merge da #54 depois da P1 → (3) Story 1.16 → (4) Story 3.5.

**Critérios de sucesso:**

- Nenhum arquivo com credencial de banco remoto no código, na documentação ou na máquina do PO.
- `db:migrate --env staging|production` fora do GitHub Actions é recusado (teste automatizado).
- `remote-db-guard` removido; `permissions.deny` ativo e testado na sessão.
- "Bancos remotos" e "Limites das proteções" do `CLAUDE.md` curtos e conferíveis contra o `settings.json`.
- Code review da 1.15 reduzida sem novas rodadas sobre formas de shell.
- App sobe em container nos modos `dev` e `prod`; Node fixado e igual em container, CI e Vercel; job `app-container` verde.
- Reset de staging feito pelo workflow `reset-database` na 3.5.

---

## Registro do checklist

| Item | Status | Nota |
|---|---|---|
| 1.1 Story gatilho | [x] | 1.15 (5ª rodada); causa na 1.13, AC 2 |
| 1.2 Problema | [x] | Requisito mal entendido |
| 1.3 Evidências | [x] | Tabela da Seção 1; secrets do CI configurados e provados |
| 2.1 Epic atual | [x] | Epic 1 viável com 1.15 ajustada e 1.16 nova |
| 2.2 Mudanças no épico | [x] | Ajuste de escopo dentro do Epic 1 |
| 2.3 Épicos futuros | [x] | 3.5 (reset por workflow); 9.3 coerente |
| 2.4 Épicos obsoletos/novos | [x] | Nenhum |
| 2.5 Ordem | [x] | 1.15 → 1.16 → 3.5 |
| 3.1 PRD | [N/A] | Sem conflito |
| 3.2 Arquitetura | [x] | 4.5 |
| 3.3 UX | [N/A] | Sem impacto |
| 3.4 Outros artefatos | [x] | `CLAUDE.md`, docs, scripts, `settings.json`, CI |
| 4.1 Ajuste direto | Viável | Esforço médio, risco baixo |
| 4.2 Reversão | Viável em parte | Só o caminho local e o guard |
| 4.3 Revisão do MVP | Não viável | Desnecessária |
| 4.4 Caminho | [x] | Híbrido; guard → `permissions.deny` |
| 5.1–5.5 | [x] | Seções 1–5 deste documento |
| 6.1 Checklist completo | [x] | |
| 6.2 Proposta revisada | [x] | |
| 6.3 Aprovação do PO | [x] | Aprovada em 2026-12-01, sem condições |
| 6.4 `sprint-status.yaml` | [x] | 4.7 aplicada (1-16 nova em backlog; comentários de epic-1, 1-13, 1-15 e 3-5) |
| 6.5 Próximos passos | [x] | Handoff da Seção 5 confirmado com o PO |
