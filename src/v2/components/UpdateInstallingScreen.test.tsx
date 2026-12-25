// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { TRPCClientError, type TRPCLink } from '@trpc/client';
import { observable } from '@trpc/server/observable';
import { afterEach, describe, expect, it } from 'vitest';

import { trpcReact } from '@/trpc';

import type { AppRouter } from '../../../electron/api';
import { useAppUpdate, useIsInstallingUpdate } from '../hooks/useAppUpdate';
import { UpdateInstallingScreen } from './UpdateInstallingScreen';

const RestartButton = () => {
  const { restartToUpdate } = useAppUpdate();
  return (
    <button type="button" onClick={restartToUpdate}>
      restart
    </button>
  );
};

/** アプリ全体と同じ切り替え。始める部品とは別の部品が、更新中かどうかを読む */
const Shell = () =>
  useIsInstallingUpdate() ? <UpdateInstallingScreen /> : <RestartButton />;

const renderShell = (link: TRPCLink<AppRouter>) => {
  const queryClient = new QueryClient();
  render(
    <trpcReact.Provider
      client={trpcReact.createClient({ links: [link] })}
      queryClient={queryClient}
    >
      <QueryClientProvider client={queryClient}>
        <Shell />
      </QueryClientProvider>
    </trpcReact.Provider>,
  );
};

afterEach(cleanup);

describe('更新のインストール中の画面', () => {
  it('インストールを始めたら画面全体が替わり、見出しへフォーカスが移る', async () => {
    // 正常に始まったときは、処理本体が終わるので応答が返らない
    renderShell(() => () => observable(() => {}));
    fireEvent.click(screen.getByRole('button'));

    const heading = await screen.findByRole('heading');
    expect(document.activeElement).toBe(heading);
    expect(
      screen.getByRole('progressbar').getAttribute('aria-valuenow'),
    ).toBeNull();
  });

  it('始められなかったら、元の画面に戻る', async () => {
    let fail: () => void = () => {};
    renderShell(
      () =>
        ({ op }) =>
          observable((observer) => {
            if (op.type === 'mutation') {
              fail = () => observer.error(new TRPCClientError('failed'));
            }
          }),
    );
    fireEvent.click(screen.getByRole('button'));
    await screen.findByRole('heading');

    fail();

    await waitFor(() => expect(screen.getByRole('button')).toBeTruthy());
  });
});
