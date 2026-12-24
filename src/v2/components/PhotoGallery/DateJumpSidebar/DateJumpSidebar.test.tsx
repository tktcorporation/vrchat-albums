// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { GalleryDay } from '../dayGroups';
import { DateJumpSidebar } from './index';

const HEIGHT = 740;
const days: GalleryDay[] = Array.from({ length: 8 }, (_, index) => {
  const date = new Date(2026, 11, 22 - index);
  return {
    key: `2026-12-${22 - index}`,
    date,
    visits: [],
    photoCount: 1,
  };
});

/** 8 日を 20px の余白の内側に並べるので、間隔は 100px になる */
const yOfDay = (index: number) => 20 + index * 100;

describe('DateJumpSidebar', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(
      HEIGHT,
    );
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(
      new DOMRect(0, 0, 72, HEIGHT),
    );
  });
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('マウスの位置の日付を年から出し、押した日へ移る', () => {
    const onJumpToDate = vi.fn();
    render(
      <DateJumpSidebar
        days={days}
        currentIndex={0}
        onJumpToDate={onJumpToDate}
      />,
    );
    const bar = screen.getByRole('slider');
    fireEvent.mouseMove(bar, { clientY: yOfDay(3) + 30 });
    expect(screen.getByText('2026年12月19日（土）')).toBeTruthy();
    fireEvent.click(bar, { clientY: yOfDay(3) + 30 });
    expect(onJumpToDate).toHaveBeenLastCalledWith(3);
  });

  it('ドラッグ中はバーの外でも日付が付いて動き、外で離すと消える', () => {
    const onJumpToDate = vi.fn();
    render(
      <DateJumpSidebar
        days={days}
        currentIndex={0}
        onJumpToDate={onJumpToDate}
      />,
    );
    fireEvent.mouseDown(screen.getByRole('slider'), { clientY: yOfDay(1) });
    fireEvent.mouseMove(document.body, { clientY: yOfDay(5) });
    expect(onJumpToDate).toHaveBeenLastCalledWith(5);
    expect(screen.getByText('2026年12月17日（木）')).toBeTruthy();
    fireEvent.mouseUp(document.body);
    expect(screen.queryByText('2026年12月17日（木）')).toBeNull();
  });
});
