import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

interface Callbacks {
  onSuccess?: () => void;
  onError?: (error: unknown) => void;
}

const mocks = vi.hoisted(() => ({
  open: vi.fn<(url: string) => void>(),
  copy: vi.fn<(text: string) => void>(),
  toast: vi.fn(),
}));
vi.mock('@/trpc', () => {
  const mutation =
    (run: (input: string) => void) =>
    ({ onSuccess, onError }: Callbacks) => ({
      mutate: (input: string) => {
        try {
          run(input);
        } catch (error) {
          onError?.(error);
          return;
        }
        onSuccess?.();
      },
    });
  return {
    trpcReact: {
      electronUtil: {
        openUrlInDefaultBrowser: { useMutation: mutation(mocks.open) },
        copyTextToClipboard: { useMutation: mutation(mocks.copy) },
      },
    },
  };
});
vi.mock('../../hooks/use-toast', () => ({
  useToast: () => ({ toast: mocks.toast }),
}));

import { useI18n } from '../../i18n/store';
import { VisitHeading } from './VisitHeading';

const worldId = 'wrld_00000000-0000-4000-8000-000000000001';
const world = `https://vrchat.com/home/world/${worldId}/info`;
const instance = `https://vrchat.com/home/launch?worldId=${worldId}&instanceId=1`;
const show = (
  worldInstanceId: string | null,
  onError?: (error: unknown) => void,
) =>
  render(
    <VisitHeading
      as="h3"
      name="Sample World"
      worldInfo={
        worldInstanceId === null
          ? null
          : { worldId, worldName: 'Sample World', worldInstanceId }
      }
      playerCount={4}
      onError={onError}
    />,
  );
const names = () =>
  screen
    .queryAllByRole('button')
    .map((button) => button.getAttribute('aria-label') ?? button.textContent);
const pressAll = () => {
  for (const button of screen.getAllByRole('button')) {
    fireEvent.click(button);
  }
};

describe('訪問の見出し', () => {
  beforeEach(() => useI18n.setState({ language: 'ja' }));
  afterEach(() => vi.resetAllMocks());

  it('ワールド名からワールド、公開範囲からインスタンスを、開いてコピーできる', () => {
    show('1');
    pressAll();
    expect(names()).toEqual([
      'Sample World',
      'ワールドのURLをコピー',
      'Public',
      'インスタンスのURLをコピー',
    ]);
    expect(mocks.open.mock.calls).toEqual([[world], [instance]]);
    expect(mocks.copy.mock.calls).toEqual([[world], [instance]]);
  });

  it('公開範囲が読めないインスタンスも、開いてコピーできる', () => {
    show('1~unknown(x)');
    pressAll();
    expect(names()).toContain('インスタンス');
    const url = `${instance}~unknown(x)`;
    expect(mocks.open.mock.calls).toEqual([[world], [url]]);
    expect(mocks.copy.mock.calls).toEqual([[world], [url]]);
  });

  it('インスタンスが分からない訪問では、ワールドだけを開ける', () => {
    show('');
    expect(names()).toEqual(['Sample World', 'ワールドのURLをコピー']);
  });

  it('ワールドが分からない訪問では、名前だけを出す', () => {
    show(null);
    expect(names()).toEqual([]);
    expect(screen.getByRole('heading').textContent).toBe('Sample World');
  });

  it('コピーしたことを知らせる', () => {
    show('');
    pressAll();
    expect(mocks.toast.mock.calls).toEqual([[{ title: 'コピーしました' }]]);
  });

  it('開けないときとコピーできないときは、失敗を知らせる', () => {
    const failure = new Error('failed');
    const onError = vi.fn();
    for (const run of [mocks.open, mocks.copy]) {
      run.mockImplementation(() => {
        throw failure;
      });
    }
    show('', onError);
    pressAll();
    expect(onError.mock.calls).toEqual([[failure], [failure]]);
    expect(mocks.toast).not.toHaveBeenCalled();
  });
});
