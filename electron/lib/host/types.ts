/**
 * 処理本体（electron/module/）が、アプリの殻から受け取る機能の型。
 *
 * 処理本体を utilityProcess で動かすと、`app`・`dialog`・`clipboard`・`shell`・
 * `Notification` は子プロセスから使えない。処理本体は Electron を直接触らず、
 * 殻が実装するこの型を通して OS の機能を使う。
 *
 * 値の受け渡し方は 3 種類に分けている。
 * - `HostInfo`: 起動後に変わらない値。起動時に 1 度だけ渡す
 * - `HostShell`: OS とウィンドウの操作。殻が別プロセスになると往復が要るので、すべて Promise を返す
 * - `HostUpdater`: アプリの自動更新。更新の状態は殻が持ち、変わるたびに処理本体へ知らせる
 *
 * Electron や electron-updater の型（`OpenDialogReturnValue`・`UpdateCheckResult` など）は使わない。
 * 処理本体の型がそれらに依存すると、別の殻（Electrobun・Tauri の sidecar 構成）へ移せなくなるため。
 * どの型も、プロセスの間で受け渡せる素のデータだけで組む。
 */

/** OS が決めるディレクトリ。Electron の `app.getPath()` の値に対応する */
export interface HostPaths {
  /** 設定・DB・ログ・サムネイルの保存先。例: `%APPDATA%\\VRChatAlbums` */
  readonly userData: string;
  /** ログの保存先。例: `%APPDATA%\\VRChatAlbums\\logs` */
  readonly logs: string;
  readonly downloads: string;
  readonly pictures: string;
  readonly temp: string;
}

/** 起動後に変わらない、殻についての情報 */
export interface HostInfo {
  readonly paths: HostPaths;
  readonly appVersion: string;
  /** 配布用にパッケージされた状態で動いているか。開発時は false */
  readonly isPackaged: boolean;
  /**
   * 同梱リソース（フォントなど）を置くディレクトリ。
   * パッケージ時は `process.resourcesPath`、開発時は `electron/resources`。
   */
  readonly resourcesPath: string;
}

export type OpenDialogProperty =
  | 'openDirectory'
  | 'openFile'
  | 'multiSelections';

export type OpenDialogResult =
  | { readonly canceled: true }
  | { readonly canceled: false; readonly filePaths: readonly string[] };

export interface SaveDialogOptions {
  readonly defaultPath: string;
  readonly filters: readonly {
    readonly name: string;
    readonly extensions: readonly string[];
  }[];
}

export type SaveDialogResult =
  | { readonly canceled: true }
  | { readonly canceled: false; readonly filePath: string };

/** 殻が実装する OS の操作 */
export interface HostShell {
  /**
   * OS の既定のアプリでパスを開く。
   * 失敗時は OS が返したエラーメッセージを、成功時は空文字列を返す（Electron の `shell.openPath` と同じ）。
   */
  openPath(targetPath: string): Promise<string>;
  /** ファイルを OS のゴミ箱へ移す。移せなければ reject する */
  trashItem(targetPath: string): Promise<void>;
  /** 写真を一覧から外したことを、開いているすべてのウィンドウに知らせる */
  photoRemoved(photoId: string): Promise<void>;
  /**
   * アプリの外へドラッグで渡すファイルを預ける。実際に渡し始めるのは、画面が受け取った番号を殻へ
   * 送ったとき（`electron/photoDrag.ts`）。どれか 1 組を渡し始めると、預かっている組は全部捨てる。
   *
   * @param filePaths 1 つ以上の絶対パス
   * @returns 預けた組の番号
   */
  holdDragFiles(filePaths: readonly string[]): Promise<string>;
  /** 既定のブラウザで URL を開く。URL の許可判定は呼び出し側が済ませてから渡す */
  openExternal(url: string): Promise<void>;
  showOpenDialog(
    properties: readonly OpenDialogProperty[],
  ): Promise<OpenDialogResult>;
  showSaveDialog(options: SaveDialogOptions): Promise<SaveDialogResult>;
  /** PNG ファイルを読み、画像としてクリップボードへ書き込む */
  writeClipboardImageFromPngFile(pngPath: string): Promise<void>;
  writeClipboardText(text: string): Promise<void>;
  /** OS の通知を表示する。クリック時の動作は持たない */
  notify(notification: {
    readonly title: string;
    readonly body: string;
  }): Promise<void>;
  /** OS へのログイン時にアプリを起動する設定 */
  getOpenAtLogin(): Promise<boolean>;
  setOpenAtLogin(openAtLogin: boolean): Promise<void>;
  /** メインウィンドウを再読み込みする。ウィンドウが無ければ何もしない */
  reloadWindow(): Promise<void>;
  /**
   * 利用者が規約に同意したことを殻へ知らせる。
   *
   * 同意の保存は処理本体が済ませてから呼ぶ。殻は同意を前提にする自分の機能
   * （エラー監視の送信の開始）をここで有効にする。何を有効にするかは殻が決める。
   */
  onTermsAccepted(): Promise<void>;
}

/**
 * 殻が持つ、アプリの更新の状態。画面の表示はこの値だけで決まる。
 *
 * 自動で入れ替えられる環境では、見つかった版のダウンロードがすぐ始まるので
 * `downloading` → `downloaded`（失敗すれば `failed`）と進み、できない環境では `available` で止まる。
 */
export type HostUpdateStatus =
  /** 新しい版はまだ見つかっていない */
  | { readonly status: 'none' }
  /** 新しい版があり、利用者が配布ページから入手する */
  | { readonly status: 'available'; readonly version: string }
  | {
      readonly status: 'downloading';
      readonly version: string;
      /** 0〜100 の整数 */
      readonly percent: number;
    }
  /** 再起動すれば入れ替えられる */
  | { readonly status: 'downloaded'; readonly version: string }
  /** ダウンロードに失敗した。もう一度確認すると、ダウンロードもやり直す */
  | { readonly status: 'failed'; readonly version: string };

/** 殻が実装するアプリの自動更新 */
export interface HostUpdater {
  /**
   * 配布元に新しい版があるかを確かめ、あれば true を返す。
   * 自動インストールできる環境では、見つかった版のダウンロードも始まる（完了は待たない）。
   * 更新の仕組みが動かない環境（開発時など）では false を返す。確認に失敗すると reject する。
   */
  checkForUpdates(): Promise<boolean>;
  /** アプリを終了し、ダウンロード済みの版を入れる */
  quitAndInstall(): Promise<void>;
  /**
   * 今の更新の状態。以後の変化は、殻が処理本体へ知らせる
   * （`electron/lib/backendProcess/protocol.ts` の `updateStatus`）
   */
  getStatus(): Promise<HostUpdateStatus>;
}

/** 処理本体が殻から受け取るもの全体 */
export interface Host {
  readonly info: HostInfo;
  readonly shell: HostShell;
  readonly updater: HostUpdater;
}
