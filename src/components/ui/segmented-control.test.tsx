import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { SegmentedControl } from './segmented-control';

afterEach(cleanup);

it('選択と通知を分離し、フォームの送信を起こさない', () => {
  const onValueChange = vi.fn();
  const onSubmit = vi.fn();
  const renderGroup = (value: string) => (
    <form onSubmit={onSubmit}>
      <SegmentedControl
        label="言語"
        options={[
          { value: 'ja', label: '日本語' },
          { value: 'en', label: 'English' },
        ]}
        value={value}
        onValueChange={onValueChange}
      />
    </form>
  );
  const { rerender } = render(renderGroup('ja'));
  const group = within(screen.getByRole('group', { name: '言語' }));
  expect(group.getByRole('button', { pressed: true }).textContent).toBe(
    '日本語',
  );
  fireEvent.click(group.getByRole('button', { name: 'English' }));
  expect(onSubmit).not.toHaveBeenCalled();
  expect(onValueChange).toHaveBeenCalledWith('en');
  rerender(renderGroup('en'));
  expect(group.getByRole('button', { pressed: true }).textContent).toBe(
    'English',
  );
});
