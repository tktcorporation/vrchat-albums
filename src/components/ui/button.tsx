import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import * as React from 'react';

import { cn } from '../lib/utils';

const buttonVariants = cva(
  'ui-control transition-[color,background-color,scale] inline-flex items-center justify-center gap-1.5 whitespace-nowrap rounded-control font-medium enabled:active:scale-[0.98] disabled:pointer-events-none',
  {
    variants: {
      variant: {
        default: 'bg-foreground text-background hover:bg-foreground/85',
        destructive:
          'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline:
          'bg-surface-elevated text-foreground shadow-lift hover:bg-muted forced-colors:border',
        secondary:
          'bg-foreground/6 text-foreground hover:bg-foreground/10 forced-colors:border',
        ghost: 'hover:bg-foreground/6 hover:text-foreground',
        link: 'text-foreground underline underline-offset-4 hover:text-muted-foreground',
        navigation:
          'justify-start text-muted-foreground hover:text-foreground hover:bg-foreground/5 aria-[current=page]:bg-foreground/8 aria-[current=page]:text-foreground forced-colors:aria-[current=page]:underline',
      },
      size: {
        default: 'h-control px-4',
        sm: 'h-compact px-3',
        lg: 'h-11 px-6',
        icon: 'size-control shrink-0 rounded-full',
        'icon-sm': 'size-tool shrink-0 rounded-full',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

interface ButtonProps
  extends
    React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

/**
 * 各種画面で利用されるスタイリング済みのボタンコンポーネント。
 * `variant` や `size` により見た目を変更でき、`AppHeader` や設定画面など
 * 幅広いコンポーネントで使われている。
 */
const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : 'button';
    return (
      <Comp
        className={cn(buttonVariants({ variant, size, className }))}
        ref={ref}
        {...props}
      />
    );
  },
);
Button.displayName = 'Button';

export { Button, buttonVariants };
