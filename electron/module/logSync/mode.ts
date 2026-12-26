import { match } from 'ts-pattern';

import type { InitLaunch } from '../initProgress/schema';

/**
 * ログ同期のモード定義
 */
export const LOG_SYNC_MODE = {
  /**
   * 全件処理モード
   * - 初回起動時
   * - 設定画面からの手動更新時
   */
  FULL: 'FULL',
  /**
   * 差分処理モード
   * - 通常の更新時
   * - バックグラウンド更新時
   */
  INCREMENTAL: 'INCREMENTAL',
} as const;

export type LogSyncMode = (typeof LOG_SYNC_MODE)[keyof typeof LOG_SYNC_MODE];

/**
 * ログ同期モードを進捗ストリームの起動種別の表記に変換する。
 */
export const toInitSyncMode = (mode: LogSyncMode): InitLaunch['syncMode'] =>
  match(mode)
    .with(LOG_SYNC_MODE.FULL, () => 'full' as const)
    .with(LOG_SYNC_MODE.INCREMENTAL, () => 'incremental' as const)
    .exhaustive();
