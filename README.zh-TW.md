# AI CLI Usage Status Bar

[English](README.md) | 繁體中文

在 VS Code 狀態列直接顯示 **Claude Code**、**Codex CLI** 與 **Antigravity CLI** 的 5 小時用量與重置倒數。

![狀態列](images/screenshot-statusbar.png)

## 功能

![滑鼠提示：5 小時與 7 天用量](images/screenshot-tooltip.png)


- **用量一目了然**：每個工具顯示 5 小時「已使用」百分比，以及距離額度重置的剩餘時間。
- **詳細提示**：滑鼠移到項目上可查看 5 小時與 7 天用量明細。
- **顏色警示**：用量 ≥70% 顯示黃底、≥85% 顯示紅底。
- **自動更新**：預設每 60 秒更新一次（可調整）；點擊項目或從命令選擇區執行 **AI Usage: Refresh Now** 可立即更新。
- **不耗用額度**：透過各 CLI 的本機用量指令讀取，不會送出模型請求。
- **個別開關**：可只顯示自己有在用的工具。
- **CLI 圖示**：各工具以自己的圖示顯示，可隱藏名稱文字，只留圖示以節省空間。

## 用量讀取方式

| 工具 | 來源 |
|---|---|
| Claude Code | `claude -p /usage`（內建本機指令；不留 session 檔、不觸發 hooks） |
| Codex CLI | `codex app-server` 額度查詢；失敗時改讀 `~/.codex/sessions` 最新 session 檔 |
| Antigravity CLI | `agy usage --json` |

## 需求

請先安裝並登入要追蹤的 CLI；未安裝的工具可在設定中關閉。

## 設定

![設定畫面](images/screenshot-settings.png)

| 設定 | 預設 | 說明 |
|---|---|---|
| `aiUsage.refreshIntervalSeconds` | `60` | 更新間隔（秒，最小 30） |
| `aiUsage.showLabel` | `true` | 在圖示後顯示工具名稱；關閉後只顯示圖示與用量 |
| `aiUsage.claude.enabled` | `true` | 顯示 Claude Code 用量 |
| `aiUsage.codex.enabled` | `true` | 顯示 Codex CLI 用量 |
| `aiUsage.antigravity.enabled` | `true` | 顯示 Antigravity CLI 用量 |
| `aiUsage.claude.command` | `claude` | `claude` 執行檔名稱或完整路徑 |
| `aiUsage.codex.command` | `codex` | `codex` 執行檔名稱或完整路徑 |
| `aiUsage.antigravity.command` | `agy` | `agy` 執行檔名稱或完整路徑 |
| `aiUsage.antigravity.group` | `auto` | Antigravity 額度群組：`auto` 取用量最高者，或填關鍵字如 `Gemini`、`Claude` |

## 平台注意事項

- **WSL**：以 Remote - WSL 開啟資料夾時，擴充功能會在 WSL 內執行，讀取 WSL 端的 `~/.claude`、`~/.codex`。
- **Windows**：支援 `.cmd` 包裝檔。
- **macOS**：若 VS Code 從 Dock 啟動而找不到 CLI，請在 `*.command` 設定中填入完整路徑。
