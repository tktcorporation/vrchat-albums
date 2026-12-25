# ログ同期アーキテクチャ

このドキュメントは、VRChat Albumsアプリケーションのログ同期処理の統一的なアーキテクチャについて説明します。

## 概要

ログ同期処理は、VRChatのログファイルから必要な情報を抽出し、アプリケーションのデータベースに保存する重要なプロセスです。従来は個別の関数呼び出しで実装されていましたが、統一的なパターンにリファクタリングされました。

## 処理フロー

ログ同期は以下の順序で実行されます：

1. **appendLoglines**: VRChatのログファイル（output_log.txt）から関連するログ行を抽出し、アプリ内のログストアファイル（logStore-YYYY-MM.txt）に保存
2. **loadLogInfo**: 保存されたログからワールド参加、プレイヤー参加/退出などの情報をパースし、データベースに保存
3. **キャッシュ無効化**: tRPCクエリキャッシュを無効化し、UIを最新データで更新

この順序が重要な理由：

- 1→2→3の順で処理しないと、新しいワールド参加ログがDBに保存されず、新しい写真が古いワールドグループに誤って割り当てられます。

## 同期モード

### FULL（全件処理）

- **使用場面**: 初回起動時、設定画面からの手動更新時
- **処理内容**: すべてのログファイルを処理し、過去のデータも含めて完全に同期
- **パラメータ**:
  - `processAll: true`
  - `excludeOldLogLoad: false`

### INCREMENTAL（差分処理）

- **使用場面**: 通常の更新時、バックグラウンド更新時
- **処理内容**: 最新のログのみを処理し、パフォーマンスを向上
- **パラメータ**:
  - `processAll: false`
  - `excludeOldLogLoad: true`

## 実装パターン

### フロントエンド（React）

```typescript
import { useLogSync, LOG_SYNC_MODE } from '@/hooks/useLogSync';

// コンポーネント内で使用
const { sync: syncLogs, isLoading } = useLogSync({
  onSuccess: () => {
    console.log('ログ同期完了');
  },
  onError: (error) => {
    console.error('ログ同期失敗:', error);
  },
});

// 全件処理（設定画面など）
await syncLogs(LOG_SYNC_MODE.FULL);

// 差分処理（リフレッシュボタンなど）
await syncLogs(LOG_SYNC_MODE.INCREMENTAL);
```

### バックエンド（Electron）

```typescript
import {
  syncLogs,
  syncLogsInBackground,
  LOG_SYNC_MODE,
} from './module/logSync/service';

// 明示的な同期
const result = await syncLogs(LOG_SYNC_MODE.FULL);

// バックグラウンド同期（常に差分処理）
const result = await syncLogsInBackground();
```

## 使用箇所

### 1. PathSettings.tsx（設定画面）

- **モード**: FULL
- **トリガー**: 「訪問の記録を作り直す」ボタン
- **理由**: 設定変更後は完全な再同期が必要

### 2. PhotoGallery/Header.tsx（ギャラリーヘッダー）

- **モード**: INCREMENTAL
- **トリガー**: リフレッシュボタン
- **理由**: 通常の更新では最新データのみで十分

### 3. settingsController.ts の initializeAppData（起動処理）

- **モード**: 動的判定
  - 初回起動時（既存ログ0件 or DBエラー）: FULL
  - 通常起動時（既存ログあり）: INCREMENTAL
- **トリガー**: アプリ起動時、利用規約への同意後（画面側の流れは `src/v2/entryFlow/` が決める）
- **判定ロジック**: 既存のワールド参加ログの件数で初回起動を判定

### 4. electronUtil.ts（バックグラウンド処理）

- **モード**: INCREMENTAL（自動）
- **トリガー**: 6時間間隔のタイマー
- **理由**: バックグラウンドでは最新データのみを効率的に処理

## 取り込みと、元に戻す処理

取り込みは、logStore への追記と DB への登録しかしない。元に戻す処理は、その取り込みで増えたものだけを取り除く。

1. 取り込み元のファイルをすべて読む。選んだものの中に、読めないものやログの無いものが 1 つでもあれば、残りだけを
   取り込まずに失敗する
   （ドライブごと選んだときの、OS のシステムのフォルダは、読めなければ飛ばす）
2. ログ同期の排他（`withLogSyncLock`）を取り、VRChat のログを先にすべて読む。差分同期は DB の最新の日時より前の行を
   読まないので、前の取り込みで新しい記録が入っていると、VRChat のログにもある行が 3 の「増えるもの」に混ざるため
3. 増えるもの（logStore に無い行と、取り込み元の行から読める、DB に無い出来事）を `backups/<取り込みごとのフォルダ>/import-journal.json` に保存する
4. logStore に追記し、DB に登録する

3 までに失敗すれば、取り込み元の行は 1 行も足さずに終わる（2 で読んだ VRChat のログは残る）。4 の途中で落ちても、一覧があるので足した分だけを取り除ける。

元に戻す処理は、一覧にある行を取り除き、残った行からは読めなくなった出来事を DB から消す。取り込みの後に貯まったログには
触れない。月のファイルは 1 つずつ新しい内容に置き換えるので（`electron/lib/replaceFile.ts`）、途中で落ちても残す行を
失わず、もう一度実行すれば続きから進む。取り除いた行は一覧のファイルに残る。

最後に、残っている VRChat のログをすべて読み、そこにもある行を足し直す。取り込むときに VRChat のログのフォルダが無かったか、
別のフォルダだったときは、一覧に VRChat のログの行が混ざるため。そのログを、取り込んでから戻し終えるまで（失敗してやり直すときは、
やり直しが終わるまで）に VRChat が消していれば足し直せず、取り込み元のファイルと一覧にだけ残る。

PC の時刻帯を変えた後に、取り込むか元に戻すと、残っている VRChat のログを今の時刻帯で読むので、変える前の出来事が DB で
2 件になることがある。

元に戻せるのは、まだ戻していない取り込みのうち、いちばん新しい 1 件だけ。古い方を先に戻すと、新しい取り込みにも
入っていた行まで消えるため。

v0.34.0 以前の版のバックアップには一覧が無く、元に戻せない。フォルダの中の写し（取り込み前の DB の記録から作った行）は、
取り込み元として読める。逆に、一覧だけのバックアップを v0.34.0 以前の版で元に戻そうとすると、何も変えずにエラーになる。

## 書き出し

書き出しは、logStore の行をそのまま写し、DB にだけ残っている出来事を行に戻して足す。DB だけから作ると、DB に入らない行
（アプリの終了や、読み取れなかった行）が欠けるため。空のアプリに取り込めば、保存した行はすべて残り、DB の出来事も、
下に挙げる例外を除いて元と同じになる。

- ログ同期の排他の中で読む。読めないファイルが 1 つでもあれば、欠けたまま書き出さずに失敗する
- 名前に `.tmp` の付いたフォルダに書き、すべて書けてから名前を付け替える。`.tmp` のまま残ったものは途中で落ちた書き出しで、
  取り込み元にできない
- ワールド参加は ID の行と名前の行の 2 行で 1 つ。DB にある参加は、ID の行の直後に、その名前の行を並べて書く。どの行が
  自分の名前の行かは DB の名前と日時で決める。2 つ同時に動いた VRChat の行が混ざると、近くの行とは限らないため。
  失った方の行は DB から足す。ID の行が期間の外にある参加は、名前の行も書かない。ID の行が前の月にある名前の行は、
  月の先頭に書く。取り込む側は月をまたいで続けて読むので、失敗した参加の組にならないよう、その参加の 2 行は前の月の
  最後に書く
- 名前の行には、どの参加のものかが書かれていない。2 つの VRChat が 10 秒以内に同じ名前のワールドに入ったときや、名前の行が
  10 秒より遅れたときは、近くの失敗した参加に名前が付くことがある
- 同じ文字列の行は 1 つしか保存しないので、同じ名前のワールドへの 2 つの参加で、名前の行の日時まで同じになった記録は、
  DB を logStore から作り直すと片方だけになる
- 日時は、VRChat のログに書かれたままの、PC の時刻帯の値。別の時刻帯の PC で取り込むと、書かれた日時はそのままで、
  その PC の時刻帯の日時として読む
- PC の時刻帯を変えた後に書き出すと、変える前の出来事は、行と DB で日時が食い違い、2 件として書き出される

## tRPCエンドポイント

### 統一エンドポイント

```typescript
// 新しい統一エンドポイント
trpcReact.logSync.syncLogs.useMutation();

// 使用例
const mutation = trpcReact.logSync.syncLogs.useMutation({
  onSuccess: () => {
    // 成功時の処理（キャッシュ無効化は自動実行）
  },
  onError: (error) => {
    // エラー処理
  },
});

await mutation.mutateAsync({ mode: 'FULL' });
```

## クエリ無効化

ログ同期完了後、以下のクエリが自動的に無効化されます：

```typescript
// 写真関連
utils.vrchatPhoto.getVrchatPhotoPathModelList.invalidate();

// ワールド参加ログ関連
utils.vrchatWorldJoinLog.getVRChatWorldJoinLogList.invalidate();
```

## エラーハンドリング

```typescript
const { sync } = useLogSync({
  onError: (error) => {
    // tRPCエラーは自動的にトーストで表示される
    // 必要に応じて追加の処理を実装
    console.error('ログ同期エラー:', error);
  },
});
```

## パフォーマンス考慮事項

1. **差分処理の優先**: 通常の操作では必ずINCREMENTALモードを使用
2. **全件処理の制限**: FULLモードは初回起動と明示的な再同期時のみ使用
3. **バックグラウンド処理**: 6時間間隔で自動的に差分同期を実行
4. **キャッシュ無効化**: 必要なクエリのみを無効化し、不要なリクエストを避ける

## 初回起動判定ロジック

### 判定基準

```typescript
// 既存のワールド参加ログ件数で判定
const { data: existingLogCount, isError: isLogCountError } =
  trpcReact.vrchatWorldJoinLog.getVRChatWorldJoinLogList.useQuery();

const isFirstLaunch = isLogCountError || (existingLogCount ?? 0) === 0;
const syncMode = isFirstLaunch ? LOG_SYNC_MODE.FULL : LOG_SYNC_MODE.INCREMENTAL;
```

### 判定結果

- **FULL（全件処理）**: DBエラー時 OR 既存ログ0件の場合
- **INCREMENTAL（差分処理）**: 既存ログが1件以上ある場合

### キャッシュ戦略

```typescript
// 初回起動判定クエリ
{
  staleTime: 0, // アプリ起動ごとに最新状態で判定
  cacheTime: 1000 * 60 * 1, // 1分後にメモリから削除
  refetchOnWindowFocus: false, // 不要な再取得を防止
  refetchOnReconnect: false,
}

// 通常のデータクエリ（写真リストなど）
{
  staleTime: 1000 * 60 * 5, // 5分間キャッシュ
  refetchOnWindowFocus: false,
}
```

この仕組みにより、真の初回起動時のみ全件処理が実行され、2回目以降の起動では効率的な差分処理が行われます。

## トラブルシューティング

### よくある問題

1. **新しい写真が古いワールドにグループされる**
   - 原因: appendLoglines → loadLogInfo の順序が守られていない
   - 解決: 統一された useLogSync フックを使用

2. **パフォーマンスが悪い**
   - 原因: 不要な全件処理が実行されている
   - 解決: 適切な同期モードを選択、初回起動判定ロジックの確認

3. **UIが更新されない**
   - 原因: クエリキャッシュが無効化されていない
   - 解決: useLogSync フックを使用（自動的に無効化される）

4. **毎回全件処理される**
   - 原因: 初回起動判定が正しく動作していない
   - 解決: DBの既存ログデータを確認、クエリエラーの確認
