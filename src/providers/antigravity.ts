import type { Provider, ProviderUsage, UsageWindow } from '../types';
import { clampPercent, getArray, getNumber, getRecord, getString, tryParseJson, toIsoTime } from '../util/json';
import { CommandNotFoundError, CommandTimeoutError, runCommand } from '../util/exec';

const AGY_TIMEOUT_MS = 20_000;

/** 單一額度群組（例如 Gemini Models、Claude and GPT models） */
export interface AgyGroup {
  readonly name: string;
  readonly fiveHour: UsageWindow | null;
  readonly sevenDay: UsageWindow | null;
}

/** 將 bucket 轉為 UsageWindow；remaining_fraction 是「剩餘比例」，需換算成已用百分比 */
function toWindow(bucket: unknown): UsageWindow | null {
  const remaining = getNumber(bucket, 'remaining_fraction');
  if (remaining === undefined) return null;
  return { usedPercent: clampPercent((1 - remaining) * 100), resetsAt: toIsoTime(getString(bucket, 'reset_time')) };
}

/** 解析 `agy usage --json` 輸出中的各群組 */
export function parseAgyGroups(output: unknown): AgyGroup[] {
  const data = getRecord(getRecord(output, 'command'), 'data');
  return getArray(data, 'groups').map((group) => {
    const buckets = getArray(group, 'buckets');
    const find = (win: string): unknown => buckets.find((b) => getString(b, 'window') === win);
    return {
      name: getString(group, 'name') ?? '(unknown)',
      fiveHour: toWindow(find('5h')),
      sevenDay: toWindow(find('weekly')),
    };
  });
}

/**
 * 依設定挑選要顯示在狀態列的群組。
 * auto：取 5 小時用量最高者（同分取第一個，通常是 Gemini）；
 * 其他值：以名稱關鍵字（不分大小寫）比對，找不到時退回 auto。
 */
export function pickAgyGroup(groups: readonly AgyGroup[], preference: string): AgyGroup | undefined {
  const keyword = preference.trim().toLowerCase();
  if (keyword && keyword !== 'auto') {
    const matched = groups.find((g) => g.name.toLowerCase().includes(keyword));
    if (matched) return matched;
  }
  let best: AgyGroup | undefined;
  for (const group of groups) {
    if (!best || (group.fiveHour?.usedPercent ?? -1) > (best.fiveHour?.usedPercent ?? -1)) best = group;
  }
  return best;
}

/** 將 agy 輸出轉為 ProviderUsage */
export function parseAgyUsage(stdout: string, preference: string): ProviderUsage {
  const output = tryParseJson(stdout);
  const status = getString(output, 'status');
  if (status !== 'SUCCESS') {
    const detail = getString(output, 'response')?.trim();
    return { status: 'error', message: detail ? `agy：${detail.slice(0, 120)}` : 'agy usage 執行失敗，請確認已登入' };
  }
  const groups = parseAgyGroups(output);
  const picked = pickAgyGroup(groups, preference);
  if (!picked) return { status: 'error', message: 'agy 沒有回傳額度群組' };
  // 其他群組（例如 Claude and GPT models）列在 tooltip 明細中
  const details = groups.filter((g) => g !== picked);
  return { status: 'ok', fiveHour: picked.fiveHour, sevenDay: picked.sevenDay, note: picked.name, details };
}

/** 建立 Antigravity 供應商；command 與群組偏好由設定取得 */
export function createAntigravityProvider(getCommand: () => string, getGroup: () => string): Provider {
  return {
    id: 'antigravity',
    label: 'Antigravity',
    icon: 'ai-usage-antigravity',
    color: '#00B95C',
    async fetchUsage(): Promise<ProviderUsage> {
      try {
        const result = await runCommand(getCommand(), ['usage', '--json'], AGY_TIMEOUT_MS);
        return parseAgyUsage(result.stdout, getGroup());
      } catch (err) {
        if (err instanceof CommandNotFoundError) return { status: 'error', message: '找不到 agy 指令，請確認已安裝並在 PATH 中' };
        if (err instanceof CommandTimeoutError) return { status: 'error', message: 'agy usage 逾時' };
        return { status: 'error', message: `agy 執行失敗：${err instanceof Error ? err.message : String(err)}` };
      }
    },
  };
}
