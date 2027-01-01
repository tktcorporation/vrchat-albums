import type { RunStage } from '../../../electron/module/initProgress/schema';

export type Language = 'en' | 'ja';

/**
 * 起動画面の見出しを選ぶための起動種別。
 * `pending` は DB の準備中で起動種別がまだ分からない間、`fullResync` は初回ではないが
 * 写真フォルダの変更などで全件を読み直す起動。
 */
export type StartupLaunchVariant =
  | 'pending'
  | 'firstLaunch'
  | 'fullResync'
  | 'incremental';

// 翻訳キーのパスを生成するための型
type RecursiveKeyOf<TObj> = {
  [TKey in keyof TObj & (string | number)]: TObj[TKey] extends Record<
    string,
    unknown
  >
    ? `${TKey}` | `${TKey}.${RecursiveKeyOf<TObj[TKey]>}`
    : `${TKey}`;
}[keyof TObj & (string | number)];

// 翻訳キーの型
export type TranslationKey = RecursiveKeyOf<Translations>;

export interface Translations {
  common: {
    settings: string;
    close: string;
    submit: string;
    loading: string;
    refresh: string;
    syncFailed: string;
    unreadableLogs: {
      title: string;
      more: string;
    };
    logsNotStored: {
      title: string;
      description: string;
    };
    search: {
      open: string;
      clear: string;
      empty: string;
      hint: string;
      trigger: string;
      placeholder: string;
      loading: string;
      noSuggestions: string;
      loadingFrequentItems: string;
      world: string;
      player: string;
      clearInput: string;
      searchFor: string;
      frequentItems: string;
    };
    errorBoundary: {
      title: string;
      retry: string;
    };
    reportBug: string;
    toast: {
      error: string;
      warning: string;
    };
    contextMenu: {
      copyPhotoData: string;
      selectPhoto: string;
      openInPhotoApp: string;
      openInViewer: string;
      showInExplorer: string;
      worldInfo: string;
    };
    share: string;
    copy: string;
  };
  window: {
    minimize: string;
    maximize: string;
  };
  gallery: {
    empty: string;
    checkFolders: string;
    copySelected: string;
    selectedCount: string;
    copiedCount: string;
    copyFailed: string;
    jumpToDate: string;
  };
  visit: {
    playerCount: string;
    copyPlayers: string;
    instance: string;
    openWorld: string;
    openInstance: string;
    copyWorldUrl: string;
    copyInstanceUrl: string;
  };
  viewer: {
    rotate: string;
    info: string;
    filmstrip: string;
    slideshow: string;
    pause: string;
    zoomIn: string;
    zoomOut: string;
    actualSize: string;
    fit: string;
    fullScreen: string;
    exitFullScreen: string;
    trash: string;
    trashTitle: string;
    trashFailed: string;
    cancel: string;
    previous: string;
    next: string;
    unavailable: string;
  };
  debug: {
    sqliteConsole: {
      title: string;
      queryLabel: string;
      shortcut: string;
      placeholder: string;
      execute: string;
      resultLabel: string;
      noResult: string;
      enableDebugLog: string;
      throwErrorButton: string;
      errorThrownSuccess: string;
    };
  };
  locationHeader: {
    ungrouped: string;
    share: string;
    copyToClipboard: string;
    downloadImage: string;
    showAllPlayers: string;
    copied: string;
    imageUnavailable: string;
    previewGenerationFailed: string;
  };
  settings: {
    tabs: {
      display: string;
      folders: string;
      startup: string;
      data: string;
      about: string;
    };
    photoOpen: {
      title: string;
      viewer: string;
      system: string;
    };
    system: {
      startupLaunch: string;
      startupError: string;
      startupSuccess: string;
      backgroundUpdate: string;
      worldJoinImageGeneration: string;
      worldJoinImageGenerationDescription: string;
    };
    theme: {
      title: string;
      system: string;
      light: string;
      dark: string;
    };
    paths: {
      revert: string;
      setup: string;
      continue: string;
      invalid: string;
      noLogs: string;
      logExample: string;
      photoDirectory: string;
      logFile: string;
      browse: string;
      extraDirectoriesLabel: string;
      addExtraDirectory: string;
      addExtraDirectoryButton: string;
      removeExtraDirectory: string;
      rebuild: string;
      rebuildDescription: string;
      rebuildAction: string;
    };
    export: {
      title: string;
      period: string;
      periodAll: string;
      period3m: string;
      periodCustom: string;
      startDate: string;
      endDate: string;
      destination: string;
      run: string;
      running: string;
      done: string;
      doneDetail: string;
      failed: string;
      invalidPeriod: string;
    };
    import: {
      title: string;
      drop: string;
      selectFiles: string;
      selectFolder: string;
      selectFailed: string;
      clear: string;
      run: string;
      running: string;
      done: string;
      lines: string;
      failed: string;
      history: string;
      historyLoadFailed: string;
      rollback: string;
      rolledBack: string;
      rollbackDone: string;
      rollbackFailed: string;
    };
    info: {
      openLog: string;
      update: {
        checkForUpdates: string;
        checking: string;
        upToDate: string;
        downloading: string;
        restartToUpdate: string;
        installing: string;
        checkFailed: string;
        downloadFailed: string;
        retry: string;
        openDownloadPage: string;
        availableOpenDownloadPage: string;
      };
      licenses: string;
    };
  };
  initError: {
    permission: string;
    database: string;
    network: string;
    generic: string;
    retry: string;
  };
  initProgress: {
    /** 起動・同期処理の各ステージの表示名 */
    stage: Record<RunStage, string>;
    /** 起動画面（撮影月ごとの写真を年ごとの輪に並べた図と件数で、読み込みの進み具合を見せる画面） */
    timeline: {
      /** 見出し。起動種別ごと（`pending` は起動種別の判定前） */
      headline: Record<StartupLaunchVariant, string>;
      /** 累計を 1 文にしたもの。`{photos}` `{worlds}` `{people}` に件数が入る */
      summary: string;
      /** 読み込みが完了したときの表示 */
      ready: string;
      /** 進捗バーの読み上げ名 */
      progressLabel: string;
      /** 年ごとの輪の図の読み上げ名 */
      chartLabel: string;
      /** 件数の説明。`{current}` `{total}` `{month}` に値が入る */
      detail: {
        photosInMonth: string;
        photos: string;
        files: string;
        folders: string;
        logs: string;
      };
    };
  };
  pullToRefresh: {
    refreshing: string;
  };
  terms: {
    title: string;
    updateTitle: string;
    accept: string;
    saveFailed: string;
    loadFailed: string;
    retry: string;
  };
  migration: {
    title: string;
    description: string;
    items: {
      database: string;
      logStore: string;
      settings: string;
    };
    labels: {
      oldApp: string;
      newApp: string;
      note1: string;
      note2: string;
    };
    buttons: {
      skip: string;
      migrate: string;
      migrating: string;
    };
    toast: {
      success: string;
      successDetail: string;
      error: string;
    };
  };
}
