import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { HostUpdateStatus } from '../../../../electron/lib/host';
import { HeaderUpdateAction } from '../HeaderUpdateAction';
import AppInfo from './AppInfo';

const backend = vi.hoisted(() => ({
  status: undefined as unknown,
  checkOutcome: undefined as unknown,
  isChecking: false,
  checkForUpdates: vi.fn(),
  quitAndInstall: vi.fn(),
  openUrl: vi.fn(),
}));

vi.mock('@/trpc', () => {
  const mutation = (mutate: () => void) => ({
    useMutation: () => ({ mutate, isPending: false }),
  });
  return {
    trpcReact: {
      openElectronLogOnExplorer: mutation(vi.fn()),
      settings: { getAppVersion: { useQuery: () => ({ data: '1.0.0' }) } },
      electronUtil: { openUrlInDefaultBrowser: mutation(backend.openUrl) },
      updater: {
        subscribeStatus: { useSubscription: () => ({ data: backend.status }) },
        checkForUpdates: {
          useMutation: () => ({
            mutate: backend.checkForUpdates,
            data: backend.checkOutcome,
            isPending: backend.isChecking,
          }),
        },
        quitAndInstall: mutation(backend.quitAndInstall),
      },
    },
  };
});
vi.mock('../../i18n/store', () => ({
  useI18n: () => ({ t: (key: string) => key, language: 'ja' }),
}));
vi.mock('./SqliteConsole', () => ({ default: () => null }));

const show = (status: HostUpdateStatus | undefined) => {
  backend.status = status;
  render(
    <>
      <header data-testid="header">
        <HeaderUpdateAction />
      </header>
      <AppInfo />
    </>,
  );
};
const buttons = (name: RegExp) => screen.queryAllByRole('button', { name });

describe('アプリの更新の表示（操作バーと設定）', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    backend.checkOutcome = undefined;
    backend.isChecking = false;
  });

  it('新しい版が無ければ、操作バーには何も出さず、設定で確認できる', () => {
    show({ status: 'none' });

    expect(screen.getByTestId('header').childElementCount).toBe(0);
    fireEvent.click(buttons(/checkForUpdates/)[0]);
    expect(backend.checkForUpdates).toHaveBeenCalledTimes(1);
  });

  it('ダウンロード中は両方に進み具合を出し、確認のボタンを出さない', () => {
    show({ status: 'downloading', version: '1.2.3', percent: 42 });

    expect(
      screen
        .getAllByRole('progressbar')
        .map((bar) => bar.getAttribute('aria-valuenow')),
    ).toEqual(['42', '42']);
    expect(screen.getByText('1.2.3')).toBeTruthy();
    expect(buttons(/update/)).toHaveLength(0);
  });

  it('ダウンロードが済んだら、両方のボタンから再起動できる', () => {
    show({ status: 'downloaded', version: '1.2.3' });

    const restart = buttons(/restartToUpdate/);
    expect(restart).toHaveLength(2);
    restart.forEach((button) => fireEvent.click(button));
    expect(backend.quitAndInstall).toHaveBeenCalledTimes(2);
  });

  it('ダウンロードに失敗したら、両方からやり直せる', () => {
    show({ status: 'failed', version: '1.2.3' });

    const retry = buttons(/retry/);
    expect(retry).toHaveLength(2);
    retry.forEach((button) => fireEvent.click(button));
    expect(backend.checkForUpdates).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('status').textContent).toMatch(/downloadFailed/);
  });

  it('自動で入れ替えられない環境では、両方から配布ページを開ける', () => {
    show({ status: 'available', version: '1.2.3' });

    buttons(/ownloadPage/).forEach((button) => fireEvent.click(button));
    expect(backend.openUrl).toHaveBeenCalledTimes(2);
  });

  it.each([
    ['upToDate', /upToDate/],
    ['failed', /checkFailed/],
  ])('確認の結果 %s を伝える', (outcome, message) => {
    backend.checkOutcome = outcome;
    show({ status: 'none' });

    expect(screen.getByRole('status').textContent).toMatch(message);
  });
});
