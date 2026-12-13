import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useI18n } from '../../../i18n/store';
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

  afterEach(() => useI18n.setState({ language: 'ja' }));

  it.each([
    ['ja', '2025年2月22日（土）21:13'],
    ['en', 'Sat, Feb 22, 2025 · 21:13'],
  ] as const)(
    '%s の日時をワールド名、参加者と同じキャプションに置く',
    (language, timestamp) => {
      useI18n.setState({ language });
      render(
        <VisitHeading {...visit}>
          <span>Haru</span>
        </VisitHeading>,
      );
      const caption = screen.getByTestId('location-group-header');
      expect(
        caption.contains(screen.getByRole('heading', { name: 'Sunset' })),
      ).toBe(true);
      expect(caption.contains(screen.getByText('Haru'))).toBe(true);
      expect(caption.contains(screen.getByText(timestamp))).toBe(true);
      expect(caption.querySelector('time')?.dateTime).toBe(
        visit.date.toISOString(),
      );
    },
  );

  it('訪問先がない場合はワールド画像と操作を出さない', () => {
    const { container } = render(
      <VisitHeading title="Ungrouped" date={visit.date} />,
    );
    expect(container.querySelector('img')).toBeNull();
    expect(screen.queryByRole('button')).toBeNull();
  });
});
