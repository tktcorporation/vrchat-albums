import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { startDrag } = vi.hoisted(() => ({ startDrag: vi.fn() }));
vi.mock('../hooks/usePhotoDrag', () => ({ usePhotoDrag: () => startDrag }));
vi.mock('../hooks/useThumbnailCache', () => ({ useThumbnail: () => 'data:,' }));

import { Filmstrip } from './Filmstrip';

const photos = ['1', '2'].map((id) => ({
  id,
  path: `/path/${id}.png`,
  name: `${id}.png`,
  width: 1920,
  height: 1080,
  takenAt: new Date(2026, 11, 20),
  visit: 0,
}));

describe('写真の列', () => {
  const keepFocus = vi.fn((event: React.MouseEvent) => event.preventDefault());
  const onSelect = vi.fn();
  /** ブラウザと同じく、既定の動作が止められなければ入力の対象を移す */
  const press = (button: number) => {
    const thumb = screen.getByRole('button', { name: '2.png' });
    if (fireEvent.mouseDown(thumb, { button })) {
      act(() => thumb.focus());
    }
    return thumb;
  };

  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(960);
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(52);
    render(
      <footer onMouseDown={keepFocus}>
        <Filmstrip photos={photos} index={0} onSelect={onSelect} />
      </footer>,
    );
  });
  afterEach(() => {
    vi.clearAllMocks();
    vi.restoreAllMocks();
  });

  it('つかむとその写真を渡し始め、入力の対象を残さない', () => {
    const thumb = press(0);
    fireEvent.dragStart(thumb);
    expect(startDrag).toHaveBeenCalledWith(expect.anything(), ['2']);
    expect(document.activeElement).toBe(document.body);
  });

  it('押すとその写真へ移り、入力の対象を残さない', () => {
    const thumb = press(0);
    fireEvent.mouseUp(thumb);
    fireEvent.click(thumb);
    expect(onSelect).toHaveBeenCalledWith(1);
    expect(document.activeElement).toBe(document.body);
  });

  it('外で離しても、入力の対象を残さない', () => {
    press(0);
    fireEvent.mouseUp(document.body);
    expect(document.activeElement).toBe(document.body);
  });

  it('右クリックでは入力の対象を移さない', () => {
    press(2);
    expect(document.activeElement).toBe(document.body);
  });
});
