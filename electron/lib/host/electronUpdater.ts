import type { AppUpdater } from 'electron-updater';
import { match } from 'ts-pattern';

import { logger } from '../logger';
import type { StagedUpdate } from './stagedUpdate';
import type { HostUpdater, HostUpdateStatus } from './types';

/**
 * このプラットフォームでアップデートを自動でダウンロード・インストールできるか。
 *
 * macOS ビルドは署名なしの dmg だけを配布している。electron-updater の MacUpdater は
 * zip を、Squirrel.Mac はコード署名を必要とするため、macOS では自動インストールが
 * 成立しない。macOS ではダウンロードページへの誘導に切り替える。
 */
export const canAutoInstallUpdates = (
  platform: NodeJS.Platform = process.platform,
): boolean => platform !== 'darwin';

/**
 * アプリを閉じたときに、ダウンロード済みの更新を裏で入れるか。
 *
 * Windows では入れない。インストーラは窓を出さずに 20 秒ほどかけて全ファイルを消して書き直し、
 * その間に利用者が開き直したアプリを、使っている途中でも終わらせる。書き直しの途中で PC の電源を切ると、
 * アプリのファイルが消えたままになる。代わりに、動いている間に用意した版へ切り替える（`./stagedUpdate.ts`）。
 *
 * AppImage は 1 つのファイルの置き換えで終わり、動いているアプリに触らない。
 */
export const canInstallUpdatesOnQuit = (
  platform: NodeJS.Platform = process.platform,
): boolean => platform === 'linux';

/** 殻の更新が使う electron-updater の部分。テストが偽物を渡せるよう、使う操作だけに絞る */
export type AutoUpdaterSource = Pick<
  AppUpdater,
  | 'autoDownload'
  | 'autoInstallOnAppQuit'
  | 'on'
  | 'checkForUpdates'
  | 'quitAndInstall'
>;

/**
 * インストールを electron-updater に渡してから、アプリが終わるのを待つ上限。
 *
 * electron-updater はインストーラを起動できたときだけ、すぐ（次のイベントループの周回で）アプリを終える。
 * 起動できなかったときは何もしないので、処理本体の止まったアプリが、更新中の画面を出したまま残る。
 * 正常なら 2 秒ほどで終わる（処理本体はこの時点で止まっていて、Windows でインストーラの窓を待つ
 * `INSTALLER_WINDOW_LEAD_MS` だけが加わる）ので、遅いディスクでのインストーラの起動を見込んでも
 * 十分に長い。
 */
export const FORCE_QUIT_AFTER_INSTALL_MS = 10_000;

/** 更新のインストールのときに、殻がアプリの終了をどう扱うか */
export interface UpdaterQuitControl {
  /** 処理本体を終わらせ、その後の終了の手順で処理本体を待ち直さないようにする */
  readonly prepareQuit: () => Promise<void>;
  /** アプリを終える。既に終わり始めていれば何もしない */
  readonly forceQuit: () => void;
  /** 待ってから関数を呼ぶ。テストが時間を進めずに確かめるための差し替え口。既定は setTimeout */
  readonly schedule?: (callback: () => void, delayMs: number) => void;
}

/**
 * electron-updater で自動更新を動かす殻の実装。
 *
 * 更新の状態は electron-updater のイベントと、確認の結果に付くダウンロードの Promise から組み立てて殻の側に保持し、
 * 変わるたびに `onStatusChange` で知らせる。進み具合は整数の % が変わったときだけ知らせ、送る量を抑える。
 * main プロセスで 1 度だけ作る。作るたびにイベントの購読が増える。
 *
 * `quitAndInstall` は、先に `prepareQuit` で処理本体を終わらせてから electron-updater に渡す。
 * electron-updater はインストーラを起動してすぐにアプリを終えるので、先に渡すと処理本体が
 * DB を閉じる前にインストーラがファイルを置き換え始めうる。
 * 利用者がアプリを終えたときの自動インストール（`autoInstallOnAppQuit`）は、`canInstallUpdatesOnQuit` の
 * 環境だけで有効にする。`quit` のときに走り、そのときには通常の終了の手順で処理本体は終わっている。
 *
 * `staged` で用意が済んでいれば、インストーラで入れ直さず、切り替えて開き直す。用意が済むまで画面は
 * ダウンロード中のままにするので、「再起動して更新」が出たときには、ふつうはすぐ切り替えられる。
 *
 * インストーラを起動できなかったとき（`error` が届く、または `FORCE_QUIT_AFTER_INSTALL_MS` の間に
 * アプリが終わらない）は `forceQuit` でアプリを終える。処理本体は止まっているので、残しても利用者は
 * 何もできない。次の起動で更新は改めて見つかる。このとき処理本体にはもう失敗を返せないので、
 * ここでエラーとして記録する。
 *
 * @param autoUpdater electron-updater の `autoUpdater`。テストは偽物を渡す
 * @param quitControl インストールの前後のアプリの終了の扱い
 * @param staged 更新を裏で用意して切り替える仕組み。無い環境では null
 * @param onStatusChange 更新の状態が変わるたびに、新しい状態を受け取る
 * @param canAutoInstall 自動でダウンロードし、「再起動して更新」で入れられるようにするか
 * @param installsOnQuit アプリを終えたときに自動でインストールするか
 */
export const createElectronUpdater = (
  autoUpdater: AutoUpdaterSource,
  quitControl: UpdaterQuitControl,
  staged: Pick<StagedUpdate, 'stage' | 'switchAndRelaunch'> | null,
  onStatusChange: (status: HostUpdateStatus) => void,
  canAutoInstall = canAutoInstallUpdates(),
  installsOnQuit = canInstallUpdatesOnQuit(),
): HostUpdater => {
  const schedule =
    quitControl.schedule ??
    ((callback: () => void, delayMs: number) => {
      setTimeout(callback, delayMs);
    });
  /** インストールを electron-updater に渡した後か。その後の `error` はインストールの失敗として扱う */
  let installRequested = false;
  let current: HostUpdateStatus = { status: 'none' };
  /** 直近の確認で見つかった版の、入れられるファイルが手元に揃ったか */
  let installerReady = false;
  /** 直近にダウンロードし終えた版 */
  let downloadedVersion: string | null = null;
  const setStatus = (next: HostUpdateStatus): void => {
    current = next;
    onStatusChange(next);
  };

  autoUpdater.autoDownload = canAutoInstall;
  autoUpdater.autoInstallOnAppQuit = installsOnQuit;

  // 確認のたびに届く。自動ダウンロードはこの直後に始まる
  autoUpdater.on('update-available', ({ version }) => {
    if (!canAutoInstall) {
      setStatus({ status: 'available', version });
      return;
    }
    installerReady = false;
    match(current)
      // ダウンロード中の確認では、electron-updater は始めていたダウンロードを続ける
      .with({ status: 'downloading' }, () => {})
      .with({ status: 'downloaded', version }, () => {})
      .otherwise(() =>
        setStatus({ status: 'downloading', version, percent: 0 }),
      );
  });

  // 見つかっていた版の配布が取り下げられた。ダウンロード中・済みの版はそのまま入れられる
  autoUpdater.on('update-not-available', () => {
    if (current.status === 'available' || current.status === 'failed') {
      setStatus({ status: 'none' });
    }
  });

  autoUpdater.on('download-progress', (progress) => {
    // ダウンロード済みの版でも、配布の情報が書き換わっていれば確認のときにダウンロードし直すので、済みからも戻る
    if (current.status !== 'downloading' && current.status !== 'downloaded') {
      return;
    }
    const percent = Math.min(100, Math.max(0, Math.floor(progress.percent)));
    if (current.status === 'downloading' && current.percent === percent) {
      return;
    }
    setStatus({ status: 'downloading', version: current.version, percent });
  });

  autoUpdater.on('update-downloaded', ({ version, downloadedFile }) => {
    installerReady = true;
    downloadedVersion = version;
    if (staged === null) {
      setStatus({ status: 'downloaded', version });
      return;
    }
    // 用意できなくても、入れ直すインストーラは手元にあるので、再起動すれば更新できる
    void staged.stage(downloadedFile, version).then(() => {
      // 用意の間に次の版を見つけていれば、その版の用意を待つ
      if (installerReady && downloadedVersion === version) {
        setStatus({ status: 'downloaded', version });
      }
    });
  });

  // 確認・ダウンロード・インストールの失敗が、区別なくここに届く。
  // ダウンロードの失敗を画面に出す判断は、確認の結果に付く Promise で行う
  autoUpdater.on('error', (error) => {
    if (!installRequested) {
      logger.warn(`アップデート処理中にエラーが発生しました: ${error.message}`);
      return;
    }
    logger.error({
      message: new Error('Failed to start the update installer', {
        cause: error,
      }),
    });
    // 有効のままだと、electron-updater は終了のときにもう一度インストールを試し、同じ失敗を繰り返す
    autoUpdater.autoInstallOnAppQuit = false;
    quitControl.forceQuit();
  });

  return {
    checkForUpdates: async () => {
      const result = await autoUpdater.checkForUpdates();
      // 失敗の内容は error イベントでログに残る。
      // ダウンロードし直して失敗すると、electron-updater は前のファイルも消すので、済みの表示も失敗に変える。
      // 揃った後の後始末だけが失敗したときは、そのまま入れられる
      result?.downloadPromise?.catch(() => {
        if (!installerReady && current.status !== 'none') {
          setStatus({ status: 'failed', version: current.version });
        }
      });
      return result?.isUpdateAvailable ?? false;
    },
    quitAndInstall: async () => {
      await quitControl.prepareQuit();
      if (await staged?.switchAndRelaunch()) {
        quitControl.forceQuit();
        return;
      }
      installRequested = true;
      schedule(() => {
        logger.error({
          message: new Error('App did not quit after starting the update'),
        });
        quitControl.forceQuit();
      }, FORCE_QUIT_AFTER_INSTALL_MS);
      autoUpdater.quitAndInstall();
    },
    getStatus: async () => current,
  };
};
