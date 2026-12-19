---
name: release
description: Use when the user asks to release, publish or ship a new version of this VS Code extension (發布新版本、發佈、出版、上架、打 tag), or to create or backfill a GitHub Release for an existing v* tag.
---

# 發布 AI CLI Usage Status Bar 新版本

## 概觀

推送 `v*.*.*` tag 會觸發 `.github/workflows/release.yml`：它先測試、打包，再上架到 VS Code Marketplace 與 Open VSX。**GitHub Release 不在 workflow 裡**，要手動建立，漏做就會像 v0.1.6 一樣只剩 tag。

使用者呼叫這個 skill，就代表授權推送 `main` 與 tag。只要任何檢查失敗，就停下來回報，不要推送。

## 步驟

### 1. 前置檢查

```bash
git status --short                 # 必須乾淨
git branch --show-current          # 必須是 main
git fetch origin && git status -sb # 不可落後 origin/main
gh run list -w CI --limit 1        # 最新 CI 須為 success
```

### 2. 決定版本號

```bash
LAST=$(git describe --tags --abbrev=0)
git log "$LAST"..HEAD --format='%h %s'
```

| 自上個 tag 以來的 commit | 跳級 |
|---|---|
| 含任何 `feat:` | minor（0.1.6 → 0.2.0） |
| 只有 fix/docs/chore/refactor/perf/test | patch（0.2.0 → 0.2.1） |
| 使用者明確要求 | major |
| 沒有任何 commit | 不發布，告知使用者 |

### 3. 更新版本號與 CHANGELOG

```bash
npm version X.Y.Z --no-git-tag-version   # 同步改 package.json 與 package-lock.json
```

不要讓 `npm version` 自己 commit 或打 tag，因為它的 commit message 不符合 commit 規範。

在 `CHANGELOG.md` 的 `# Changelog` 下方插入新段落，格式比照既有內容：

```markdown
## X.Y.Z（yyyy/MM/dd）

- 以使用者角度描述變更（繁體中文），取自 commit 內文，不要逐條抄 commit。
```

### 4. 本機驗證

```bash
npm test
npm run package -- --out <scratchpad>/check.vsix   # 不要輸出到 repo 根目錄
```

### 5. Commit、tag、推送

```bash
git add CHANGELOG.md package.json package-lock.json
git commit -F - <<'EOF'
chore: 版本更新至 X.Y.Z 並補充 CHANGELOG

--- chore ---
1. 更新版本號至 X.Y.Z
--- docs ---
1. 補充 X.Y.Z CHANGELOG：<重點摘要>
EOF
git tag vX.Y.Z
git push origin main
git push origin vX.Y.Z
```

tag 必須等於 `v` + package.json 版本，否則 workflow 的版本檢查會失敗。

### 6. 等待 Release workflow

```bash
RUN=$(gh run list -w Release --branch vX.Y.Z --limit 1 --json databaseId --jq '.[0].databaseId')
gh run watch "$RUN" --exit-status
gh run view "$RUN" --json jobs --jq '.jobs[]|"\(.name): \(.conclusion)"'
```

三個 job（測試並打包、Marketplace、Open VSX）都要是 success。失敗時用 `gh run view "$RUN" --log-failed` 查原因並回報，不要自行刪除或重打 tag。

### 7. 建立 GitHub Release

附件要用 workflow 打包的 vsix，也就是實際上架的那一份，不要用本機打包的版本：

```bash
D=<scratchpad>/release-X.Y.Z && mkdir -p "$D"
gh run download "$RUN" -n vsix -D "$D"
mv "$D/extension.vsix" "$D/ai-cli-usage-status-bar-X.Y.Z.vsix"
gh release create vX.Y.Z "$D/ai-cli-usage-status-bar-X.Y.Z.vsix" \
  --title vX.Y.Z --notes-file "$D/notes.md" --latest
```

`notes.md` 採英文加繁中雙語，格式比照既有 Release：

```markdown
## Changes

- <English bullets>

## 變更

- <與 CHANGELOG 相同的繁中條目>
```

### 8. 檢查有沒有漏掉的 Release

```bash
comm -23 <(git tag -l 'v*' | sort) <(gh release list --limit 100 --json tagName --jq '.[].tagName' | sort)
```

有遺漏的話，詢問使用者是否補上。補發舊版要加 `--latest=false`，附件從該 tag 的 Release run 下載：`gh run list -w Release --json databaseId,headBranch --jq '.[]|select(.headBranch=="vA.B.C")'`。artifact 保存 90 天，過期就改從該 tag checkout 後本機打包，並告知使用者。

## 常見錯誤

| 錯誤 | 後果 |
|---|---|
| 只推 tag、忘記建 GitHub Release | Releases 頁面缺少該版本 |
| 用 `npm version` 預設行為 | 產生不合規範的 commit 與 tag |
| tag 與 package.json 版本不一致 | Release workflow 的 build job 失敗 |
| 先推 tag 再推 main | tag 指向的 commit 不在 main 上，CI 順序混亂 |
| vsix 輸出到 repo 根目錄 | 雖然被 .gitignore 忽略，但會留下雜檔 |
| 補發舊版沒加 `--latest=false` | Latest 標記被舊版搶走 |

## 回報給使用者

用一段話說明版本號與跳級原因、CHANGELOG 摘要、三個 job 的結果、GitHub Release 連結，以及遺漏的 Release（如果有）。
