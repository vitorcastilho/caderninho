import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, it, expect } from 'vitest';

// Story 1.15 — integração do entrypoint `.claude/hooks/bmad-skill-guard.mjs`
// (recebe o JSON do PreToolUse no stdin) e conferência do `.claude/settings.json`.
// O `remote-db-guard` saiu no correct course de 2026-12-01: bancos remotos são
// protegidos na origem (migrate remoto só no CI) e pelo `permissions.deny`.
const HOOKS = join(process.cwd(), '.claude', 'hooks');

function runHook(file: string, input: unknown) {
  const result = spawnSync('node', [join(HOOKS, file)], {
    input: typeof input === 'string' ? input : JSON.stringify(input),
    encoding: 'utf8',
  });
  return { code: result.status, stderr: result.stderr, stdout: result.stdout };
}

describe('hook bmad-skill-guard (entrypoint)', () => {
  const run = (input: unknown) => runHook('bmad-skill-guard.mjs', input);

  it('Skill BMAD em modo auto: exit 0 com o JSON ask no stdout', () => {
    const r = run({ hook_event_name: 'PreToolUse', tool_name: 'Skill', tool_input: { skill: 'bmad-bmm-code-review', args: '' }, permission_mode: 'auto' });
    expect(r.code).toBe(0);
    expect(r.stderr).toBe('');
    expect(JSON.parse(r.stdout)).toEqual({
      hookSpecificOutput: {
        hookEventName: 'PreToolUse',
        permissionDecision: 'ask',
        permissionDecisionReason:
          'Processo BMAD: o Claude quer invocar bmad-bmm-code-review por conta própria. Confirme só se você pediu esta etapa (CLAUDE.md, "Quem conduz").',
      },
    });
  });

  it('Skill BMAD em bypassPermissions: exit 2 com o motivo no stderr', () => {
    const r = run({ tool_name: 'Skill', tool_input: { skill: 'bmad-help' }, permission_mode: 'bypassPermissions' });
    expect(r.code).toBe(2);
    expect(r.stderr).toContain('Peça ao PO para digitar /bmad-help.');
    expect(r.stdout).toBe('');
  });

  it('Skill que não é BMAD passa com exit 0 e sem saída', () => {
    const r = run({ tool_name: 'Skill', tool_input: { skill: 'simplify' }, permission_mode: 'default' });
    expect(r).toEqual({ code: 0, stderr: '', stdout: '' });
  });

  it('entrada inválida: bloqueia se citar bmad-; senão passa (AC 6)', () => {
    expect(run('{"skill": "bmad-bmm-code-review"').code).toBe(2);
    expect(run('{"skill": "simplify"').code).toBe(0);
  });
});

describe('.claude/settings.json', () => {
  const settings = JSON.parse(readFileSync(join(process.cwd(), '.claude', 'settings.json'), 'utf8'));
  const entries: Array<{ matcher: string; hooks: Array<{ command: string; args: string[]; timeout: number }> }> =
    settings.hooks.PreToolUse;
  const find = (file: string) => entries.find((e) => e.hooks.some((h) => h.args.some((a) => a.endsWith(file))));

  it('mantém o hook da 1.14 e o skill-guard, com node e timeout explícito', () => {
    expect(find('bmad-story-guard.mjs')?.matcher).toBe('Write|Edit|MultiEdit|Bash');
    expect(find('bmad-skill-guard.mjs')?.matcher).toBe('Skill');
    for (const entry of entries) {
      for (const hook of entry.hooks) {
        expect(hook.command).toBe('node');
        expect(hook.timeout).toBeGreaterThan(0);
      }
    }
  });

  it('não registra mais o remote-db-guard (removido no correct course 2026-12-01)', () => {
    expect(find('remote-db-guard.mjs')).toBeUndefined();
    expect(entries).toHaveLength(2);
  });

  // Story 1.15 (AC 3): nega os caminhos que levam à credencial de banco remoto.
  // O `deny` casa pelo começo do comando (inclusive em subcomandos e depois de
  // `VAR=x`/`timeout`), não atravessa `npx` — por isso as variantes explícitas.
  it('permissions.deny tem exatamente a lista da story', () => {
    expect([...settings.permissions.deny].sort()).toEqual(
      [
        'Bash(supabase link *)',
        'Bash(supabase db push *)',
        'Bash(supabase db pull *)',
        'Bash(supabase db dump *)',
        'Bash(npx supabase link *)',
        'Bash(npx supabase db push *)',
        'Bash(npx supabase db pull *)',
        'Bash(npx supabase db dump *)',
        'Bash(vercel env pull *)',
        'Bash(npx vercel env pull *)',
        // Code review 6ª rodada (decisão do PO, 2026-12-01): o `vercel pull`
        // grava em `.vercel/.env.<ambiente>.local` todas as variáveis da Vercel.
        'Bash(vercel pull *)',
        'Bash(npx vercel pull *)',
        'mcp__plugin_vercel_vercel__get_project_env',
        'mcp__plugin_vercel_vercel__filter_project_envs',
        'mcp__plugin_vercel_vercel__get_shared_env_var',
      ].sort(),
    );
  });
});
