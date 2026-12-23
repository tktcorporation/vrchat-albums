import type { ReactNode } from 'react';
import { useId } from 'react';

import { cn } from '../../../../components/lib/utils';

interface SettingsSectionProps {
  title: string;
  /** 見出しの右に置く操作 */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** 設定のまとまり。小さな見出しの下に中身を置く。 */
export const SettingsSection = ({
  title,
  action,
  children,
  className,
}: SettingsSectionProps) => {
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} className={cn('space-y-2.5', className)}>
      <div className="flex min-h-5 items-center justify-between gap-4">
        <h3 id={titleId} className="text-sm font-semibold">
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
};

/** 項目を細い線で区切って積む面 */
export const SettingsGroup = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => (
  <div
    className={cn(
      'divide-y divide-foreground/6 rounded-panel bg-foreground/4 forced-colors:border',
      className,
    )}
  >
    {children}
  </div>
);
