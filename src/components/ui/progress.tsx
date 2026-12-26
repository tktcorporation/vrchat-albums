import type { ReactNode } from 'react';

import { cn } from '../lib/utils';

interface ProgressProps {
  /** 何の進み具合か。読み上げとツールチップで伝える */
  label: string;
  /** 0〜100 */
  value: number;
  className?: string;
}

const progressbarProps = (label: string, value: number | undefined) => ({
  role: 'progressbar',
  'aria-label': label,
  'aria-valuemin': 0,
  'aria-valuemax': 100,
  'aria-valuenow': value,
});

/** 進み具合を示す細い棒。幅は使う側が決める。割合が分からない待ち時間は `value` を省き、帯を流す。 */
export const ProgressBar = ({
  label,
  value,
  className,
}: Omit<ProgressProps, 'value'> & Partial<Pick<ProgressProps, 'value'>>) => (
  <div
    {...progressbarProps(label, value)}
    className={cn(
      'h-1 overflow-hidden rounded-full bg-foreground/15 forced-colors:border',
      className,
    )}
  >
    {value === undefined ? (
      <div className="h-full w-1/3 animate-progress-pending rounded-full bg-foreground motion-reduce:w-full motion-reduce:animate-none motion-reduce:opacity-40 forced-colors:bg-[Highlight]" />
    ) : (
      <div
        className="h-full rounded-full bg-foreground transition-[width] duration-500 motion-reduce:transition-none forced-colors:bg-[Highlight]"
        style={{ width: `${value}%` }}
      />
    )}
  </div>
);

/**
 * 棒を置く幅が無い操作バーで、進み具合を示す輪。操作バーのボタンと同じ大きさを占める。
 * 中に、何を待っているかを表すアイコンを置く。
 */
export const ProgressRing = ({
  label,
  value,
  className,
  children,
}: ProgressProps & { children: ReactNode }) => (
  <div
    {...progressbarProps(label, value)}
    title={`${label} (${value}%)`}
    className={cn(
      'relative grid size-tool shrink-0 place-items-center [&>svg:last-child]:size-2.5 [&>svg:last-child]:stroke-3',
      className,
    )}
  >
    <svg
      aria-hidden
      viewBox="0 0 20 20"
      fill="none"
      strokeWidth="2"
      className="absolute size-5 -rotate-90 stroke-current"
    >
      <circle cx="10" cy="10" r="9" className="opacity-20" />
      <circle
        cx="10"
        cy="10"
        r="9"
        pathLength={100}
        strokeDasharray={`${value} 100`}
        className="transition-[stroke-dasharray] duration-500 motion-reduce:transition-none"
      />
    </svg>
    {children}
  </div>
);
