import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { PlatformBadge } from '../PlatformBadge';

describe('PlatformBadge', () => {
  it('PC プラットフォームを正しく表示する', () => {
    render(<PlatformBadge platform="standalonewindows" />);
    expect(screen.getByText('PC')).toBeTruthy();
  });

  it('Quest プラットフォームを正しく表示する', () => {
    render(<PlatformBadge platform="android" />);
    expect(screen.getByText('Quest')).toBeTruthy();
  });

  it('その他のプラットフォームをそのまま表示する', () => {
    render(<PlatformBadge platform="custom-platform" />);
    expect(screen.getByText('custom-platform')).toBeTruthy();
  });

  it('プラットフォーム名だけで識別できる', () => {
    const { container } = render(
      <>
        <PlatformBadge platform="standalonewindows" />
        <PlatformBadge platform="android" />
      </>,
    );
    expect(container.querySelector('svg')).toBeNull();
    expect(screen.getByText('PC')).toBeTruthy();
    expect(screen.getByText('Quest')).toBeTruthy();
  });

  it('正しいスタイルクラスが適用される', () => {
    const { container } = render(
      <PlatformBadge platform="standalonewindows" />,
    );
    const badge = container.querySelector('span');
    expect(badge).toBeTruthy();
    expect(badge?.classList.contains('inline-flex')).toBe(true);
    expect(badge?.classList.contains('items-center')).toBe(true);
    expect(badge?.classList.contains('text-xs')).toBe(true);
    expect(badge?.classList.contains('font-medium')).toBe(true);
    expect(badge?.classList.contains('text-muted-foreground')).toBe(true);
  });
});
