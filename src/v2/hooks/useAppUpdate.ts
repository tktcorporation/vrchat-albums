import { trpcReact } from '@/trpc';

import { RELEASES_LATEST_URL } from '../constants/externalLinks';

/**
 * アプリの更新の状態と操作。操作バーと設定が、同じ状態を同じ操作で見せるために使う。
 *
 * 状態は殻が変わるたびに送ってくるので、画面からは問い合わせ直さない。
 */
export const useAppUpdate = () => {
  const { data: status } = trpcReact.updater.subscribeStatus.useSubscription();
  const check = trpcReact.updater.checkForUpdates.useMutation();
  const install = trpcReact.updater.quitAndInstall.useMutation();
  const openUrl = trpcReact.electronUtil.openUrlInDefaultBrowser.useMutation();

  return {
    /** 最初の状態が届くまでは undefined */
    status,
    /** この画面から行った確認の結果。まだ確認していなければ undefined */
    checkOutcome: check.data,
    isChecking: check.isPending,
    /** 新しい版を確かめる。ダウンロードに失敗していれば、ダウンロードもやり直す */
    checkForUpdates: () => check.mutate(),
    isInstalling: install.isPending,
    restartToUpdate: () => install.mutate(),
    openDownloadPage: () => openUrl.mutate(RELEASES_LATEST_URL),
  };
};
