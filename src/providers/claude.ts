import * as os from 'node:os';
import type { Provider, ProviderUsage, UsageWindow } from '../types';
import { clampPercent, getString, tryParseJson } from '../util/json';
import { CommandNotFoundError, CommandTimeoutError, runCommand } from '../util/exec';

const CLAUDE_TIMEOUT_MS = 30_000;

/**
 * 以非互動模式執行 Claude Code 內建的 /usage 指令。
 * /usage 是本機指令（local_command），不會呼叫模型、不消耗額度。
 * - --no-session-persistence：不在 ~/.claude/projects 留下 session 檔
 * - --strict-mcp-config：不啟動任何 MCP server，加快速度
 * - disableAllHooks：不觸發使用者與外掛的 hooks
 */
export const CLAUDE_USAGE_ARGS: readonly string[] = [
  '-p',
  '/usage',
  '--output-format',
  'json',
  '--no-session-persistence',
  '--strict-mcp-config',
  '--settings',
  '{"disableAllHooks":true}',
];

const MONTHS: Readonly<Record<string, number>> = {
  jan: 0, feb: 1, mar: 2, apr: 3, may: 4, jun: 5, jul: 6, aug: 7, sep: 8, oct: 9, nov: 10, dec: 11,
};

/** 牆上時間各欄位 */
interface WallTime {
  readonly year: number;
  readonly month: number;
  readonly day: number;
  readonly hour: number;
  readonly minute: number;
}

/** 取得某個時間點在指定時區的牆上時間；時區無效時回傳 undefined */
function getWallTime(epochMs: number, timeZone: string): WallTime | undefined {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
    }).formatToParts(new Date(epochMs));
    const pick = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
    return { year: pick('year'), month: pick('month') - 1, day: pick('day'), hour: pick('hour'), minute: pick('minute') };
  } catch {
    return undefined;
  }
}

/**
 * 將「指定時區的牆上時間」轉為 UTC 毫秒。
 * 先假設為 UTC，再用該時區的實際偏移修正兩次，以涵蓋日光節約時間切換。
 */
export function wallTimeToEpoch(wall: WallTime, timeZone: string | undefined): number {
  const asUtc = Date.UTC(wall.year, wall.month, wall.day, wall.hour, wall.minute);
  if (!timeZone) {
    return new Date(wall.year, wall.month, wall.day, wall.hour, wall.minute).getTime();
  }
  let guess = asUtc;
  for (let i = 0; i < 2; i++) {
    const actual = getWallTime(guess, timeZone);
    if (!actual) return new Date(wall.year, wall.month, wall.day, wall.hour, wall.minute).getTime();
    const actualAsUtc = Date.UTC(actual.year, actual.month, actual.day, actual.hour, actual.minute);
    guess += asUtc - actualAsUtc;
  }
  return guess;
}

/**
 * 解析 /usage 的重置時間文字，回傳 ISO 字串；無法解析回傳 null。
 * 支援格式：
 * - 「Dec 8, 8:10am (Asia/Taipei)」「Dec 11, 4pm (Asia/Taipei)」
 * - 「8:10am (Asia/Taipei)」（未含日期：今天，已過則視為明天）
 * - 「in 2h 5m」（相對時間）
 * 未含年份時取今年，若已過去超過一天則視為明年（跨年情境）。
 */
export function parseResetText(text: string, now: number): string | null {
  const relative = /^in\s+(?:(\d+)\s*d)?\s*(?:(\d+)\s*h)?\s*(?:(\d+)\s*m)?/i.exec(text.trim());
  if (relative && (relative[1] || relative[2] || relative[3])) {
    const ms = (Number(relative[1] ?? 0) * 1440 + Number(relative[2] ?? 0) * 60 + Number(relative[3] ?? 0)) * 60_000;
    return new Date(now + ms).toISOString();
  }

  const match =
    /(?:([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\s*(?:\(([^)]+)\))?/i.exec(text);
  if (!match) return null;
  const [, monthText, dayText, hourText, minuteText, meridiem, timeZoneText] = match;
  const timeZone = timeZoneText?.trim();

  let hour = Number(hourText) % 12;
  if (meridiem?.toLowerCase() === 'pm') hour += 12;
  const minute = Number(minuteText ?? 0);
  const today = (timeZone && getWallTime(now, timeZone)) || getWallTime(now, Intl.DateTimeFormat().resolvedOptions().timeZone);
  if (!today) return null;

  if (monthText && dayText) {
    const month = MONTHS[monthText.toLowerCase()];
    if (month === undefined) return null;
    const day = Number(dayText);
    let epoch = wallTimeToEpoch({ year: today.year, month, day, hour, minute }, timeZone);
    if (epoch < now - 86_400_000) epoch = wallTimeToEpoch({ year: today.year + 1, month, day, hour, minute }, timeZone);
    return new Date(epoch).toISOString();
  }

  let epoch = wallTimeToEpoch({ year: today.year, month: today.month, day: today.day, hour, minute }, timeZone);
  if (epoch <= now) epoch += 86_400_000;
  return new Date(epoch).toISOString();
}

/** 解析單行，例如「Current session: 7% used · resets Dec 8, 8:10am (Asia/Taipei)」 */
function parseLine(text: string, label: RegExp, now: number): UsageWindow | null {
  for (const line of text.split('\n')) {
    if (!label.test(line)) continue;
    const percent = /(\d+(?:\.\d+)?)\s*%\s*used/i.exec(line);
    if (!percent) continue;
    const reset = /resets\s+(.+)$/i.exec(line);
    return {
      usedPercent: clampPercent(Number(percent[1])),
      resetsAt: reset?.[1] ? parseResetText(reset[1], now) : null,
    };
  }
  return null;
}

/** 解析 `claude -p /usage --output-format json` 的輸出 */
export function parseClaudeCliUsage(stdout: string, now: number): ProviderUsage {
  const output = tryParseJson(stdout.trim());
  const result = getString(output, 'result') ?? '';
  const isError = typeof output === 'object' && output !== null && 'is_error' in output && output.is_error === true;
  if (!output || isError) {
    if (/log ?in|auth|credential/i.test(result)) return { status: 'error', message: '尚未登入，請執行 claude 登入' };
    return { status: 'error', message: result ? `claude：${result.slice(0, 120)}` : 'claude /usage 執行失敗' };
  }

  const fiveHour = parseLine(result, /current session/i, now);
  // 週額度優先取「all models」，找不到再取任何「Current week」行
  const sevenDay = parseLine(result, /current week \(all models\)/i, now) ?? parseLine(result, /current week/i, now);
  if (!fiveHour && !sevenDay) {
    // 例如以 API key 登入時沒有訂閱額度可顯示
    return { status: 'error', message: '沒有訂閱用量資料（需以 Claude 訂閱帳號登入）' };
  }
  return { status: 'ok', fiveHour, sevenDay };
}

/** 建立 Claude 供應商：透過 Claude Code CLI 的 /usage 指令查詢 */
export function createClaudeProvider(getCommand: () => string): Provider {
  return {
    id: 'claude',
    label: 'Claude',
    icon: 'ai-usage-claude',
    color: '#D97757',
    async fetchUsage(): Promise<ProviderUsage> {
      try {
        // 在暫存目錄執行，避免載入工作區的專案設定與 CLAUDE.md
        const result = await runCommand(getCommand(), CLAUDE_USAGE_ARGS, CLAUDE_TIMEOUT_MS, { cwd: os.tmpdir() });
        return parseClaudeCliUsage(result.stdout, Date.now());
      } catch (err) {
        if (err instanceof CommandNotFoundError) return { status: 'error', message: '找不到 claude 指令，請確認已安裝並在 PATH 中' };
        if (err instanceof CommandTimeoutError) return { status: 'error', message: 'claude /usage 逾時' };
        return { status: 'error', message: `claude 執行失敗：${err instanceof Error ? err.message : String(err)}` };
      }
    },
  };
}
