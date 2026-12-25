# ログ同期アーキテクチャ

VRChat ログファイルと写真の関連付けを正しく行うための同期処理規約。

---

## 重要度: CRITICAL

**違反すると写真が間違ったワールドに分類されます**

---

## 実行順序（厳守）

```
appendRawLogs → registerLogs → registerPhotos → cache invalidation
```

この順序を守らないとデータ整合性が崩れる。

---

## 使用方法

### フロントエンド

```typescript
// ✅ 許可: useLogSync フックを使用
const { syncLogs } = useLogSync();
await syncLogs();

// ❌ 禁止: 個別関数を直接呼び出し
await appendRawLogs(lock, true);
await registerLogs(lock, source, progress);
```

### バックエンド

```typescript
// ✅ 許可: syncLogs() サービスを使用
await syncLogs();

// ❌ 禁止: 個別関数を直接呼び出し
await appendRawLogs(lock, true);
await registerLogs(lock, source, progress);
```

---

## 同期モード

| モード      | 用途                       | 処理内容     |
| ----------- | -------------------------- | ------------ |
| FULL        | 初回起動、設定更新時       | 完全な再処理 |
| INCREMENTAL | 通常更新、バックグラウンド | 差分のみ処理 |

---

## アーキテクチャ

```
VRChat Log Files
       ↓
  appendRawLogs()   ← ログの行を、アプリの保存先に足す
       ↓
  registerLogs()    ← ワールド参加・プレイヤーの参加と退出を DB に登録
       ↓
  registerPhotos()  ← 写真を DB に登録
       ↓
 cache invalidation ← React Queryキャッシュを無効化
       ↓
  Photos Display    ← 写真が正しいワールドに表示
```

---

## なぜこの順序か

1. **appendRawLogs**: VRChat が消す前に、ログの行をアプリの保存先に残す
2. **registerLogs**: ログの行からワールド参加などを読み取り、DB に登録
3. **registerPhotos**: 写真を DB に登録
4. **cache invalidation**: フロントエンドのキャッシュを更新

順序が崩れると、古いキャッシュが使われたり、不完全なデータで表示されたりする。

---

## 関連ドキュメント

- `docs/log-sync-architecture.md` - 詳細なアーキテクチャ説明
- `electron/module/logSync/` - 同期サービス実装
- `src/v2/hooks/useLogSync.ts` - フロントエンドフック
