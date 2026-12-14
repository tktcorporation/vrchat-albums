import * as Dialog from '@radix-ui/react-dialog';
import { Globe, Search, User, X } from 'lucide-react';
import React, { memo, useCallback, useEffect, useRef, useState } from 'react';

import { Button } from '@/components/ui/button';
import { trpcReact } from '@/trpc';

import { ICON_SIZE } from '../constants/ui';
import { useI18n } from '../i18n/store';

interface SearchOverlayProps {
  isOpen: boolean;
  onClose: () => void;
  onSearch: (query: string, type?: 'world' | 'player') => void;
  initialQuery?: string;
}

interface SearchSuggestion {
  id: string;
  type: 'world' | 'player' | 'recent';
  value: string;
  label: string;
}

/**
 * Arc/Slackスタイルのオーバーレイ検索UI
 * 検索バークリック時に画面上部に展開される検索モーダル
 */
const SearchOverlay = memo(
  ({ isOpen, onClose, onSearch, initialQuery = '' }: SearchOverlayProps) => {
    const { t } = useI18n();
    const [query, setQuery] = useState(initialQuery);
    const [highlightedIndex, setHighlightedIndex] = useState(0);
    const listId = React.useId();
    const inputRef = useRef<HTMLInputElement>(null);

    // デバウンス用のクエリ
    const [debouncedQuery, setDebouncedQuery] = useState('');

    // デバウンス処理
    useEffect(() => {
      const timer = setTimeout(() => {
        setDebouncedQuery(query);
      }, 200);
      return () => clearTimeout(timer);
    }, [query]);

    // よく訪れるワールドの取得（初期表示用）
    const { data: frequentWorlds = [], isLoading: loadingWorlds } =
      trpcReact.logInfo.getVRCWorldJoinLogList.useQuery(undefined, {
        enabled: isOpen,
        select: (data) => {
          // ワールド参加回数でソートしてよく訪れるワールドを作成
          const worldCounts = data.reduce<Record<string, number>>(
            (acc, log) => {
              acc[log.worldName] = (acc[log.worldName] || 0) + 1;
              return acc;
            },
            {},
          );

          return Object.entries(worldCounts)
            .toSorted(([, a], [, b]) => b - a)
            .slice(0, 3)
            .map(([worldName]) => worldName);
        },
        staleTime: 1000 * 60 * 5, // 5分間キャッシュ
      });

    // よく遊ぶプレイヤーの取得（初期表示用）
    const { data: frequentPlayers = [], isLoading: loadingPlayers } =
      trpcReact.logInfo.getFrequentPlayerNames.useQuery(
        { limit: 3 },
        {
          enabled: isOpen,
          staleTime: 1000 * 60 * 5, // 5分間キャッシュ
        },
      );

    // 動的検索候補の取得
    const { data: worldSuggestions = [], isLoading: isLoadingWorlds } =
      trpcReact.logInfo.getWorldNameSuggestions.useQuery(
        { query: debouncedQuery, limit: 5 },
        {
          enabled: isOpen && debouncedQuery.length > 0,
          staleTime: 1000 * 60 * 5,
        },
      );

    const { data: playerSuggestions = [], isLoading: isLoadingPlayers } =
      trpcReact.logInfo.getPlayerNameSuggestions.useQuery(
        { query: debouncedQuery, limit: 5 },
        {
          enabled: isOpen && debouncedQuery.length > 0,
          staleTime: 1000 * 60 * 5,
        },
      );

    // 検索候補の統合
    const suggestions: SearchSuggestion[] = React.useMemo(() => {
      if (debouncedQuery.length === 0) {
        // 初期状態：よく訪れるワールドとよく遊ぶプレイヤーを表示
        return [
          ...frequentWorlds.map((world, index) => ({
            id: `frequent-world-${index}`,
            type: 'world' as const,
            value: world,
            label: world,
          })),
          ...frequentPlayers.map((player, index) => ({
            id: `frequent-player-${index}`,
            type: 'player' as const,
            value: player,
            label: player,
          })),
        ];
      }

      // 検索中：動的候補を表示
      return [
        ...worldSuggestions.map((world, index) => ({
          id: `world-${index}`,
          type: 'world' as const,
          value: world,
          label: world,
        })),
        ...playerSuggestions.map((player, index) => ({
          id: `player-${index}`,
          type: 'player' as const,
          value: player,
          label: player,
          icon: '👤',
        })),
      ];
    }, [
      debouncedQuery,
      frequentWorlds,
      frequentPlayers,
      worldSuggestions,
      playerSuggestions,
    ]);

    // 候補選択
    const handleSelect = useCallback(
      (suggestion: SearchSuggestion) => {
        setQuery(suggestion.value);
        onSearch(
          suggestion.value,
          suggestion.type === 'recent' ? undefined : suggestion.type,
        );
        onClose();
      },
      [onSearch, onClose],
    );

    // 直接検索
    const handleSearch = useCallback(() => {
      const trimmedQuery = query.trim();
      onSearch(trimmedQuery);
      onClose();
    }, [query, onSearch, onClose]);

    // 入力を更新した直後は前の候補を選ばない。
    const pending =
      query !== debouncedQuery ||
      (query.length > 0 && (isLoadingWorlds || isLoadingPlayers));
    const active = pending ? undefined : suggestions[highlightedIndex];

    const activeId = active ? listId + active.id : undefined;

    // キーボードナビゲーション
    const handleKeyDown = useCallback(
      (e: React.KeyboardEvent) => {
        if (e.nativeEvent.isComposing || e.nativeEvent.keyCode === 229) return;
        switch (e.key) {
          case 'ArrowDown':
            e.preventDefault();
            if (pending) return;
            setHighlightedIndex((prev) =>
              prev < suggestions.length - 1 ? prev + 1 : prev,
            );
            break;
          case 'ArrowUp':
            e.preventDefault();
            if (pending) return;
            setHighlightedIndex((prev) => (prev > 0 ? prev - 1 : 0));
            break;
          case 'Enter':
            e.preventDefault();
            if (active) {
              handleSelect(active);
            } else if (query.trim()) {
              handleSearch();
            }
            break;
        }
      },
      [pending, suggestions.length, active, query, handleSelect, handleSearch],
    );

    useEffect(() => {
      if (isOpen) {
        setQuery(initialQuery);
        setDebouncedQuery(initialQuery);
        setHighlightedIndex(0);
      }
    }, [isOpen, initialQuery]);

    useEffect(() => {
      if (isOpen && activeId) {
        document
          .getElementById(activeId)
          ?.scrollIntoView?.({ block: 'nearest' });
      }
    }, [isOpen, activeId]);

    return (
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/10 dark:bg-black/30" />
        <Dialog.Content
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            inputRef.current?.focus();
          }}
          className="fixed top-4 inset-x-4 z-50 max-w-2xl mx-auto album-glass rounded-2xl font-visit [&_svg]:stroke-[1.6]"
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => {
            if (event.isComposing || event.keyCode === 229)
              event.preventDefault();
          }}
        >
          <Dialog.Title className="sr-only">
            {t('common.search.open')}
          </Dialog.Title>
          <div role="search">
            {/* 検索入力部分 */}
            <div className="flex items-center h-12 px-4">
              <Search
                className={`${ICON_SIZE.md.class} text-muted-foreground mr-3 flex-shrink-0`}
              />
              <input
                ref={inputRef}
                type="text"
                aria-label={t('common.search.placeholder')}
                className="min-w-0 flex-1 bg-transparent text-base font-medium placeholder:text-muted-foreground focus:outline-none"
                placeholder={t('common.search.placeholder')}
                value={query}
                role="combobox"
                aria-expanded="true"
                aria-autocomplete="list"
                aria-controls={listId}
                aria-activedescendant={activeId}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHighlightedIndex(0);
                }}
                onKeyDown={handleKeyDown}
                autoComplete="off"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => {
                    setQuery('');
                    setHighlightedIndex(0);
                    inputRef.current?.focus();
                  }}
                  className="ml-3 p-1.5 hover:bg-muted/50 rounded-lg transition-colors duration-150"
                  aria-label={t('common.search.clearInput')}
                >
                  <X
                    className={`${ICON_SIZE.sm.class} text-muted-foreground`}
                  />
                </button>
              )}
            </div>

            {/* 検索候補部分 */}
            <div
              id={listId}
              role="listbox"
              aria-label={t('common.search.placeholder')}
              className="max-h-[min(20rem,calc(100dvh-8rem))] overflow-y-auto scrollbar-hide"
            >
              {(() => {
                if (pending) {
                  return (
                    <div className="p-6 text-center text-muted-foreground">
                      {t('common.search.loading')}
                    </div>
                  );
                }
                if (suggestions.length === 0) {
                  return (
                    <div className="p-6 text-center text-muted-foreground">
                      {debouncedQuery.length > 0 ||
                      !(loadingWorlds || loadingPlayers)
                        ? t('common.search.noSuggestions')
                        : t('common.search.loadingFrequentItems')}
                    </div>
                  );
                }
                return (
                  <div className="p-2">
                    {debouncedQuery.length === 0 && (
                      <div className="px-3 py-2 text-xs font-medium text-muted-foreground uppercase tracking-wide">
                        {t('common.search.frequentItems')}
                      </div>
                    )}
                    {suggestions.map((suggestion, index) => (
                      <div
                        key={suggestion.id}
                        id={listId + suggestion.id}
                        className={`flex items-center px-3 py-2 text-sm rounded-lg cursor-pointer transition-colors duration-150 ${
                          index === highlightedIndex
                            ? 'bg-accent text-accent-foreground'
                            : 'hover:bg-muted/50'
                        }`}
                        onClick={() => handleSelect(suggestion)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            handleSelect(suggestion);
                          }
                        }}
                        onMouseEnter={() => setHighlightedIndex(index)}
                        role="option"
                        aria-selected={index === highlightedIndex}
                        tabIndex={-1}
                      >
                        {suggestion.type === 'world' ? (
                          <Globe
                            className={`${ICON_SIZE.sm.class} mr-3 text-muted-foreground`}
                          />
                        ) : (
                          <User
                            className={`${ICON_SIZE.sm.class} mr-3 text-muted-foreground`}
                          />
                        )}
                        <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                          {suggestion.label}
                        </span>
                        {suggestion.type === 'world' && (
                          <span className="text-xs text-muted-foreground pl-2 shrink-0">
                            {t('common.search.world')}
                          </span>
                        )}
                        {suggestion.type === 'player' && (
                          <span className="text-xs text-muted-foreground pl-2 shrink-0">
                            {t('common.search.player')}
                          </span>
                        )}
                      </div>
                    ))}
                  </div>
                );
              })()}
            </div>

            {/* フッター（オプション） */}
            {query.trim() && (
              <div className="px-2 pb-2">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={handleSearch}
                  className="w-full justify-start gap-3 rounded-lg text-foreground"
                >
                  <Search
                    aria-hidden
                    className="size-4 shrink-0 text-muted-foreground"
                  />
                  <span className="truncate">
                    {t('common.search.searchFor').replace(
                      '{query}',
                      () => query,
                    )}
                  </span>
                </Button>
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    );
  },
);

SearchOverlay.displayName = 'SearchOverlay';

export default SearchOverlay;
