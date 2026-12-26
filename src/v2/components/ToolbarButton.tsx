import { Minus, Square, X } from 'lucide-react';

import { cn } from '@/components/lib/utils';
import { Button } from '@/components/ui/button';

import { useI18n } from '../i18n/store';
import { isMac } from '../lib/platform';

/** 操作バーのアイコンだけのボタン。名前は読み上げとツールチップで伝える。 */
export const ToolbarButton = ({
  label,
  shortcut,
  className,
  children,
  ...props
}: {
  label: string;
  /** ツールチップに添えるキー */
  shortcut?: string;
} & React.ComponentProps<typeof Button>) => (
  <Button
    variant="ghost"
    size="icon-sm"
    aria-label={label}
    title={shortcut ? `${label} (${shortcut})` : label}
    className={cn('text-muted-foreground [&>svg]:size-4', className)}
    {...props}
  >
    {children}
  </Button>
);

/** 上端の帯の空いている所のダブルクリックで、ウィンドウを最大化する。ボタンの連打では動かさない。 */
export const maximizeOnDoubleClick = ({
  target,
  currentTarget,
}: React.MouseEvent) => {
  if (
    target instanceof Element &&
    currentTarget.contains(target) &&
    !target.closest('.window-no-drag')
  ) {
    window.Main?.Maximize();
  }
};

/** 枠の無いウィンドウの、最小化・最大化・閉じるボタン。macOS では OS が左上に描く信号ボタンを使う */
export const WindowButtons = ({ className }: { className?: string }) => {
  const { t } = useI18n();
  if (isMac) {
    return null;
  }
  return (
    <div className={cn('flex items-center gap-0.5', className)}>
      <ToolbarButton
        label={t('window.minimize')}
        onClick={() => window.Main?.Minimize()}
      >
        <Minus />
      </ToolbarButton>
      <ToolbarButton
        label={t('window.maximize')}
        onClick={() => window.Main?.Maximize()}
      >
        <Square className="scale-85" />
      </ToolbarButton>
      <ToolbarButton
        label={t('common.close')}
        onClick={() => window.Main?.Close()}
        className="hover:bg-destructive hover:text-destructive-foreground"
      >
        <X />
      </ToolbarButton>
    </div>
  );
};
