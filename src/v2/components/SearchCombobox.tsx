import { Search, X } from 'lucide-react';
import { memo, useState } from 'react';

import { cn } from '@/components/lib/utils';

import { useI18n } from '../i18n/store';
import SearchOverlay from './SearchOverlay';

interface SearchComboboxProps {
  searchQuery: string;
  onSearch: (query: string, type?: 'world' | 'player') => void;
  className?: string;
}

/**
 * Arc/Slackスタイルの検索トリガーボタン
 * クリック時にオーバーレイ検索モーダルを開く
 */
const SearchCombobox = memo(
  ({ searchQuery, onSearch, className }: SearchComboboxProps) => {
    const { t } = useI18n();
    const [isOverlayOpen, setIsOverlayOpen] = useState(false);

    const handleOpenOverlay = () => {
      setIsOverlayOpen(true);
    };

    const handleCloseOverlay = () => {
      setIsOverlayOpen(false);
    };

    const handleSearch = (query: string, type?: 'world' | 'player') => {
      onSearch(query, type);
      setIsOverlayOpen(false);
    };

    return (
      <>
        <div
          className={cn(
            'flex items-center rounded-full bg-muted/85 hover:bg-accent transition-colors focus-within:ring-2 focus-within:ring-ring',
            className,
          )}
        >
          <button
            type="button"
            onClick={handleOpenOverlay}
            className="flex min-w-0 flex-1 items-center gap-2 h-9 px-4 text-sm rounded-full"
            aria-label={t('common.search.open')}
          >
            <Search
              aria-hidden
              className="size-4 shrink-0 text-muted-foreground"
            />
            <span
              className={cn(
                'truncate',
                searchQuery ? 'text-foreground' : 'text-muted-foreground',
              )}
            >
              {searchQuery || t('common.search.placeholder')}
            </span>
          </button>
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearch('')}
              aria-label={t('common.search.clear')}
              title={t('common.search.clear')}
              className="grid size-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-muted hover:text-foreground"
            >
              <X aria-hidden className="size-4" />
            </button>
          )}
        </div>

        {/* 検索オーバーレイ */}
        <SearchOverlay
          isOpen={isOverlayOpen}
          onClose={handleCloseOverlay}
          onSearch={handleSearch}
          initialQuery={searchQuery}
        />
      </>
    );
  },
);

SearchCombobox.displayName = 'SearchCombobox';

export default SearchCombobox;
