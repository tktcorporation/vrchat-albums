import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const markShown = vi.fn();
// 取得結果は、再描画しても同じオブジェクトのまま変わらない
const migrationStatus = { data: { migrationNeeded: true }, refetch: vi.fn() };
vi.mock('@/trpc', () => ({
  trpcReact: {
    settings: {
      checkMigrationStatus: {
        useQuery: () => migrationStatus,
      },
      getMigrationNoticeShown: {
        useQuery: () => ({ data: false, isLoading: false }),
      },
      setMigrationNoticeShown: { useMutation: () => ({ mutate: markShown }) },
      performMigration: {
        useMutation: (options: { onError: (error: Error) => void }) => ({
          mutate: () => {
            options.onError(new Error('EIO'));
          },
        }),
      },
    },
  },
}));

import { useMigrationNotice } from './MigrationNotice';

const App = () => {
  const { MigrationDialog } = useMigrationNotice();
  return <MigrationDialog />;
};

describe('旧アプリからの移行の案内', () => {
  beforeEach(async () => {
    markShown.mockClear();
    vi.useFakeTimers();
    render(<App />);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    vi.useRealTimers();
  });

  it('移行せずに閉じると、次の起動では案内しない', () => {
    fireEvent.click(screen.getByRole('button', { name: 'スキップ' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(markShown).toHaveBeenCalledOnce();
  });

  it('移行に失敗した後に閉じると、次の起動でもう一度案内する', () => {
    fireEvent.click(screen.getByRole('button', { name: 'データを移行する' }));
    fireEvent.click(screen.getByRole('button', { name: 'スキップ' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(markShown).not.toHaveBeenCalled();
  });
});
