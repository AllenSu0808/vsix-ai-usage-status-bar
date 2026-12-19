import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as readline from 'node:readline';
import type { Provider, ProviderUsage, UsageWindow } from '../types';
import { getNumber, getRecord, getString, isRecord, normalizeExpiredWindow, tryParseJson, toIsoTime } from '../util/json';
import { killTree, looksLikeNotFound, spawnCli } from '../util/exec';

const APP_SERVER_TIMEOUT_MS = 10_000;
const RATE_LIMITS_REQUEST_ID = 2;
/** session 檔通常很大，只讀尾端這麼多位元組來找最後一筆 rate_limits */
const SESSION_TAIL_BYTES = 512 * 1024;
const SESSION_FILE_LIMIT = 5;

/** app-server 查詢失敗的分類，用來決定是否改用 session 備援 */
type AppServerFailure = 'auth' | 'not-found' | 'other';

class AppServerError extends Error {
  constructor(readonly kind: AppServerFailure, message: string) {
    super(message);
    this.name = 'AppServerError';
  }
}

/**
 * 解析單一視窗；同時相容 app-server（camelCase）與 session 檔（snake_case）。
 * 本機資料可能已過期，因此重置時間已過的視窗視為歸零。
 */
function toWindow(win: unknown, now: number): UsageWindow | null {
  if (!isRecord(win)) return null;
  const used = getNumber(win, 'usedPercent') ?? getNumber(win, 'used_percent') ?? 0;
  const resetsAt = toIsoTime(win['resetsAt'] ?? win['resets_at']);
  return normalizeExpiredWindow(used, resetsAt, now);
}

/** 從 rateLimitsByLimitId 中挑出 codex 的快照，找不到時退回 rateLimits */
export function pickCodexSnapshot(result: unknown): Record<string, unknown> | undefined {
  const byId = getRecord(result, 'rateLimitsByLimitId');
  if (byId) {
    const direct = getRecord(byId, 'codex');
    if (direct) return direct;
    for (const [key, value] of Object.entries(byId)) {
      const label = `${key} ${getString(value, 'limitId') ?? ''} ${getString(value, 'limitName') ?? ''}`;
      if (isRecord(value) && label.toLowerCase().includes('codex')) return value;
    }
  }
  return getRecord(result, 'rateLimits') ?? getRecord(result, 'rate_limits');
}

/** 將 rate limit 快照（primary = 5 小時、secondary = 7 天）轉成 ProviderUsage */
export function parseCodexSnapshot(snapshot: unknown, now: number, note?: string): ProviderUsage {
  const fiveHour = toWindow(getRecord(snapshot, 'primary'), now);
  const sevenDay = toWindow(getRecord(snapshot, 'secondary'), now);
  if (!fiveHour && !sevenDay) return { status: 'error', message: '沒有 rate limit 資料' };
  return { status: 'ok', fiveHour, sevenDay, note };
}

/** 判斷 app-server 錯誤是否為登入問題 */
export function isAuthError(text: string): boolean {
  return /401|unauthori[sz]ed|sign(ing)? in again|log ?in again|not logged in|refresh_token_expired/i.test(text);
}

/** 透過 `codex app-server` 的 JSON-RPC（stdio）查詢 account/rateLimits/read */
function readFromAppServer(command: string): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const child = spawnCli(command, ['app-server', '--listen', 'stdio://']);
    const rl = readline.createInterface({ input: child.stdout });
    let stderr = '';
    let settled = false;

    const finish = (action: () => void): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      rl.close();
      killTree(child);
      action();
    };
    const timer = setTimeout(
      () => finish(() => reject(new AppServerError('other', 'codex app-server 逾時'))),
      APP_SERVER_TIMEOUT_MS
    );

    child.on('error', (err) =>
      finish(() => reject(new AppServerError(looksLikeNotFound(err.message) ? 'not-found' : 'other', err.message)))
    );
    // 子程序提早結束時寫入 stdin 會產生 EPIPE，已由 exit 事件處理
    child.stdin.on('error', () => undefined);
    child.stderr.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-4_000);
    });
    child.on('exit', (code) => {
      const kind: AppServerFailure = code === 127 || looksLikeNotFound(stderr) ? 'not-found' : 'other';
      finish(() => reject(new AppServerError(kind, `codex app-server 提早結束（code=${code}）`)));
    });

    rl.on('line', (line) => {
      const msg = tryParseJson(line.trim());
      if (getNumber(msg, 'id') !== RATE_LIMITS_REQUEST_ID) return;
      const error = getRecord(msg, 'error');
      if (error) {
        const message = getString(error, 'message') ?? 'unknown error';
        finish(() => reject(new AppServerError(isAuthError(message) ? 'auth' : 'other', message)));
        return;
      }
      finish(() => resolve(isRecord(msg) ? msg['result'] : undefined));
    });

    const send = (payload: Record<string, unknown>): void => {
      child.stdin.write(`${JSON.stringify(payload)}\n`);
    };
    send({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { clientInfo: { name: 'ai-usage-status-bar', version: '0.1.0' }, capabilities: { experimentalApi: true } },
    });
    send({ jsonrpc: '2.0', method: 'initialized', params: {} });
    send({ jsonrpc: '2.0', id: RATE_LIMITS_REQUEST_ID, method: 'account/rateLimits/read', params: null });
  });
}

/** 依目錄名稱（年/月/日）由新到舊找出最新的 session 檔 */
async function findLatestSessionFiles(root: string, limit: number): Promise<string[]> {
  const results: string[] = [];
  const walk = async (dir: string): Promise<void> => {
    let entries: fs.Dirent[];
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    // 目錄與檔名都以時間開頭，反向排序即為由新到舊
    entries.sort((a, b) => b.name.localeCompare(a.name));
    for (const entry of entries) {
      if (results.length >= limit) return;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith('.jsonl')) results.push(full);
    }
  };
  await walk(root);
  return results;
}

/** 讀檔案尾端並回傳最後一筆 token_count 事件中的 rate_limits */
export function findLastRateLimits(text: string): unknown {
  const lines = text.split('\n');
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i];
    if (!line || !line.includes('"token_count"')) continue;
    const payload = getRecord(tryParseJson(line), 'payload');
    const rateLimits = getRecord(payload, 'rate_limits');
    if (getString(payload, 'type') === 'token_count' && rateLimits) return rateLimits;
  }
  return undefined;
}

/** 讀取檔案最後 maxBytes 位元組 */
async function readTail(file: string, maxBytes: number): Promise<string> {
  const handle = await fs.promises.open(file, 'r');
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, maxBytes);
    const buffer = Buffer.alloc(length);
    await handle.read(buffer, 0, length, size - length);
    return buffer.toString('utf8');
  } finally {
    await handle.close();
  }
}

/** 備援：從 ~/.codex/sessions 最新的 session 檔讀取 rate limit */
async function readFromSessions(now: number): Promise<ProviderUsage> {
  const codexHome = process.env['CODEX_HOME'] || path.join(os.homedir(), '.codex');
  const files = await findLatestSessionFiles(path.join(codexHome, 'sessions'), SESSION_FILE_LIMIT);
  for (const file of files) {
    const rateLimits = findLastRateLimits(await readTail(file, SESSION_TAIL_BYTES));
    if (rateLimits) return parseCodexSnapshot(rateLimits, now, '本機 session 快取');
  }
  return { status: 'error', message: '沒有 Codex 用量資料，請先使用 codex 一次' };
}

/** 建立 Codex 供應商：app-server 優先，失敗（登入問題除外）時改讀 session 檔 */
export function createCodexProvider(getCommand: () => string): Provider {
  return {
    id: 'codex',
    label: 'Codex',
    icon: 'ai-usage-codex',
    color: '#7A9DFF',
    async fetchUsage(): Promise<ProviderUsage> {
      try {
        return parseCodexSnapshot(pickCodexSnapshot(await readFromAppServer(getCommand())), Date.now());
      } catch (err) {
        const kind = err instanceof AppServerError ? err.kind : 'other';
        // 登入失效時 session 快取已無意義，直接提示重新登入
        if (kind === 'auth') return { status: 'error', message: '登入已失效，請執行 codex login' };
        const fallback = await readFromSessions(Date.now());
        if (fallback.status === 'ok') return fallback;
        return {
          status: 'error',
          message: kind === 'not-found' ? '找不到 codex 指令，請確認已安裝並在 PATH 中' : fallback.message,
        };
      }
    },
  };
}
