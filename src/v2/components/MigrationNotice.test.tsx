import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

interface MigrationOptions {
  onError: (error: Error) => void;
  onSuccess: (result: {
    details: { database: boolean; logStore: boolean; settings: boolean };
  }) => void;
}

const markShown = vi.fn();
const migrate = vi.fn();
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
        useMutation: (options: MigrationOptions) => ({
          mutate: () => {
            migrate(options);
          },
        }),
      },
    },
  },
}));

import { MigrationNotice } from './MigrationNotice';

describe('旧アプリからの移行の案内', () => {
  beforeEach(async () => {
    markShown.mockClear();
    vi.useFakeTimers();
    render(<MigrationNotice />);
    await act(() => vi.advanceTimersByTimeAsync(2000));
    vi.useRealTimers();
  });

  it('移行せずに閉じると、次の起動では案内しない', () => {
    fireEvent.click(screen.getByRole('button', { name: 'スキップ' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(markShown).toHaveBeenCalledOnce();
  });

  it('移行すると閉じて、次の起動では案内しない', () => {
    migrate.mockImplementation(({ onSuccess }: MigrationOptions) => {
      onSuccess({
        details: { database: false, logStore: true, settings: true },
      });
    });
    fireEvent.click(screen.getByRole('button', { name: 'データを移行する' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(markShown).toHaveBeenCalledOnce();
  });

  it('移行に失敗した後に閉じると、次の起動でもう一度案内する', () => {
    migrate.mockImplementation(({ onError }: MigrationOptions) => {
      onError(new Error('EIO'));
    });
    fireEvent.click(screen.getByRole('button', { name: 'データを移行する' }));
    fireEvent.click(screen.getByRole('button', { name: 'スキップ' }));

    expect(screen.queryByRole('dialog')).toBeNull();
    expect(markShown).not.toHaveBeenCalled();
  });
});
