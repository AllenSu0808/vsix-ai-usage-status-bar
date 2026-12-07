import * as vscode from 'vscode';
import type { Provider, ProviderUsage } from './types';
import { createClaudeProvider } from './providers/claude';
import { createCodexProvider } from './providers/codex';
import { createAntigravityProvider } from './providers/antigravity';
import { computeSeverity, formatSegment, formatTooltipMarkdown } from './format';

const CONFIG_SECTION = 'aiUsage';
const REFRESH_COMMAND = 'aiUsage.refresh';
const MIN_INTERVAL_SECONDS = 30;

/** 讀取設定值 */
function getConfig<T>(key: string, fallback: T): T {
  return vscode.workspace.getConfiguration(CONFIG_SECTION).get<T>(key, fallback);
}

/** 所有供應商（順序即狀態列顯示順序） */
const ALL_PROVIDERS: readonly Provider[] = [
  createClaudeProvider(() => getConfig('claude.command', 'claude')),
  createCodexProvider(() => getConfig('codex.command', 'codex')),
  createAntigravityProvider(
    () => getConfig('antigravity.command', 'agy'),
    () => getConfig('antigravity.group', 'auto')
  ),
];

/** 狀態列控制器：負責排程、查詢與繪製 */
class UsageStatusBar implements vscode.Disposable {
  private readonly item: vscode.StatusBarItem;
  private readonly usages = new Map<Provider['id'], ProviderUsage>();
  private timer: NodeJS.Timeout | undefined;
  private refreshing: Promise<void> | undefined;
  private updatedAt: number | undefined;

  constructor() {
    this.item = vscode.window.createStatusBarItem('aiUsage.status', vscode.StatusBarAlignment.Right, 1000);
    this.item.name = 'AI Usage';
    this.item.command = REFRESH_COMMAND;
    this.render();
    this.item.show();
  }

  /** 目前啟用的供應商 */
  private enabledProviders(): Provider[] {
    return ALL_PROVIDERS.filter((p) => getConfig(`${p.id}.enabled`, true));
  }

  /** 依設定重新啟動排程 */
  restartTimer(): void {
    if (this.timer) clearInterval(this.timer);
    const seconds = Math.max(MIN_INTERVAL_SECONDS, getConfig('refreshIntervalSeconds', 60));
    this.timer = setInterval(() => void this.refresh(), seconds * 1000);
  }

  /** 平行查詢所有供應商；若上一次尚未完成則共用同一個 Promise，避免重疊執行 */
  refresh(): Promise<void> {
    this.refreshing ??= this.doRefresh().finally(() => (this.refreshing = undefined));
    return this.refreshing;
  }

  private async doRefresh(): Promise<void> {
    const providers = this.enabledProviders();
    // 單一供應商失敗不影響其他供應商（fetchUsage 內部已攔截錯誤，這裡再保險一次）
    await Promise.all(
      providers.map(async (p) => {
        try {
          this.usages.set(p.id, await p.fetchUsage());
        } catch (err) {
          this.usages.set(p.id, { status: 'error', message: err instanceof Error ? err.message : String(err) });
        }
        this.render();
      })
    );
    this.updatedAt = Date.now();
    this.render();
  }

  /** 繪製狀態列文字、背景色與 tooltip */
  render(): void {
    const now = Date.now();
    const providers = this.enabledProviders();
    if (providers.length === 0) {
      this.item.text = 'AI Usage: 已全部停用';
      this.item.backgroundColor = undefined;
      return;
    }
    const entries = providers.map((provider) => ({ provider, usage: this.usages.get(provider.id) }));
    this.item.text = entries.map((e) => formatSegment(e.provider, e.usage, now)).join('  |  ');

    const severity = computeSeverity(entries.map((e) => e.usage));
    this.item.backgroundColor =
      severity === 'error'
        ? new vscode.ThemeColor('statusBarItem.errorBackground')
        : severity === 'warning'
          ? new vscode.ThemeColor('statusBarItem.warningBackground')
          : undefined;

    this.item.tooltip = new vscode.MarkdownString(formatTooltipMarkdown(entries, now, this.updatedAt));
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    this.item.dispose();
  }
}

/** 擴充套件進入點 */
export function activate(context: vscode.ExtensionContext): void {
  const bar = new UsageStatusBar();
  context.subscriptions.push(
    bar,
    vscode.commands.registerCommand(REFRESH_COMMAND, () => bar.refresh()),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (!e.affectsConfiguration(CONFIG_SECTION)) return;
      bar.restartTimer();
      void bar.refresh();
    })
  );
  bar.restartTimer();
  void bar.refresh();
}

export function deactivate(): void {
  // 資源已透過 context.subscriptions 釋放
}
