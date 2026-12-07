import { spawn, type ChildProcess, type ChildProcessWithoutNullStreams } from 'node:child_process';

/** 外部指令執行結果 */
export interface ExecResult {
  readonly stdout: string;
  readonly stderr: string;
  readonly code: number | null;
}

/** 指令找不到時拋出的錯誤 */
export class CommandNotFoundError extends Error {
  constructor(command: string) {
    super(`找不到指令：${command}`);
    this.name = 'CommandNotFoundError';
  }
}

/** 指令逾時時拋出的錯誤 */
export class CommandTimeoutError extends Error {
  constructor(command: string, timeoutMs: number) {
    super(`${command} 逾時（${timeoutMs}ms）`);
    this.name = 'CommandTimeoutError';
  }
}

/** spawnCli 選項 */
export interface SpawnOptions {
  /** 子程序工作目錄；未指定時沿用目前程序 */
  readonly cwd?: string;
}

/**
 * Windows 透過 cmd.exe 執行時，Node 只會以空白串接參數而不加引號，
 * 因此含空白或特殊字元的參數需自行加上雙引號，內部雙引號以 \" 跳脫。
 */
export function quoteWindowsArg(arg: string): string {
  if (arg === '') return '""';
  if (!/[\s"&|<>^()%!]/.test(arg)) return arg;
  return `"${arg.replace(/"/g, '\\"')}"`;
}

/**
 * 跨平台啟動子程序。
 * Windows 上 npm 安裝的 CLI 多為 .cmd 包裝檔，需透過 shell 才能執行；
 * 參數皆為程式內固定值，不含使用者輸入，並經 quoteWindowsArg 處理。
 */
export function spawnCli(
  command: string,
  args: readonly string[],
  options: SpawnOptions = {}
): ChildProcessWithoutNullStreams {
  const isWindows = process.platform === 'win32';
  const cmd = isWindows ? quoteWindowsArg(command) : command;
  const finalArgs = isWindows ? args.map(quoteWindowsArg) : [...args];
  return spawn(cmd, finalArgs, {
    shell: isWindows,
    windowsHide: true,
    cwd: options.cwd,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

/**
 * 終止子程序及其子孫程序。
 * Windows 透過 shell 啟動時，child.kill() 只會結束 cmd.exe，實際的 CLI 會變成孤兒程序，
 * 因此改用 taskkill /T 結束整棵程序樹。
 */
export function killTree(child: ChildProcess): void {
  if (child.exitCode !== null || child.pid === undefined) return;
  if (process.platform === 'win32') {
    spawn('taskkill', ['/pid', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => undefined);
    return;
  }
  child.kill();
}

/** 判斷 stderr 或錯誤內容是否代表「找不到指令」 */
export function looksLikeNotFound(text: string): boolean {
  const lower = text.toLowerCase();
  return (
    lower.includes('enoent') ||
    lower.includes('not recognized as an internal or external command') ||
    lower.includes('command not found')
  );
}

/** 執行指令並收集輸出，逾時則終止子程序 */
export function runCommand(
  command: string,
  args: readonly string[],
  timeoutMs: number,
  options: SpawnOptions = {}
): Promise<ExecResult> {
  return new Promise((resolve, reject) => {
    const child = spawnCli(command, args, options);
    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      killTree(child);
      reject(new CommandTimeoutError(command, timeoutMs));
    }, timeoutMs);

    child.stdin.end();
    child.stdout.on('data', (chunk: Buffer) => (stdout += chunk.toString('utf8')));
    child.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString('utf8')));
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(looksLikeNotFound(err.message) ? new CommandNotFoundError(command) : err);
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      // shell 模式下找不到指令不會觸發 error 事件，需從 stderr 與結束碼判斷
      if (code !== 0 && (code === 127 || looksLikeNotFound(stderr))) {
        reject(new CommandNotFoundError(command));
        return;
      }
      resolve({ stdout, stderr, code });
    });
  });
}
