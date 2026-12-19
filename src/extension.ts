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

/** 狀態列右側起始優先序（數字越大越靠左） */
const BASE_PRIORITY = 1000;

/** 單一供應商的狀態列項目：彩色圖示與用量文字分開，才能只替圖示上色 */
interface ProviderItems {
  readonly icon: vscode.StatusBarItem;
  readonly text: vscode.StatusBarItem;
}

/** 狀態列控制器：負責排程、查詢與繪製 */
class UsageStatusBar implements vscode.Disposable {
  private readonly providerItems = new Map<Provider['id'], ProviderItems>();
  /** 全部供應商都停用時顯示的提示項目 */
  private readonly emptyItem: vscode.StatusBarItem;
  private readonly usages = new Map<Provider['id'], ProviderUsage>();
  private timer: NodeJS.Timeout | undefined;
  private refreshing: Promise<void> | undefined;
  private updatedAt: number | undefined;

  constructor() {
    ALL_PROVIDERS.forEach((provider, index) => {
      // 每個供應商佔兩個優先序：圖示在左、文字在右
      const priority = BASE_PRIORITY - index * 2;
      const icon = this.createItem(`aiUsage.${provider.id}.icon`, `AI Usage: ${provider.label} 圖示`, priority);
      icon.text = `$(${provider.icon})`;
      icon.color = provider.color;
      icon.accessibilityInformation = { label: provider.label };
      const text = this.createItem(`aiUsage.${provider.id}.text`, `AI Usage: ${provider.label}`, priority - 1);
      this.providerItems.set(provider.id, { icon, text });
    });
    this.emptyItem = this.createItem('aiUsage.status', 'AI Usage', BASE_PRIORITY);
    this.emptyItem.text = 'AI Usage: 已全部停用';
    this.render();
  }

  /** 建立點擊即重新整理的狀態列項目 */
  private createItem(id: string, name: string, priority: number): vscode.StatusBarItem {
    const item = vscode.window.createStatusBarItem(id, vscode.StatusBarAlignment.Right, priority);
    item.name = name;
    item.command = REFRESH_COMMAND;
    return item;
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
    const enabledIds = new Set(providers.map((p) => p.id));
    for (const [id, { icon, text }] of this.providerItems) {
      if (enabledIds.has(id)) continue;
      icon.hide();
      text.hide();
    }
    if (providers.length === 0) {
      this.emptyItem.show();
      return;
    }
    this.emptyItem.hide();

    const entries = providers.map((provider) => ({ provider, usage: this.usages.get(provider.id) }));
    const severity = computeSeverity(entries.map((e) => e.usage));
    const backgroundColor =
      severity === 'error'
        ? new vscode.ThemeColor('statusBarItem.errorBackground')
        : severity === 'warning'
          ? new vscode.ThemeColor('statusBarItem.warningBackground')
          : undefined;
    // supportThemeIcons = true，讓 tooltip 中的 $(icon) 也能顯示圖示
    const tooltip = new vscode.MarkdownString(formatTooltipMarkdown(entries, now, this.updatedAt), true);
    const showLabel = getConfig('showLabel', true);

    for (const { provider, usage } of entries) {
      const items = this.providerItems.get(provider.id);
      if (!items) continue;
      items.text.text = formatSegment(provider, usage, now, showLabel);
      for (const item of [items.icon, items.text]) {
        // 警示背景下 VS Code 可能改用警示前景色以確保可讀性
        item.backgroundColor = backgroundColor;
        item.tooltip = tooltip;
        item.show();
      }
    }
  }

  dispose(): void {
    if (this.timer) clearInterval(this.timer);
    for (const { icon, text } of this.providerItems.values()) {
      icon.dispose();
      text.dispose();
    }
    this.emptyItem.dispose();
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
