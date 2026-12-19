# Changelog

## 0.2.0（2026/12/19）

- 狀態列改為各 CLI 獨立品牌圖示（Claude Code、Codex、Antigravity），圖示可單獨上色。
- 新增 `aiUsage.showLabel` 設定，可隱藏名稱只顯示圖示與用量。
- 滑鼠提示列出 Antigravity 其他額度群組與重置時間。
- 字型檔更名為 `ai-usage-icons-v2.woff`，避免 VS Code 快取舊圖示。

## 0.1.6（2026/12/09）

- 發佈流程升級 GitHub Actions 版本以支援 Node.js 24。
- Open VSX 改用 Trusted Publishing（OIDC）發佈，不再使用存放的 token。

## 0.1.5（2026/12/09）

- README 改為英文主版，另新增繁體中文版 `README.zh-TW.md`。
- README 新增狀態列、滑鼠提示與設定畫面截圖。

## 0.1.4（2026/12/09）

- 顯示名稱改為「AI CLI Usage Status Bar」（原顯示名稱已被 VS Code Marketplace 其他套件使用）。

## 0.1.3（2026/12/09）

- 套件名稱改為 `ai-cli-usage-status-bar`（原名稱已被 VS Code Marketplace 其他套件使用），套件 ID 變更為 `AllenSu0808.ai-cli-usage-status-bar`。
- 首次發佈到 VS Code Marketplace。

## 0.1.0（2026/12/08）

- 首次發佈。
- 狀態列顯示 Claude Code、Codex CLI、Antigravity CLI 的 5 小時用量與重置倒數。
- Tooltip 顯示 5 小時與 7 天明細；任一來源 ≥70% 黃底、≥85% 紅底。
- 支援 WSL / Linux、Windows 原生與 macOS。
