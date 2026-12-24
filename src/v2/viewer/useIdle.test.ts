import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useIdle } from './useIdle';

const wait = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
const dispatch = (type: string) =>
  act(() => {
    window.dispatchEvent(new Event(type));
  });

describe('useIdle', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('止まっていれば隠し、ポインターを動かすかキーで操作を選ぶと戻す', () => {
    const { result } = renderHook(() => useIdle(true));
    wait(3000);
    expect(result.current).toBe(true);
    dispatch('pointermove');
    expect(result.current).toBe(false);
    wait(3000);
    expect(result.current).toBe(true);
    dispatch('focusin');
    expect(result.current).toBe(false);
  });

  it('操作の上にいる間は隠さない', () => {
    const query = vi
      .spyOn(document, 'querySelector')
      .mockReturnValue(document.body);
    const { result } = renderHook(() => useIdle(true));
    wait(6000);
    expect(result.current).toBe(false);
    query.mockReturnValue(null);
    wait(3000);
    expect(result.current).toBe(true);
  });

  it('全画面でなければ隠さない', () => {
    const { result } = renderHook(() => useIdle(false));
    wait(10_000);
    expect(result.current).toBe(false);
  });
});
