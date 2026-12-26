import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { hold, toast } = vi.hoisted(() => ({ hold: vi.fn(), toast: vi.fn() }));
vi.mock('@/trpc', () => ({
  trpcClient: { vrchatPhoto: { holdForDrag: { mutate: hold } } },
}));
vi.mock('../../lib/dragImage', () => ({
  drawDragImage: async () => new Uint8Array([1]),
}));
vi.mock('../use-toast', () => ({ useToast: () => ({ toast }) }));

import { usePhotoDrag } from '../usePhotoDrag';

const onClick = vi.fn();
const Photo = () => {
  const startDrag = usePhotoDrag();
  return (
    <div
      data-testid="photo"
      role="presentation"
      draggable
      onClick={onClick}
      onDragStart={(event) => startDrag(event, ['1', '2'])}
    >
      <img alt="" src="data:," />
    </div>
  );
};

/** 処理本体の応答を待つ */
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve)));

describe('写真を外へドラッグする', () => {
  const startPhotoDrag = vi.fn();
  beforeEach(() => {
    vi.stubGlobal('Main', { startPhotoDrag });
    hold.mockResolvedValue({ dragId: 'drag-1', count: 2 });
  });
  afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
  });

  it('標準のドラッグを止め、預けたファイルを渡し始める', async () => {
    render(<Photo />);
    // 既定の動作を止めると false が返る
    expect(fireEvent.dragStart(screen.getByTestId('photo'))).toBe(false);
    await settle();
    expect(hold).toHaveBeenCalledWith(['1', '2']);
    expect(startPhotoDrag).toHaveBeenCalledWith(
      'drag-1',
      new Uint8Array([1]),
      window.devicePixelRatio,
    );
  });

  it('準備ができる前にボタンを離したら、渡し始めず、押したことにもしない', async () => {
    render(<Photo />);
    const photo = screen.getByTestId('photo');
    fireEvent.dragStart(photo);
    fireEvent.pointerUp(photo);
    fireEvent.click(photo);
    await settle();
    expect(startPhotoDrag).not.toHaveBeenCalled();
    expect(onClick).not.toHaveBeenCalled();

    fireEvent.pointerUp(photo);
    fireEvent.click(photo);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('預けるのに失敗したら知らせる', async () => {
    hold.mockRejectedValue(new Error('失敗'));
    render(<Photo />);
    fireEvent.dragStart(screen.getByTestId('photo'));
    await settle();
    expect(startPhotoDrag).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledOnce();
  });

  it('渡せる写真が無ければ知らせる', async () => {
    hold.mockResolvedValue(null);
    render(<Photo />);
    fireEvent.dragStart(screen.getByTestId('photo'));
    await settle();
    expect(startPhotoDrag).not.toHaveBeenCalled();
    expect(toast).toHaveBeenCalledOnce();
  });
});
