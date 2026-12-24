/**
 * main プロセスと処理本体（utilityProcess）の間で、起動・終了と main からの指示を伝えるメッセージの形。
 *
 * 両者は 1 本の通信路（Electron では utilityProcess と parentPort）を共有し、その上に 3 種類のメッセージが流れる。
 * - このファイルの制御メッセージ（起動時の情報・準備完了・終了・main からの指示）
 * - 殻の操作の要求と応答（`electron/lib/hostRpc/protocol.ts`）
 * - エラー監視の SDK が自分で使うメッセージ（`@sentry/electron` が受け手から隠す）
 *
 * 受け手はそれぞれ自分の `kind` だけを読み、他のメッセージは無視する。
 * tRPC のメッセージはこの通信路を通らず、画面と処理本体の間の MessagePort を流れる（`electron/lib/trpcTransport/`）。
 */
import { z } from 'zod';

import type { HostInfo } from '../host/types';
import { ViewerWindowStateSchema } from '../settingsFile';

const HostInfoSchema = z.object({
  paths: z.object({
    userData: z.string(),
    logs: z.string(),
    downloads: z.string(),
    pictures: z.string(),
    temp: z.string(),
  }),
  appVersion: z.string(),
  isPackaged: z.boolean(),
  resourcesPath: z.string(),
}) satisfies z.ZodType<HostInfo>;

/** `HostUpdateStatus`（`../host/types`）の形。main が送る値の型をこの形で確かめるので、状態を足すと送る側で型エラーになる */
const HostUpdateStatusSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('none') }),
  z.object({ status: z.literal('available'), version: z.string() }),
  z.object({
    status: z.literal('downloading'),
    version: z.string(),
    percent: z.number(),
  }),
  z.object({ status: z.literal('downloaded'), version: z.string() }),
  z.object({ status: z.literal('failed'), version: z.string() }),
]);

/** main から処理本体へ送るメッセージ */
export const MainToBackendSchema = z.discriminatedUnion('kind', [
  z.object({
    /** 起動直後に 1 度だけ送る。処理本体はこれを受け取るまで何も始めない */
    kind: z.literal('init'),
    info: HostInfoSchema,
    /** main がエラー監視を初期化したか。していなければ処理本体も初期化しない（送る経路が無い） */
    errorReporting: z.boolean(),
    /**
     * 起動の時点でアプリが常駐中か。起動し直した処理本体も、常駐中なら定期的なログの同期を始める。
     * 処理本体が止まっている間に常駐へ入った・抜けた結果も、この値で起動時に届く
     */
    backgroundSync: z.boolean(),
  }),
  z.object({
    /** 画面の文書 1 つ分の tRPC の接続。port はメッセージの ports で渡す */
    kind: z.literal('connect'),
    connectionId: z.string().min(1),
  }),
  z.object({
    /** 画面の文書が入れ替わったので、前の接続を閉じる */
    kind: z.literal('disconnect'),
    connectionId: z.string().min(1),
  }),
  z.object({
    /**
     * アプリの更新の状態が変わった。画面へ送る。
     * 処理本体が止まっている間に失われても、画面は接続し直したときに今の状態を問い合わせる
     */
    kind: z.literal('updateStatus'),
    status: HostUpdateStatusSchema,
  }),
  z.object({
    /**
     * 常駐に入った（true）・ウィンドウを開いて抜けた（false）。常駐中だけ定期的なログの同期を動かす。
     * 処理本体が止まっている間は送らず、次の起動の `init` の `backgroundSync` で伝える
     */
    kind: z.literal('setBackgroundSync'),
    enabled: z.boolean(),
  }),
  z.object({
    /** 閉じたウィンドウの位置と大きさを、次の起動のために設定へ保存する */
    kind: z.literal('setWindowBounds'),
    bounds: z.object({
      x: z.number(),
      y: z.number(),
      width: z.number(),
      height: z.number(),
    }),
  }),
  z.object({
    /** 写真のウィンドウの位置と大きさを、次に開くときのために設定へ保存する */
    kind: z.literal('setViewerWindow'),
    state: ViewerWindowStateSchema,
  }),
  z.object({
    /** アプリの終了。実行中の DB の処理を待ち、DB を閉じてからプロセスを終える */
    kind: z.literal('shutdown'),
  }),
]);

export type MainToBackendMessage = z.infer<typeof MainToBackendSchema>;

/**
 * main が `shutdown` を送ってから、処理本体が自分で終わるのを待つ上限。超えたら main が強制終了する。
 * 処理本体は、終了の処理（DB の処理の待ち・エラー監視への送信）をこの時間の内に収める
 */
export const BACKEND_SHUTDOWN_TIMEOUT_MS = 5_000;

/** 処理本体から main へ送るメッセージ */
export const BackendToMainSchema = z.discriminatedUnion('kind', [
  z.object({
    /** 設定と DB を開き終え、tRPC の接続を受け付けられる */
    kind: z.literal('ready'),
  }),
]);

export type BackendToMainMessage = z.infer<typeof BackendToMainSchema>;

/**
 * 届いた値が制御メッセージなら読み、そうでなければ null を返す。
 * 同じ通信路の別の種類のメッセージ（殻の操作の要求・エラー監視）は null になる。
 */
export const parseControlMessage = <T>(
  schema: z.ZodType<T>,
  raw: unknown,
): T | null => {
  const result = schema.safeParse(raw);
  return result.success ? result.data : null;
};
