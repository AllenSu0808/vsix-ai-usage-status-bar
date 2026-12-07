import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseClaudeCliUsage, parseResetText } from '../src/providers/claude';
import { quoteWindowsArg } from '../src/util/exec';

// 2026/12/08 04:00（台北時間）
const NOW = Date.parse('2026-12-07T20:00:00Z');

const cliOutput = (result: string, isError = false): string =>
  JSON.stringify({ type: 'result', subtype: 'success', is_error: isError, local_command: 'usage', result });

const SAMPLE = [
  'You are currently using your subscription to power your Claude Code usage',
  '',
  'Current session: 7% used · resets Dec 8, 8:10am (Asia/Taipei)',
  'Current week (all models): 5% used · resets Dec 11, 4pm (Asia/Taipei)',
  'Current week (Sonnet only): 60% used · resets Dec 11, 4pm (Asia/Taipei)',
  '',
  "What's contributing to your usage?",
  '  50%  Trim CLAUDE.md · 5k tokens per request',
].join('\n');

test('Claude CLI：解析 session 與 all models 週額度', () => {
  const usage = parseClaudeCliUsage(cliOutput(SAMPLE), NOW);
  assert.equal(usage.status, 'ok');
  if (usage.status !== 'ok') return;
  assert.deepEqual(usage.fiveHour, { usedPercent: 7, resetsAt: '2026-12-08T00:10:00.000Z' });
  // 不可誤取 Sonnet only 或下方「50%」貢獻度行
  assert.deepEqual(usage.sevenDay, { usedPercent: 5, resetsAt: '2026-12-11T08:00:00.000Z' });
});

test('Claude CLI：錯誤與無訂閱資料', () => {
  assert.equal(parseClaudeCliUsage(cliOutput('Not logged in · Please run /login', true), NOW).status, 'error');
  assert.equal(parseClaudeCliUsage(cliOutput('You are using an API key'), NOW).status, 'error');
  assert.equal(parseClaudeCliUsage('garbage', NOW).status, 'error');
});

test('parseResetText：時區換算', () => {
  assert.equal(parseResetText('Dec 8, 8:10am (Asia/Taipei)', NOW), '2026-12-08T00:10:00.000Z');
  assert.equal(parseResetText('Dec 8, 12am (UTC)', NOW), '2026-12-08T00:00:00.000Z');
  assert.equal(parseResetText('Dec 8, 12pm (America/New_York)', NOW), '2026-12-08T17:00:00.000Z');
});

test('parseResetText：跨年、只有時間、相對時間、無法解析', () => {
  // 12 月時看到 1 月的日期，應為明年
  assert.equal(parseResetText('Jan 2, 9am (Asia/Taipei)', NOW), '2027-01-02T01:00:00.000Z');
  // 台北現在 04:00，「3am」已過，應為明天 03:00
  assert.equal(parseResetText('3am (Asia/Taipei)', NOW), '2026-12-08T19:00:00.000Z');
  assert.equal(parseResetText('5am (Asia/Taipei)', NOW), '2026-12-07T21:00:00.000Z');
  assert.equal(parseResetText('in 2h 5m', NOW), new Date(NOW + 125 * 60_000).toISOString());
  assert.equal(parseResetText('soon', NOW), null);
});

test('quoteWindowsArg：含特殊字元的參數加引號並跳脫雙引號', () => {
  assert.equal(quoteWindowsArg('-p'), '-p');
  assert.equal(quoteWindowsArg('{"disableAllHooks":true}'), '"{\\"disableAllHooks\\":true}"');
  assert.equal(quoteWindowsArg('C:\\Program Files\\claude.exe'), '"C:\\Program Files\\claude.exe"');
});
