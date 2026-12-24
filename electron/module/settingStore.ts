import type { Rectangle } from 'electron';
import Store from 'electron-store';
import { match, P } from 'ts-pattern';
import { z } from 'zod';

import { FolderDigestSchema } from '../lib/brandedTypes';
import { getHost } from '../lib/host';
import {
  resolveSettingStoreName,
  type SettingStoreName as StoreName,
  type ViewerWindowState,
} from '../lib/settingsFile';

const settingStoreKey = [
  'logFilesDir',
  'vrchatPhotoDir',
  'vrchatPhotoExtraDirList',
  'removeAdjacentDuplicateWorldEntriesFlag',
  'backgroundFileCreateFlag',
  'termsAccepted',
  'termsVersion',
  'migrationNoticeShown',
  'photoFolderScanStates',
  'worldJoinImageGenerationEnabled',
  'autoStartEnabled',
] as const;
type SettingStoreKey = (typeof settingStoreKey)[number];

/**
 * フォルダスキャン状態（永続化用）
 * 各フォルダのダイジェストと最終スキャン日時を保持
 */
export const FolderScanStateSchema = z.object({
  /** ファイル一覧のダイジェスト（MD5ハッシュ値、FolderDigest型） */
  digest: FolderDigestSchema,
  /**
   * 最終スキャン完了日時（ISO 8601形式、UTC）
   * このフォルダの処理が完了した時点で更新される
   */
  lastScannedAt: z.iso.datetime({ message: 'Invalid ISO datetime format' }),
});

/** フォルダパス → スキャン状態のマップ */
export const PhotoFolderScanStatesSchema = z.record(
  z.string().min(1),
  FolderScanStateSchema,
);

export type PhotoFolderScanStates = z.infer<typeof PhotoFolderScanStatesSchema>;

const getValue =
  (settingsStore: Store) =>
  (key: SettingStoreKey): unknown => {
    const value = settingsStore.get(key);
    return value;
  };

const setValue =
  (settingsStore: Store) => (key: SettingStoreKey, value: unknown) => {
    settingsStore.set(key, value);
  };

const getStr =
  (get: (key: SettingStoreKey) => unknown) =>
  (key: SettingStoreKey): string | null => {
    const value = get(key);
    return match(value)
      .when(
        (v): v is string => typeof v === 'string',
        (v) => v,
      )
      .otherwise(() => null);
  };

const getBool =
  (get: (key: SettingStoreKey) => unknown) =>
  (key: SettingStoreKey): boolean | null => {
    const value = get(key);
    return match(value)
      .when(
        (v): v is boolean => typeof v === 'boolean',
        (v) => v,
      )
      .otherwise(() => null);
  };

const getLogFilesDir =
  (getS: (key: SettingStoreKey) => string | null) => (): string | null => {
    return getS('logFilesDir');
  };
const setLogFilesDir =
  (set: (key: SettingStoreKey, value: unknown) => void) =>
  (dirPath: string) => {
    set('logFilesDir', dirPath);
  };

/**
 * ユーザーが明示的に設定した写真ディレクトリを返す（未設定なら null）
 *
 * 注意: デフォルトパス（~/Pictures/VRChat）へのフォールバックは行わない。
 * デフォルトフォールバック付きで取得したい場合は
 * vrchatPhoto.service.ts の getVRChatPhotoDirPath() を使うこと。
 */
const getVRChatPhotoDir =
  (getS: (key: SettingStoreKey) => string | null) => (): string | null => {
    return getS('vrchatPhotoDir');
  };
const setVRChatPhotoDir =
  (set: (key: SettingStoreKey, value: unknown) => void) =>
  (dirPath: string) => {
    set('vrchatPhotoDir', dirPath);
  };

const setVRChatPhotoExtraDirList =
  (set: (key: SettingStoreKey, value: unknown) => void) =>
  (dirPaths: string[]) => {
    set('vrchatPhotoExtraDirList', dirPaths);
  };

/**
 * 連続して同じワールドに入った場合に、2回目以降のワールド入場ログを削除するかどうか
 */
const getRemoveAdjacentDuplicateWorldEntriesFlag =
  (getB: (key: SettingStoreKey) => boolean | null) => (): boolean | null => {
    const value = getB('removeAdjacentDuplicateWorldEntriesFlag');
    return match(value)
      .when(
        (v): v is boolean => typeof v === 'boolean',
        (v) => v,
      )
      .otherwise(() => null);
  };
const setRemoveAdjacentDuplicateWorldEntriesFlag =
  (set: (key: SettingStoreKey, value: unknown) => void) => (flag: boolean) => {
    set('removeAdjacentDuplicateWorldEntriesFlag', flag);
  };

/**
 * バックグラウンドでファイル作成処理を行うかどうか
 */
const setBackgroundFileCreateFlag =
  (set: (key: SettingStoreKey, value: unknown) => void) => (flag: boolean) => {
    set('backgroundFileCreateFlag', flag);
  };

const getBackgroundFileCreateFlag =
  (getB: (key: SettingStoreKey) => boolean | null) => (): boolean | null => {
    const value = getB('backgroundFileCreateFlag');
    return match(value)
      .when(
        (v): v is boolean => typeof v === 'boolean',
        (v) => v,
      )
      .otherwise(() => null);
  };

/**
 * 規約同意状態
 */
const getTermsAccepted =
  (getB: (key: SettingStoreKey) => boolean | null) => (): boolean => {
    const value = getB('termsAccepted');
    return value ?? false;
  };

const setTermsAccepted =
  (set: (key: SettingStoreKey, value: unknown) => void) => (flag: boolean) => {
    set('termsAccepted', flag);
  };

const getTermsVersion =
  (getS: (key: SettingStoreKey) => string | null) => (): string => {
    const value = getS('termsVersion');
    return value ?? '';
  };

const setTermsVersion =
  (set: (key: SettingStoreKey, value: unknown) => void) =>
  (version: string) => {
    set('termsVersion', version);
  };

/**
 * 移行通知表示状態
 */
const getMigrationNoticeShown =
  (getB: (key: SettingStoreKey) => boolean | null) => (): boolean => {
    const value = getB('migrationNoticeShown');
    return value ?? false;
  };

const setMigrationNoticeShown =
  (set: (key: SettingStoreKey, value: unknown) => void) => (flag: boolean) => {
    set('migrationNoticeShown', flag);
  };

/**
 * ワールド参加時に画像を自動生成するかどうか
 * デフォルトは無効（false）
 */
const getWorldJoinImageGenerationEnabled =
  (getB: (key: SettingStoreKey) => boolean | null) => (): boolean => {
    const value = getB('worldJoinImageGenerationEnabled');
    return value ?? false;
  };

const setWorldJoinImageGenerationEnabled =
  (set: (key: SettingStoreKey, value: unknown) => void) => (flag: boolean) => {
    set('worldJoinImageGenerationEnabled', flag);
  };

/**
 * ユーザーが意図した自動起動設定を永続化するためのフラグ。
 *
 * 背景: Electron の app.setLoginItemSettings() は OS のログインアイテムに
 * exe パスで登録されるが、electron-updater でアップデートすると exe パスが
 * 変わり、OS 側の登録が無効になる。この settingStore に意図を保存しておくことで、
 * アプリ起動時に OS 状態との不一致を検出し、再登録できるようにする。
 *
 * 対になる処理: settingsController.ts の initializeAppData 内で復元
 * 不要になる条件: Electron が exe パス変更後も登録を維持する仕組みを提供した場合
 */
const getAutoStartEnabled =
  (getB: (key: SettingStoreKey) => boolean | null) => (): boolean | null => {
    return getB('autoStartEnabled');
  };

const setAutoStartEnabled =
  (set: (key: SettingStoreKey, value: unknown) => void) => (flag: boolean) => {
    set('autoStartEnabled', flag);
  };

import path from 'node:path';

import { logger } from './../lib/logger';
import {
  type VRChatPhotoDirPath,
  VRChatPhotoDirPathSchema,
} from './vrchatPhoto/valueObjects';

/**
 * electron-store のクラスを取り出す。
 *
 * electron-store は ESM だけを公開する。処理本体の CJS 出力（`electron/vite.config.ts` で外部化）は
 * これを `require()` で読み、Node は default にクラスを持つ名前空間を返す。Rolldown の相互運用は
 * Node の流儀でその名前空間を丸ごと default として渡すので、`new Store()` は「constructor ではない」で
 * 失敗する。ESM のまま読む環境（Vitest）ではクラスがそのまま届くので、どちらでもクラスを返す。
 * 外部化をやめてバンドルすると、依存（when-exit）がブラウザ向けの実装に解決されて動かない。
 */
export const resolveElectronStoreClass = (imported: unknown): typeof Store =>
  match(imported)
    .when(isElectronStoreClass, (cls) => cls)
    .with({ default: P.when(isElectronStoreClass) }, ({ default: cls }) => cls)
    .otherwise(() => {
      throw new TypeError('electron-store のクラスを読み込めませんでした');
    });

function isElectronStoreClass(value: unknown): value is typeof Store {
  return typeof value === 'function';
}

let settingStore: ReturnType<typeof setSettingStore> | null = null;
const setSettingStore = (name: StoreName) => {
  // 保存先は、electron-store が main プロセスの `app.getPath('userData')` から補う値と同じものを殻から明示して渡す。
  // `app` の無いプロセスで開くと electron-store は保存先を補えないため。
  // 版（projectVersion）は migrations を使うときだけ要るので渡さない
  const ElectronStoreClass = resolveElectronStoreClass(Store);
  const store = new ElectronStoreClass({
    name,
    cwd: getHost().info.paths.userData,
  });
  const { get, set } = {
    get: getValue(store),
    set: setValue(store),
  };
  const { getStr: getS, getBool: getB } = {
    getStr: getStr(get),
    getBool: getBool(get),
  };
  const getVRChatPhotoExtraDirList = () => (): VRChatPhotoDirPath[] => {
    const value = get('vrchatPhotoExtraDirList');
    return match(value)
      .when(
        (v): v is unknown[] => Array.isArray(v),
        (v) => {
          const parsedValue = v.filter(
            (item): item is string => typeof item === 'string',
          );
          return parsedValue.map((item) =>
            VRChatPhotoDirPathSchema.parse(item),
          );
        },
      )
      .otherwise(() => []);
  };

  const _settingStore = {
    __store: store,
    getLogFilesDir: getLogFilesDir(getS),
    setLogFilesDir: setLogFilesDir(set),
    getVRChatPhotoDir: getVRChatPhotoDir(getS),
    setVRChatPhotoDir: setVRChatPhotoDir(set),
    getVRChatPhotoExtraDirList: getVRChatPhotoExtraDirList(),
    setVRChatPhotoExtraDirList: setVRChatPhotoExtraDirList(set),
    getRemoveAdjacentDuplicateWorldEntriesFlag:
      getRemoveAdjacentDuplicateWorldEntriesFlag(getB),
    setRemoveAdjacentDuplicateWorldEntriesFlag:
      setRemoveAdjacentDuplicateWorldEntriesFlag(set),
    getBackgroundFileCreateFlag: getBackgroundFileCreateFlag(getB),
    setBackgroundFileCreateFlag: setBackgroundFileCreateFlag(set),
    setWindowBounds: (bounds: Rectangle) => {
      store.set('windowBounds', bounds);
    },
    // 読むのは main（`electron/lib/settingsFile.ts`）だけ
    setViewerWindow: (state: ViewerWindowState) => {
      store.set('viewerWindow', state);
    },
    getWindowBounds: (): Rectangle | undefined => {
      const bounds = store.get('windowBounds');
      if (
        bounds !== null &&
        typeof bounds === 'object' &&
        'x' in bounds &&
        'y' in bounds &&
        'width' in bounds &&
        'height' in bounds
      ) {
        return bounds as Rectangle;
      }
    },
    getTermsAccepted: getTermsAccepted(getB),
    setTermsAccepted: setTermsAccepted(set),
    getTermsVersion: getTermsVersion(getS),
    setTermsVersion: setTermsVersion(set),
    getMigrationNoticeShown: getMigrationNoticeShown(getB),
    setMigrationNoticeShown: setMigrationNoticeShown(set),
    getWorldJoinImageGenerationEnabled:
      getWorldJoinImageGenerationEnabled(getB),
    setWorldJoinImageGenerationEnabled: setWorldJoinImageGenerationEnabled(set),
    getAutoStartEnabled: getAutoStartEnabled(getB),
    setAutoStartEnabled: setAutoStartEnabled(set),
    getPhotoFolderScanStates: (): PhotoFolderScanStates => {
      const value = get('photoFolderScanStates');
      const result = PhotoFolderScanStatesSchema.safeParse(value);
      return match(result)
        .with({ success: true }, (r) => r.data)
        .with({ success: false }, (r) => {
          // バリデーションエラー時はログ出力して空オブジェクトを返す
          // データ破損は予期しないエラーのため logger.error を使用（Sentry送信対象）
          if (value !== null && value !== undefined) {
            logger.error({
              message:
                'Invalid photoFolderScanStates data, resetting to empty. This may indicate a bug or data corruption.',
              stack: new Error(r.error.message),
              details: {
                valueType: typeof value,
                isArray: Array.isArray(value),
              },
            });
            // 破損データをクリアして次回から正常に動作させる
            set('photoFolderScanStates', {});
          }
          return {};
        })
        .exhaustive();
    },
    setPhotoFolderScanStates: (states: PhotoFolderScanStates) => {
      set('photoFolderScanStates', states);
    },
    clearPhotoFolderScanStates: () => {
      set('photoFolderScanStates', {});
    },
  };
  settingStore = _settingStore;
  return _settingStore;
};

const initSettingStore = (name?: StoreName) => {
  const storeName: StoreName = name ?? resolveSettingStoreName();

  if (settingStore !== null) {
    const existsPath = settingStore.__store.path;
    const existsName = path.basename(existsPath, '.json');
    logger.info(
      `SettingStore already initialized. existsName: ${existsName}, newName: ${storeName}。file: ${existsPath}`,
    );
    if (existsName === storeName) {
      return getSettingStore();
    }
    throw new Error('SettingStore already initialized');
  }
  setSettingStore(storeName);
  return getSettingStore();
};
const initSettingStoreForTest = (
  settingStoreSpy: ReturnType<typeof getSettingStore>,
) => {
  settingStore = settingStoreSpy;
};
const getSettingStore = () => {
  if (settingStore === null) {
    throw new Error('SettingStore not initialized');
  }
  return settingStore;
};

export interface SettingStore {
  __store: Store;
  getLogFilesDir: () => string | null;
  setLogFilesDir: (dirPath: string) => void;
  getVRChatPhotoDir: () => string | null;
  setVRChatPhotoDir: (dirPath: string) => void;
  getVRChatPhotoExtraDirList: () => VRChatPhotoDirPath[];
  setVRChatPhotoExtraDirList: (dirPaths: string[]) => void;
  getRemoveAdjacentDuplicateWorldEntriesFlag: () => boolean | null;
  setRemoveAdjacentDuplicateWorldEntriesFlag: (flag: boolean) => void;
  getBackgroundFileCreateFlag: () => boolean | null;
  setBackgroundFileCreateFlag: (flag: boolean) => void;
  getWindowBounds: () => Rectangle | undefined;
  setWindowBounds: (bounds: Rectangle) => void;
  setViewerWindow: (state: ViewerWindowState) => void;
  getTermsAccepted: () => boolean;
  setTermsAccepted: (accepted: boolean) => void;
  getTermsVersion: () => string;
  setTermsVersion: (version: string) => void;
  getMigrationNoticeShown: () => boolean;
  setMigrationNoticeShown: (shown: boolean) => void;
  getWorldJoinImageGenerationEnabled: () => boolean;
  setWorldJoinImageGenerationEnabled: (flag: boolean) => void;
  getAutoStartEnabled: () => boolean | null;
  setAutoStartEnabled: (flag: boolean) => void;
  getPhotoFolderScanStates: () => PhotoFolderScanStates;
  setPhotoFolderScanStates: (states: PhotoFolderScanStates) => void;
  clearPhotoFolderScanStates: () => void;
}

export { getSettingStore, initSettingStore, initSettingStoreForTest };
