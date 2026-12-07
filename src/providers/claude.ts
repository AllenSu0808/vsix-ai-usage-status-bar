import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Provider, ProviderUsage, UsageWindow } from '../types';
import { clampPercent, getNumber, getRecord, getString, toIsoTime, tryParseJson } from '../util/json';
import { runCommand } from '../util/exec';

const USAGE_URL = 'https://api.anthropic.com/api/oauth/usage';
const OAUTH_BETA = 'oauth-2025-04-20';
const HTTP_TIMEOUT_MS = 10_000;
/** macOS 上 Claude Code 把 OAuth 憑證存在 Keychain 的服務名稱 */
const KEYCHAIN_SERVICE = 'Claude Code-credentials';

/** 從憑證 JSON 取出的 OAuth 資訊 */
export interface ClaudeOauth {
  readonly accessToken: string;
  /** 到期時間（Unix 毫秒），未知時為 undefined */
  readonly expiresAt?: number;
}

/** 解析憑證 JSON 內容（檔案與 Keychain 格式相同） */
export function parseClaudeCredentials(text: string): ClaudeOauth | undefined {
  const oauth = getRecord(tryParseJson(text), 'claudeAiOauth');
  const accessToken = getString(oauth, 'accessToken');
  if (!accessToken) return undefined;
  return { accessToken, expiresAt: getNumber(oauth, 'expiresAt') };
}

/** 解析 /api/oauth/usage 回應；utilization 已是 0~100 的百分比 */
export function parseClaudeUsage(body: unknown): ProviderUsage {
  const toWindow = (key: string): UsageWindow | null => {
    const win = getRecord(body, key);
    if (!win) return null;
    // 優先使用含小數的精確值
    const used = getNumber(win, 'utilization_precise') ?? getNumber(win, 'utilization') ?? 0;
    return { usedPercent: clampPercent(used), resetsAt: toIsoTime(win['resets_at']) };
  };
  const fiveHour = toWindow('five_hour');
  const sevenDay = toWindow('seven_day');
  if (!fiveHour && !sevenDay) {
    return { status: 'error', message: '回應中沒有用量資料' };
  }
  return { status: 'ok', fiveHour, sevenDay };
}

/** 取得 Claude 設定目錄（支援 CLAUDE_CONFIG_DIR 環境變數） */
function getClaudeConfigDir(): string {
  return process.env['CLAUDE_CONFIG_DIR'] || path.join(os.homedir(), '.claude');
}

/** 依平台讀取憑證：先讀檔案，macOS 找不到再查 Keychain */
async function readCredentials(): Promise<ClaudeOauth | undefined> {
  const credPath = path.join(getClaudeConfigDir(), '.credentials.json');
  try {
    const fromFile = parseClaudeCredentials(await fs.promises.readFile(credPath, 'utf8'));
    if (fromFile) return fromFile;
  } catch (err) {
    // 檔案不存在是正常情況（例如 macOS），其他錯誤則往上拋
    if (!(err instanceof Error && 'code' in err && err.code === 'ENOENT')) throw err;
  }
  if (process.platform !== 'darwin') return undefined;
  const result = await runCommand('security', ['find-generic-password', '-s', KEYCHAIN_SERVICE, '-w'], 10_000);
  return result.code === 0 ? parseClaudeCredentials(result.stdout.trim()) : undefined;
}

/** 將 HTTP 狀態碼轉為給使用者的訊息 */
function describeHttpError(status: number): string {
  if (status === 401 || status === 403) return '登入已失效，請開啟 claude 重新登入';
  if (status === 429) return '查詢過於頻繁，稍後再試';
  return `API 錯誤 HTTP ${status}`;
}

/**
 * 查詢 Claude 用量。
 * 刻意「只讀不寫」憑證：token 過期時不自行刷新，交給 Claude Code 處理，
 * 避免 refresh token 輪替後讓 Claude Code 本身被登出。
 */
export async function fetchClaudeUsage(): Promise<ProviderUsage> {
  let oauth: ClaudeOauth | undefined;
  try {
    oauth = await readCredentials();
  } catch (err) {
    return { status: 'error', message: `讀取憑證失敗：${err instanceof Error ? err.message : String(err)}` };
  }
  if (!oauth) return { status: 'error', message: '找不到 Claude Code 登入憑證，請先執行 claude 登入' };
  if (oauth.expiresAt !== undefined && oauth.expiresAt <= Date.now()) {
    return { status: 'error', message: 'Token 已過期，開啟 claude 即會自動更新' };
  }

  try {
    const res = await fetch(USAGE_URL, {
      headers: { Authorization: `Bearer ${oauth.accessToken}`, 'anthropic-beta': OAUTH_BETA },
      signal: AbortSignal.timeout(HTTP_TIMEOUT_MS),
    });
    if (!res.ok) return { status: 'error', message: describeHttpError(res.status) };
    return parseClaudeUsage(await res.json());
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'TimeoutError';
    return { status: 'error', message: isTimeout ? 'API 逾時' : '網路錯誤，無法連線 api.anthropic.com' };
  }
}

/** Claude 供應商 */
export const claudeProvider: Provider = {
  id: 'claude',
  label: 'Claude',
  emoji: '🟠',
  fetchUsage: fetchClaudeUsage,
};
