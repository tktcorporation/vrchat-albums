import { ChevronRight } from 'lucide-react';
import { useState } from 'react';

import licenseJsonFile from '@/assets/licenses.json';

import { useI18n } from '../../i18n/store';
import { SettingsGroup } from './common';

interface LibraryMetadata {
  licenses: string;
  repository?: string;
}

const libraries = Object.entries(
  licenseJsonFile as Record<string, LibraryMetadata>,
);

/** 使っている OSS のライセンス一覧。数が多いため、開いたときだけ描く。 */
const LicenseInfo = () => {
  const { t } = useI18n();
  const [isOpen, setIsOpen] = useState(false);

  return (
    <SettingsGroup className="overflow-hidden">
      <button
        type="button"
        aria-expanded={isOpen}
        onClick={() => setIsOpen((open) => !open)}
        className="group/licenses flex h-14 w-full items-center justify-between px-4 text-left text-sm transition-colors duration-150 hover:bg-foreground/4 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        {t('settings.info.licenses')}
        <ChevronRight
          aria-hidden
          className="size-4 text-muted-foreground transition-transform duration-150 group-aria-expanded/licenses:rotate-90"
        />
      </button>
      {isOpen && (
        <ul className="px-4 py-2 text-xs">
          {libraries.map(([name, { licenses, repository }]) => (
            <li
              key={name}
              className="flex items-baseline justify-between gap-4 py-1"
            >
              {repository ? (
                <a
                  href={repository}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="truncate underline-offset-2 hover:underline"
                >
                  {name}
                </a>
              ) : (
                <span className="truncate">{name}</span>
              )}
              <span className="shrink-0 text-muted-foreground">{licenses}</span>
            </li>
          ))}
        </ul>
      )}
    </SettingsGroup>
  );
};

export default LicenseInfo;
