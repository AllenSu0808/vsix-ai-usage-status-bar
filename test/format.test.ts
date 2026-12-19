import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeSeverity, formatReset, formatSegment, formatTooltipMarkdown } from '../src/format';
import type { Provider, ProviderUsage } from '../src/types';

const NOW = Date.parse('2026-12-08T00:00:00Z');
const at = (ms: number): string => new Date(NOW + ms).toISOString();
const claude: Provider = { id: 'claude', label: 'Claude', icon: 'ai-usage-claude', color: '#D97757', fetchUsage: async () => ({ status: 'error', message: '' }) };
const ok = (used: number, resetMs: number): ProviderUsage => ({
  status: 'ok',
  fiveHour: { usedPercent: used, resetsAt: at(resetMs) },
  sevenDay: null,
});

test('formatReset：時分、分鐘、天數與已過期', () => {
  assert.equal(formatReset(at(90 * 60_000), NOW), '1h 30m');
  assert.equal(formatReset(at(45 * 60_000), NOW), '45m');
  assert.equal(formatReset(at(30_000), NOW), '1m');
  assert.equal(formatReset(at(3 * 86_400_000 + 2 * 3_600_000), NOW), '3d 2h');
  assert.equal(formatReset(at(-1000), NOW), '');
  assert.equal(formatReset(null, NOW), '');
});

test('formatSegment：成功、錯誤、讀取中', () => {
  assert.equal(formatSegment(claude, ok(72.4, 90 * 60_000), NOW), 'Claude 72% 1h 30m');
  assert.equal(formatSegment(claude, { status: 'error', message: 'x' }, NOW), 'Claude --');
  assert.equal(formatSegment(claude, undefined, NOW), 'Claude …');
  const noReset: ProviderUsage = { status: 'ok', fiveHour: { usedPercent: 0, resetsAt: null }, sevenDay: null };
  assert.equal(formatSegment(claude, noReset, NOW), 'Claude 0%');
});

test('formatSegment：showLabel = false 時不顯示名稱', () => {
  assert.equal(formatSegment(claude, ok(72.4, 90 * 60_000), NOW, false), '72% 1h 30m');
  assert.equal(formatSegment(claude, undefined, NOW, false), '…');
});

test('computeSeverity：取最大 5 小時用量，忽略錯誤', () => {
  assert.equal(computeSeverity([ok(10, 1), ok(69, 1)]), 'normal');
  assert.equal(computeSeverity([ok(10, 1), ok(70, 1)]), 'warning');
  assert.equal(computeSeverity([ok(85, 1), { status: 'error', message: '' }]), 'error');
  assert.equal(computeSeverity([undefined]), 'normal');
});

test('formatTooltipMarkdown：錯誤訊息會跳脫 Markdown 字元', () => {
  const md = formatTooltipMarkdown([{ provider: claude, usage: { status: 'error', message: 'a|b' } }], NOW, undefined);
  assert.ok(md.includes('a\\|b'));
  assert.ok(md.includes('$(ai-usage-claude) Claude'));
});

test('formatTooltipMarkdown：details 列在主列下方', () => {
  const usage: ProviderUsage = {
    status: 'ok',
    fiveHour: null,
    sevenDay: null,
    details: [
      {
        name: 'Claude and GPT models',
        fiveHour: { usedPercent: 40, resetsAt: at(45 * 60_000) },
        sevenDay: { usedPercent: 0, resetsAt: null },
      },
    ],
  };
  const md = formatTooltipMarkdown([{ provider: claude, usage }], NOW, undefined);
  assert.ok(md.includes('└ Claude and GPT models | **40%** 45m | **0%** 未開始計時 |'));
});
