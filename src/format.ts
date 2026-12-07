import type { Provider, ProviderUsage, UsageWindow } from './types';

/** 狀態列警示等級 */
export type Severity = 'normal' | 'warning' | 'error';

/** 警示門檻（已用百分比） */
export const WARNING_THRESHOLD = 70;
export const ERROR_THRESHOLD = 85;

/** 將重置時間格式化為倒數字串，例如「1h 30m」、「45m」；已過或未知回傳空字串 */
export function formatReset(resetsAt: string | null, now: number): string {
  if (!resetsAt) return '';
  const diff = new Date(resetsAt).getTime() - now;
  if (!Number.isFinite(diff) || diff <= 0) return '';
  const totalMinutes = Math.ceil(diff / 60_000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const minutes = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${minutes}m`;
  return `${minutes}m`;
}

/** 已用百分比取整數顯示 */
function formatPercent(win: UsageWindow): string {
  return `${Math.round(win.usedPercent)}%`;
}

/** 產生單一供應商的狀態列片段，例如「🟠 Claude 72% 1h 30m」 */
export function formatSegment(provider: Provider, usage: ProviderUsage | undefined, now: number): string {
  const head = `${provider.emoji} ${provider.label}`;
  if (!usage) return `${head} …`;
  if (usage.status === 'error' || !usage.fiveHour) return `${head} --`;
  const reset = formatReset(usage.fiveHour.resetsAt, now);
  return reset ? `${head} ${formatPercent(usage.fiveHour)} ${reset}` : `${head} ${formatPercent(usage.fiveHour)}`;
}

/** 依所有供應商 5 小時用量的最大值決定警示等級 */
export function computeSeverity(usages: readonly (ProviderUsage | undefined)[]): Severity {
  let max = -1;
  for (const usage of usages) {
    if (usage?.status === 'ok' && usage.fiveHour) max = Math.max(max, usage.fiveHour.usedPercent);
  }
  if (max >= ERROR_THRESHOLD) return 'error';
  if (max >= WARNING_THRESHOLD) return 'warning';
  return 'normal';
}

/** 產生 tooltip 的 Markdown 表格 */
export function formatTooltipMarkdown(
  entries: readonly { provider: Provider; usage: ProviderUsage | undefined }[],
  now: number,
  updatedAt: number | undefined
): string {
  const escape = (text: string): string => text.replace(/[|\\`*_[\]<>]/g, (c) => `\\${c}`);
  const cell = (win: UsageWindow | null): string =>
    win ? `**${formatPercent(win)}** ${formatReset(win.resetsAt, now) || ''}`.trim() : '--';
  const lines = ['| | 5 小時 | 7 天 |', '|---|---|---|'];
  for (const { provider, usage } of entries) {
    const name = `${provider.emoji} ${provider.label}`;
    if (!usage) lines.push(`| ${name} | 讀取中… | |`);
    else if (usage.status === 'error') lines.push(`| ${name} | ⚠️ ${escape(usage.message)} | |`);
    else {
      const suffix = usage.note ? ` *(${escape(usage.note)})*` : '';
      lines.push(`| ${name}${suffix} | ${cell(usage.fiveHour)} | ${cell(usage.sevenDay)} |`);
    }
  }
  if (updatedAt !== undefined) {
    const time = new Date(updatedAt).toLocaleTimeString('zh-TW', { hour12: false });
    lines.push('', `更新時間 ${time}・點擊立即重新整理`);
  }
  return lines.join('\n');
}
