import * as Dialog from '@radix-ui/react-dialog';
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
 * 操作バーの検索欄。押すと候補付きの検索画面を開く。
 */
const SearchCombobox = memo(
  ({ searchQuery, onSearch, className }: SearchComboboxProps) => {
    const { t } = useI18n();
    const [isOverlayOpen, setIsOverlayOpen] = useState(false);

    const handleCloseOverlay = () => {
      setIsOverlayOpen(false);
    };

    return (
      <Dialog.Root open={isOverlayOpen} onOpenChange={setIsOverlayOpen}>
        <div
          className={cn(
            'flex items-center rounded-control bg-foreground/5 transition-colors duration-150 hover:bg-foreground/8',
            className,
          )}
        >
          <Dialog.Trigger asChild>
            <button
              type="button"
              className="ui-control flex min-w-0 flex-1 items-center gap-2 h-tool px-3 rounded-control"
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
                {searchQuery || t('common.search.trigger')}
              </span>
            </button>
          </Dialog.Trigger>
          {searchQuery && (
            <button
              type="button"
              onClick={() => onSearch('')}
              aria-label={t('common.search.clear')}
              title={t('common.search.clear')}
              className="ui-control grid size-tool shrink-0 place-items-center rounded-full text-muted-foreground hover:text-foreground"
            >
              <X aria-hidden className="size-4" />
            </button>
          )}
        </div>

        <SearchOverlay
          isOpen={isOverlayOpen}
          onClose={handleCloseOverlay}
          onSearch={onSearch}
          initialQuery={searchQuery}
        />
      </Dialog.Root>
    );
  },
);

SearchCombobox.displayName = 'SearchCombobox';

export default SearchCombobox;
