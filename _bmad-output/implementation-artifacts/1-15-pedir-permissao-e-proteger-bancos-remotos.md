# Story 1.15: Pedir permissão e proteger bancos remotos

Status: done

<!-- Criada pelo create-story (comando /bmad-bmm-create-story 1-15 digitado pelo PO) em 2026-11-17, a partir do correct course de 2026-11-16 (_bmad-output/planning-artifacts/sprint-change-proposal-2026-11-16.md, Proposta 1), com os nomes de arquivo do correct course de 2026-11-17 (sprint-change-proposal-2026-11-17.md, 4.6). -->
<!-- Escopo reduzido pelo create-story (comando /bmad-bmm-create-story 1-15 digitado pelo PO) em 2026-12-01, a partir do correct course de 2026-12-01 (_bmad-output/planning-artifacts/sprint-change-proposal-2026-12-01.md, 4.2): a parte "Bancos remotos" deixa de ser um hook sobre o shell e passa a ser na origem (sem credencial local, migrate remoto só no CI) mais `permissions.deny`. Status continua in-progress (4.2): dev-story implementa, depois code-review. -->

## Story

As a PO,
I want que o Claude Code peça permissão antes de assumir qualquer etapa BMAD e nunca rode comandos contra os bancos remotos,
so that eu continue no controle do processo e dos dados de staging e produção.

## Contexto (por que esta story existe)

Em 2026-11-16, durante e depois do code review da Story 1.13, com as proteções da 1.14 ativas:

- o PO avisou que a story "voltou para review" e o Claude **invocou o `code-review` por conta própria** (Skill `bmad-bmm-code-review`);
- para testar a detecção do CI, o Claude **rodou `scripts/migrate.ts --env staging` no banco real de staging** (`CI=true DATABASE_URL=… npx tsx scripts/migrate.ts --env staging`) e depois tentou uma consulta de leitura em staging.

Nada foi aplicado em staging: 18/18 migrations, igual ao journal. Mas as duas brechas eram reais. O `CLAUDE.md` não proibia o Claude de invocar um workflow por iniciativa própria, e o hook da 1.14 só protege a escrita em stories e no `sprint-status.yaml`. A regra "comandos remotos são do PO" existia só na memória do Claude. Esta story transforma as duas regras em texto do `CLAUDE.md` (Camada 1) e em barreira no hook `PreToolUse` (Camada 2), seguindo o padrão da 1.14.

### Mudança de rumo (correct course 2026-12-01)

A parte "Bancos remotos" foi implementada como um hook sobre o texto do shell (`remote-db-guard`, 589 linhas). Depois de 5 rodadas de code review, ele ainda deixava passar formas novas. O correct course de 2026-12-01 encontrou a causa: a Story 1.13 deixou a senha dos bancos remotos na pasta do repositório (`.env.migrate.*`) para um `db:migrate --env staging|production` local que o PO não pediu (a intenção era paridade por containers, Story 1.16). Decisões do PO:

- migration de staging/produção **só pelo CI** (job `deploy-migrations`, que já funciona com os secrets do repositório); emergência = "Re-run" do job;
- nenhuma credencial de banco remoto na máquina local (o PO apaga os `.env.migrate.*`, ações P1/P2);
- `remote-db-guard` removido e trocado por `permissions.deny` no `.claude/settings.json`;
- "Quem conduz" e o `bmad-skill-guard` ficam como estão.

Os ACs abaixo são a versão reduzida. A partir da 1.15, nenhum AC é atendido por uma lista de bloqueio sobre o texto do shell.

## Acceptance Criteria

1. **Camada 1: `CLAUDE.md`.** **Given** qualquer sessão do Claude Code no repositório **When** a sessão inicia **Then** o `CLAUDE.md` carrega "Quem conduz" e o primeiro item de "Processo BMAD" (já entregues, sem mudança) e a seção "Bancos remotos" com o texto exato de "Conteúdo do CLAUDE.md" (Dev Notes): operação em staging/produção só pelo CI; não há credencial remota local e o Claude não cria nem busca uma; o Claude nunca executa comandos contra staging/produção e, se uma operação remota for necessária, descreve o workflow do CI para o PO disparar.

2. **Migrate remoto só no CI (TDD).** **Given** a máquina local (sem `GITHUB_ACTIONS=true`) **When** alguém roda o migrate com `--env staging|production` em qualquer forma (`npm run db:migrate -- --env staging`, `npx tsx scripts/migrate.ts --env=production --confirm-production`, `CI=true DATABASE_URL=… npx tsx scripts/migrate.ts --env staging`, que é o caso real de 2026-11-16) **Then** o script sai com código 1 **antes de ler qualquer arquivo `.env` ou conectar**, com a mensagem `Migration cancelada: <env> só recebe migration pelo job deploy-migrations do CI (GitHub Actions). Para reaplicar, use "Re-run" do job no GitHub.`
   **And** no GitHub Actions, staging/produção usam só o `DATABASE_URL` da variável do job (não há arquivo), com as checagens de hoje: porta 6543, project ref do ambiente, `--confirm-production`, refs divergentes.
   **And** `npm run db:migrate`, `--env local`, `db:reset:local`, `db:push`, `db:studio` e `db:generate` funcionam como antes (`.env.local`, pooler 54329).
   **And** o código não lê mais nenhum arquivo de banco remoto: saem o mapeamento `staging`/`production` → `.env.migrate.*` e o `checkEnvFileKeys`. Ficam o `LEGACY_ENV_FILES` e a recusa de `.env.production.local`/`.env.staging.local` no `next.config.ts` e no `db:migrate`, com a mensagem trocada de "renomeie para `.env.migrate.*`" para "apague".

3. **`permissions.deny`.** **Given** o `.claude/settings.json` **When** o Claude tenta um caminho que leva à credencial remota **Then** a ação é negada pelo Claude Code, com a lista exata de "permissions.deny" (Dev Notes): `supabase link`, `supabase db push|pull|dump` (direto e via `npx`), `vercel env pull` e `vercel pull` (direto e via `npx`) e as ferramentas do MCP da Vercel que leem variáveis de ambiente.
   **And** um teste confere que o `settings.json` tem exatamente essa lista.
   <!-- `vercel pull` acrescentado por decisão do PO no dev-story de 2026-12-01 (follow-up da 6ª rodada do code review); AC e Dev Notes alinhados no code review da 7ª rodada (opção 1, escolhida pelo PO). -->


4. **Camada 2: Skill BMAD só com o sim do PO (já entregue, sem mudança).** **Given** o hook `PreToolUse` novo para `Skill` (`.claude/hooks/bmad-skill-guard.mjs`, lógica em `scripts/bmad/skill-guard.mjs`) **When** o Claude chama a ferramenta Skill com `tool_input.skill` começando por `bmad-` (workflows, agentes e demais skills BMAD; aceitar prefixo de plugin `<nome>:bmad-…`) **Then**:
   - em `permission_mode` `default`, `acceptEdits`, `auto` ou `plan` (ou ausente): o hook sai 0 com o JSON `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"Processo BMAD: o Claude quer invocar <skill> por conta própria. Confirme só se você pediu esta etapa (CLAUDE.md, \"Quem conduz\")."}}`, que abre a confirmação nativa do Claude Code. É essa confirmação que conta como "confirmação explícita" do PO;
   - em `bypassPermissions` ou `dontAsk` (a confirmação pode não aparecer): sai 2 com `Bloqueado pelo processo BMAD: invocar <skill> exige o sim do PO. Peça ao PO para digitar /<skill>.`;
   - Skill que não é BMAD (ex.: `simplify`, `vercel:deploy`): sai 0 sem saída.
   **And** o comando `/bmad-…` digitado pelo PO não passa por este hook (a documentação de hooks: "typing `/skillname` directly bypasses `PreToolUse`"), então continua funcionando sem confirmação extra.

5. **Remoção do `remote-db-guard`.** **Given** a proteção na origem (AC 2) e o `permissions.deny` (AC 3) **When** a story termina **Then** não existem mais `.claude/hooks/remote-db-guard.mjs`, `scripts/bmad/remote-db-guard.mjs` e `scripts/bmad/remote-db-guard.test.ts`, nem a entrada dele em `hooks.PreToolUse` do `.claude/settings.json` e os casos dele em `scripts/bmad/guard-hooks.test.ts`. O código fica no histórico do git.
   **And** o `bmad-story-guard` (1.14) e seus 83 testes continuam como estão; o `bmad-skill-guard` e seus testes também.

6. **Falha segura e desempenho (só o skill-guard).** **Given** o `bmad-skill-guard` **When** a entrada é inválida **Then** bloqueia (exit 2) só se o texto bruto citar `bmad-`; senão sai 0. **And** não lê o transcript, roda com `node` puro (`.mjs`) e tem `timeout` explícito no `settings.json` (já entregue; o teste continua passando).

7. **Limites documentados.** **Given** o `CLAUDE.md` e o README **When** alguém lê sobre as proteções **Then** a frase de abertura de "Limites das proteções" cita o `permissions.deny` no lugar do `remote-db-guard.mjs`, o bullet "Bancos remotos" (~30 linhas) é trocado pelo texto curto de "Limites a documentar" (Dev Notes), e a tabela de "Processo BMAD e proteções" do README troca a linha do `remote-db-guard` por uma do `permissions.deny`. Os bullets do story-guard, do skill-guard e "Sem proteção de branch" ficam.

8. **Validação.** **Given** a story está completa **When** a validação roda **Then** TDD com a saída vermelha no Debug Log, `npx tsc --noEmit` 0 erros, `npm run lint` 0 avisos, `npx vitest run` 100%, `npx next build` ok, `check-story-process` local ok, CI da PR #54 verde (`ci`, `bmad-process`, `migrations`) **And** testes reais na sessão (Task 12): o `deny` bloqueia (ex.: `supabase link --help`) e o `db:migrate --env staging` local é recusado pelo script, sem nenhum comando que alcance staging ou produção se a proteção falhar.

9. **Documentação sem caminho manual de migration remota.** **Given** README, `docs/deploy-producao.md`, `_bmad-output/project-context.md`, `_bmad-output/planning-artifacts/architecture.md` (4.5a da proposta), comentário do `.gitignore` e comentário de uso de `scripts/migrate.ts` **When** alguém procura como aplicar migration em staging/produção **Then** só encontra o job `deploy-migrations` (merge em `staging`/`main`) e, em emergência, o "Re-run" do job no GitHub. **And** nenhum desses arquivos manda criar `.env.migrate.*` nem rodar `db:migrate --env staging|production` localmente. **And** os registros históricos (stories, correct courses, `epics.md`) não mudam.

## Tasks / Subtasks

<!-- Sem UI: a Fase 0 (Design System & Protótipos) não se aplica. -->

<!-- Tasks 1–6: implementação de 2026-11-17 (histórico; as referências a AC são da versão anterior). As partes do remote-db-guard (Task 1, entrypoint/registro/testes dele na Task 3, limites dele nas Tasks 4–5, testes reais dele na 6.2) foram superadas pelo correct course de 2026-12-01 e saem pela Task 8; o código fica no histórico do git. Tasks 7–12: escopo reduzido. -->

- [x] Task 7 (AC: #2): migrate remoto só no CI, com TDD em `scripts/lib/migrate-env.test.ts`
  - [x] 7.1 Testes vermelhos (saída no Debug Log): função pura nova, ex. `checkRemoteMigrateAllowed(env, processEnv)` → `TargetCheck`: recusa `staging`/`production` sem `GITHUB_ACTIONS=true` (inclusive com `CI=true` e com `DATABASE_URL` no shell, o caso real de 2026-11-16), com a mensagem exata do AC 2; aceita `local` sempre e remoto com `GITHUB_ACTIONS=true`. `resolveDatabaseUrl` para remoto: só a variável do job, sem arquivo. `legacyEnvFilesError` com a mensagem "apague". Testes de `envFileFor`/`envFilePath` só para `local` (ou removidos junto com o mapeamento remoto); testes de `checkEnvFileKeys` removidos; `checkTarget` sem origem cita a variável do CI no remoto (hoje cita `.env.migrate.*`).
  - [x] 7.2 Implementar em `scripts/lib/migrate-env.ts` e chamar em `scripts/migrate.ts` **logo depois de `parseMigrateArgs`**, antes de `legacyEnvFilesError`, de `existsSync`/`readFileSync` e de qualquer conexão; o caminho remoto não lê arquivo nenhum
  - [x] 7.3 `scripts/lib/next-env-files.test.ts`: tirar a dependência de `envFileFor('staging'|'production')` (os casos dos arquivos de migration remota perdem o sentido); manter o controle positivo do `.env.production.local`, que justifica a recusa do `next.config.ts`
  - [x] 7.4 Verde + refatorar; testes do `drizzleKitDatabaseUrl`/`drizzleKitCredentials` intactos
- [x] Task 8 (AC: #5): remover o `remote-db-guard`
  - [x] 8.1 Apagar `.claude/hooks/remote-db-guard.mjs`, `scripts/bmad/remote-db-guard.mjs`, `scripts/bmad/remote-db-guard.test.ts`
  - [x] 8.2 Tirar a entrada dele de `hooks.PreToolUse` no `.claude/settings.json`; em `scripts/bmad/guard-hooks.test.ts`, remover o `describe` do remote-db-guard e a asserção do matcher dele (o teste do settings passa a exigir que ele **não** esteja registrado)
  - [x] 8.3 `scripts/bmad/story-guard.mjs`: conforme a Decisão 2 (abaixo), voltar `SEGMENT_SPLIT` e `unquote` a não exportados (só o remote-db-guard os importava); 83 testes da 1.14 verdes
  - [x] 8.4 Conferir que nenhum arquivo de código, teste ou config cita `remote-db-guard` (`grep -rn remote-db-guard scripts src .github`, sem `cd` antes, e `grep -n` em `.claude/settings.json`)
- [x] Task 9 (AC: #3): `permissions.deny`
  - [x] 9.1 Teste vermelho em `scripts/bmad/guard-hooks.test.ts` (`describe('.claude/settings.json')`): `permissions.deny` igual à lista exata de Dev Notes, em qualquer ordem
  - [x] 9.2 Acrescentar `permissions.deny` ao `.claude/settings.json` (mesmo arquivo dos hooks; `settings.local.json` não muda)
- [x] Task 10 (AC: #1, #7): `CLAUDE.md`: "Bancos remotos" e "Limites das proteções" com o texto de Dev Notes; "Quem conduz" e os demais bullets sem mudança
- [x] Task 11 (AC: #9): documentação
  - [x] 11.1 README: linhas `db:migrate -- --env staging|production` da tabela de scripts saem; tabela "Um só caminho de conexão" com a coluna "Onde rodam as migrations"; bullets de `.env.migrate.*` e de `checkEnvFileKeys` saem; "Nunca crie `.env.production.local`" passa a dizer "apague"; passo 3 de "Staging completo" sem caminho manual; tabela "Processo BMAD e proteções" (célula da Instrução e linha do `permissions.deny`); emergência = "Re-run" do job
  - [x] 11.2 `docs/deploy-producao.md`: seção "Após criar o projeto, aplicar as migrations" sem o bloco manual (só secret + `deploy-migrations` + "Re-run"); nota do `.env.production.local` com "apague"; item do checklist sem "(manual: …)"
  - [x] 11.3 `_bmad-output/project-context.md`: item do "Git & Branching" (Story 1.15) cita `permissions.deny` e não o `remote-db-guard`; Staging/Production "migrations só pelo CI"; bullets de `.env.migrate.*` e do `db:migrate --env <local|staging|production>` ajustados
  - [x] 11.4 `_bmad-output/planning-artifacts/architecture.md`: tabela e bullets de "3 Ambientes Isolados" com o texto da proposta, 4.5a (Dev Notes)
  - [x] 11.5 Comentário do `.gitignore` (sem "arquivos de migration remota") e comentário de uso no topo de `scripts/migrate.ts` (só local; remoto só no CI)
- [x] Task 12 (AC: #8): validação
  - [x] 12.1 `npx tsc --noEmit`, `npm run lint`, `npx vitest run`, `npx next build`, `check-story-process` local
  - [x] 12.2 Teste real na sessão. O PO revisa em `/hooks` a remoção do hook (ou reinicia a sessão); `deny` aparece em `/permissions`. **Só comandos inofensivos se a proteção falhar:** `supabase link --help` e `npx supabase db push --help` → negados pelo Claude Code (sem `deny`, só imprimiriam a ajuda); `npm run db:status` → passa. `npm run db:migrate -- --env staging` → recusado pelo script com a mensagem do AC 2, **só depois de o PO confirmar a P1** (`.env.migrate.*` apagados): com o arquivo ainda na máquina, uma recusa com bug leria a URL e rodaria em staging; sem o arquivo, a falha seria "DATABASE_URL não definido", sem conexão. Sem a confirmação da P1, pular esse comando (os testes unitários da Task 7 cobrem a recusa) e registrar o motivo. Registrar tudo no Debug Log
  - [x] 12.3 Commit (`git commit -F <arquivo>`, sem `Co-Authored-By`) e push na PR #54; CI verde
  - [x] 12.4 Lembrar o PO das ações P1/P2 (apagar `.env.migrate.*` e conferir que não há `.env.staging.local`/`.env.production.local`) **antes do merge** da #54 (de preferência antes da 12.2); o Claude não confere esses arquivos, só registra a confirmação do PO
  - [x] 12.5 Nenhum teste automatizado (vitest) executa `scripts/migrate.ts` com `--env staging|production` na máquina local: a recusa é testada pela função pura

- [x] Task 1 (AC: #2, #3, #5, #6): lógica do guard de bancos remotos com TDD, `scripts/bmad/remote-db-guard.mjs`
  - [x] 1.1 Testes vermelhos em `scripts/bmad/remote-db-guard.test.ts` (todos os bloqueios e permissões dos AC 2, 3 e 5, em `it.each`); colar a saída vermelha no Debug Log
  - [x] 1.2 Exportar de `scripts/bmad/story-guard.mjs` o `SEGMENT_SPLIT` e o `unquote` e reutilizá-los (não duplicar a divisão de trechos)
  - [x] 1.3 Implementar funções puras: `classifyRemoteAccess(toolName, toolInput)` → `{ blocked: false } | { blocked: true, reason }` e `evaluateRemote(input)` → `Decision` (mesmo formato `{ allow } | { allow: false, reason }` da 1.14)
  - [x] 1.4 Verde + refatorar
- [x] Task 2 (AC: #4, #5, #6): lógica do guard de Skill com TDD, `scripts/bmad/skill-guard.mjs`
  - [x] 2.1 Testes vermelhos em `scripts/bmad/skill-guard.test.ts`: `ask` nos modos `default`/`acceptEdits`/`auto`/`plan`/ausente; `deny` em `bypassPermissions`/`dontAsk`; sem decisão para Skill não BMAD; prefixo de plugin; caso real (`bmad-bmm-code-review`, modo `auto`) → `ask`
  - [x] 2.2 Implementar `decideSkill(input)` → `{ decision: 'none' } | { decision: 'ask', reason } | { decision: 'deny', reason }`
  - [x] 2.3 Verde + refatorar
- [x] Task 3 (AC: #2, #3, #4, #6): entrypoints e registro
  - [x] 3.1 `.claude/hooks/remote-db-guard.mjs` e `.claude/hooks/bmad-skill-guard.mjs`, no molde de `.claude/hooks/bmad-story-guard.mjs` (stdin → decisão → exit 0/2; o de Skill imprime o JSON `ask` no stdout com exit 0)
  - [x] 3.2 `.claude/settings.json`: manter a entrada atual e acrescentar duas em `PreToolUse` (ver "settings.json final")
  - [x] 3.3 Teste de integração com `child_process` (como `scripts/bmad/story-guard-hook.test.ts`): bloqueio do caso real do migrate (exit 2, stderr com "Comandos em bancos remotos são do PO"); comando comum (exit 0, sem saída); Skill BMAD → stdout com o JSON `ask`; Skill BMAD em `bypassPermissions` → exit 2; entradas inválidas (AC 6)
- [x] Task 4 (AC: #1, #7): `CLAUDE.md` com o conteúdo novo e a seção "Limites das proteções" atualizada
- [x] Task 5 (AC: #7): README ("Processo BMAD e proteções": linhas dos hooks novos na tabela e limites) e `_bmad-output/project-context.md` ("Git & Branching": item apontando para "Quem conduz" e "Bancos remotos" do `CLAUDE.md`)
- [x] Task 6 (AC: #8): validação
  - [x] 6.1 `npx tsc --noEmit`, `npm run lint`, `npx vitest run`, `npx next build`
  - [x] 6.2 Teste real na sessão. O Claude Code carrega os hooks no início da sessão: o PO abre `/hooks` (ou reinicia a sessão) antes. **Só comandos inofensivos se o hook não estiver ativo:**
    - `npx tsx scripts/nao-existe/migrate.ts --env staging` → deve ser bloqueado (sem hook, falha por arquivo inexistente, sem conectar em nada);
    - `test -f .env.migrate.staging` → deve ser bloqueado (sem hook, não imprime nada);
    - `Read` de `.env.migrate.staging` **não** é usado no teste (sem hook, mostraria a URL);
    - Skill `bmad-help`: **avisar o PO antes**; deve aparecer a confirmação nativa e o PO recusa;
    - `npm run db:status` e `cat README.md` → passam.
    Registrar resultados no Debug Log.
  - [x] 6.3 PR para `staging`; CI verde

### Review Follow-ups (AI)

- [x] [AI-Review][High] Subshell escapa da regra (a)/(d): `(npx tsx scripts/migrate.ts --env staging)`, `echo $(npx tsx … --env staging)` e a forma com crases passam, porque o 1º token vira `(npx`/`$(npx`, fora de `EXECUTORS`. Tirar `(`, `$(` e a crase do início do token (e tratar o conteúdo de `$(…)`/crases como trecho) [scripts/bmad/remote-db-guard.mjs:53-58, :72]
- [x] [AI-Review][High] `npx supabase@latest db push` e `npx supabase@2 link …` passam: `supabaseReason` compara o basename com `'supabase'` exato. Aceitar `supabase@<versão>` [scripts/bmad/remote-db-guard.mjs:81-86]
- [x] [AI-Review][Medium] Expansão de chaves escapa da regra (b): `cat .env.migrate.{staging,production}` e `cat .env.{migrate.staging,x}` passam, porque `ENV_GLOB_RE` só reconhece `*`, `?`, `[`. Incluir `{` [scripts/bmad/remote-db-guard.mjs:40]
- [x] [AI-Review][Medium] Redirecionamento colado ao nome passa: `echo x >.env.migrate.staging` e `echo x>>.env.migrate.production` (o lookbehind do `ENV_FILE_RE` aceita `<` mas não `>`), permitindo sobrescrever as credenciais do PO [scripts/bmad/remote-db-guard.mjs:38]
- [x] [AI-Review][Medium] Testes das variações acima ausentes (subshell, crases, `supabase@x`, chaves, `>` colado): acrescentar ao `it.each` com TDD (vermelho no Debug Log) [scripts/bmad/remote-db-guard.test.ts]
- [x] [AI-Review][Low] Falsos positivos contra o AC 2 ("passam … `echo …`"): `echo "a; npx tsx migrate.ts --env staging"` e `git commit -m` com quebra de linha real antes do migrate remoto são bloqueados, porque o `SEGMENT_SPLIT` ignora aspas. Corrigir ou documentar nos limites [scripts/bmad/remote-db-guard.mjs:101; CLAUDE.md "Limites das proteções"]
- [x] [AI-Review][Low] Subcomandos do CLI `supabase` que usam o projeto linkado por padrão passam (`migration list`, `migration repair`, `inspect db …`). Hoje o risco é baixo (sem `project-ref` em `supabase/.temp`, `link` bloqueado); documentar nos limites [CLAUDE.md; README.md]
- [x] [AI-Review][Low] Prefixos fora da lista de executores (`sudo`, `command`, `nice`, `exec`) antes do migrate remoto passam; segue o AC, mas citar os exemplos em "Limites das proteções" [CLAUDE.md; README.md]

#### 2ª rodada (code review de 2026-11-17, depois dos follow-ups)

- [x] [AI-Review][High] Palavras-chave do shell e `&` simples escapam da regra (a): `if true; then npx tsx scripts/migrate.ts --env staging; fi`, `for e in x; do npx tsx … --env staging; done`, `{ npx tsx … --env staging; }`, `! npx tsx … --env staging` e `sleep 1 & npx tsx … --env staging` passam (1º token `then`/`do`/`{`/`!`/`sleep`; `&` simples fora do `SEGMENT_SPLIT`). Pular palavras-chave (`then`, `do`, `else`, `elif`, `{`, `!`) e dividir também por `&` simples (não `&&`, `&>`, `>&`) [scripts/bmad/remote-db-guard.mjs:56-61, :105-115]
- [x] [AI-Review][Medium] `--env` com variável passa: `for e in staging production; do npm run db:migrate -- --env $e; done` e `E=staging; npx tsx scripts/migrate.ts --env $E`. No migrate, tratar como remoto o valor de `--env` que começa por `$` [scripts/bmad/remote-db-guard.mjs:64-71]
- [x] [AI-Review][Medium] Redirecionamento ou `&` colado ao valor do `--env` passa: `… --env staging>out.log`, `… --env staging&` (token `staging>out.log`). Cortar o valor em `>`, `<`, `&`, `|` antes de comparar [scripts/bmad/remote-db-guard.mjs:64-71]
- [x] [AI-Review][Medium] Nome de arquivo montado com aspas ou barra invertida escapa da regra (b): `cat .env.migrate.sta"ging"`, `cat ".env.migrate."staging`, `cat .env.migrate.stag\ing`. Aplicar `ENV_FILE_RE`/`ENV_GLOB_RE` também ao comando sem aspas e sem `\` [scripts/bmad/remote-db-guard.mjs:116-118]
- [x] [AI-Review][Medium] Opção com valor antes do subcomando escapa da regra (d): `supabase --workdir . db push` e `npx -p supabase supabase db push` (1º posicional vira `.`/`supabase`). Procurar `link` e `db` + `push|pull|dump` em qualquer posição dos argumentos; testes com TDD para todos os itens desta rodada no `it.each` [scripts/bmad/remote-db-guard.mjs:90-99; scripts/bmad/remote-db-guard.test.ts]
- [x] [AI-Review][Low] `isBmadSkill` não normaliza o nome: `' bmad-help'` e `BMAD-help` recebem `none`. Aplicar `trim()` e `toLowerCase()` antes de comparar [scripts/bmad/skill-guard.mjs:17-22]
- [x] [AI-Review][Low] Follow-ups da 1ª rodada ainda não commitados: o "CI verde" do AC 8 (PR #54) vale para `15b099e`. Commitar, dar push e conferir o CI de novo [AC 8]

#### 3ª rodada (code review de 2026-11-17, depois dos follow-ups da 2ª rodada)

- [x] [AI-Review][High] Busca recursiva lê os arquivos de banco remoto sem citar o nome: `grep -rn DATABASE_URL .`, `grep -rn pooler .` e `rg --no-ignore …` passam (o `grep -r` não respeita o `.gitignore` e imprime a URL de staging com a senha). Os limites só citam a ferramenta `Grep`. Bloquear `grep -r|-R` e `rg -u|--no-ignore|--hidden` sobre a raiz ou um diretório pai, ou ao menos documentar nos limites (AC 7) [scripts/bmad/remote-db-guard.mjs:125-146; CLAUDE.md "Limites das proteções"]
- [x] [AI-Review][High] Migrate sem extensão passa: `npx tsx scripts/migrate --env staging` (o `tsx` resolve a entrada sem extensão; conferido com arquivo inofensivo). Aceitar `migrate` com ou sem extensão (ex.: `/(^|\/)migrate(\.[cm]?[tj]s)?$/`) [scripts/bmad/remote-db-guard.mjs:92]
- [x] [AI-Review][Medium] Valor do `--env` montado com `\` ou crase passa: `--env stag\ing`, `--env=prod\uction`, `` --env `echo staging` ``. Tirar `\` do valor antes de comparar e tratar valor começando por crase como dinâmico (igual ao `$`) [scripts/bmad/remote-db-guard.mjs:73-77]
- [x] [AI-Review][Medium] Nome do arquivo dentro de chaves passa: `cat {.env.migrate.staging,README.md}`, `cat {README.md,.env.migrate.production}` (falta `{`/`,` no lookbehind e `,`/`}` no lookahead do `ENV_FILE_RE`) [scripts/bmad/remote-db-guard.mjs:37-38]
- [x] [AI-Review][Medium] Glob que não começa por `.env` literal passa e não está nos limites: `cat .*staging`, `cat .e*.staging`, `cat .[e]nv.migrate.staging`. Sugestão (resolve também o item das chaves): para cada token com `*?[{`, testar `path.matchesGlob(nome, token)` contra `REMOTE_ENV_FILES`; testes com TDD para todos os itens desta rodada no `it.each` [scripts/bmad/remote-db-guard.mjs:41, :139-143; scripts/bmad/remote-db-guard.test.ts]
- [x] [AI-Review][Low] `supabase … --project-ref`/`--project-id` (ex.: `supabase gen types typescript --project-id …`, que lê o schema remoto) passa e não está nos limites. Bloquear ou documentar [scripts/bmad/remote-db-guard.mjs:103-122; CLAUDE.md]
- [x] [AI-Review][Low] Mensagem de `deny` da Skill usa o nome cru: `' BMAD-help'` gera "digitar `/ BMAD-help`". Usar o nome normalizado na mensagem [scripts/bmad/skill-guard.mjs:28-31, :41]
- [x] [AI-Review][Low] Nome montado por variável passa: `F=.env.migrate; cat $F.staging`. Documentar nos limites [CLAUDE.md "Limites das proteções"]

#### 4ª rodada (code review de 2026-11-17, depois dos follow-ups da 3ª rodada)

- [x] [AI-Review][High] `rg` com glob positivo lê os arquivos de banco remoto: no ripgrep, `-g`/`--glob`/`--iglob` passa por cima do `.gitignore` e do filtro de ocultos (conferido com arquivo inofensivo ignorado). `rg -g '*staging' DATABASE_URL`, `rg --glob=*.production …`, `rg -g '*' …`, `rg -g '*.{staging,production}' …` passam: `searchReason` só olha `-u`/`--hidden`/`--no-ignore`. Avaliar os globs do `rg` com a semântica do ripgrep (sem a regra do `.` inicial, `--iglob` sem diferenciar maiúsculas, `**/`) contra `REMOTE_ENV_FILES`, sem caminho ou com caminho que alcança a raiz [scripts/bmad/remote-db-guard.mjs:229-235]
- [x] [AI-Review][High] Ferramenta `Grep` com `glob` (repassado ao `rg --glob`) passa: `glob: '*staging'`, `'*'`, `'**/*staging'`, `'*.{staging,production}'`. `globRegex` aplica a regra do shell (nome com `.` inicial só casa com glob que começa por `.`), que não vale no ripgrep; os testes fixam a semântica errada. Corrigir junto do item acima, com TDD (casos `rg -g` e `Grep` + `glob: '*…'` no `it.each`) e ajustar a justificativa do limite "`Grep` sem `path`/`glob`" [scripts/bmad/remote-db-guard.mjs:313, :406-414; scripts/bmad/remote-db-guard.test.ts; CLAUDE.md]
- [x] [AI-Review][Medium] Expansão de chaves exponencial: `echo {a,b}…` com 20 grupos leva 2,4 s no guard e ~22 grupos passam do `timeout: 10`; hook com timeout não bloqueia, então `echo {a,b}×25; cat .[e]nv.migrate.staging` passa (contraria o AC 6). Limitar o número de alternativas (ex.: 1000) e bloquear acima do limite; teste de desempenho [scripts/bmad/remote-db-guard.mjs:281-302, :377]
- [x] [AI-Review][Medium] `git grep --untracked --no-exclude-standard DATABASE_URL` lê arquivos ignorados (conferido) e passa; os limites citam só `git grep --no-index`. Bloquear ou documentar [scripts/bmad/remote-db-guard.mjs:213-238; CLAUDE.md "Limites das proteções"]
- [x] [AI-Review][Low] `shopt -s dotglob` e `GLOBIGNORE=…` fazem `cat *staging` e `grep -rn x *` alcançarem os arquivos com `.` inicial (conferido no bash); o guard supõe o padrão do shell. Bloquear essas formas ou documentar [scripts/bmad/remote-db-guard.mjs:313; CLAUDE.md]
- [x] [AI-Review][Low] Limite do `cd` estreito demais: além de `cd .. && grep -r x caderninho`, qualquer `cd` para fora do projeto passa (ex.: `cd / && grep -rn x home/…/caderninho`). Ampliar a redação [CLAUDE.md "Limites das proteções"]
- [x] [AI-Review][Low] Follow-ups da 3ª rodada não commitados: o "CI verde" do AC 8 vale para `b16acb7`. Commitar, dar push e conferir o CI de novo [AC 8]

#### 5ª rodada (code review de 2026-11-17, depois dos follow-ups da 4ª rodada)

- [x] [AI-Review][High] [Obsoleto] resolvido pelo correct course 2026-12-01: sem credencial local (nomes gerados durante a execução; não há arquivo a alcançar)
- [x] [AI-Review][Medium] [Obsoleto] resolvido pelo correct course 2026-12-01: sem credencial local (expansões vazias no nome do arquivo ou no `--env`; o script recusa o remoto fora do CI)
- [x] [AI-Review][Medium] [Obsoleto] resolvido pelo correct course 2026-12-01: sem credencial local (prefixos e `xargs` antes do migrate; o script recusa o remoto fora do CI)
- [x] [AI-Review][Medium] Abordagem no limite: 5ª rodada de casos que escapam de uma lista de bloqueio sobre o texto do shell (guard com 589 linhas, analisador de shell feito à mão). Levar ao PO a proposta de um `/bmad-bmm-correct-course` para avaliar um controle no nível do sistema (tirar os `.env.migrate.*` da pasta do repositório, decisão da Story 1.13, ou sandbox do Claude Code bloqueando a leitura desses arquivos), com o hook como segunda camada. Fora do escopo desta story: registrar a decisão do PO no Dev Agent Record [scripts/bmad/remote-db-guard.mjs]
- [x] [AI-Review][Low] [Obsoleto] resolvido pelo correct course 2026-12-01: sem credencial local (outras ferramentas de busca; não há arquivo a encontrar)
- [x] [AI-Review][Low] [Obsoleto] resolvido pelo correct course 2026-12-01: sem credencial local (hosts montados com aspas; sem URL remota local)
- [x] [AI-Review][Low] [Obsoleto] resolvido pelo correct course 2026-12-01: sem credencial local (o bullet de ~30 linhas é trocado pelo texto curto, Task 10)

#### 6ª rodada (code review de 2026-12-01, escopo reduzido)

- [x] [AI-Review][Medium] `vercel pull` (e `npx vercel pull`) grava em `.vercel/.env.<ambiente>.local` todas as variáveis do projeto, inclusive o `DATABASE_URL` remoto, e não está no `permissions.deny` nem em "Limites das proteções". Mesmo caso: `supabase projects api-keys --project-ref …` devolve a `service_role` key com `supabase login`. Acrescentar `Bash(vercel pull *)` e `Bash(npx vercel pull *)` ao `deny`, ao teste e ao `CLAUDE.md`/README (muda a "lista exata" do AC 3: decisão do PO) [.claude/settings.json; scripts/bmad/guard-hooks.test.ts:78; CLAUDE.md "Limites das proteções"]
- [x] [AI-Review][Medium] Com o CI como único caminho, o `deploy-migrations` sem o secret só emite `::warning::` e sai com 0: um secret apagado ou renomeado deixa o merge em `main` verde e produção sem migration, enquanto a Vercel publica o app novo. O `ci.yml` está fora do escopo desta story (Dev Notes): levar ao PO (falhar quando o secret faltar no push em `main`, ou story futura) e registrar a decisão no Dev Agent Record [.github/workflows/ci.yml:173-186]
- [x] [AI-Review][Low] A ordem exigida no AC 2 (recusa antes de ler qualquer `.env` ou conectar) não tem teste automático; só a função pura é testada, e mover a chamada em `migrate.ts` não quebra nenhum teste (o `resolveDatabaseUrl` também recusa, como segunda barreira). Cobrir sem executar o migrate remoto (Task 12.5) [scripts/migrate.ts:43-47]
- [x] [AI-Review][Low] Mensagens de erro do `parseMigrateArgs` ainda sugerem o remoto pela máquina local: `npm run db:migrate -- --env <local|staging|production>` e `Opções: --env <local|staging|production>` (contraria o espírito do AC 9) [scripts/lib/migrate-env.ts:124, :127]
- [x] [AI-Review][Low] A regra "só o local tem arquivo" está em dois lugares: `migrate.ts` usa `args.env === 'local' ? envFilePath(...)` em vez de `envFileFor(args.env)` [scripts/migrate.ts:56]
- [x] [AI-Review][Low] CI do HEAD `1f999c6` com o job `ci` ainda `pending` na PR #54; o "CI verde" do Debug Log vale para `cff22f4`. Conferir o CI depois dos follow-ups [AC 8]

## Dev Notes

### Conteúdo do CLAUDE.md (Camada 1)

"Processo BMAD" (1º item) e "Quem conduz" já estão no `CLAUDE.md` e **não mudam**. Só a seção "Bancos remotos" muda; texto exato (proposta 2026-12-01, 4.6):

```markdown
## Bancos remotos
- Operação em staging/produção (migration, reset, cópia de base) só pelo CI, com os secrets do repositório.
  Não existe credencial de banco remoto na máquina local, e o Claude não cria nem busca uma
  (`vercel env pull`, variáveis da Vercel pelo MCP, `supabase link`).
- O Claude nunca executa comandos contra staging ou produção, nem "só para testar" ou "só leitura".
  Se uma operação remota for necessária, o Claude descreve o workflow do CI para o PO disparar.
```

### Limites a documentar (AC 7)

Frase de abertura de "Limites das proteções" (só a parte dos hooks muda):

```markdown
As regras acima têm três camadas (Stories 1.14 e 1.15): este arquivo; os hooks `PreToolUse`
(`.claude/settings.json` → `.claude/hooks/`): `bmad-story-guard.mjs`, que bloqueia escrita em
stories e no `sprint-status.yaml` fora do workflow BMAD permitido, e `bmad-skill-guard.mjs`, que
pede a confirmação do PO antes de o Claude invocar uma skill BMAD; o `permissions.deny` do
`.claude/settings.json`; e o job de CI `bmad-process`.
```

O bullet "Bancos remotos" (hoje ~30 linhas) vira:

```markdown
- Bancos remotos: a proteção principal é não haver credencial local. O `permissions.deny` do
  `.claude/settings.json` nega `supabase link`, `supabase db push|pull|dump`, `vercel env pull`,
  `vercel pull` e as ferramentas do MCP da Vercel que leem variáveis; ele casa pelo começo do comando,
  então formas indiretas (`npx supabase@x …`, prefixos como `sudo`/`env`) não são cobertas. Também não
  nega `supabase projects api-keys` (devolve a `service_role` key se houver `supabase login`).
```

Os bullets do story-guard, do skill-guard e "Sem proteção de branch" ficam como estão. No README, a linha do `remote-db-guard` na tabela de "Processo BMAD e proteções" vira: `| Negação na sessão | `permissions.deny` em `.claude/settings.json` | Nega comandos e ferramentas que levam à credencial de banco remoto (`supabase link`, `supabase db push|pull|dump`, `vercel env pull`, `vercel pull`, variáveis da Vercel pelo MCP); migration em staging/produção só pelo CI |`; na célula da Instrução, "comandos em bancos remotos são do PO" vira "operação em bancos remotos só pelo CI".

### permissions.deny (AC 3)

Lista exata (o teste da Task 9 confere igualdade, sem ordem):

```json
"permissions": {
  "deny": [
    "Bash(supabase link *)",
    "Bash(supabase db push *)",
    "Bash(supabase db pull *)",
    "Bash(supabase db dump *)",
    "Bash(npx supabase link *)",
    "Bash(npx supabase db push *)",
    "Bash(npx supabase db pull *)",
    "Bash(npx supabase db dump *)",
    "Bash(vercel env pull *)",
    "Bash(npx vercel env pull *)",
    "Bash(vercel pull *)",
    "Bash(npx vercel pull *)",
    "mcp__plugin_vercel_vercel__get_project_env",
    "mcp__plugin_vercel_vercel__filter_project_envs",
    "mcp__plugin_vercel_vercel__get_shared_env_var"
  ]
}
```

Sintaxe (code.claude.com/docs/en/permissions, consultado em 2026-12-01):

- `Bash(x *)`: o `*` casa qualquer texto, inclusive vazio (`Bash(ls *)` casa `ls` e `ls -la`); `Bash(x:*)` é equivalente. Regras `deny` valem para qualquer subcomando (`cd x && supabase link`, subshell, `$( … )`, corpo de `if`/`for`) e depois de `VAR=valor`, `timeout`, `time`, `nice`, `nohup`, `stdbuf`, `command`, `builtin` e `xargs` sem opções.
- **Não** casam: `npx …` (runner; por isso as regras `npx supabase …`/`npx vercel …` explícitas), `env …`, `sh -c '…'`, caminho absoluto (`/usr/bin/…`), `npx supabase@2 …`. A doc chama essas regras de "not a security boundary"; a proteção principal é não haver credencial local.
- MCP: nome da ferramenta sem parênteses (regra com parênteses é ignorada); servidor de plugin = `mcp__plugin_<plugin>_<servidor>__<ferramenta>`. Os três nomes acima são os do plugin `vercel` instalado nesta máquina (vistos na lista de ferramentas da sessão): leem variáveis de ambiente do projeto/time. `create_project_env`/`edit_project_env` (escrita) ficam de fora.
- Precedência: `deny` > `ask` > `allow`; o `deny` vale em todos os modos, inclusive `bypassPermissions`, e independe do que um hook `PreToolUse` responder.
- Efeito colateral aceito: `supabase db push --local` também é negado (o projeto não usa: migrations locais vão pelo `db:migrate`/drizzle). `supabase start|stop|status|db reset` (scripts `db:*`) passam.

`.claude/settings.json` final (hooks do story-guard e do skill-guard iguais aos de hoje; sai a entrada do `remote-db-guard`):

```json
{
  "permissions": { "deny": [ "…lista acima…" ] },
  "hooks": {
    "PreToolUse": [
      { "matcher": "Write|Edit|MultiEdit|Bash", "hooks": [{ "type": "command", "command": "node", "args": ["${CLAUDE_PROJECT_DIR}/.claude/hooks/bmad-story-guard.mjs"], "timeout": 10 }] },
      { "matcher": "Skill", "hooks": [{ "type": "command", "command": "node", "args": ["${CLAUDE_PROJECT_DIR}/.claude/hooks/bmad-skill-guard.mjs"], "timeout": 10 }] }
    ]
  }
}
```

### Migrate só no CI (AC 2, Task 7)

- Ordem em `scripts/migrate.ts`: `parseMigrateArgs` → **recusa do remoto fora do GitHub Actions** → `legacyEnvFilesError` → (local) leitura do `.env.local` → `resolveDatabaseUrl` → `checkTarget` → conexão. A recusa antes de tudo garante que o teste real da Task 12.2 não lê nem conecta em nada.
- "GitHub Actions" = `isGithubActions(process.env)` (`GITHUB_ACTIONS === 'true'`), a função que já existe. `CI=true` sozinho não conta (caso real de 2026-11-16, já testado em `isGithubActions`).
- Mensagem exata: `Migration cancelada: <env> só recebe migration pelo job deploy-migrations do CI (GitHub Actions). Para reaplicar, use "Re-run" do job no GitHub.` (`<env>` = `staging` ou `production`).
- Remoto no CI: `resolveDatabaseUrl` usa só o `shellValue` (sem `fileValue`); a origem nas mensagens é `variável DATABASE_URL do CI` (`CI_SOURCE`). Continuam: 6543, `PROJECT_REFS`, refs divergentes, `--confirm-production`, `$` não checado na URL do CI.
- `ENV_FILES`/`envFileFor`/`envFilePath`: só `local` (`.env.local`) — ou simplificar para uma constante, se o código ficar mais claro; o `drizzleKit*` usa `resolveDatabaseUrl` com `env: 'local'` e não pode mudar de comportamento.
- `LEGACY_ENV_FILES` e `legacyEnvFilesError` ficam (o `next.config.ts` importa): a mensagem passa a pedir para **apagar** o arquivo (não há mais nome novo para onde renomear); `LEGACY_RENAMES` sai.
- O CI (`deploy-migrations` em `.github/workflows/ci.yml`) **não muda**: já roda `npx tsx scripts/migrate.ts --env staging` e `--env production --confirm-production` com `DATABASE_URL` do secret, no GitHub Actions.

### Remoção do guard (AC 5, Task 8)

- O hook só deixa de valer quando a sessão recarrega os hooks: depois de mexer no `settings.json`, o PO revisa em `/hooks` (ou reinicia a sessão). Até lá, o guard antigo continua ativo e pode bloquear buscas recursivas que começam com `cd <caminho absoluto> &&` (ex.: `cd /home/…/caderninho && grep -rn x scripts`): rode o `grep` sem o `cd`, porque o diretório da sessão já é o projeto.
- Commit e PR desta story citam `.env.migrate.*`: enquanto o guard estiver carregado, use `git commit -F <arquivo>` e `gh pr create --body-file <arquivo>` (arquivo no scratchpad, escrito com `Write`).

### Documentação (AC 9, Task 11): arquitetura, 4.5a

Tabela de "3 Ambientes Isolados" em `architecture.md`:

```markdown
| Ambiente | Conexão (`DATABASE_URL`) | Onde rodam as migrations |
|---|---|---|
| **Development** | Pooler local, porta **54329** (`postgresql://postgres.pooler-dev:postgres@127.0.0.1:54329/postgres`) | `npm run db:migrate` (lê `.env.local`) |
| **Staging** | Pooler do projeto Supabase de staging, porta **6543** | Só no CI: job `deploy-migrations` (secret `STAGING_DATABASE_URL`) |
| **Production** | Pooler do projeto Supabase de produção, porta **6543** | Só no CI: job `deploy-migrations` (secret `PRODUCTION_DATABASE_URL`) |
```

O parágrafo sobre `.env.migrate.*` e o bullet "Migrations: `npm run db:migrate -- --env <local|staging|production>`…" são substituídos por:

```markdown
- **Operação em banco remoto só pelo CI** (correct course 2026-12-01): migration, reset e cópia de base em
  staging/produção rodam só no GitHub Actions, com a URL nos secrets do repositório. Nenhuma credencial de
  banco remoto fica na máquina local; o `db:migrate` recusa `--env staging|production` fora do GitHub Actions.
  Emergência: "Re-run" do job no GitHub.
- `next.config.ts` e `db:migrate` recusam rodar com `.env.production.local`/`.env.staging.local` na raiz
  (o Next carregaria esses arquivos no build local).
- Migrations locais: `npm run db:migrate` (pooler local 54329; recusa 54322 e argumentos desconhecidos).
```

Os bullets "Nunca a conexão direta" e "Testar migrations do zero" ficam. As linhas da tabela de jobs (`app-container`, `reset-database`) e a linha Development com container são das Stories 1.16 e 3.5: **não** entram aqui.

Nos demais docs, ao listar o que o `db:migrate` recusa, tirar o item que só existia pelo arquivo remoto (chave além do `DATABASE_URL`; a recusa de URL com `$` continua, para o `.env.local`) e acrescentar "staging/produção fora do GitHub Actions". `.env.example` não muda (só tem o local).

### Contrato do hook (code.claude.com/docs/en/hooks, consultado em 2026-11-17)

- **Bloquear:** exit 2 + motivo no stderr (é o que a 1.14 usa). JSON no stdout só é lido com exit 0.
- **Perguntar ao PO:** exit 0 com `{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"…"}}`. "`ask` prompts the user to confirm." No modo `auto`: "a PreToolUse hook's `ask` normally sends the tool call to the permission prompt, and the classifier doesn't decide it." A doc **não** descreve `ask` em `bypassPermissions`, por isso o `deny` nesse modo (e em `dontAsk`).
- **Skill:** "A `PreToolUse` hook matching the `Skill` tool fires only when Claude calls the tool, but typing `/skillname` directly bypasses `PreToolUse`." O `tool_input` da Skill tem `skill` (ex.: `"bmad-bmm-code-review"`) e `args` (formato visto nos transcripts).
- **Entrada:** `permission_mode` ∈ `default`, `plan`, `acceptEdits`, `auto`, `dontAsk`, `bypassPermissions`. `Read`: `file_path` (sempre absoluto). `Grep`: `pattern`, `path`, `glob`, `output_mode`. `Write`/`Edit`/`MultiEdit`: `file_path`.
- **Matcher:** só letras e `|` = nomes exatos (`Skill` casa só a ferramenta Skill).

### Por que `ask` e não ler a última mensagem do PO (viabilidade do AC do épico)

O épico deixou para o `create-story` decidir como reconhecer "comando `/bmad-…` ou confirmação explícita". Transcripts reais analisados (sem copiar conteúdo):

- Mensagens do PO são entradas `type: "user"` com `origin.kind: "human"` e sem `isMeta`. Comandos aparecem como `<command-name>/bmad-…</command-name>`; a expansão do comando é uma entrada `isMeta: true`; resultados de ferramenta são `type: "user"` com blocos `tool_result`.
- Como o comando digitado nunca passa pelo hook de Skill, **toda** chamada da Skill vista pelo hook é iniciativa do Claude. Resta distinguir "confirmação explícita" no texto livre ("sim, troca a base para staging e roda o code review", "pode", "1"), o que é heurística frágil: falso positivo libera, falso negativo trava sem saída (o Claude pergunta, o PO diz "sim", e a Skill continua bloqueada).
- O `ask` transforma a confirmação em um clique do PO na janela nativa: determinístico, sem ler o transcript, cobre o caso real (o PO veria a janela e recusaria). Custo: quando o PO já pediu em texto, confirma mais uma vez.

### Detecção no `Bash` (Task 1, histórico: removida pela Task 8)

- Dividir por trecho com o `SEGMENT_SPLIT` da 1.14 (exportar; não duplicar). Tokens por espaço e `unquote` por token (`"npm` → `npm`), como em `writeDestinations`.
- Comando do trecho: primeiro token depois de pular `NOME=valor` (regex `^[A-Za-z_][A-Za-z0-9_]*=`); comparar o **basename** com a lista de executores do AC 2(a). `cd` não importa aqui: o nome do arquivo basta.
- Migrate: algum token igual a `db:migrate` ou terminado em `migrate.ts`; env remoto: token `--env` seguido de `staging|production`, ou `--env=staging|production`.
- Nomes de arquivo (b) e hosts (c): regex sobre o **comando inteiro** (inclui heredocs e strings). Sugestão: `/(?:^|[\s\/=:<('"])\.env\.(?:migrate\.(?:staging|production)|(?:staging|production)\.local)(?=$|[\s'"`;|&)>])/` e `/(?:^|[\s\/=:<('"])\.env[^\s'"`;|&)]*[*?[]/`; hosts: `/[a-z0-9-]+\.pooler\.supabase\.com\b/i` e `/\b[a-z0-9-]+\.supabase\.co\b/i` (com subdomínio; `supabase.com` sozinho, como no texto "docs do supabase.com", passa).
- `supabase` (d): basename `supabase`, ou `npx supabase`; bloquear `link`, `--linked`, `--db-url=` / `--db-url`, e `db push|pull|dump` sem `--local`. `start`, `stop`, `status`, `db reset` (sem `--linked`) passam: são o banco local (`package.json`: `db:start`, `db:reset:local`).
- **Atenção ao heredoc:** `\n` divide trechos, então uma linha `npx tsx scripts/migrate.ts --env staging` dentro de um heredoc é tratada como execução. Para criar fixtures e testes com esses textos, use a ferramenta `Write`, nunca `cat <<EOF`/`python3 - <<EOF` (a 1.14 já tropeçou em heredoc na Task 6.2).
- **Atenção ao commit e à PR desta story:** a mensagem e a descrição vão citar `.env.migrate.*` e hosts. Com o hook ativo, `git commit -m "…"` e `gh pr create --body "…"` com esses textos são bloqueados (as regras (b) e (c) valem para o comando inteiro). Escrever o texto num arquivo do scratchpad com `Write` e usar `git commit -F <arquivo>` / `gh pr create --body-file <arquivo>`. Pelo mesmo motivo, `git check-ignore .env.migrate.staging` é bloqueado: conferir o `.gitignore` com outro nome do padrão (ex.: `git check-ignore -v .env.migrate.x`).

### Arquitetura e padrões a seguir (escopo reduzido)

- **TDD obrigatório** (project-context, Testing Rules): teste antes, vermelho registrado no Debug Log, depois implementação. Vale para a Task 7 (`migrate-env.test.ts`) e a Task 9 (teste do `settings.json`).
- `scripts/lib/migrate-env.ts` continua **sem I/O** (funções puras; quem lê `process.env` e arquivos é o `scripts/migrate.ts`). A função nova recebe o `processEnv` por parâmetro, como `isGithubActions`.
- **Sem segredos em log:** mensagens citam ambiente, host e porta, nunca a URL (`describeTarget` já faz isso).
- Mensagens e documentação em português. `ESLint` cobre `scripts/` e `.claude/hooks/`.
- Não mudam: `.github/workflows/ci.yml`, `drizzle.config.ts`, `next.config.ts` (só a mensagem que vem do `legacyEnvFilesError`), `.claude/commands/`, os hooks `bmad-story-guard`/`bmad-skill-guard`. `.claude/settings.local.json` (pessoal) não é versionado nem alterado.
- Fora do escopo (Stories 1.16 e 3.5): app em container, versão do Node, jobs `app-container`/`reset-database`. Fora do escopo do Claude: apagar ou conferir os `.env.migrate.*` da máquina (ações P1/P2 do PO; o Claude não lê esses arquivos).

### Aprendizados da Story 1.14 (anterior)

- O hook novo só vale depois que a sessão o carrega: a 1ª tentativa da Task 6.2 da 1.14 não bloqueou por isso. Por isso a Task 6.2 desta story usa só comandos que não fazem mal se o hook ainda não estiver ativo.
- Citar um caminho dentro de um heredoc liberou/afetou a decisão do guard na 1.14; aqui o efeito é o contrário (bloqueio). Fixtures e testes pela ferramenta `Write`.
- O code review da 1.14 achou variações que escapavam (`>|`, `--in-place`, `cd … &&`, `~`/`$VAR`): cobrir aqui as variações equivalentes (`--env=`, `cd scripts && npx tsx migrate.ts`, caminho com `./`, aspas, prefixo `VAR=valor`).
- Dogfooding: rodar o próprio `check-story-process` nesta story antes do `review` (a 1.14 descobriu um falso positivo assim).
- Fixtures sintéticas: nunca copiar trechos do transcript real (dados privados). Esta story não precisa de fixture de transcript: os hooks novos não leem o transcript.

### Aprendizados das 5 rodadas de code review desta story (2026-11-17)

- Lista de bloqueio sobre o texto do shell não converge: cada rodada achou formas novas (subshell, chaves, globs, `rg -g`, nomes gerados em tempo de execução). Por isso o escopo reduzido protege na origem; **não** reintroduzir análise de shell para compensar os limites do `deny` (eles ficam documentados).
- Testes reais na sessão só com comandos inofensivos se a proteção falhar (padrão mantido na Task 12.2).
- Hooks e permissões são carregados no início da sessão: depois de mudar o `settings.json`, o PO revisa em `/hooks`/`/permissions` antes do teste real.
- Commitar e conferir o CI depois de cada leva de mudanças (follow-ups das rodadas 2 e 4 pediram isso); o job `migrations` já falhou uma vez por infraestrutura (`Data limit exceeded` no registro de imagens): refazer o job antes de investigar o código.

### Git intelligence (2026-12-01)

- Branch `feat/1-15-pedir-permissao-e-proteger-bancos-remotos`, PR #54 aberta para `staging`. Últimos commits: `49ed2ca` (5ª rodada e HALT), `41ab85f`, `fdd5684` (follow-ups 3ª/4ª), `b16acb7`, `be7c0bb`. `staging` ainda em `2152903` (1.13).
- Mudanças do correct course (ainda não commitadas na branch quando esta story foi ajustada): `epics.md`, `sprint-status.yaml`, `sprint-change-proposal-2026-12-01.md`. Entram na PR #54 junto com esta story.

### Git intelligence (2026-11-17, histórico)

- Últimos commits em `main`/`staging`: `2152903` Story 1.13 (#51, migrate por ambiente, `.env.migrate.*`), `4d347f2` Story 1.14 (#53, hook e `bmad-process`), `5a68463` correct course do desvio (#52). Padrão: português, prefixo convencional (`feat:`, `fix:`, `docs:`, `ci:`), **sem** `Co-Authored-By` e PR **sem** "Generated with Claude Code" (preferência do PO).
- Branch atual: `feat/1-15-pedir-permissao-e-proteger-bancos-remotos`, a partir de `staging` com a 1.13 e a 1.14. PR para `staging`.
- A 1.13 já trocou os nomes (`ENV_FILES`, `LEGACY_ENV_FILES` em `scripts/lib/migrate-env.ts`); os arquivos `.env.migrate.*` existem na máquina do PO. Não reutilizar o `migrate-env.ts` no hook (é TS; o hook é `.mjs` puro): repetir os quatro nomes no guard, com comentário apontando para `ENV_FILES`/`LEGACY_ENV_FILES`.

### Project Structure Notes

- Escopo reduzido (2026-12-01):
  - Removidos: `.claude/hooks/remote-db-guard.mjs`, `scripts/bmad/remote-db-guard.mjs`, `scripts/bmad/remote-db-guard.test.ts`.
  - Alterados: `scripts/lib/migrate-env.ts`, `scripts/lib/migrate-env.test.ts`, `scripts/lib/next-env-files.test.ts`, `scripts/migrate.ts`, `scripts/bmad/guard-hooks.test.ts`, `scripts/bmad/story-guard.mjs` (Decisão 2), `.claude/settings.json`, `CLAUDE.md`, `README.md`, `docs/deploy-producao.md`, `_bmad-output/project-context.md`, `_bmad-output/planning-artifacts/architecture.md`, `.gitignore`.
  - Ficam: `.claude/hooks/bmad-skill-guard.mjs`, `scripts/bmad/skill-guard.mjs`, `scripts/bmad/skill-guard.test.ts`, os arquivos da 1.14.
- `epics.md` e `sprint-status.yaml` não mudam nesta story: já foram ajustados pelo correct course de 2026-12-01.
- Versão de 2026-11-17 (histórico): novos `remote-db-guard`/`skill-guard` e entrypoints; `story-guard.mjs` passou a exportar `SEGMENT_SPLIT` e `unquote`.

### References

- [Source: _bmad-output/planning-artifacts/sprint-change-proposal-2026-12-01.md#4.2, #4.5, #4.6, #4.8]
- [Source: _bmad-output/planning-artifacts/epics.md#Story-1.15] (ACs ajustados em 2026-12-01) e #Story-1.13 (correção)
- [Source: scripts/lib/migrate-env.ts] (`isGithubActions`, `resolveDatabaseUrl`, `checkTarget`, `LEGACY_ENV_FILES`, `ENV_FILES`)
- [Source: .github/workflows/ci.yml#deploy-migrations]
- [Source: code.claude.com/docs/en/permissions] (sintaxe de `Bash(…)`, regras de MCP, wrappers ignorados, `deny` em `bypassPermissions`; consultado em 2026-12-01)
- [Source: _bmad-output/planning-artifacts/sprint-change-proposal-2026-11-16.md#Proposta-1]
- [Source: _bmad-output/planning-artifacts/sprint-change-proposal-2026-11-17.md#4.6]
- [Source: _bmad-output/planning-artifacts/epics.md#Story-1.15] e "Regras de Processo"
- [Source: _bmad-output/implementation-artifacts/1-14-protecoes-do-processo-bmad.md] (hook, padrão de testes, Task 6.2)
- [Source: scripts/bmad/story-guard.mjs] (`SEGMENT_SPLIT`, `unquote`, `writeDestinations`)
- [Source: scripts/lib/migrate-env.ts] (`ENV_FILES`, `LEGACY_ENV_FILES`, `parseMigrateArgs` aceita `--env x` e `--env=x`)
- [Source: code.claude.com/docs/en/hooks] (PreToolUse decision control, `ask` no modo auto, Skill e `/skillname`; consultado em 2026-11-17)

## Decisões do PO na criação (a confirmar)

### Escopo reduzido (create-story de 2026-12-01)

1. **Lista do `permissions.deny` (AC 3):** a lista de Dev Notes inclui, além do texto da proposta, as variantes `npx supabase …` e `npx vercel …` (o `deny` não atravessa `npx`, e o `supabase` do projeto é dependência local, chamada por `npx`). MCP da Vercel: só as 3 ferramentas que **leem** variáveis (`get_project_env`, `filter_project_envs`, `get_shared_env_var`).
2. **`story-guard.mjs` (Task 8.3):** voltar `SEGMENT_SPLIT` e `unquote` a não exportados, como antes da 1.15 (só o guard removido os importava). Alternativa: deixar os `export` (sem efeito).
3. **Sem `Read(...)` no `deny`:** a proposta protege na origem (os arquivos deixam de existir, P1/P2); um `Read(./.env.migrate.*)` seria lista de bloqueio para um arquivo que não deve existir.
4. **Opcional, fora do texto da proposta:** incluir `.env.migrate.staging`/`.env.migrate.production` na recusa do `next.config.ts`/`db:migrate` (como os nomes antigos), com a mensagem "apague". Torna a P1 verificável pelo próprio app, mas faz o `next build`/`npm run dev` do PO falhar até ele apagar os arquivos. **Recomendação: não incluir** (a P1 é do PO antes do merge, e a story fica no escopo aprovado), salvo pedido do PO. **Decisão do PO (2026-12-01, no create-story): não incluir.**

### Versão de 2026-11-17 (confirmadas pelo PO; 2, 3 e 4 superadas pelo correct course de 2026-12-01)

1. **Critério da Skill (AC 4):** em vez de interpretar a última mensagem do PO, o hook pede a confirmação nativa (`ask`) em toda Skill BMAD chamada pelo Claude; em `bypassPermissions`/`dontAsk`, bloqueia. Motivo na seção "Por que `ask`".
2. **Ferramentas de arquivo (AC 3):** o épico fala só do `Bash`; o `Read` do `.env.migrate.*` expõe a mesma URL. Incluídos `Read`, `Grep`, `Write`, `Edit`, `MultiEdit`.
3. **Além do épico (AC 2(c) e (d)):** hosts remotos do Supabase e CLI `supabase` remoto, porque a regra "Bancos remotos" cita clientes SQL e o caso real incluiu uma consulta de leitura em staging.
4. **Falso positivo aceito:** buscas que citam os nomes dos arquivos (ex.: `grep -rn .env.migrate.staging docs/`) são bloqueadas; use `env\.migrate`. Documentado nos limites.

## Dev Agent Record

### Agent Model Used

Claude Opus 5.5 (claude-opus-5-5)

### Debug Log References

- Task 1.1/2.1 (vermelho, com stubs que só exportam as funções): `npx vitest run scripts/bmad/remote-db-guard.test.ts scripts/bmad/skill-guard.test.ts` → `Test Files 2 failed (2)`, `Tests 82 failed | 50 passed (132)` (os 50 que passaram são os casos "permitido", que o stub atende). Antes dos stubs: `Cannot find module './remote-db-guard.mjs'` / `'./skill-guard.mjs'`. Exemplos: `× caso real: bmad-bmm-code-review em modo auto recebe ask (nunca passa direto)`, `× modo bypassPermissions → deny`.
- Task 1.4 (verde): `remote-db-guard.test.ts` 108/108. Task 2.3 (verde): `skill-guard.test.ts` 24/24.
- Task 3.3 (vermelho): `guard-hooks.test.ts` → `Tests 9 failed (9)` (entrypoints inexistentes, `settings.json` sem os hooks novos). Verde: `scripts/bmad` 224/224.
- Task 6.1: `npx tsc --noEmit` apontou `tool_name` fora do tipo JSDoc de `decideSkill` no teste; corrigido o `@param` (sem desligar checagem) → 0 erros. `npm run lint` 0 avisos. `npx vitest run` 151 arquivos, 1501 testes ok. Testes da 1.14 (`story-guard`, `story-guard-hook`, `check-story-process`): 83/83. `npx next build` ok.
- Task 6.2 (sessão real, depois de o PO abrir `/hooks` e a sessão recarregar os hooks): `npx tsx scripts/nao-existe/migrate.ts --env staging` → bloqueado (`PreToolUse:Bash hook error: … remote-db-guard.mjs: Comandos em bancos remotos são do PO: roda o migrate em staging. Passe o comando para o PO rodar.`); `test -f .env.migrate.staging` → bloqueado (`… cita .env.migrate.staging …`); `npm run db:status` e `cat README.md` → passaram; Skill `bmad-help` (PO avisado antes) → abriu a confirmação nativa e o PO recusou ("funcionou"). `Read` do arquivo de banco remoto não foi usado no teste, como manda a story.
- Task 6.3: PR #54 para `staging`; CI verde (`ci`, `Processo BMAD (stories alteradas)`, `Migrations do zero`; `Migrations no banco do ambiente` pulado, como esperado em PR).
- Follow-ups do code review (vermelho): `npx vitest run scripts/bmad/remote-db-guard.test.ts` → `Tests 16 failed | 125 passed (141)`; ex.: `× bloqueia: (npx tsx scripts/migrate.ts --env staging)`, `× bloqueia: npx supabase@latest db push`, `× bloqueia: cat .env.migrate.{staging,production}`, `× bloqueia: echo x >.env.migrate.staging`. Verde: 141/141.
- Follow-ups (validação): `npx tsc --noEmit` 0 erros; `npm run lint` 0 avisos; `npx vitest run` 151 arquivos, 1534 testes ok; testes da 1.14: 83/83; `npx next build` ok. Sessão real: `echo $(npx tsx scripts/nao-existe/migrate.ts --env staging)` → bloqueado (`Comandos em bancos remotos são do PO: roda o migrate em staging.`).
- Follow-ups da 2ª rodada (vermelho): `npx vitest run scripts/bmad/remote-db-guard.test.ts scripts/bmad/skill-guard.test.ts` → `Tests 32 failed | 176 passed (208)`; ex.: `× bloqueia: if true; then npx tsx scripts/migrate.ts --env staging; fi`, `× bloqueia: sleep 1 & npx tsx scripts/migrate.ts --env staging`, `× bloqueia: E=staging; npx tsx scripts/migrate.ts --env $E`, `× bloqueia: npx tsx scripts/migrate.ts --env staging>out.log`, `× bloqueia: cat .env.migrate.sta"ging"`, `× bloqueia: supabase --workdir . db push`, `× qualquer skill BMAD (agentes, plugins) → ask: BMAD-help`. Verde: `scripts/bmad` 300/300.
- Follow-ups da 2ª rodada (validação): `npx tsc --noEmit` 0 erros; `npm run lint` 0 avisos; `npx vitest run` 151 arquivos, 1577 testes ok; testes da 1.14: 83/83; `npx next build` ok. Sessão real: `if true; then npx tsx scripts/nao-existe/migrate.ts --env staging; fi` → bloqueado (`Comandos em bancos remotos são do PO: roda o migrate em staging.`).
- Follow-ups da 2ª rodada (commit e CI): `be7c0bb` (follow-ups da 1ª e da 2ª rodada) no push da PR #54; CI verde (`ci`, `Processo BMAD (stories alteradas)`, `Migrations do zero`; `Migrations no banco do ambiente` pulado, como esperado em PR). `check-story-process` local: "Processo BMAD ok."
- Follow-ups da 3ª rodada (vermelho): `npx vitest run scripts/bmad/remote-db-guard.test.ts scripts/bmad/skill-guard.test.ts` → `Tests 48 failed | 236 passed (284)`; ex.: `× bloqueia: grep -rn DATABASE_URL .`, `× bloqueia: rg --no-ignore DATABASE_URL`, `× bloqueia: npx tsx scripts/migrate --env staging`, `× bloqueia: npx tsx scripts/migrate.ts --env stag\ing`, `× bloqueia: cat {README.md,.env.migrate.production}`, `× bloqueia: cat .[e]nv.migrate.staging`, `× bloqueia: supabase gen types typescript --project-id abcdefgh`, `× deny usa o nome normalizado: " BMAD-help"`. Casos do `Grep` acrescentados depois (`glob: '.*staging'` etc.): `remote-db-guard.test.ts` → `Tests 47 failed | 209 passed (256)`. Verde: `scripts/bmad` 381/381.
- Follow-ups da 3ª rodada (validação): `npx tsc --noEmit` 0 erros; `npm run lint` 0 avisos; `npx vitest run` 151 arquivos, 1658 testes ok; testes da 1.14: 83/83; `npx next build` ok; `check-story-process` local: "Processo BMAD ok.". Sessão real: `grep -rn <texto inexistente> .` → bloqueado (`busca recursiva que alcança os arquivos de banco remoto …`); `npx tsx scripts/nao-existe/migrate --env staging` → bloqueado (`roda o migrate em staging`); `test -f .[e]nv.migrate.staging` → bloqueado (`cita um glob que alcança .env.migrate.staging`); `grep -rn <texto inexistente> scripts/bmad` → passou.
- Follow-ups da 4ª rodada (vermelho): `npx vitest run scripts/bmad/remote-db-guard.test.ts` (com `-t` excluindo os 4 casos de chaves exponenciais, que travariam o guard antigo por 2^25+ alternativas) → `Tests 28 failed | 268 passed | 4 skipped (300)`; ex.: `× bloqueia: rg -g '*staging' DATABASE_URL`, `× bloqueia: rg --iglob '*STAGING' DATABASE_URL`, `× bloqueia: git grep --untracked --no-exclude-standard DATABASE_URL`, `× bloqueia: git grep --no-index DATABASE_URL`, `× bloqueia: shopt -s dotglob; cat *staging`, `× bloqueia: GLOBIGNORE=x; cat *staging`, `× bloqueia Grep {"pattern":"DATABASE_URL","glob":"*staging"}`, `× Grep com glob em subdiretório do cwd passa; na raiz ou fora dela, bloqueia`. Verde: `scripts/bmad` 425/425 (inclusive `{a,b}`×40 decidido em menos de 1 s).
- Follow-ups da 4ª rodada (validação): `npx tsc --noEmit` 0 erros; `npm run lint` 0 avisos; `npx vitest run` 151 arquivos, 1702 testes ok; testes da 1.14: 83/83; `npx next build` ok. Sessão real: `rg -g '*staging' <texto inexistente>` → bloqueado (`busca recursiva que alcança os arquivos de banco remoto …`); `git grep --no-index <texto inexistente>` → bloqueado (mesmo motivo); `rg -g '*.ts' -c <texto inexistente> scripts/bmad` → passou. A ferramenta `Grep` não estava disponível na sessão: o caso dela fica coberto pelos testes.
- Follow-ups da 4ª rodada (commit e CI): `fdd5684` (follow-ups da 3ª e da 4ª rodada) no push da PR #54. 1ª execução: `ci` e `Processo BMAD (stories alteradas)` verdes; `Migrations do zero` falhou por infraestrutura (`error from registry: Data limit exceeded` ao baixar a imagem do Postgres do Supabase, antes de qualquer migration). Job refeito (`gh run rerun --failed`): verde. `Migrations no banco do ambiente` pulado, como esperado em PR.
- Escopo reduzido, Task 7.1 (vermelho): `npx vitest run scripts/lib/migrate-env.test.ts` → `Tests 14 failed | 55 passed (69)`; ex.: `× recusa staging e produção fora do GitHub Actions, com a mensagem do job e do "Re-run"` (`TypeError: checkRemoteMigrateAllowed is not a function`), `× caso real de 2026-11-16: CI=true e DATABASE_URL no shell não liberam staging`, `× só o local tem arquivo: staging e produção não têm arquivo local` (`expected '.env.migrate.staging' to be undefined`), `× staging/produção fora do CI nunca resolvem URL (nem do shell, nem de arquivo)`, `× com arquivo antigo, cita o nome e pede para apagar`. Verde (Task 7.4): `npx vitest run scripts/lib` 71/71; `npx tsc --noEmit` 0 erros.
- Escopo reduzido, Task 8 (vermelho): `guard-hooks.test.ts` → `Tests 1 failed | 5 passed (6)` (`× não registra mais o remote-db-guard`). Verde depois de tirar a entrada do `settings.json` e apagar os três arquivos; `story-guard.mjs` restaurado igual a `origin/staging` (sem os `export`); testes da 1.14: 83/83. Ao editar o teste com heredoc, o guard ainda carregado bloqueou o comando (o texto citava o migrate remoto): a edição foi feita por script no scratchpad.
- Escopo reduzido, Task 9.1 (vermelho): `guard-hooks.test.ts` → `Tests 1 failed | 6 passed (7)` (`× permissions.deny tem exatamente a lista da story`, `TypeError: Cannot read properties of undefined (reading 'deny')`). Verde: `scripts/bmad` 123/123.
- Escopo reduzido, Task 12.1: `npx tsc --noEmit` 0 erros; `npm run lint` 0 avisos; `npx vitest run` 150 arquivos, 1401 testes ok (antes 1702: saíram os testes do `remote-db-guard`); `npx next build` ok; `check-story-process` local: "Processo BMAD ok.".
- Escopo reduzido, Task 12.2 (sessão real): logo depois de gravar o `permissions.deny`, as 3 ferramentas do MCP da Vercel (`get_project_env`, `filter_project_envs`, `get_shared_env_var`) saíram da lista de ferramentas da sessão (o `deny` vale sem reiniciar). `supabase link --help` → `Permission to use Bash with command supabase link --help has been denied.`; `npx supabase db push --help` → negado da mesma forma; `npm run db:status` → passou (exit 0). `npm run db:migrate -- --env staging`: quando o Claude tentou, o classificador do modo auto negou (`[Unauthorized Access]`, coerente com "Bancos remotos" do `CLAUDE.md`); o PO rodou no terminal dele, depois da P1 → `Migration cancelada: staging só recebe migration pelo job deploy-migrations do CI (GitHub Actions). Para reaplicar, use "Re-run" do job no GitHub.`, código diferente de 0.
- Escopo reduzido, Task 12.3: `cff22f4` no push da PR #54 (depois de `32ed0c4`, correct course, e `e4f80b5`, create-story); CI verde: `ci`, `Processo BMAD (stories alteradas)`, `Migrations do zero (pooler em modo transação)`; `Migrations no banco do ambiente` pulado, como esperado em PR (run 46763757846).
- Follow-ups da 6ª rodada, `vercel pull` (vermelho): `npx vitest run scripts/bmad/guard-hooks.test.ts` → `Tests 1 failed | 6 passed (7)` (`× permissions.deny tem exatamente a lista da story`). Verde depois de acrescentar as 2 regras: 7/7.
- Follow-ups da 6ª rodada, ordem do `migrate.ts` (teste novo `scripts/migrate.test.ts`, só lê o código-fonte): o código já estava na ordem certa, então o vermelho veio de uma mutação temporária (bloco da recusa movido para depois do `legacyEnvFilesError`, por script no scratchpad) → `Tests 3 failed | 5 passed (8)` (`× recusa o remoto antes de legacyEnvFilesError`, `× recusa o remoto antes de existsSync`, `× sai com código 1 quando a recusa vem, antes de seguir`). `migrate.ts` restaurado com `git checkout` → 8/8.
- Follow-ups da 6ª rodada, mensagens do `parseMigrateArgs` (vermelho): `npx vitest run scripts/lib/migrate-env.test.ts` → `Tests 2 failed | 69 passed (71)` (`× mensagem de argumento solto não sugere o remoto pela máquina local`, `× mensagem de opção desconhecida …`). Verde: 71/71.
- Follow-ups da 6ª rodada (validação): `npx tsc --noEmit` 0 erros; `npm run lint` 0 avisos; `npx vitest run` 151 arquivos, 1411 testes ok (antes 1401); `npx next build` ok. CI de `1f999c6` conferido antes dos follow-ups: verde (`ci`, `Processo BMAD (stories alteradas)`, `Migrations do zero`; `Migrations no banco do ambiente` pulado, run 46764286380).
- Follow-ups da 6ª rodada (commit e CI): `e35286c` no push da PR #54; CI verde: `ci`, `Processo BMAD (stories alteradas)`, `Migrations do zero (pooler em modo transação)`; `Migrations no banco do ambiente` pulado, como esperado em PR (run 46766165744). `check-story-process` local: "Processo BMAD ok.".

### Completion Notes List

- 2026-11-17 (create-story): Ultimate context engine analysis completed - comprehensive developer guide created. Criada pelo workflow `create-story` invocado pelo PO, a partir da Proposta 1 do correct course de 2026-11-16 e do 4.6 do correct course de 2026-11-17.
- 2026-11-17 (dev-story): o PO confirmou as 4 "Decisões do PO na criação" antes da implementação.
- Guard de bancos remotos (`scripts/bmad/remote-db-guard.mjs`): `classifyRemoteAccess`/`evaluateRemote`/`invalidInputDecision`, puras e sem transcript. No `Bash`, divide os trechos com o `SEGMENT_SPLIT` da 1.14 e tira as aspas com o `unquote` (agora exportados); pula `VAR=valor` e compara o basename do executor; detecta migrate com `--env x`/`--env=x` remoto e o CLI `supabase` remoto (inclusive via `npx`/`bunx`/`pnpm exec`). Nomes dos quatro arquivos, globs `.env*` e hosts do Supabase por regex no comando inteiro. `Read`/`Write`/`Edit`/`MultiEdit` pelo basename do `file_path`; `Grep` por `path` e `glob` (`.env` no início de um segmento do glob, inclusive `**/.env*`). Os motivos nunca repetem o comando.
- Guard de Skill (`scripts/bmad/skill-guard.mjs`): `decideSkill` → `ask` para skill BMAD (aceita `/` inicial e prefixo de plugin) em qualquer modo, menos `bypassPermissions`/`dontAsk` (`deny`); skill que não é BMAD → `none`. Modo desconhecido → `ask` (mais seguro que liberar).
- Entrypoints finos em `.claude/hooks/` (stdin → decisão; o de Skill imprime o JSON `ask` com exit 0) e registro no `.claude/settings.json` com `node` e `timeout: 10`, mantendo o hook da 1.14.
- `CLAUDE.md` com "Quem conduz", "Bancos remotos", primeiro item de "Processo BMAD" ajustado e "Limites das proteções" com os hooks novos; README (tabela e frase de abertura) e `project-context.md` ("Git & Branching").
- Testes: 108 (remote-db-guard) + 24 (skill-guard) + 9 (integração dos entrypoints e `settings.json`). Hooks testados de verdade na sessão (Task 6.2).
- 2026-11-17 (dev-story, follow-ups do code review):
  - ✅ Resolved review finding [High]: subshell escapava das regras (a)/(d). `classifyCommand` confere o trecho inteiro **e** cada pedaço separado por `(`, `)`, `$(` e crase (`SUBSHELL_SPLIT`); manter o trecho inteiro preserva casos já bloqueados, como `npx tsx $(pwd)/scripts/migrate.ts --env staging`. `SEGMENT_SPLIT` da 1.14 intocado.
  - ✅ Resolved review finding [High]: `supabase@<versão>` (npx/bunx/pnpm dlx) reconhecido como CLI (`isSupabase`).
  - ✅ Resolved review finding [Medium]: `{` incluído no `ENV_GLOB_RE` (expansão de chaves).
  - ✅ Resolved review finding [Medium]: `>` incluído no lookbehind do `ENV_FILE_RE` e do `ENV_GLOB_RE` (`>.env…`, `>>.env…`, `&>.env…`).
  - ✅ Resolved review finding [Medium]: 20 casos novos de bloqueio e 7 de permissão no `it.each` (TDD, vermelho no Debug Log).
  - ✅ Resolved review finding [Low]: falso positivo com aspas **documentado** (não corrigido) em "Limites das proteções" do `CLAUDE.md`, com a saída `git commit -F`/`gh pr create --body-file`; corrigir exigiria um analisador de shell próprio no lugar do `SEGMENT_SPLIT` reutilizado (Task 1.2). Teste fixa o comportamento.
  - ✅ Resolved review finding [Low]: subcomandos do CLI `supabase` que usam o projeto linkado documentados nos limites; teste fixa o comportamento.
  - ✅ Resolved review finding [Low]: prefixos `sudo`/`command`/`nice`/`exec` documentados nos limites; teste fixa o comportamento. O README não mudou: a frase de limites continua apontando para o `CLAUDE.md` (Dev Notes, "Limites a documentar").
- 2026-11-17 (dev-story, follow-ups da 2ª rodada do code review):
  - ✅ Resolved review finding [High]: palavras-chave do shell e `&` simples. `segmentTokens` pula `then`, `do`, `else`, `elif`, `{`, `!` e também `if`, `while`, `until` (mesmo problema: `if npx tsx … --env production; then`), misturados com `VAR=valor`. `classifyCommand` divide cada trecho também por `&` simples (`BACKGROUND_SPLIT`, sem `&&`, `&>`, `>&`); o `SEGMENT_SPLIT` da 1.14 continua intocado.
  - ✅ Resolved review finding [Medium]: valor do `--env` que começa por `$` (`$e`, `$E`, `"${E}"`) é tratado como remoto, com o motivo "roda o migrate com --env vindo de variável" (sem repetir o comando).
  - ✅ Resolved review finding [Medium]: valor do `--env` cortado em `<`, `>`, `&`, `|` antes de comparar (`staging>out.log`, `staging&`, `--env=production>>log`).
  - ✅ Resolved review finding [Medium]: `ENV_FILE_RE`/`ENV_GLOB_RE` conferidos também no comando sem aspas e sem `\` (`.env.migrate.sta"ging"`, `".env.migrate."staging`, `.env.migrate.stag\ing`, `.e"nv"*`).
  - ✅ Resolved review finding [Medium]: CLI `supabase`: `link` e `db` seguido de `push|pull|dump` procurados em qualquer posição dos argumentos (`supabase --workdir . db push`, `npx -p supabase supabase db push`); `--local` continua liberando. 30 casos novos de bloqueio e 10 de permissão no `it.each` (TDD, vermelho no Debug Log).
  - ✅ Resolved review finding [Low]: `isBmadSkill` aplica `trim()` e `toLowerCase()` antes de comparar; 5 casos novos no `skill-guard.test.ts`.
- 2026-11-17 (dev-story, follow-ups da 3ª rodada do code review):
  - ✅ Resolved review finding [High]: busca recursiva **bloqueada** (não só documentada). `searchReason` reconhece `grep`/`egrep`/`fgrep` com `-r`/`-R`/`--recursive`/`--dereference-recursive`/`-d recurse`, `rgrep`, e `rg` com `-u`/`-.`/`--unrestricted`/`--hidden`/`--no-ignore*`, inclusive atrás de `timeout`/`env`/`xargs`…; separa opções (com valor) e caminhos no estilo getopt, e bloqueia sem caminho ou com caminho que alcança a raiz (`.`, `./`, `..`, absoluto, `~`, `$…`, chaves). Subdiretório relativo (`src`, `.github`) passa. Limites (`find … -exec`, `git grep --no-index`, `cd .. && grep -r x caderninho`) documentados no `CLAUDE.md`; linha do README atualizada.
  - ✅ Resolved review finding [High]: `MIGRATE_RE` aceita `migrate` com ou sem extensão (`.ts`, `.mts`, `.cjs`, `.js`…) e o `db:migrate`.
  - ✅ Resolved review finding [Medium]: valor do `--env` sem `\` antes de comparar (`stag\ing`); valor começando por crase é dinâmico, como o `$` (motivo "roda o migrate com --env vindo de variável ou comando").
  - ✅ Resolved review finding [Medium]: nomes dentro de chaves resolvidos pela regra de globs (item abaixo), com expansão de chaves própria (aninhadas, fora de aspas).
  - ✅ Resolved review finding [Medium]: regra de globs com `shellWords` (aspas e `\` tornam o caractere literal, como no shell), `expandBraces` e `globRegex` (`*`, `?`, `[…]`, `[!…]`; nome com `.` inicial só casa com glob que começa por `.`), testados contra `REMOTE_ENV_FILES` pelo último segmento do caminho. Não usei `path.matchesGlob`: no Node 22.16 ele imprime `ExperimentalWarning`. Mesma regra aplicada ao `glob` da ferramenta `Grep`. Falsos positivos evitados e testados: `grep -n ".*" README.md`, `sed -n 's/.*//p'`, `rm -rf .next/*`, `ls src/{client,server}`.
  - ✅ Resolved review finding [Low]: CLI `supabase` com `--project-ref`/`--project-id` (com espaço ou `=`) **bloqueado**, junto de `--linked`/`--db-url`; `CLAUDE.md` atualizado.
  - ✅ Resolved review finding [Low]: `bmadSkillName` devolve o nome normalizado, usado nas mensagens de `deny` e de `ask`.
  - ✅ Resolved review finding [Low]: `F=.env.migrate; cat $F.staging` documentado em "Limites das proteções"; teste fixa o comportamento.
- 2026-11-17 (dev-story, follow-ups da 4ª rodada do code review):
  - ✅ Resolved review finding [High]: `rg -g|--glob|--iglob` com glob positivo que alcança os arquivos é **bloqueado** (sem caminho ou com caminho que alcança a raiz). `ripgrepGlobTarget` avalia o glob com a semântica do ripgrep: sem a regra do `.` inicial, `**` (inclusive `**/` casando zero diretórios), `/` inicial ancorando na raiz, `\` escapando, chaves, `!` inicial excluindo (não alcança), `--iglob` e `--glob-case-insensitive` sem diferenciar maiúsculas. `globRegex` ganhou o modo `ripgrep`; a regra do shell continua para os globs do `Bash`.
  - ✅ Resolved review finding [High]: ferramenta `Grep` com `glob` usa a mesma semântica do ripgrep (`*staging`, `*`, `**/*staging`, `*.{staging,production}`, `*.local` bloqueados). Com `path` num subdiretório do `cwd` da sessão (entrada `cwd` do hook, novo 3º parâmetro opcional de `classifyRemoteAccess`) passa; sem `cwd`, `path` é tratado como raiz. Justificativa do limite "`Grep` sem `glob`" reescrita no `CLAUDE.md`.
  - ✅ Resolved review finding [Medium]: expansão de chaves com orçamento de `MAX_BRACE_ALTERNATIVES` (1000) por chamada, compartilhado entre os globs do `Bash`, do `rg` e da ferramenta `Grep`; acima dele, bloqueia ("expansão de chaves grande demais para conferir"). Teste de desempenho com `{a,b}`×40 abaixo de 1 s.
  - ✅ Resolved review finding [Medium]: `git grep` com `--no-index` (sem `--exclude-standard`) ou `--untracked`/`--no-index` com `--no-exclude-standard` **bloqueado** sem caminho ou sobre a raiz (pula opções globais do git, como `--no-pager` e `-C x`); `git grep --untracked`, `--no-index --exclude-standard` e `--no-index … src` passam. `git grep --no-index` saiu da lista "Não cobre" do `CLAUDE.md`.
  - ✅ Resolved review finding [Low]: `shopt -s dotglob`, `-O dotglob`, `GLOBIGNORE=` e `setopt globdots` **bloqueados**; `shopt -s nullglob` e `echo GLOBIGNORE` passam.
  - ✅ Resolved review finding [Low]: follow-ups da 3ª e da 4ª rodada commitados (`fdd5684`), push na PR #54 e CI conferido de novo (verde; um job refeito por falha de infraestrutura do registro de imagens).
  - ✅ Resolved review finding [Low]: limite do `cd` reescrito no `CLAUDE.md` ("busca recursiva depois de um `cd` para fora do projeto, que o hook não acompanha", com os dois exemplos); teste fixa `cd / && grep -rn … home/x/caderninho`.
- 2026-11-17 (dev-story, follow-ups da 5ª rodada do code review):
  - ✅ Resolved review finding [Medium]: proposta levada ao PO. Decisão do PO: **correct course antes** dos demais follow-ups da 5ª rodada (`/bmad-bmm-correct-course`, a ser invocado pelo PO), porque um controle no nível do sistema (arquivos `.env.migrate.*` fora da pasta do repositório ou sandbox do Claude Code) pode mudar o que vale a pena corrigir no hook. O dev-story parou (HALT) com os outros 6 itens da 5ª rodada pendentes; nenhum código foi alterado.
- 2026-12-01 (create-story, escopo reduzido): Ultimate context engine analysis completed - comprehensive developer guide created. Aplicada a 4.2 do correct course de 2026-12-01 (comando `/bmad-bmm-create-story 1-15` digitado pelo PO): ACs 1, 2, 3, 5, 6, 7, 8 reescritos e AC 9 novo; Tasks 7–12 novas; os 6 follow-ups abertos da 5ª rodada fechados como obsoletos; decisões de criação do escopo reduzido listadas para o PO confirmar. Status continua `in-progress` (4.2).
- 2026-12-01 (dev-story, escopo reduzido): o PO confirmou as decisões de criação 1–3 (a 4, "não incluir", no create-story) e a P1/P2 ("localmente tem apenas o .env.local e .env.example").
  - Migrate remoto só no CI (AC 2): `checkRemoteMigrateAllowed(env, processEnv)` pura em `migrate-env.ts`, chamada em `migrate.ts` logo depois do `parseMigrateArgs`, antes do `legacyEnvFilesError`, de qualquer leitura e da conexão. `envFileFor` devolve arquivo só para `local`; `resolveDatabaseUrl` no remoto usa só a variável do job (fora do CI recusa com a mesma mensagem); `checkTarget` sem origem cita a variável do CI no remoto. Saíram `ENV_FILES` remoto, `LEGACY_RENAMES` e `checkEnvFileKeys`; `legacyEnvFilesError` pede para apagar. `drizzleKit*`, `next.config.ts` e o CI sem mudança.
  - `remote-db-guard` removido (AC 5): hook, lógica, testes e registro; `guard-hooks.test.ts` exige que ele não esteja registrado. `story-guard.mjs` igual a `staging` (Decisão 2).
  - `permissions.deny` (AC 3): 13 regras no `.claude/settings.json`, conferidas por teste (igualdade sem ordem).
  - `CLAUDE.md` ("Bancos remotos" e "Limites das proteções" curtos), README, `docs/deploy-producao.md`, `project-context.md`, arquitetura (4.5a) e `.gitignore` sem caminho manual de migration remota; emergência = "Re-run" do job (AC 1, 7, 9).
  - Testes: 14 novos/reescritos em `migrate-env.test.ts`, 2 em `guard-hooks.test.ts`, `next-env-files.test.ts` reduzido ao controle do `.env.production.local`. Validação real na sessão (Task 12.2) no Debug Log.
- 2026-12-01 (dev-story, follow-ups da 6ª rodada do code review): o PO decidiu os dois itens Medium antes da implementação (incluir `vercel pull` no `deny`; secret ausente no CI fica para uma story futura).
  - ✅ Resolved review finding [Medium]: `Bash(vercel pull *)` e `Bash(npx vercel pull *)` no `permissions.deny` (15 regras), no teste e na linha do README; "Limites das proteções" do `CLAUDE.md` cita o `vercel pull` e documenta que `supabase projects api-keys` não é negado (decisão do PO: só documentar). A lista de Dev Notes e o texto do AC 3 não foram alterados (o dev-story não mexe nessas seções): a lista vigente é a do `settings.json` e do teste.
  - ✅ Resolved review finding [Medium]: decisão do PO (2026-12-01): o `ci.yml` não muda nesta story; o secret ausente no `deploy-migrations` (hoje aviso e saída 0) fica para uma story futura ou correct course, a pedido do PO.
  - ✅ Resolved review finding [Low]: `scripts/migrate.test.ts` confere, pelo código-fonte sem comentários, que `checkRemoteMigrateAllowed` vem depois do `parseMigrateArgs` e antes de `legacyEnvFilesError`, `existsSync`, `readFileSync`, `resolveDatabaseUrl`, `postgres` e `migrate`, com `process.exit(1)` entre a recusa e o resto. Nunca executa o migrate remoto (Task 12.5).
  - ✅ Resolved review finding [Low]: mensagens de argumento desconhecido citam `--env local` e "Staging e produção só pelo CI (job deploy-migrations)." no lugar de `--env <local|staging|production>`.
  - ✅ Resolved review finding [Low]: `migrate.ts` decide se lê arquivo pelo `envFileFor(args.env)`, a mesma regra do `migrate-env.ts`.
  - ✅ Resolved review finding [Low]: follow-ups commitados (`e35286c`), push na PR #54 e CI conferido de novo (verde).
- 2026-12-01 (code-review, 7ª rodada, opção 1 "corrigir automaticamente", escolhida pelo PO):
  - [Medium] AC 3 e Dev Notes (lista do `deny`, "Limites a documentar", linha do README) alinhados às 15 regras implementadas com a decisão do PO (`vercel pull`).
  - [Low] `envFilePath(env, rootDir)` volta a receber o ambiente e devolve `undefined` para staging/produção (mesma regra do `envFileFor`); `migrate.ts` chama só o `envFilePath`. Testes: 2 em `migrate-env.test.ts` (vermelho: `Tests 2 failed | 70 passed (72)`; verde).
  - [Low] `scripts/migrate.test.ts`: limites do teste documentados e caso novo conferindo `if (!<resultado>.ok) { … process.exit(1)` da recusa. Verde no código original (9/9); com a condição invertida por mutação temporária, `× a saída depende da recusa …` (`Tests 1 failed | 8 passed (9)`); `migrate.ts` restaurado.
  - [Low] Mensagem do argumento solto: "Fora do CI, só o local (npm run db:migrate -- --env local)." (vermelho: `Tests 1 failed | 72 passed (73)`; verde).
  - Validação: `npx tsc --noEmit` 0 erros; `npm run lint` 0 avisos; `npx vitest run` 151 arquivos, 1414 testes ok; `npx next build` ok.

### File List

Em relação a `staging` (escopo reduzido; `.claude/hooks/remote-db-guard.mjs`, `scripts/bmad/remote-db-guard.mjs` e `scripts/bmad/remote-db-guard.test.ts` foram criados em 2026-11-17 e apagados pela Task 8; `scripts/bmad/story-guard.mjs` voltou igual a `staging`):

- `.claude/hooks/bmad-skill-guard.mjs` (novo)
- `.claude/settings.json`
- `scripts/bmad/skill-guard.mjs` (novo)
- `scripts/bmad/skill-guard.test.ts` (novo)
- `scripts/bmad/guard-hooks.test.ts` (novo)
- `scripts/lib/migrate-env.ts`
- `scripts/lib/migrate-env.test.ts`
- `scripts/lib/next-env-files.test.ts`
- `scripts/migrate.ts`
- `scripts/migrate.test.ts` (novo, code review 6ª rodada)
- `CLAUDE.md`
- `README.md`
- `docs/deploy-producao.md`
- `.gitignore`
- `_bmad-output/project-context.md`
- `_bmad-output/planning-artifacts/architecture.md`
- `_bmad-output/planning-artifacts/epics.md` (correct course 2026-12-01)
- `_bmad-output/planning-artifacts/sprint-change-proposal-2026-12-01.md` (novo, correct course)
- `_bmad-output/implementation-artifacts/1-15-pedir-permissao-e-proteger-bancos-remotos.md`
- `_bmad-output/implementation-artifacts/sprint-status.yaml`

## Senior Developer Review (AI)

- **Revisor:** Vitorcastilho (workflow `code-review`, Claude Opus 5.5), 2026-12-01, 7ª rodada (escopo reduzido).
- **Resultado:** Aprovada (Approve). ACs 1–9 implementados; File List igual ao git (20 arquivos em relação a `staging`); CI da PR #54 verde no HEAD revisado (`3d5f0f4`).
- **Achados:** 0 High, 1 Medium, 3 Low, todos corrigidos nesta rodada (opção 1, escolhida pelo PO): AC 3/Dev Notes alinhados ao `deny` com `vercel pull`; `envFilePath` com o ambiente; teste de ordem do `migrate.ts` com a condição da recusa e limites documentados; mensagem do argumento solto.
- **Fica para depois (decisão do PO na 6ª rodada):** secret ausente no `deploy-migrations` (aviso e saída 0) em story futura ou correct course; `supabase projects api-keys` só documentado nos limites.
- **Checklist visual/DS:** não se aplica (story sem UI).

## Change Log

- 2026-11-17: Story criada pelo `create-story` (comando do PO); decisões de criação listadas para confirmação do PO.
- 2026-11-17: Implementação pelo `dev-story`: hooks `remote-db-guard` e `bmad-skill-guard` com TDD, `CLAUDE.md` (Quem conduz, Bancos remotos, limites), README e project-context.
- 2026-11-17: Code review (`/bmad-bmm-code-review 1-15`, comando do PO): 2 High, 3 Medium, 3 Low; o PO escolheu criar action items ("Review Follow-ups (AI)"). Status → in-progress.
- 2026-11-17: Addressed code review findings - 8 items resolved (Date: 2026-11-17). `dev-story` (comando do PO): subshell/crases, `supabase@<versão>`, chaves e `>` colado no `remote-db-guard` com TDD; 3 limites documentados no `CLAUDE.md`. Status → review.
- 2026-11-17: Code review, 2ª rodada (`/bmad-bmm-code-review 1-15`, comando do PO): 1 High, 4 Medium, 2 Low; o PO escolheu criar action items ("Review Follow-ups (AI)", 2ª rodada). Status → in-progress.
- 2026-11-17: Addressed code review findings - 7 items resolved (Date: 2026-11-17). `dev-story` (comando do PO), 2ª rodada: palavras-chave do shell e `&` simples, `--env` com variável ou colado a redirecionamento, nomes `.env.migrate.*` montados com aspas/`\`, subcomando do `supabase` em qualquer posição e nome da Skill normalizado, com TDD; commit, push e CI da PR #54 conferido de novo. Status → review.
- 2026-11-17: Code review, 3ª rodada (`/bmad-bmm-code-review 1-15`, comando do PO): 2 High, 3 Medium, 3 Low; o PO escolheu criar action items ("Review Follow-ups (AI)", 3ª rodada). Status → in-progress.
- 2026-11-17: Addressed code review findings - 8 items resolved (Date: 2026-11-17). `dev-story` (comando do PO), 3ª rodada: busca recursiva (`grep -r`, `rg --no-ignore`…) sobre a raiz, migrate sem extensão, `--env` com `\` ou crase, globs e chaves que alcançam os arquivos (Bash e `Grep`), `supabase --project-ref|--project-id` e nome normalizado nas mensagens da Skill, com TDD; limites no `CLAUDE.md` e linha do README. Status → review.
- 2026-11-17: Code review, 4ª rodada (`/bmad-bmm-code-review 1-15`, comando do PO): 2 High, 2 Medium, 3 Low; o PO escolheu criar action items ("Review Follow-ups (AI)", 4ª rodada). Status → in-progress.
- 2026-11-17: Addressed code review findings - 7 items resolved (Date: 2026-11-17). `dev-story` (comando do PO), 4ª rodada: globs do `rg -g|--glob|--iglob` e da ferramenta `Grep` com a semântica do ripgrep, limite de 1000 alternativas na expansão de chaves, `git grep --no-index`/`--untracked --no-exclude-standard`, `dotglob`/`GLOBIGNORE`/`globdots` bloqueados, com TDD; limites do `CLAUDE.md` (`Grep` sem `glob`, `cd` para fora do projeto); commit, push e CI da PR #54 conferido de novo. Status → review.
- 2026-11-17: Code review, 5ª rodada (`/bmad-bmm-code-review 1-15`, comando do PO): 1 High, 3 Medium, 3 Low; o PO escolheu criar action items ("Review Follow-ups (AI)", 5ª rodada). Status → in-progress.
- 2026-11-17: `dev-story` (comando do PO), 5ª rodada: item "Abordagem no limite" levado ao PO; HALT para correct course.
- 2026-12-01: Correct course (`sprint-change-proposal-2026-12-01.md`, aprovado pelo PO): migrate remoto só no CI, `remote-db-guard` trocado por `permissions.deny`, Story 1.16 nova.
- 2026-12-01: Escopo reduzido aplicado pelo `create-story` (comando do PO): ACs, Tasks 7–12, Dev Notes e decisões de criação; 6 follow-ups da 5ª rodada fechados como obsoletos. Status continua in-progress.
- 2026-12-01: `dev-story` (comando do PO), escopo reduzido: migrate remoto só no GitHub Actions (TDD), `remote-db-guard` removido, `permissions.deny` com teste, `CLAUDE.md` e documentação sem caminho manual de migration remota; testes reais na sessão; commit, push e CI da PR #54 verdes. Status → review.
- 2026-12-01: Code review, 6ª rodada (`/bmad-bmm-code-review 1-15`, comando do PO), escopo reduzido: ACs 1–9 implementados; 0 High, 2 Medium, 4 Low; o PO escolheu criar action items ("Review Follow-ups (AI)", 6ª rodada). Status → in-progress.
- 2026-12-01: Addressed code review findings - 6 items resolved (Date: 2026-12-01). `dev-story` (comando do PO), 6ª rodada: `vercel pull` no `permissions.deny` (decisão do PO), teste da ordem da recusa em `scripts/migrate.ts`, mensagens do `parseMigrateArgs` sem o remoto local e `envFileFor` no `migrate.ts`, com TDD; secret ausente no CI deixado para uma story futura (decisão do PO); commit, push e CI da PR #54 verdes. Status → review.
- 2026-12-01: Code review, 7ª rodada (`/bmad-bmm-code-review 1-15`, comando do PO): 0 High, 1 Medium, 3 Low; o PO escolheu corrigir automaticamente: AC 3 e Dev Notes alinhados ao `deny` com `vercel pull`, `envFilePath` com o ambiente, teste de ordem do `migrate.ts` com a condição da recusa, mensagem do argumento solto, com TDD. Aprovada. Status → done.
