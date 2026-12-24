import type { ReactNode } from 'react';

import { cn } from '../../../../components/lib/utils';

interface SettingsItemProps {
  label: string;
  /** 名前だけでは何が起きるか分からない項目にだけ付ける */
  description?: string;
  /** 右端に置く操作 */
  children: ReactNode;
  disabled?: boolean;
  className?: string;
}

/** 設定の 1 行。左に名前、右に操作を置く。 */
export const SettingsItem = ({
  label,
  description,
  children,
  disabled,
  className,
}: SettingsItemProps) => (
  <div
    className={cn(
      'flex min-h-14 items-center justify-between gap-6 px-4 py-2.5',
      disabled && 'opacity-50',
      className,
    )}
  >
    <div className="min-w-0 flex-1">
      <div className="text-sm">{label}</div>
      {description && (
        <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
          {description}
        </div>
      )}
    </div>
    <div className="flex shrink-0 items-center">{children}</div>
  </div>
);
