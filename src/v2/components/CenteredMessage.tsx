import type { ReactNode } from 'react';

import { cn } from '@/components/lib/utils';

interface CenteredMessageProps {
  icon?: ReactNode;
  title: string;
  /** 次に何をすればよいかの短い手がかり */
  hint?: ReactNode;
  /** エラーは読み上げでもすぐ伝える */
  tone?: 'status' | 'alert';
  /** 次の操作のボタンなど */
  children?: ReactNode;
  className?: string;
}

/** 一覧が空のとき・読み込めなかったときに、画面の中央に出す案内。 */
export const CenteredMessage = ({
  icon,
  title,
  hint,
  tone = 'status',
  children,
  className,
}: CenteredMessageProps) => (
  <div
    className={cn(
      'flex flex-1 flex-col items-center justify-center p-6 text-center font-visit [&>svg]:size-10 [&>svg]:stroke-[1.25] [&>svg]:text-muted-foreground/60',
      className,
    )}
  >
    {icon}
    <div role={tone} className="mt-4 max-w-md">
      <h2 className="text-lg font-semibold">{title}</h2>
      {hint && (
        <div className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
          {hint}
        </div>
      )}
    </div>
    {children && <div className="mt-6 flex gap-2">{children}</div>}
  </div>
);
