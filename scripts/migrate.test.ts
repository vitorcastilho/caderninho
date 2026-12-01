import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from 'vitest';

// Story 1.15, AC 2 (code review 6ª rodada): o `db:migrate` recusa staging e
// produção fora do GitHub Actions **antes** de ler qualquer arquivo `.env` ou
// conectar. A recusa em si é testada pela função pura `checkRemoteMigrateAllowed`
// (`lib/migrate-env.test.ts`); aqui fica a ordem das chamadas no script. O
// teste lê o código-fonte e nunca executa `scripts/migrate.ts` com
// `--env staging|production` (Task 12.5).
//
// Limites (code review 7ª rodada): é uma conferência de posição no texto, não
// de fluxo. Pega a troca de ordem das chamadas e a condição da recusa invertida
// ou trocada; não pega um nome de função citado num comentário no fim de uma
// linha de código (só comentários de linha inteira e de bloco são removidos —
// tirar `//…` do fim da linha apagaria `postgresql://` dentro de strings).
const SOURCE = readFileSync(join(process.cwd(), 'scripts', 'migrate.ts'), 'utf8')
  // Sem comentários: o cabeçalho cita `--env staging` e os nomes das funções.
  .replace(/\/\*[\s\S]*?\*\//g, '')
  .replace(/^\s*\/\/.*$/gm, '');

function firstCall(name: string): number {
  const index = SOURCE.search(new RegExp(`\\b${name}\\(`));
  expect(index, `chamada de ${name}( não encontrada em scripts/migrate.ts`).toBeGreaterThanOrEqual(0);
  return index;
}

describe('scripts/migrate.ts — ordem da recusa do remoto', () => {
  it('chama checkRemoteMigrateAllowed logo depois do parseMigrateArgs', () => {
    expect(firstCall('checkRemoteMigrateAllowed')).toBeGreaterThan(firstCall('parseMigrateArgs'));
  });

  it.each(['legacyEnvFilesError', 'existsSync', 'readFileSync', 'resolveDatabaseUrl', 'postgres', 'migrate'])(
    'recusa o remoto antes de %s',
    (later) => {
      expect(firstCall('checkRemoteMigrateAllowed')).toBeLessThan(firstCall(later));
    },
  );

  it('sai com código 1 quando a recusa vem, antes de seguir', () => {
    const check = firstCall('checkRemoteMigrateAllowed');
    const exit = SOURCE.indexOf('process.exit(1)', check);

    expect(exit).toBeGreaterThan(check);
    expect(exit).toBeLessThan(firstCall('legacyEnvFilesError'));
  });

  it('a saída depende da recusa (if (!<resultado>.ok)), não de outra condição', () => {
    const block = SOURCE.slice(firstCall('checkRemoteMigrateAllowed'), firstCall('legacyEnvFilesError'));
    const result = /const (\w+) = checkRemoteMigrateAllowed\(/.exec(SOURCE)?.[1];

    expect(result).toBeDefined();
    expect(block).toMatch(new RegExp(`if \\(!${result}\\.ok\\) \\{[\\s\\S]*?process\\.exit\\(1\\)`));
  });
});
