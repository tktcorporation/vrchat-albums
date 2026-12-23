import { act, render } from '@testing-library/react';
import { useLayoutEffect } from 'react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('./useWorldInfo', () => ({
  useWorldInfo: () => ({
    data: { imageUrl: 'large.png', thumbnailImageUrl: 'small.png' },
  }),
}));

import { WorldImage } from './WorldImage';

/** メモリにある画像と同じく、画面に付いた直後、effect より先に load を届ける。 */
const LoadsImmediately = ({ children }: { children: React.ReactNode }) => {
  useLayoutEffect(() => {
    document
      .querySelectorAll('img')
      .forEach((image) => image.dispatchEvent(new Event('load')));
  }, []);
  return children;
};

describe('WorldImage', () => {
  it('読み込み済みの画像が effect より先に届いても、見える', () => {
    const { container } = render(
      <LoadsImmediately>
        <WorldImage worldId="wrld_1" size="small" />
      </LoadsImmediately>,
    );
    expect(container.querySelector('img')?.className).toContain('opacity-100');
  });

  it('画像が替わったら、次が届くまで隠す', () => {
    const { container } = render(<WorldImage worldId="wrld_1" size="small" />);
    const image = () => container.querySelector('img');
    act(() => {
      image()?.dispatchEvent(new Event('load'));
    });
    expect(image()?.className).toContain('opacity-100');
    act(() => {
      image()?.dispatchEvent(new Event('error'));
    });
    expect(image()?.getAttribute('src')).toBe('large.png');
    expect(image()?.className).toContain('opacity-0');
  });
});
