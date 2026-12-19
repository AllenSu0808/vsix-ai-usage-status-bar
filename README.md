# AI CLI Usage Status Bar

English | [繁體中文](README.zh-TW.md)

Shows the 5-hour usage and reset countdown of **Claude Code**, **Codex CLI** and **Antigravity CLI** right in the VS Code status bar.

![Status bar](images/screenshot-statusbar.png)

## Features

![Tooltip with 5-hour and 7-day usage](images/screenshot-tooltip.png)


- **Usage at a glance**: each tool shows its 5-hour **used** percentage and the time left until the quota resets.
- **Detailed tooltip**: hover over an item to see both the 5-hour and 7-day usage.
- **Color warnings**: an item turns yellow at ≥70% usage and red at ≥85%.
- **Auto refresh**: usage is refreshed every 60 seconds by default (configurable). Click an item, or run **AI Usage: Refresh Now** from the Command Palette, to refresh immediately.
- **No quota consumed**: usage is read through each CLI's own local usage commands; no model request is sent.
- **Per-tool toggle**: show only the tools you use.
- **CLI icons**: each tool is shown with its own icon; the name text can be hidden for a compact icon-only view.

## How Usage Is Read

| Tool | Source |
|---|---|
| Claude Code | `claude -p /usage` (a built-in local command; runs without saving a session or triggering hooks) |
| Codex CLI | `codex app-server` rate-limit query; falls back to the latest session file in `~/.codex/sessions` |
| Antigravity CLI | `agy usage --json` |

## Requirements

Install and sign in to the CLIs you want to track. Tools that are not installed can be disabled in settings.

## Settings

![Settings](images/screenshot-settings.png)

| Setting | Default | Description |
|---|---|---|
| `aiUsage.refreshIntervalSeconds` | `60` | Refresh interval in seconds (minimum 30) |
| `aiUsage.showLabel` | `true` | Show the tool name next to its icon; turn off to show only the icon and usage |
| `aiUsage.claude.enabled` | `true` | Show Claude Code usage |
| `aiUsage.codex.enabled` | `true` | Show Codex CLI usage |
| `aiUsage.antigravity.enabled` | `true` | Show Antigravity CLI usage |
| `aiUsage.claude.command` | `claude` | Executable name or full path of `claude` |
| `aiUsage.codex.command` | `codex` | Executable name or full path of `codex` |
| `aiUsage.antigravity.command` | `agy` | Executable name or full path of `agy` |
| `aiUsage.antigravity.group` | `auto` | Antigravity quota group: `auto` picks the group with the highest usage, or enter a keyword such as `Gemini` or `Claude` |

## Platform Notes

- **WSL**: when a folder is opened with Remote - WSL, the extension runs inside WSL and reads the WSL-side `~/.claude` and `~/.codex`.
- **Windows**: `.cmd` wrapper scripts are supported.
- **macOS**: if VS Code is launched from the Dock and cannot find a CLI, set the full path in the `*.command` settings.
