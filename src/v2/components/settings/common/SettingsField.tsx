import type { ReactNode } from 'react';

import { cn } from '../../../../components/lib/utils';

interface SettingsFieldProps {
  label: string;
  /** 入力欄の id。無いときは label 要素にせず、宙に浮いたラベルを作らない。 */
  htmlFor?: string;
  children: ReactNode;
  error?: string | null;
  className?: string;
}

/** ラベル・入力欄・エラーを縦に積む。 */
export const SettingsField = ({
  label,
  htmlFor,
  children,
  error,
  className,
}: SettingsFieldProps) => (
  <div className={cn('flex flex-col gap-2', className)}>
    {htmlFor ? (
      <label htmlFor={htmlFor} className="text-sm font-semibold">
        {label}
      </label>
    ) : (
      <span className="text-sm font-semibold">{label}</span>
    )}
    {children}
    {error && (
      <p
        id={htmlFor ? `${htmlFor}-error` : undefined}
        role="alert"
        className="text-sm text-destructive"
      >
        {error}
      </p>
    )}
  </div>
);
