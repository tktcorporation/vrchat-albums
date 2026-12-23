# VRChat Albums

VRChat 写真をログファイルと自動関連付けする Electron デスクトップアプリ。

## コマンド

| タスク           | コマンド                            |
| ---------------- | ----------------------------------- |
| lint (自動修正)  | `pnpm lint:fix`                     |
| lint             | `pnpm lint`                         |
| test             | `pnpm test`                         |
| build            | `pnpm build`                        |
| 未使用コード検出 | `pnpm knip --config knip.config.ts` |

**タスク完了順序**: 実装 → `pnpm lint:fix` → `pnpm lint` → `pnpm test`

## パス

| レイヤー     | パス              |
| ------------ | ----------------- |
| Main Process | `electron/`       |
| Renderer     | `src/v2/`         |
| tRPC Router  | `electron/api.ts` |

## 禁止

- npm 使用禁止（pnpm 11+ のみ）
- 自動生成ファイルの変更禁止: `src/assets/licenses.json`, `pnpm-lock.yaml`, `CHANGELOG.md`
- ESLint 使用禁止（oxlint + oxfmt 移行済み）
- ログ同期の個別関数呼び出し禁止 → `useLogSync` / `syncLogs()` のみ (ADR-001)
- 色・角丸・影の直接指定禁止 → トークン使用 (`src/index.css`。`rules/ast-grep/no-raw-surface-style.yml` が検出)
- try-catch 禁止 → Effect TS 使用 (ADR-002)
- テキストハードコード禁止 → `t()` 関数経由
- Main プロセスでの同期 CPU バウンドなネイティブ処理（画像レンダリング等）の直接実行禁止 → worker_threads 必須 (ADR-005)
- 副作用のない導出データ（決定的な入力→出力の計算）を tRPC の mutation として実装すること禁止 → query を使用 (ADR-006)

## ルール (`.claude/rules/`)

規約の詳細は個別ルールファイルを参照。CLAUDE.md に説明を複製しない。

## Linter 改善トラッキング

規約の Linter 化候補は `./issues/` に記録。実装: `scripts/lint-*.ts` / `rules/ast-grep/*.yml`

## ADR

設計判断の根拠は `docs/adr/` に記録。禁止事項には ADR 番号を付与。
