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
| Claude | 執行 `claude -p /usage --output-format json`（Claude Code 內建本機指令，不呼叫模型、不耗額度），並加上 `--no-session-persistence` 不留 session 檔、`disableAllHooks` 不觸發 hooks。 |
| Codex | `codex app-server` JSON-RPC `account/rateLimits/read`；失敗時改讀 `~/.codex/sessions` 最新 session 檔。 |
| Antigravity | `agy usage --json`，`remaining_fraction` 換算成已用百分比。 |

## 設定

| 設定 | 預設 | 說明 |
|---|---|---|
| `aiUsage.refreshIntervalSeconds` | 60 | 更新間隔（最小 30） |
| `aiUsage.{claude,codex,antigravity}.enabled` | true | 是否顯示 |
| `aiUsage.{claude,codex,antigravity}.command` | claude / codex / agy | 執行檔名稱或完整路徑 |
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
- **macOS**：三個來源都透過 CLI 查詢，無平台特殊處理；VS Code 若從 Dock 啟動而找不到指令，請在設定中填入完整路徑。
- **Claude `/usage` 輸出為英文文字**，由正規表示式解析；若 Claude Code 日後改變輸出格式，需更新 `src/providers/claude.ts` 的解析邏輯。

## 發佈

推送 `v*.*.*` tag 即觸發 [.github/workflows/release.yml](.github/workflows/release.yml)：測試 → 打包 → 發佈。

```bash
npm version patch          # 更新 package.json 版本並建立 tag
git push --follow-tags
```

| 目標 | 驗證方式 | 啟用條件 |
|---|---|---|
| Open VSX | Trusted Publishing（OIDC）；首次發佈暫用 `OVSX_PAT` secret | 預設啟用 |
| VS Code Marketplace | Trusted Publishing（`vsce publish --oidc`） | repo variable `PUBLISH_MARKETPLACE=true` |
