# Caderninho — regras para o Claude Code

## Processo BMAD (obrigatório)
Este projeto é desenvolvido com agentes e workflows BMAD. O Claude nunca assume o processo por conta própria.

- Criar story → `/bmad-bmm-create-story`. Implementar → `/bmad-bmm-dev-story`.
  Revisar → `/bmad-bmm-code-review`. Mudar o rumo → `/bmad-bmm-correct-course`.
  Sempre invocados de verdade (comando digitado pelo PO ou, com o sim dele, ferramenta Skill)
  e seguidos pelo `workflow.xml`, nunca "imitando o formato".
- Se um pedido implicar criar, implementar, revisar ou alterar story fora de um workflow
  em andamento, PARE e pergunte qual workflow usar. Nunca escolha um atalho em silêncio.
- Não pular passos nem checklists de um workflow. Se um passo parecer não se aplicar, pergunte.
- Arquivos de story e `sprint-status.yaml` só são alterados por um workflow BMAD.

## Quem conduz
- O PO conduz o processo. O Claude nunca invoca um workflow ou agente BMAD, nem começa
  a próxima etapa, por iniciativa própria: pergunta "posso assumir?" e espera o sim.
  Aviso de estado ("voltou para review", "merge feito") não é pedido de execução.
- Com um agente BMAD ativo, o Claude mantém a persona até o PO encerrar o agente.
- O escopo de uma opção de workflow é o que o workflow diz; ampliar exige perguntar.

## Bancos remotos
- Operação em staging/produção (migration, reset, cópia de base) só pelo CI, com os secrets do repositório.
  Não existe credencial de banco remoto na máquina local, e o Claude não cria nem busca uma
  (`vercel env pull`, variáveis da Vercel pelo MCP, `supabase link`).
- O Claude nunca executa comandos contra staging ou produção, nem "só para testar" ou "só leitura".
  Se uma operação remota for necessária, o Claude descreve o workflow do CI para o PO disparar.

## Git
- Desenvolvimento só em branches na pasta principal do projeto, trocando com `git switch`.
  Nunca usar `git worktree` nem cópias do repositório em outras pastas: o PO acompanha pelo VS Code.
- Antes de trocar de branch, conferir `git status`; havendo mudanças do PO, perguntar.

## Limites das proteções
As regras acima têm três camadas (Stories 1.14 e 1.15): este arquivo; os hooks `PreToolUse`
(`.claude/settings.json` → `.claude/hooks/`): `bmad-story-guard.mjs`, que bloqueia escrita em
stories e no `sprint-status.yaml` fora do workflow BMAD permitido, e `bmad-skill-guard.mjs`, que
pede a confirmação do PO antes de o Claude invocar uma skill BMAD; o `permissions.deny` do
`.claude/settings.json`; e o job de CI `bmad-process`.
Elas não cobrem tudo:

- O hook só reconhece no `Bash` os padrões de escrita conhecidos (`>`, `>>`, `>|`, `tee`, `cp`, `mv`,
  `sed -i`/`--in-place`, `perl -i`, `truncate`, `rm`, `git checkout|restore|mv|rm`, `python`/`node`
  citando o arquivo), acompanhando `cd` dentro do próprio comando. Outras formas (ex.: `awk -i`,
  `dd`, `rsync`, troca de branch com a story alterada) não são detectadas.
- A leitura do `workflow.yaml` pelo menu de um agente BMAD conta como invocação enquanto o
  agente estiver ativo, ou seja, até um workflow ser invocado direto (comando ou Skill).
- Entradas de subagentes não liberam escrita; o hook olha só a sessão principal.
- O hook considera o último workflow invocado até outro ser invocado (não sabe quando um
  workflow terminou). Neste intervalo, valem as regras deste arquivo.
- Bancos remotos: a proteção principal é não haver credencial local. O `permissions.deny` do
  `.claude/settings.json` nega `supabase link`, `supabase db push|pull|dump`, `vercel env pull`,
  `vercel pull` e as ferramentas do MCP da Vercel que leem variáveis; ele casa pelo começo do comando,
  então formas indiretas (`npx supabase@x …`, prefixos como `sudo`/`env`) não são cobertas. Também não
  nega `supabase projects api-keys` (devolve a `service_role` key se houver `supabase login`).
- Skill BMAD: o hook pede confirmação a cada invocação pela ferramenta Skill; o comando digitado
  pelo PO não passa por ele. Em `bypassPermissions`/`dontAsk`, bloqueia. Não vê o Claude "assumindo"
  uma etapa sem a Skill (ex.: seguir um `workflow.yaml` lido sem agente): a Camada 1 e o hook da
  1.14 cobrem.
- Sem proteção de branch (plano gratuito do GitHub), o CI vermelho avisa mas não bloqueia o merge.
