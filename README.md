# AI Usage Status Bar

在 VS Code 狀態列顯示 Claude Code、Codex CLI 與 Antigravity CLI 的 5 小時用量與重置倒數：

```
🟠 Claude 72% 1h 30m  |  🔵 Codex 85% 45m  |  🟢 Antigravity 65% 30m
```

- 數字一律為「已使用」百分比；滑鼠移上去可看 5 小時 / 7 天明細。
- 任一來源 ≥70% 顯示黃底、≥85% 顯示紅底。點擊立即重新整理。

## 資料來源

| 來源 | 方式 |
|---|---|
| Claude | 讀 `~/.claude/.credentials.json`（macOS 讀 Keychain），呼叫 `api.anthropic.com/api/oauth/usage`。只讀不寫，token 過期交給 Claude Code 自行更新。 |
| Codex | `codex app-server` JSON-RPC `account/rateLimits/read`；失敗時改讀 `~/.codex/sessions` 最新 session 檔。 |
| Antigravity | `agy usage --json`，`remaining_fraction` 換算成已用百分比。 |

## 設定

| 設定 | 預設 | 說明 |
|---|---|---|
| `aiUsage.refreshIntervalSeconds` | 60 | 更新間隔（最小 30） |
| `aiUsage.{claude,codex,antigravity}.enabled` | true | 是否顯示 |
| `aiUsage.codex.command` / `aiUsage.antigravity.command` | codex / agy | 執行檔名稱或完整路徑 |
| `aiUsage.antigravity.group` | auto | auto 取用量最高的群組，或填關鍵字如 `Gemini` |

## 開發

```bash
npm install
npm test        # 單元測試
npm run probe   # 不開 VS Code，直接查詢三個來源
npm run package # 產生 .vsix
```

## 平台注意事項

- **WSL**：`extensionKind` 為 `["workspace", "ui"]`，以 Remote-WSL 開啟資料夾時會在 WSL 內執行，讀的是 WSL 的 `~/.claude`、`~/.codex`。
- **Windows 原生**：CLI 透過 shell 啟動以支援 `.cmd` 包裝檔；逾時時以 `taskkill /T` 清除整棵程序樹。
- **macOS**：首次讀 Keychain 可能跳出授權視窗，選「永遠允許」即可。
