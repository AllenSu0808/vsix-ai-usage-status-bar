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

/**
 * 產生單一供應商狀態列的文字片段（不含圖示，圖示由獨立的狀態列項目顯示），例如「Claude 72% 1h 30m」
 * @param showLabel 是否顯示供應商名稱；false 時只留用量，例如「72% 1h 30m」
 */
export function formatSegment(
  provider: Provider,
  usage: ProviderUsage | undefined,
  now: number,
  showLabel = true
): string {
  const parts = showLabel ? [provider.label] : [];
  if (!usage) parts.push('…');
  else if (usage.status === 'error' || !usage.fiveHour) parts.push('--');
  else {
    parts.push(formatPercent(usage.fiveHour));
    const reset = formatReset(usage.fiveHour.resetsAt, now);
    if (reset) parts.push(reset);
  }
  return parts.join(' ');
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
  // 一併跳脫 $，避免錯誤訊息中的 $(...) 被當成圖示語法
  const escape = (text: string): string => text.replace(/[|\\`*_[\]<>$]/g, (c) => `\\${c}`);
  const cell = (win: UsageWindow | null): string => {
    if (!win) return '--';
    // 沒有重置時間代表該視窗尚未開始計時（例如 agy 群組尚未使用過）
    const reset = win.resetsAt ? formatReset(win.resetsAt, now) || '已重置' : '未開始計時';
    return `**${formatPercent(win)}** ${reset}`;
  };
  const lines = ['| | 5 小時 | 7 天 |', '|---|---|---|'];
  for (const { provider, usage } of entries) {
    const name = `$(${provider.icon}) ${provider.label}`;
    if (!usage) lines.push(`| ${name} | 讀取中… | |`);
    else if (usage.status === 'error') lines.push(`| ${name} | ⚠️ ${escape(usage.message)} | |`);
    else {
      const suffix = usage.note ? ` *(${escape(usage.note)})*` : '';
      lines.push(`| ${name}${suffix} | ${cell(usage.fiveHour)} | ${cell(usage.sevenDay)} |`);
      for (const detail of usage.details ?? []) {
        lines.push(`| &nbsp;&nbsp;└ ${escape(detail.name)} | ${cell(detail.fiveHour)} | ${cell(detail.sevenDay)} |`);
      }
    }
  }
  if (updatedAt !== undefined) {
    const time = new Date(updatedAt).toLocaleTimeString('zh-TW', { hour12: false });
    lines.push('', `更新時間 ${time}・點擊立即重新整理`);
  }
  return lines.join('\n');
}
