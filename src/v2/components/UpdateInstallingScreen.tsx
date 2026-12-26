import type { ReactNode } from 'react';

import { ProgressBar } from '@/components/ui/progress';

import appIcon from '../../../assets/icon.svg?inline';
import { useIsInstallingUpdate } from '../hooks/useAppUpdate';
import { useI18n } from '../i18n/store';

/**
 * 更新のインストールを始めてから、アプリが終わるまでの画面。
 *
 * 用意した版へ切り替えるときは、この画面の後に新しい版のウィンドウが開く。通常のインストーラを使うときは
 * インストーラの窓（アプリのアイコンと進み具合の棒）が出るので、つながって見えるよう同じ要素で組む。
 * 押したボタンごと画面が替わるので、見出しへフォーカスを移して読み上げさせる。
 * 出ている間に処理本体との接続が閉じるので、処理本体には問い合わせない。
 */
const UpdateInstallingScreen = () => {
  const { t } = useI18n();
  const label = t('settings.info.update.installing');

  return (
    <main className="window-drag flex h-screen flex-col items-center justify-center gap-5 bg-background font-visit select-none">
      <img src={appIcon} alt="" className="size-20" />
      <h1
        ref={(heading) => heading?.focus()}
        tabIndex={-1}
        className="text-lg font-semibold outline-none"
      >
        {label}
      </h1>
      <ProgressBar label={label} className="w-56" />
    </main>
  );
};

/**
 * 更新のインストールを始めたら、`children` の画面を更新中の画面に替える。
 *
 * 始めた後は処理本体との接続が閉じていくので、操作できる画面を残さない。始められなければ元の画面に戻す。
 */
export const UpdateInstallingGate = ({ children }: { children: ReactNode }) =>
  useIsInstallingUpdate() ? <UpdateInstallingScreen /> : children;
