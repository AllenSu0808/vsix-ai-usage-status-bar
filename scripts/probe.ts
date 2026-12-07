/**
 * 不需啟動 VS Code，直接在終端機測試三個供應商的實際查詢結果。
 * 用法：npm run probe
 */
import { createClaudeProvider } from '../src/providers/claude';
import { createCodexProvider } from '../src/providers/codex';
import { createAntigravityProvider } from '../src/providers/antigravity';
import { formatSegment } from '../src/format';

async function main(): Promise<void> {
  const providers = [
    createClaudeProvider(() => 'claude'),
    createCodexProvider(() => 'codex'),
    createAntigravityProvider(() => 'agy', () => 'auto'),
  ];
  const now = Date.now();
  const results = await Promise.all(providers.map(async (p) => ({ p, usage: await p.fetchUsage() })));
  for (const { p, usage } of results) console.log(p.label, JSON.stringify(usage));
  console.log('\n' + results.map(({ p, usage }) => formatSegment(p, usage, now)).join('  |  '));
}

main().catch((err: unknown) => {
  console.error(err);
  process.exitCode = 1;
});
