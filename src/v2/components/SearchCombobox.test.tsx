import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import SearchCombobox from './SearchCombobox';

vi.mock('@/trpc', () => ({
  trpcReact: {
    logInfo: {
      getVRCWorldJoinLogList: { useQuery: () => ({ data: ['駅前'] }) },
      getFrequentPlayerNames: { useQuery: () => ({ data: ['Alice'] }) },
      getWorldNameSuggestions: {
        useQuery: ({ query }: { query: string }) => ({
          data: query === '該当なし' ? [] : ['海辺'],
        }),
      },
      getPlayerNameSuggestions: { useQuery: () => ({ data: [] }) },
    },
  },
}));

afterEach(cleanup);

function openSearch() {
  const onSearch = vi.fn();
  render(<SearchCombobox searchQuery="" onSearch={onSearch} />);
  const trigger = screen.getByRole('button');
  trigger.focus();
  fireEvent.click(trigger);
  return { onSearch, trigger, input: screen.getByRole('combobox') };
}

describe('SearchCombobox', () => {
  it('日本語の変換を確定しても検索せず、入力直後の Enter は以前の候補を選ばない', () => {
    const { onSearch, input } = openSearch();
    fireEvent.change(input, { target: { value: '海' } });
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true });
    expect(onSearch).not.toHaveBeenCalled();
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSearch).toHaveBeenCalledWith('海');
  });

  it('矢印キーで選択した候補を検索し、検索ボタンにフォーカスを戻す', async () => {
    const { onSearch, trigger, input } = openSearch();
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSearch).toHaveBeenCalledWith('Alice', 'player');
    await waitFor(() => expect(document.activeElement).toBe(trigger));
  });

  it('入力を消してもその場で再入力でき、Esc で検索を取り消せる', async () => {
    const { input, onSearch, trigger } = openSearch();
    fireEvent.change(input, { target: { value: '海' } });
    fireEvent.click(screen.getByRole('button', { name: '入力を消す' }));
    expect(document.activeElement).toBe(input);
    expect(input.getAttribute('value')).toBe('');
    fireEvent.keyDown(input, { key: 'Escape' });
    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(onSearch).not.toHaveBeenCalled();
  });

  it('更新待ちに下キーを押しても、表示された先頭の候補を選べる', async () => {
    const { input, onSearch } = openSearch();
    fireEvent.change(input, { target: { value: '海' } });
    fireEvent.keyDown(input, { key: 'ArrowDown' });
    await screen.findByRole('option', { name: /海辺/, selected: true });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(onSearch).toHaveBeenCalledWith('海辺', 'world');
  });

  it('読み込み中と0件では一覧を閉じ、候補が戻れば選択状態も復元する', async () => {
    const { input } = openSearch();
    fireEvent.change(input, { target: { value: '該当なし' } });
    expect(input.getAttribute('aria-expanded')).toBe('false');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('検索中...');
    await screen.findByText('候補が見つかりません');
    expect(input.hasAttribute('aria-activedescendant')).toBe(false);
    expect(input.hasAttribute('aria-controls')).toBe(false);
    expect(document.activeElement).toBe(input);
    fireEvent.change(input, { target: { value: '海' } });
    const option = await screen.findByRole('option', { selected: true });
    expect(input.getAttribute('aria-activedescendant')).toBe(option.id);
    expect(input.getAttribute('aria-controls')).toBe(
      screen.getByRole('listbox').id,
    );
    expect(input.getAttribute('aria-expanded')).toBe('true');
    expect(screen.getByRole('status').textContent).toBe('');
  });
});
