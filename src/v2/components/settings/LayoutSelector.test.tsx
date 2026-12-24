import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, expect, it } from 'vitest';

import { useGalleryLayout } from '../../stores/galleryLayout';
import LayoutSelector from './LayoutSelector';

beforeEach(() => {
  localStorage.clear();
  useGalleryLayout.setState({ layout: 'split' });
});

it('選んだ並べ方が一覧の設定になり、次の起動のために保存される', () => {
  render(<LayoutSelector />);
  const split = screen.getByRole('button', { name: '左右に分ける' });
  const band = screen.getByRole('button', { name: '帯に載せる' });
  expect(split.getAttribute('aria-pressed')).toBe('true');

  fireEvent.click(band);

  expect(band.getAttribute('aria-pressed')).toBe('true');
  expect(split.getAttribute('aria-pressed')).toBe('false');
  expect(useGalleryLayout.getState().layout).toBe('band');
  expect(localStorage.getItem('photo-gallery-layout')).toContain('band');
});
