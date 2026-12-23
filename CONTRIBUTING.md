# コントリビューションガイド

このプロジェクトへのコントリビューションを歓迎します！バグ報告、機能提案、プルリクエストなど、どのような形でも貢献いただけます。

## 開発環境セットアップ

**確認済み 開発環境:**

- Ubuntu focal (GitHub Codespaces)
  - [https://github.com/features/codespaces](https://github.com/features/codespaces)
  - ref: [.devcontainer/devcontainer.json](.devcontainer/devcontainer.json)
    - linux
    - nodejs (Node.js 24.21.0 以上の 24 系が必須です。Electron に同梱される Node と同じ 24 系で、同梱版以上の版を使います)

1.  **リポジトリのクローン**:

    ```bash
    git clone https://github.com/tktcorporation/vrchat-albums.git
    cd vrchat-albums
    ```

2.  **依存関係のインストール**:
    プロジェクトルートで以下のコマンドを実行し、必要なパッケージをインストールします。

    ```bash
    pnpm install
    ```

    プロジェクトでは `pnpm` (バージョン11+) を使用しています。特別な理由がない限り、`pnpm` コマンドを使用してください。

3.  **ネイティブモジュールのリビルド** (必要な場合):
    特定のネイティブモジュール（例: `clip-filepaths`）で問題が発生した場合は、以下のコマンドでリビルドを試みてください。
    ```bash
    pnpm rebuild-native
    ```

## 開発ワークフロー

1.  変更を加えます。
2.  `pnpm lint:fix` を実行して、フォーマットの問題を自動修正します。
3.  `pnpm lint` を実行して、残りのリンティングエラーや型エラーがないことを確認します。
4.  `pnpm test` を実行して、すべてのテストがパスすることを確認します。
5.  上記の手順がすべて成功した場合にのみ、プルリクエストを作成または更新してください。

コミット前には、 pre-commit フックによって `pnpm lint` が自動的に実行されます。
すべての変更は、マージされる前に CI チェックをパスする必要があります。

## 主要な開発コマンド

- **開発モードでの起動**:
  レンダラープロセスとメインプロセスの両方を開発モードで起動し、ホットリロードを有効にします。

  ```bash
  pnpm dev
  ```

  **注意**: 現状、Electron のメインプロセス (background 側) のホットリロードは完全には機能しない場合があります。変更が反映されない場合は、手動で再起動してください。

- **ビルド**:
  アプリケーションのプロダクションビルドを生成します。

  ```bash
  pnpm build
  ```

- **リンティングとフォーマット**:
  コードの静的解析とフォーマットを実行します。

  ```bash
  # oxlint を使用したリンティング
  pnpm lint:oxlint
  # oxfmt を使用したフォーマットチェック
  pnpm lint:fmt-check
  # TypeScript の型チェック (tsc)
  pnpm lint:type-check
  # Actionlint による GitHub Actions ワークフローのチェック
  pnpm lint:actionlint

  # 上記すべてを実行
  pnpm lint
  ```

  自動修正可能な問題を修正するには:

  ```bash
  pnpm lint:fix
  ```

- **テスト**:
  ユニットテストおよびインテグレーションテストを実行します。

  ```bash
  pnpm test
  ```

  個別のテストスイートを実行することも可能です:

  ```bash
  pnpm test:web       # レンダラープロセスのテスト (Vitest)
  pnpm test:electron  # メインプロセスのテスト (Vitest)
  pnpm test:playwright # E2E テスト (Playwright)
  pnpm test:memory    # 写真インデックス作成のメモリ計測 (数分かかるため pnpm test には含まれない)
  ```

- **デバッグ用データの生成**:
  開発中に使用するデバッグ用の写真やログデータを生成します。

  ```bash
  pnpm generate:debug-data
  ```

- **未使用コードの検出**:
  `ts-prune` を使用して、エクスポートされているが使用されていないコードを検出します。

  ```bash
  pnpm find-deadcode
  ```

- **ライセンス情報の生成と確認**:
  プロジェクトで使用しているライブラリのライセンス情報を生成し、許可されていないライセンスがないか確認します。
  ```bash
  pnpm license-check:generate
  pnpm license-check:validate
  ```

## GitHub Codespaces での開発

このプロジェクトは GitHub Codespaces での開発をサポートしています。

- **仮想デスクトップへのアクセス**:
  GitHub Codespaces を使用して開発する場合、通常デスクトップ環境にはアクセスできません。
  このプロジェクトでは、`DesktopLite` を使用して仮想デスクトップ環境にアクセスできるように設定されています。
  ブラウザで `localhost:6080?resize=scale` を開き、パスワード `vscode` を使用して仮想デスクトップにアクセスできます。これにより、Electron アプリケーションの GUI を確認しながら開発を進めることが可能です。

## コーディングスタイルと規約

- プロジェクトでは [oxlint](https://oxc.rs/) によるリンティングと [oxfmt](https://oxc.rs/docs/guide/usage/formatter.html) によるフォーマットを行っています。コミット前に `pnpm lint:fix` を実行して、コードスタイルを統一してください。
  主要なルールは `.oxlintrc.json` と `.oxfmtrc.json` で設定されています。
- TypeScript の strict モードが有効になっています。
- DB のテーブル定義とマイグレーションの作り方は [`electron/lib/db/README.md`](electron/lib/db/README.md) を参照してください。

## ブランチ戦略

- `main`: 開発の統合先です。リリースもここから行います（下の「リリースプロセス」を参照）。
- フィーチャーブランチ: `feature/issue-number-description` (例: `feature/123-add-new-button`)
- バグフィックスブランチ: `fix/issue-number-description` (例: `fix/456-fix-login-error`)

プルリクエストは `main` ブランチに対して作成してください。

`src/`・`electron/`・`package.json` などコードに関わるファイルを変更するプルリクエストには、changeset（`.changeset/*.md`）を 1 つ追加してください。`pnpm changeset` で作成できます。バージョンを上げない変更（テスト・リファクタリングなど）は `pnpm changeset --empty` で空の changeset を作ります。CI（[.github/workflows/changeset-check.yml](.github/workflows/changeset-check.yml)）が追加の有無を確認します。

## Issue トラッキング

バグ報告や機能要望は GitHub Issues を使用してください。Issue を作成する際には、可能な限り詳細な情報を提供してください。

## プルリクエスト

1.  リポジトリをフォークし、ローカルにクローンします。
2.  新しいブランチを作成します (`git checkout -b feature/my-new-feature`)。
3.  変更をコミットします (`git commit -am 'Add some feature'`)。
4.  フォークしたリポジトリにプッシュします (`git push origin feature/my-new-feature`)。
5.  プルリクエストを作成します。

プルリクエストには、変更内容の概要と関連する Issue 番号を記載してください。

## リリースプロセス

リリースは changeset と GitHub Actions ワークフローで次の順に進みます。

- **リリース PR**: `main` へのプッシュ時に、未消費の changeset からバージョンと CHANGELOG を更新するプルリクエスト（`changeset-release/main` ブランチ、タイトル `chore: release`）が作成・更新されます。
  - 参照: [.github/workflows/changeset-release.yml](.github/workflows/changeset-release.yml)
- **リリース前・マージ前の動作確認**: PR に `preview` ラベルを付けると、その PR の内容を Windows・Linux・macOS 向けにビルドし、ダウンロードのリンクを PR にコメントします。ラベルを付けている間は、PR が更新されるたびに作り直します。リリース PR のほか、このリポジトリのブランチから出した PR ならどれでも使えます。ラベルを外すと進行中のビルドは止まりますが、投稿済みのコメントは残ります。`preview` ラベルもビルドのコメントも無いリリース PR には、開いたときと更新されるたびに確かめて、この使い方を知らせるコメントを付けます。成果物は GitHub Releases には上がりません。版は、リリース PR では次の版の beta（例: `0.30.0-beta.12`）、それ以外の PR では次の minor の beta になり、その版の本番が出れば更新の対象になります。preview は本番版と同じアプリとして入り、データ（設定とデータベース）も共有します。データベースの変更を含む PR では、その変更は入れた時点でそのデータに適用され、本番版に戻しても元に戻りません。
  - 参照: [.github/workflows/release-preview.yml](.github/workflows/release-preview.yml)
- **自動タグ付け**: リリース PR のマージなどで `package.json` のバージョンが上がると、`main` の lint とテスト（Lint and Test Cross）が通ったコミットにそのバージョンのタグ（`v<version>`）が自動的に作成されます。
  - 参照: [.github/workflows/tag-on-push.yml](.github/workflows/tag-on-push.yml)
- **ビルドとリリース**: 新しいタグがプッシュされると、アプリケーションがビルドされ、GitHub Releases に成果物がアップロードされます。
  - 参照: [.github/workflows/upload-build-files.yml](.github/workflows/upload-build-files.yml)

詳細なリリース手順や手動での操作が必要な場合は、別途ドキュメントを参照してください。

## その他

不明な点があれば、Issue で気軽に質問してください。
