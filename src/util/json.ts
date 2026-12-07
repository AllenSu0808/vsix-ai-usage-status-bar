/** JSON 安全取值工具：避免使用 any 與型別斷言 */

/** 判斷值是否為一般物件 */
export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 取出物件屬性中的子物件，不存在則回傳 undefined */
export function getRecord(obj: unknown, key: string): Record<string, unknown> | undefined {
  if (!isRecord(obj)) return undefined;
  const value = obj[key];
  return isRecord(value) ? value : undefined;
}

/** 取出有限數值；字串形式的數字也接受 */
export function getNumber(obj: unknown, key: string): number | undefined {
  if (!isRecord(obj)) return undefined;
  const value = obj[key];
  const num = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
  return typeof num === 'number' && Number.isFinite(num) ? num : undefined;
}

/** 取出字串屬性 */
export function getString(obj: unknown, key: string): string | undefined {
  if (!isRecord(obj)) return undefined;
  const value = obj[key];
  return typeof value === 'string' ? value : undefined;
}

/** 取出陣列屬性 */
export function getArray(obj: unknown, key: string): unknown[] {
  if (!isRecord(obj)) return [];
  const value = obj[key];
  return Array.isArray(value) ? value : [];
}

/** 解析 JSON，失敗回傳 undefined 而非丟例外 */
export function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

/** 將百分比限制在 0~100 */
export function clampPercent(value: number): number {
  return Math.max(0, Math.min(100, value));
}

/**
 * 將各種時間格式（ISO 字串、Unix 秒、Unix 毫秒）正規化為 ISO 字串。
 * Unix epoch 0（1970-01-01）視為「未知」，回傳 null。
 */
export function toIsoTime(value: unknown): string | null {
  if (value === null || value === undefined || value === '') return null;
  let ms: number;
  if (typeof value === 'number') {
    // 大於 1e10 視為毫秒，否則視為秒
    ms = value > 9_999_999_999 ? value : value * 1000;
  } else if (typeof value === 'string') {
    ms = new Date(value).getTime();
  } else {
    return null;
  }
  if (!Number.isFinite(ms) || ms <= 0) return null;
  return new Date(ms).toISOString();
}

/**
 * 若視窗重置時間已過，代表該視窗已重置、用量歸零。
 * 用於本機快取資料（如 Codex session 檔）可能過期的情境。
 */
export function normalizeExpiredWindow(
  usedPercent: number,
  resetsAt: string | null,
  now: number
): { usedPercent: number; resetsAt: string | null } {
  if (resetsAt && new Date(resetsAt).getTime() <= now) {
    return { usedPercent: 0, resetsAt: null };
  }
  return { usedPercent: clampPercent(usedPercent), resetsAt };
}
