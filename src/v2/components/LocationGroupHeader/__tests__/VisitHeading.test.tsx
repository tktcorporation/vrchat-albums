import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { VisitHeading } from '../VisitHeading';

const visit = {
  title: 'Sunset',
  date: new Date(2025, 1, 22, 21, 13),
  onOpenWorld: vi.fn(),
};

describe('VisitHeading', () => {
  it('サムネイルを優先し、失敗時には元画像、続いてアイコンに切り替える', () => {
    const { container, rerender } = render(
      <VisitHeading {...visit} thumbnail="small.jpg" worldImage="full.jpg" />,
    );
    const thumb = screen.getByAltText('');
    expect(thumb.getAttribute('src')).toBe('small.jpg');
    fireEvent.error(thumb);
    const full = screen.getByAltText('');
    expect(full.getAttribute('src')).toBe('full.jpg');
    fireEvent.error(full);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByText('Sunset')).toBeTruthy();
    rerender(
      <VisitHeading {...visit} thumbnail="new.jpg" worldImage="full.jpg" />,
    );
    expect(screen.getByAltText('').getAttribute('src')).toBe('new.jpg');
  });

  it('曜日を含む訪問日と時刻を分けて表示する', () => {
    const { container } = render(<VisitHeading {...visit} />);
    expect(screen.getByText('2025年2月22日（土）')).toBeTruthy();
    expect(screen.getByText('21:13')).toBeTruthy();
    expect(container.querySelector('time')?.dateTime).toBe(
      visit.date.toISOString(),
    );
  });

  it('訪問先がない場合はワールド画像と操作を出さない', () => {
    const { container } = render(
      <VisitHeading title="Ungrouped" date={visit.date} />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
