import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseClaudeCredentials, parseClaudeUsage } from '../src/providers/claude';
import { findLastRateLimits, isAuthError, parseCodexSnapshot, pickCodexSnapshot } from '../src/providers/codex';
import { parseAgyUsage, pickAgyGroup, parseAgyGroups } from '../src/providers/antigravity';
import { toIsoTime } from '../src/util/json';

const NOW = Date.parse('2026-12-08T00:00:00Z');

test('Claude：utilization 視為百分比，優先使用 precise 值', () => {
  const usage = parseClaudeUsage({
    five_hour: { utilization: 3.0, utilization_precise: 2.3, resets_at: '2026-12-08T00:10:00.889908+00:00' },
    seven_day: { utilization: 1.0, resets_at: '2026-12-11T08:00:00+00:00' },
  });
  assert.equal(usage.status, 'ok');
  if (usage.status !== 'ok') return;
  assert.equal(usage.fiveHour?.usedPercent, 2.3);
  // 原專案會把 1.0 誤判為比例而顯示 100%，這裡必須維持 1%
  assert.equal(usage.sevenDay?.usedPercent, 1);
  assert.equal(usage.fiveHour?.resetsAt, '2026-12-08T00:10:00.889Z');
});

test('Claude：沒有任何視窗時回傳錯誤', () => {
  assert.equal(parseClaudeUsage({}).status, 'error');
});

test('Claude：解析憑證', () => {
  const oauth = parseClaudeCredentials(JSON.stringify({ claudeAiOauth: { accessToken: 'abc', expiresAt: 123 } }));
  assert.deepEqual(oauth, { accessToken: 'abc', expiresAt: 123 });
  assert.equal(parseClaudeCredentials('{}'), undefined);
  assert.equal(parseClaudeCredentials('not json'), undefined);
});

test('Codex：app-server 回應優先取 codex 快照', () => {
  const result = {
    rateLimits: { primary: { usedPercent: 1 } },
    rateLimitsByLimitId: {
      other: { primary: { usedPercent: 99 } },
      codex: { primary: { usedPercent: 42, resetsAt: 1796700000 }, secondary: { usedPercent: 10 } },
    },
  };
  const usage = parseCodexSnapshot(pickCodexSnapshot(result), NOW);
  assert.equal(usage.status, 'ok');
  if (usage.status !== 'ok') return;
  assert.equal(usage.fiveHour?.usedPercent, 42);
  assert.equal(usage.fiveHour?.resetsAt, new Date(1796700000 * 1000).toISOString());
});

test('Codex：session 檔中重置時間已過的視窗歸零', () => {
  const lines = [
    '{"type":"event_msg","payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":10}}}}',
    '{"type":"event_msg","payload":{"type":"token_count","rate_limits":{"primary":{"used_percent":58.0,"resets_at":1787919151},"secondary":{"used_percent":40,"resets_at":1999999999}}}}',
    '{"type":"response_item","payload":{}}',
  ].join('\n');
  const usage = parseCodexSnapshot(findLastRateLimits(lines), NOW);
  assert.equal(usage.status, 'ok');
  if (usage.status !== 'ok') return;
  assert.deepEqual(usage.fiveHour, { usedPercent: 0, resetsAt: null });
  assert.equal(usage.sevenDay?.usedPercent, 40);
});

test('Codex：辨識登入錯誤', () => {
  assert.ok(isAuthError('GET https://chatgpt.com/backend-api/wham/usage failed: 401 Unauthorized'));
  assert.ok(!isAuthError('connection reset'));
});

const AGY_OUTPUT = JSON.stringify({
  status: 'SUCCESS',
  command: {
    data: {
      groups: [
        {
          name: 'Gemini Models',
          buckets: [
            { window: 'weekly', remaining_fraction: 0.9, reset_time: '2026-12-14T20:05:41Z' },
            { window: '5h', remaining_fraction: 0.35, reset_time: '2026-12-08T00:30:00Z' },
          ],
        },
        {
          name: 'Claude and GPT models',
          buckets: [
            { window: 'weekly', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' },
            { window: '5h', remaining_fraction: 1, reset_time: '1970-01-01T00:00:00Z' },
          ],
        },
      ],
    },
  },
});

test('Antigravity：remaining_fraction 換算為已用百分比，1970 視為未知', () => {
  const groups = parseAgyGroups(JSON.parse(AGY_OUTPUT));
  assert.equal(groups.length, 2);
  assert.equal(Math.round(groups[0]!.fiveHour!.usedPercent), 65);
  assert.equal(Math.round(groups[0]!.sevenDay!.usedPercent), 10);
  assert.equal(groups[1]!.fiveHour?.resetsAt, null);
});

test('Antigravity：auto 取 5 小時用量最高的群組，關鍵字可指定群組', () => {
  const groups = parseAgyGroups(JSON.parse(AGY_OUTPUT));
  assert.equal(pickAgyGroup(groups, 'auto')?.name, 'Gemini Models');
  assert.equal(pickAgyGroup(groups, 'claude')?.name, 'Claude and GPT models');
  assert.equal(pickAgyGroup(groups, 'no-such')?.name, 'Gemini Models');
});

test('Antigravity：非 SUCCESS 狀態回傳錯誤', () => {
  assert.equal(parseAgyUsage('{"status":"ERROR","response":"not logged in"}', 'auto').status, 'error');
  assert.equal(parseAgyUsage('garbage', 'auto').status, 'error');
  assert.equal(parseAgyUsage(AGY_OUTPUT, 'auto').status, 'ok');
});

test('toIsoTime：秒、毫秒、ISO 與 epoch 0', () => {
  assert.equal(toIsoTime(1796700000), toIsoTime(1796700000000));
  assert.equal(toIsoTime('1970-01-01T00:00:00Z'), null);
  assert.equal(toIsoTime(null), null);
});
